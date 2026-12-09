/**
 * Locales > Facturación electrónica: factura del local por la API REST de Dragon (vía Puente SQL).
 *
 *   POST /api/sql/factura-local { op: 'datos', local? }                  -> formas de pago, vendedores, promos
 *   POST /api/sql/factura-local { op: 'articulo', local?, codigo }       -> artículo, precio, stock, promos en las que participa
 *   POST /api/sql/factura-local { op: 'cliente', local?, cuit }          -> cliente de Dragon (factura A)
 *   POST /api/sql/factura-local { op: 'emitir', local?, clave, factura } -> emite (CAE)
 *   POST /api/sql/factura-local { op: 'buscar', local?, texto }          -> artículos por código / descripción (mientras escriben)
 *   POST /api/sql/factura-local { op: 'facturas', local?, desde, hasta } -> facturas y NC electrónicas del local
 *   POST /api/sql/factura-local { op: 'factura', local?, codigo }        -> una factura emitida (para el PDF)
 *
 * El local lo decide el servidor: un usuario de local usa SIEMPRE el suyo (usuarios.local); solo el admin elige.
 * Acción propia del Puente: { accion: 'factura_local' } → puente-sql/facturacion-locales.js.
 */
import { postAlPuente } from './puenteRetry.js'
import { autorizado, tokenDe } from './apiAuth.js'

type Req = {
  method?: string
  headers: Record<string, string | string[] | undefined>
  body?: unknown
}

type Res = {
  status(code: number): Res
  setHeader(name: string, value: string): Res
  json(body: unknown): void
}

const PERMISO = 'locales.facturacion.view'
const OPS = new Set(['datos', 'articulo', 'cliente', 'emitir', 'buscar', 'facturas', 'factura'])

async function urlDestino(): Promise<string> {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (url && service) {
    try {
      const res = await fetch(`${url}/rest/v1/sql_conexion?id=eq.1&select=logicapp_url`, {
        headers: { Authorization: `Bearer ${service}`, apikey: service },
      })
      if (res.ok) {
        const filas = (await res.json().catch(() => null)) as Array<{ logicapp_url?: string | null }> | null
        const deDb = filas?.[0]?.logicapp_url?.trim()
        if (deDb) return deDb
      }
    } catch {
      /* sigue con el env */
    }
  }
  return process.env.SQL_LOGICAPP_URL ?? ''
}

type Perfil = { email: string | null; local: string | null; es_admin: boolean | null; rol: string | null; roles: string[] | null }

/** Perfil del usuario del JWT (RPC mi_perfil, con su propio token). */
async function perfilDe(token: string): Promise<Perfil | null> {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
  const anon = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !anon) return null
  try {
    const r = await fetch(`${url}/rest/v1/rpc/mi_perfil`, {
      method: 'POST',
      headers: { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: '{}',
    })
    if (!r.ok) return null
    const filas = (await r.json().catch(() => null)) as Perfil[] | null
    return filas?.[0] ?? null
  } catch {
    return null
  }
}

export default async function handler(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })

  const token = tokenDe(req.headers.authorization as string | undefined)
  if (!token || !(await autorizado(token, [PERMISO]))) return res.status(401).json({ error: 'No autorizado' })
  const perfil = await perfilDe(token)
  if (!perfil) return res.status(401).json({ error: 'No autorizado' })
  const esAdmin = perfil.es_admin === true || perfil.rol === 'administrador' || (perfil.roles ?? []).includes('administrador')

  const b = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body ?? {}) as Record<string, unknown>
  const op = typeof b.op === 'string' ? b.op : ''
  if (!OPS.has(op)) return res.status(400).json({ error: 'Operación desconocida' })
  const pedido = typeof b.local === 'string' ? b.local.trim().toUpperCase() : ''
  const local = esAdmin ? pedido : (perfil.local ?? '').toUpperCase()
  if (!local) return res.status(400).json({ error: esAdmin ? 'Elegí el local' : 'Tu usuario no tiene local asignado' })

  const destino = await urlDestino()
  if (!destino) return res.status(500).json({ error: 'Falta configurar la URL del Puente SQL' })
  const tokenPuente = process.env.SQL_BRIDGE_TOKEN ?? ''
  if (!tokenPuente) return res.status(500).json({ error: 'Falta la variable SQL_BRIDGE_TOKEN en Vercel' })

  const cuerpo: Record<string, unknown> = { accion: 'factura_local', op, local, usuario: perfil.email ?? '' }
  if (op === 'articulo') cuerpo.codigo = typeof b.codigo === 'string' ? b.codigo.slice(0, 60) : ''
  if (op === 'cliente') cuerpo.cuit = typeof b.cuit === 'string' ? b.cuit.slice(0, 20) : ''
  if (op === 'buscar') cuerpo.texto = typeof b.texto === 'string' ? b.texto.slice(0, 40) : ''
  if (op === 'facturas') {
    cuerpo.desde = typeof b.desde === 'string' ? b.desde.slice(0, 10) : ''
    cuerpo.hasta = typeof b.hasta === 'string' ? b.hasta.slice(0, 10) : ''
  }
  if (op === 'factura') cuerpo.codigo = typeof b.codigo === 'string' ? b.codigo.slice(0, 40) : ''
  if (op === 'emitir') {
    cuerpo.clave = typeof b.clave === 'string' ? b.clave.slice(0, 64) : ''
    cuerpo.factura = b.factura && typeof b.factura === 'object' ? b.factura : {}
  }

  const r0 = await postAlPuente(
    destino,
    { headers: { 'Content-Type': 'application/json', 'X-Puente-Token': tokenPuente }, body: JSON.stringify(cuerpo) },
    { timeoutMs: op === 'emitir' ? 75_000 : 30_000, intentos: 1 },
  )
  if (!r0.ok) {
    if (op === 'emitir') {
      return res.status(502).json({
        error:
          r0.motivo === 'timeout'
            ? 'Dragon tardó demasiado en contestar. NO la vuelvas a emitir: fijate en Dragon si la factura salió.'
            : 'No se pudo contactar la PC del SQL (¿está prendida?). La factura no se emitió.',
        dudosa: r0.motivo === 'timeout',
      })
    }
    return res.status(502).json({ error: r0.motivo === 'timeout' ? 'El Puente SQL tardó demasiado' : 'No se pudo contactar la PC del SQL (¿está prendida?)' })
  }
  const j: unknown = await r0.res.json().catch(() => null)
  if (!r0.res.ok) {
    const detalle = (j as { error?: string } | null)?.error ?? `respuesta ${r0.res.status}`
    if (/vista/i.test(detalle)) {
      return res.status(502).json({ error: 'El Puente SQL no tiene «Facturación» todavía: hay que reiniciarlo.' })
    }
    return res.status(r0.res.status === 400 ? 400 : 502).json({ error: detalle })
  }
  return res.status(200).json(j)
}
