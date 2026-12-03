/**
 * Botón "Actualizar datos" de Pedidos de compra y de venta: fuerza la copia en el momento.
 *
 *   POST /api/pedidos-sync?tipo=compra   (default) -> accion sync_pedidos_compra
 *   POST /api/pedidos-sync?tipo=venta               -> accion sync_pedidos_venta
 *   POST /api/pedidos-sync?tipo=tiendanube          -> accion sync_tiendanube (Ventas web, en vivo)
 *   POST /api/pedidos-sync?tipo=tn_estado&pedido=N  -> accion tn_estado_pedido (app Transporte: botón
 *        «Actualizar estado en Tienda Nube» del seguimiento de un bulto web). Lo llama la PWA de
 *        Transporte con SU JWT (otro proyecto Supabase): pasa si ese usuario puede ver un bulto web
 *        con nro_interno = WEB<pedido> (lo decide la RLS de Transporte). Usa TRANSPORTE_URL y
 *        TRANSPORTE_ANON_KEY (las mismas de api/tracking.ts).
 *
 * Flujo:  PWA (JWT Supabase) -> esta función -> Puente SQL (PC con el SQL local)
 *         -> scripts/sync-pedidos-compra.js / sync-pedidos-venta.js -> Supabase
 *
 * Solo pasa quien puede ver los pedidos: se consulta la tabla *_sync con el JWT del
 * usuario y la RLS (pedidos_compra.view / pedidos_venta.view o admin) lo decide. El
 * token del puente (SQL_BRIDGE_TOKEN) nunca llega al navegador.
 *
 * Antes eran dos funciones (pedidos-compra-sync / pedidos-venta-sync); se unificaron
 * para no pasar el tope de 12 Serverless Functions del plan Hobby de Vercel.
 *
 * Variables de entorno (las mismas de api/sql): SUPABASE_URL, SUPABASE_ANON_KEY,
 * SUPABASE_SERVICE_ROLE_KEY, SQL_BRIDGE_TOKEN (+ SQL_LOGICAPP_URL como respaldo).
 */

import { postAlPuente } from '../src/lib/puenteRetry.js'

type Req = {
  method?: string
  headers: { authorization?: string; origin?: string }
  query: Record<string, string | string[] | undefined>
}

type Res = {
  status(code: number): Res
  setHeader(name: string, value: string): Res
  json(body: unknown): void
  end(): void
}

// Mismos orígenes que api/tracking.ts (PWA de Transporte)
const ORIGENES_TRANSPORTE = [
  'https://project-r4hl5.vercel.app',
  'http://localhost:5173',
  'http://localhost:5174',
]

/** ¿El usuario de Transporte (su JWT) puede ver un bulto web de ese pedido? La RLS de Transporte decide. */
async function puedeVerPedidoTransporte(token: string, pedido: string): Promise<boolean> {
  const url = process.env.TRANSPORTE_URL?.replace(/\/$/, '')
  const anon = process.env.TRANSPORTE_ANON_KEY
  if (!url || !anon) return false
  try {
    const res = await fetch(`${url}/rest/v1/bultos?select=id&web=eq.true&nro_interno=eq.WEB${pedido}&limit=1`, {
      headers: { Authorization: `Bearer ${token}`, apikey: anon },
    })
    if (!res.ok) return false
    const filas = (await res.json().catch(() => null)) as unknown[] | null
    return Array.isArray(filas) && filas.length > 0
  } catch {
    return false
  }
}

interface Sync {
  tabla: string
  accion: string
}

const TIPOS: Record<string, Sync> = {
  compra: { tabla: 'pedidos_compra_sync', accion: 'sync_pedidos_compra' },
  venta: { tabla: 'pedidos_venta_sync', accion: 'sync_pedidos_venta' },
  // Ventas web > Cruce con Dragon (permiso tiendanube.view por la RLS de tn_sync)
  tiendanube: { tabla: 'tn_sync', accion: 'sync_tiendanube' },
}

