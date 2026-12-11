/**
 * Compras > Análisis ventas (solo admin).
 *
 *   POST /api/sql/analisis-ventas  body: { desde, hasta, comparar, gran, dim, camino, filtros, corte, opciones?, arts? }
 *   POST /api/sql/analisis-ventas  body: { modo: 'stock', fecha, dim, camino, filtros, buscar?, top? }  (Stock a una fecha)
 *   POST /api/sql/analisis-ventas  body: { modo: 'vuelan', ventana?, min?, pct14?, mult?, lt?, rev?, vend_min?, forzar? }
 *     (Compras > Ingresos que vuelan: ingresos aceptados por los locales que se venden rápido)
 *   POST /api/sql/analisis-ventas  body: { modo: 'cierres', anio, gran, filtros, camino }  (Stock a fecha vs venta)
 *   POST /api/sql/analisis-ventas  body: { modo: 'horario' | 'comparativo' | 'stock_venta' | 'precios' | 'listado', ... }
 *     (lo replicado del Power BI INDONESIA: rango horario, comparativo año contra año, Stock y venta, Histórico de precios;
 *      'comparativo' también con objetivos.ver_todo)
 *   POST /api/sql/analisis-ventas  body: { modo: 'plan', forzar?, locales?: string[], temporada?: { desde, hasta, temps } }
 *     (Compras > Planificación de compras: stock, tránsito, costo y venta de 12 semanas por artículo)
 *     -> lo que arma el Puente SQL (accion 'analisis_ventas', puente-sql/analisis-ventas.js): KPIs, serie,
 *        día de la semana, tabla «Abrir por», ticket promedio del año y Marcas vs Zimith/Captain Fin.
 *
 * La venta por ticket queda guardada por día en la PC del puente (D:\memoria ia\analisis): la
 * respuesta sale en menos de un segundo, sin ir al SQL. Solo lectura.
 * Permiso 'analisis_ventas.view' (rol compras desde el 30/11/2026; el admin siempre).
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

const PERMISO = 'analisis_ventas.view'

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

export default async function handler(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })

  const token = tokenDe(req.headers.authorization as string | undefined)
  let modo = ''
  try {
    const b0 = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {}) as Record<string, unknown>
    modo = typeof b0.modo === 'string' ? b0.modo : ''
  } catch { /* se rechaza abajo */ }
  // El comparativo año contra año también lo ve quien ve todos los objetivos (Locales > Objetivos); Supervisores tiene su permiso
  // Stock y venta también se ve dentro de Locales > Supervisores (10/12/2026)
  const permisos = modo === 'comparativo' ? [PERMISO, 'objetivos.ver_todo'] : modo === 'supervisores' ? ['supervisores.view']
    : modo === 'stock_venta' ? [PERMISO, 'supervisores.view'] : [PERMISO]
  if (!token || !(await autorizado(token, permisos))) return res.status(401).json({ error: 'No autorizado' })

  const destino = await urlDestino()
  if (!destino) return res.status(500).json({ error: 'Falta configurar la URL del Puente SQL' })
  const tokenPuente = process.env.SQL_BRIDGE_TOKEN ?? ''
  if (!tokenPuente) return res.status(500).json({ error: 'Falta la variable SQL_BRIDGE_TOKEN en Vercel' })

  let body: Record<string, unknown> = {}
  try {
    body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {}) as Record<string, unknown>
  } catch {
    return res.status(400).json({ error: 'Cuerpo inválido' })
  }
  // Solo los campos conocidos viajan al puente (el puente los vuelve a validar)
  const base = { desde: body.desde, hasta: body.hasta, filtros: body.filtros, camino: body.camino }
  const pedido = body.modo === 'horario' ? {
    // Rango horario: venta por hora y día de la semana (accion 'analisis_horario')
    accion: 'analisis_horario', ...base,
  } : body.modo === 'comparativo' ? {
    // Comparativo año contra año por local / mes / semana / material / proveedor (accion 'analisis_comparativo')
    accion: 'analisis_comparativo', ...base, f1: body.f1, f2: body.f2,
  } : body.modo === 'cierres' ? {
    // Stock al cierre de cada mes/semana vs venta (accion 'analisis_cierres')
    accion: 'analisis_cierres', filtros: body.filtros, camino: body.camino, anio: body.anio, gran: body.gran,
  } : body.modo === 'talles' ? {
    // Compras > Análisis unidades: venta y stock por talle en el tiempo (accion 'analisis_talles')
    accion: 'analisis_talles', ...base, comparar: body.comparar, dim: body.dim, cod: body.cod, gran: body.gran,
  } : body.modo === 'stock_venta' ? {
    // Compras > Stock y venta (accion 'stock_venta')
    accion: 'stock_venta', ...base, buscar: body.buscar, top: body.top, sel: body.sel, opciones: body.opciones === true, orden: body.orden,
    // bloque «Compras del artículo»: solo la pantalla de Compras (no Supervisores)
    compras: body.compras === true && (await autorizado(token, [PERMISO])),
  } : body.modo === 'precios' ? {
    // Compras > Histórico de precios (accion 'historico_precios')
    accion: 'historico_precios', desde: body.desde, hasta: body.hasta, filtros: body.filtros, listas: body.listas, usuarios: body.usuarios,
    buscar: body.buscar, gran: body.gran, top: body.top, forzar: body.forzar === true, opciones: body.opciones === true,
  } : body.modo === 'listado' ? {
    // Compras > Listado de artículos (accion 'listado_articulos')
    accion: 'listado_articulos', filtros: body.filtros, buscar: body.buscar, todos: body.todos === true, top: body.top, orden: body.orden,
    forzar: body.forzar === true, opciones: body.opciones === true,
  } : body.modo === 'supervisores' ? {
    // Locales > Supervisores: venta por vendedor, artículo/material y promo (accion 'supervisores')
    accion: 'supervisores', desde: body.desde, hasta: body.hasta, filtros: body.filtros, nivel: body.nivel, pre: body.pre, web: body.web, por: body.por, opciones: body.opciones === true,
  } : body.modo === 'plan' ? {
    // Compras > Planificación de compras (accion 'planificacion_compras', puente-sql/planificacion.js)
    accion: 'planificacion_compras',
    forzar: body.forzar === true,
    temporada: body.temporada, // Planificación por temporada: { desde, hasta, temps } (lo valida el puente)
    // locales elegidos en el filtro: venta y stock solo de esos (códigos cortos, como Análisis ventas)
    locales: Array.isArray(body.locales) ? body.locales.filter((l: unknown) => typeof l === 'string' && /^[\w-]{1,20}$/.test(l)).slice(0, 60) : undefined,
  } : body.modo === 'vuelan' ? {
    // Compras > Ingresos que vuelan (accion 'ingresos_vuelan', puente-sql/ingresos-vuelan.js)
    accion: 'ingresos_vuelan',
    ventana: body.ventana,
    min: body.min,
    pct14: body.pct14,
    mult: body.mult,
    lt: body.lt,
    rev: body.rev,
    vend_min: body.vend_min,
    forzar: body.forzar === true,
  } : body.modo === 'stock' ? {
    // Cuadro «Stock a una fecha»: stock de hoy menos los movimientos posteriores (accion 'analisis_stock')
    accion: 'analisis_stock',
    fecha: body.fecha,
    dim: body.dim,
    camino: body.camino,
    filtros: body.filtros,
    buscar: body.buscar,
    top: body.top,
  } : {
    accion: 'analisis_ventas',
    desde: body.desde,
    hasta: body.hasta,
    comparar: body.comparar,
    gran: body.gran,
    dim: body.dim,
    camino: body.camino,
    filtros: body.filtros,
    corte: body.corte,
    opciones: body.opciones === true,
    arts: body.arts, // cuadro «Artículos vendidos»: { orden, top, buscar }
    unidades: body.unidades === true, // Análisis unidades: vendidas/devueltas, artículos distintos, día de la semana comparado
  }

  const r0 = await postAlPuente(
    destino,
    { headers: { 'Content-Type': 'application/json', 'X-Puente-Token': tokenPuente }, body: JSON.stringify(pedido) },
    { timeoutMs: 40_000, intentos: 2 },
  )
  if (!r0.ok) {
    return res.status(502).json({
      error: r0.motivo === 'timeout' ? 'El Puente SQL tardó demasiado' : 'No se pudo contactar el Puente SQL de la PC central',
    })
  }
  const cuerpo = (await r0.res.json().catch(() => null)) as { error?: string; estado?: string } | null
  if (!r0.res.ok || !cuerpo) {
    let detalle = cuerpo?.error ?? `respuesta ${r0.res.status}`
    if (/vista inválida|vista invalida/i.test(detalle)) detalle += ' — Puente SQL desactualizado: hay que reiniciarlo (acción "analisis_ventas").'
    return res.status(502).json({ error: `Puente SQL: ${detalle}` })
  }
  return res.status(200).json(cuerpo)
}
