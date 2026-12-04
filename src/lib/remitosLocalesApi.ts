/**
 * Stock > Remitos entre locales: remitos que salieron de un local y no llegaron bien al destino.
 *
 *   POST /api/sql/remitos-locales { desde, hasta, todo?, forzar? }
 *     -> { estado: 'listo', remitos, ok, recientes, total, ultima, bases, locales } | { estado: 'calculando' }
 *
 * Acción propia del Puente SQL (`POST / {accion:'remitos_locales'}` → puente-sql/remitos-locales.js).
 * Por defecto el Puente devuelve solo los remitos con diferencia (consulta liviana); `todo` trae también los que
 * llegaron bien. Vive colgado del router api/sql/[ruta].ts (tope de funciones de Vercel).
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

const PERMISO = 'stock.remitos.view'

/** URL efectiva del Puente: la guardada en sql_conexion, si no el env. */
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

const fecha = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined)

export default async function handler(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })

  const token = tokenDe(req.headers.authorization as string | undefined)
  if (!token || !(await autorizado(token, [PERMISO]))) return res.status(401).json({ error: 'No autorizado' })

  const destino = await urlDestino()
  if (!destino) return res.status(500).json({ error: 'Falta configurar la URL del Puente SQL' })
  const tokenPuente = process.env.SQL_BRIDGE_TOKEN ?? ''
  if (!tokenPuente) return res.status(500).json({ error: 'Falta la variable SQL_BRIDGE_TOKEN en Vercel' })

  const b = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body ?? {}) as Record<string, unknown>
  const r0 = await postAlPuente(
    destino,
    {
      headers: { 'Content-Type': 'application/json', 'X-Puente-Token': tokenPuente },
      body: JSON.stringify({ accion: 'remitos_locales', desde: fecha(b.desde), hasta: fecha(b.hasta), todo: b.todo === true, forzar: b.forzar === true }),
    },
    { timeoutMs: 45_000, intentos: 1 },
  )
  if (!r0.ok) {
    return res.status(502).json({
      error: r0.motivo === 'timeout' ? 'El Puente SQL tardó demasiado' : 'No se pudo contactar la PC del SQL (¿está prendida?)',
    })
  }
  const cuerpo: unknown = await r0.res.json().catch(() => null)
  if (!r0.res.ok) {
    const detalle = (cuerpo as { error?: string } | null)?.error ?? `respuesta ${r0.res.status}`
    return res.status(502).json({ error: `Puente SQL: ${detalle}` })
  }
  const estado = (cuerpo as { estado?: string } | null)?.estado
  if (estado !== 'listo' && estado !== 'calculando') {
    return res.status(502).json({ error: 'El Puente SQL no tiene «Remitos entre locales» todavía: hay que reiniciarlo.' })
  }
  return res.status(200).json(cuerpo)
}