/** ¿El usuario puede ver esos pedidos? (la RLS de la tabla *_sync lo decide) */
async function puedeVer(token: string, tabla: string): Promise<boolean> {
  const url = process.env.SUPABASE_URL
  const anon = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !anon) return false
  try {
    const res = await fetch(`${url}/rest/v1/${tabla}?id=eq.1&select=id`, {
      headers: { Authorization: `Bearer ${token}`, apikey: anon },
    })
    if (!res.ok) return false
    const filas = (await res.json().catch(() => null)) as unknown[] | null
    return Array.isArray(filas) && filas.length > 0
  } catch {
    return false
  }
}

/** URL del puente guardada en sql_conexion (con service role: la tabla es solo de admins) */
async function urlPuente(): Promise<string | null> {
  const url = process.env.SUPABASE_URL
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (url && service) {
    try {
      const res = await fetch(`${url}/rest/v1/sql_conexion?id=eq.1&select=logicapp_url`, {
        headers: { Authorization: `Bearer ${service}`, apikey: service },
      })
      if (res.ok) {
        const filas = (await res.json().catch(() => null)) as Array<{ logicapp_url?: string | null }> | null
        const guardada = filas?.[0]?.logicapp_url?.trim()
        if (guardada) return guardada
      }
    } catch {
      /* respaldo: env */
    }
  }
  return process.env.SQL_LOGICAPP_URL?.trim() || null
}

export default async function handler(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'no-store')

  const q = req.query?.tipo
  const pedido = Array.isArray(q) ? q[0] : q
  const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '')

  // App Transporte: estado de un pedido web en Tiendanube (CORS solo para la PWA de Transporte)
  const esTnEstado = pedido === 'tn_estado'
  let cuerpoPuente: Record<string, unknown>
  if (esTnEstado) {
    const origen = req.headers.origin ?? ''
    if (ORIGENES_TRANSPORTE.includes(origen)) {
      res.setHeader('Access-Control-Allow-Origin', origen)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
    }
    if (req.method === 'OPTIONS') return res.status(204).end()
    if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })
    const n = req.query?.pedido
    const nro = String((Array.isArray(n) ? n[0] : n) ?? '')
    if (!/^\d{1,9}$/.test(nro)) return res.status(400).json({ error: 'Número de pedido inválido' })
    if (!token || !(await puedeVerPedidoTransporte(token, nro))) return res.status(401).json({ error: 'No autorizado' })
    cuerpoPuente = { accion: 'tn_estado_pedido', pedido: nro }
  } else {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })
    const tipo = pedido === 'venta' || pedido === 'tiendanube' ? pedido : 'compra'
    const { tabla, accion } = TIPOS[tipo]
    if (!token || !(await puedeVer(token, tabla))) return res.status(401).json({ error: 'No autorizado' })
    cuerpoPuente = { accion }
  }

  const destino = await urlPuente()
  if (!destino || /\.logic\.azure\.com/i.test(destino)) {
    return res.status(500).json({ error: 'El Puente SQL no está configurado (Configuraciones > Conexión SQL)' })
  }
  if (!process.env.SQL_BRIDGE_TOKEN) {
    return res.status(500).json({ error: 'Falta SQL_BRIDGE_TOKEN en Vercel' })
  }

  // Por postAlPuente: si la salida principal no llega, prueba la de respaldo
  const r0 = await postAlPuente(
    destino,
    {
      headers: { 'Content-Type': 'application/json', 'X-Puente-Token': process.env.SQL_BRIDGE_TOKEN },
      body: JSON.stringify(cuerpoPuente),
    },
    { intentos: 1, timeoutMs: 55_000 },
  )
  if (!r0.ok) return res.status(504).json({ error: 'No se pudo contactar la PC del SQL (¿está prendida?)' })
  const r = r0.res
  const cuerpo = (await r.json().catch(() => null)) as { ok?: boolean; mensaje?: string; error?: string } | null
  if (!r.ok || !cuerpo?.ok) {
    return res.status(502).json({ error: cuerpo?.error ?? cuerpo?.mensaje ?? `El puente respondió ${r.status}` })
  }
  return res.status(200).json({ ok: true, mensaje: cuerpo.mensaje ?? 'Datos actualizados' })
}
