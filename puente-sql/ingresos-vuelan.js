/**
 * INGRESOS QUE VUELAN (hub: Compras > Planificación, solapa «Ingresos que vuelan»). SOLO LECTURA.
 *
 *   accion 'ingresos_vuelan' body: {
 *     ventana: días desde la aceptación (1..90, 30), min: unidades aceptadas mínimas (20),
 *     pct14: % vendido en los primeros 14 días para alertar (40), mult: vende × su línea (2),
 *     lt: lead time a usar (no hay en Dragon; 30, supuesto), rev: ciclo de revisión (14),
 *     vend_min: unidades vendidas mínimas para alertar (5; con menos, el ritmo es ruido),
 *     forzar: true (vuelve a leer el SQL) }
 *   -> { estado: 'listo', en, ventana, alertas: [...], observacion: [...], resumen, bases, faltan_dias, supuestos }
 *    | { estado: 'calculando' } (la pantalla vuelve a preguntar)
 *
 * De dónde sale (ver docs/mapa/Ingresos de mercadería.md):
 *   - ingresos: sql/ingresos-locales.sql en las bases de los locales. Fecha = cuando el LOCAL ACEPTA
 *     (MSTOCK DIRMOV = 1 con su transferencia). Ingreso nuevo = el artículo no había entrado a NINGÚN
 *     local en los 180 días anteriores a la ventana de 90 días.
 *   - stock de cada día: stock de hoy (COMB) − cambios posteriores (ADT_COMB), como Stock a una fecha,
 *     pero solo de estos artículos y día por día → días con stock exactos.
 *   - venta: la memoria de Análisis ventas (venta por día, local, artículo y talle; días cerrados).
 *
 * Cálculos (por local y después se suman):
 *   vendido   = venta desde el día de la aceptación en ese local (devoluciones restan)
 *   días c/stock = días desde la aceptación con stock al final del día o con venta
 *   velocidad = vendido ÷ días con stock (suma de los locales = velocidad de la cadena)
 *   vel. 7    = lo mismo con los últimos 7 días
 *   % 14      = vendido en los primeros 14 días de cada local ÷ aceptado
 *   × línea   = venta por local-día con stock en los primeros 14 días ÷ la misma cuenta de TODOS los ingresos
 *               nuevos de su línea juntos (promedio ponderado; con menos de 3 artículos en la línea, de todos).
 *               Con la mediana casi todo daba «8×»: la mayoría de los ingresos nuevos vende muy poco.
 *   × línea solo alerta si además vendió al menos la mitad del % de 14 días (si no, 3 de 35 «volaban»).
 *   agotado   = alerta solo si se vació por venta (vendió al menos el % de 14 días); si quedó en 0 por
 *               transferencias o ajustes va a observación con ese aviso
 *   días para agotar = stock de hoy ÷ vel. 7
 */
const fs = require('fs')
const path = require('path')

const SQL_ING = path.join(__dirname, 'sql', 'ingresos-locales.sql')
const DIAS = 90 // ventana que se lee (la pantalla filtra con «ventana»)
const PREVIO = 180 // días antes de la ventana en que el artículo no tiene que haber entrado
const CACHE_MS = 30 * 60_000
const ESPERA_MS = 20_000
const EXCLUIR = /^REDO/ // redondeos

const txt = (v) => (v == null ? '' : String(v).trim())
const num = (v, def, min, max) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def
}
const dia = (s) => txt(s).slice(0, 10)
function sumarDia(d, n) {
  const x = new Date(`${d}T12:00:00`)
  x.setDate(x.getDate() + n)
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
}
const diasEntre = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86_400_000)
const r1 = (n) => Math.round(n * 10) / 10
const LETRAS = ['XXXS', 'XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL']
function ordenTalle(a, b) {
  const ia = LETRAS.indexOf(a), ib = LETRAS.indexOf(b)
  if (ia >= 0 || ib >= 0) return ia < 0 ? 1 : ib < 0 ? -1 : ia - ib
  const na = Number(a.replace(',', '.')), nb = Number(b.replace(',', '.'))
  if (isFinite(na) && isFinite(nb) && a !== '' && b !== '') return na - nb
  return a.localeCompare(b)
}

function crear(deps) {
  let cache = { en: 0, datos: null, prom: null, error: null }

  async function leer() {
    const sqlTxt = fs.readFileSync(SQL_ING, 'utf8')
    const ing = [], stock = [], movs = [], bases = [], viejos = new Set()
    await Promise.all(deps.servidores().map(async ({ srv, bases: lista }) => {
      if (!lista.length) return
      await deps.asegurarConexion(srv)
      const larga = await new srv.sql.ConnectionPool({ ...srv.pool.config, requestTimeout: 300_000, pool: { max: 1, min: 0, idleTimeoutMillis: 1000 } }).connect()
      try {
        const r = await larga.request()
          .input('dias', srv.sql.Int, DIAS)
          .input('previo', srv.sql.Int, PREVIO)
          .input('bases', srv.sql.NVarChar(4000), lista.join(','))
          .query(sqlTxt)
        const [a = [], b = [], c = [], e = [], v = []] = r.recordsets ?? []
        ing.push(...a); stock.push(...b); movs.push(...c)
        for (const x of v) viejos.add(txt(x.art))
        for (const x of e) bases.push({ base: txt(x.base), ok: !!x.ok, error: x.error ? txt(x.error) : null })
        for (const n of lista) if (!e.some((x) => txt(x.base).toUpperCase() === n.toUpperCase())) bases.push({ base: n, ok: false, error: 'No está en este servidor' })
      } finally {
        await larga.close().catch(() => {})
      }
    }))
    if (!bases.some((b) => b.ok)) throw new Error(`no se leyó ninguna base: ${bases.slice(0, 3).map((b) => `${b.base}: ${b.error}`).join('; ')}`)
    return armar(ing, stock, movs, viejos, bases)
  }

  /** Arma por artículo y local: aceptado por talle, stock de hoy por talle y stock de cada día. */
  async function armar(ing, stock, movs, viejos, bases) {
    const arts = new Map() // art -> { art, locs: Map(loc -> L) }
    const L = (art, loc) => {
      let a = arts.get(art)
      if (!a) { a = { art, locs: new Map() }; arts.set(art, a) }
      let l = a.locs.get(loc)
      if (!l) { l = { loc, primer: null, ing: new Map(), stockTal: new Map(), delta: new Map(), venta: new Map(), ventaTal: new Map() }; a.locs.set(loc, l) }
      return l
    }
    for (const f of ing) {
      const art = txt(f.art)
      if (!art || viejos.has(art) || EXCLUIR.test(art)) continue
      const l = L(art, deps.localDe(f.Tienda))
      const p = txt(f.primer)
      if (!l.primer || p < l.primer) l.primer = p
      const tal = txt(f.tal)
      l.ing.set(tal, (l.ing.get(tal) ?? 0) + (Number(f.cant) || 0))
    }
    for (const f of stock) {
      const a = arts.get(txt(f.art)); const l = a?.locs.get(deps.localDe(f.Tienda))
      if (l) l.stockTal.set(txt(f.tal), (l.stockTal.get(txt(f.tal)) ?? 0) + (Number(f.hoy) || 0))
    }
    for (const f of movs) {
      const a = arts.get(txt(f.art)); const l = a?.locs.get(deps.localDe(f.Tienda))
      if (l) l.delta.set(dia(f.dia), (l.delta.get(dia(f.dia)) ?? 0) + (Number(f.delta) || 0))
    }
    // venta desde la aceptación de cada local (memoria de Análisis ventas, hasta ayer)
    const ayer = deps.diaLocal(1) // diaLocal(n) = hace n días
    let desde = ayer
    for (const a of arts.values()) for (const l of a.locs.values()) if (dia(l.primer) < desde) desde = dia(l.primer)
    const { filas, faltan } = await deps.ventas(new Set(arts.keys()), desde, ayer)
    for (const [d, loc, art, tal, cant] of filas) {
      const l = arts.get(art)?.locs.get(loc)
      if (!l || d < dia(l.primer)) continue
      l.venta.set(d, (l.venta.get(d) ?? 0) + cant)
      l.ventaTal.set(tal, (l.ventaTal.get(tal) ?? 0) + cant)
    }
    // métricas por local
    const hoy = deps.diaLocal(0)
    for (const a of arts.values()) {
      for (const l of a.locs.values()) {
        const d0 = dia(l.primer)
        l.hoy = [...l.stockTal.values()].reduce((s, x) => s + x, 0)
        l.aceptado = [...l.ing.values()].reduce((s, x) => s + x, 0)
        // stock al final de cada día: hoy − cambios de los días siguientes
        let s = l.hoy - (l.delta.get(hoy) ?? 0)
        const serie = [] // [dia, stockFin, venta] de d0 a ayer
        for (let d = ayer; d >= d0; d = sumarDia(d, -1)) {
          serie.push([d, s, l.venta.get(d) ?? 0])
          s -= l.delta.get(d) ?? 0
        }
        serie.reverse()
        l.serie = serie
        l.dias = serie.length
        const con = serie.filter(([, st, v]) => st > 0 || v > 0)
        l.conStock = con.length
        l.vendido = serie.reduce((t, x) => t + x[2], 0)
        l.v14 = serie.slice(0, 14).reduce((t, x) => t + x[2], 0)
        l.con14 = serie.slice(0, 14).filter(([, st, v]) => st > 0 || v > 0).length
        const u7 = serie.slice(-7)
        l.v7 = u7.reduce((t, x) => t + x[2], 0)
        l.con7 = u7.filter(([, st, v]) => st > 0 || v > 0).length
      }
    }
    return { en: Date.now(), hoy, ayer, arts, bases: bases.sort((x, y) => x.base.localeCompare(y.base)), faltan }
  }

  function obtener(forzar) {
    if (cache.prom) return cache
    if (!forzar && cache.datos && Date.now() - cache.datos.en < CACHE_MS) return cache
    if (!forzar && cache.error && Date.now() - cache.en < 60_000) return cache
    cache.en = Date.now()
    cache.prom = leer()
      .then((d) => { cache.datos = d; cache.error = null })
      .catch((e) => { cache.error = e.message; console.error('[puente] ingresos que vuelan:', e.message) })
      .finally(() => { cache.prom = null; cache.en = Date.now() })
    return cache
  }

  async function accion(body) {
    const p = {
      ventana: num(body?.ventana, 30, 1, DIAS), min: num(body?.min, 20, 1, 100000), pct14: num(body?.pct14, 40, 1, 100) / 100,
      mult: num(body?.mult, 2, 1, 20), lt: num(body?.lt, 30, 1, 365), rev: num(body?.rev, 14, 1, 120), vend_min: num(body?.vend_min, 5, 0, 100000),
    }
    const c = obtener(body?.forzar === true)
    if (c.prom && !c.datos) {
      await Promise.race([c.prom, new Promise((ok) => setTimeout(ok, ESPERA_MS))])
    }
    if (!cache.datos) return cache.error ? { estado: 'error', error: cache.error } : { estado: 'calculando' }
    return calcular(cache.datos, p, !!cache.prom)
  }

  async function calcular(datos, p, actualizando) {
    const filas = []
    for (const a of datos.arts.values()) {
      const locs = [...a.locs.values()].filter((l) => l.dias > 0)
      if (!locs.length) continue
      const primer = locs.map((l) => dia(l.primer)).sort()[0]
      const edad = diasEntre(primer, datos.hoy)
      if (edad > p.ventana) continue
      const inf = await deps.articulo(a.art)
      if (/BOLSA/i.test(inf.nombre)) continue
      const aceptado = locs.reduce((t, l) => t + l.aceptado, 0)
      const vendido = locs.reduce((t, l) => t + l.vendido, 0)
      const stock = locs.reduce((t, l) => t + l.hoy, 0)
      const vel = locs.reduce((t, l) => t + (l.conStock ? l.vendido / l.conStock : 0), 0)
      const vel7 = locs.reduce((t, l) => t + (l.con7 ? l.v7 / l.con7 : 0), 0)
      const v14 = locs.reduce((t, l) => t + l.v14, 0) // también va a la base de su línea
      const con14 = locs.reduce((t, l) => t + l.con14, 0)
      // talles y serie de la cadena
      const talles = new Map()
      for (const l of locs) {
        for (const [t, n] of l.ing) { const x = talles.get(t) ?? { tal: t, ing: 0, vend: 0, stock: 0 }; x.ing += n; talles.set(t, x) }
        for (const [t, n] of l.ventaTal) { const x = talles.get(t) ?? { tal: t, ing: 0, vend: 0, stock: 0 }; x.vend += n; talles.set(t, x) }
        for (const [t, n] of l.stockTal) { const x = talles.get(t); if (x) x.stock += n }
      }
      const porDia = new Map()
      for (const l of locs) for (const [d, st, v] of l.serie) { const x = porDia.get(d) ?? [0, 0]; x[0] += v; x[1] += Math.max(0, st); porDia.set(d, x) }
      filas.push({
        art: a.art, nombre: inf.nombre, prov: inf.prov, linea: inf.linea, grupo: inf.grupo, costo: inf.costo,
        primer, edad, aceptado, vendido, stock,
        pct: aceptado ? vendido / aceptado : 0,
        pct14: aceptado ? locs.reduce((t, l) => t + l.v14, 0) / aceptado : 0,
        vel, vel7, vpl14: con14 ? v14 / con14 : 0, v14, con14,
        dias_sin_stock: locs.reduce((t, l) => t + (l.dias - l.conStock), 0),
        locales: locs.map((l) => ({ loc: l.loc, aceptado_el: l.primer, edad: diasEntre(dia(l.primer), datos.hoy), aceptado: l.aceptado, vendido: l.vendido, stock: l.hoy, dias_con_stock: l.conStock, dias: l.dias }))
          .sort((x, y) => y.vendido - x.vendido),
        talles: [...talles.values()].sort((x, y) => ordenTalle(x.tal, y.tal)),
        serie: [...porDia.entries()].sort((x, y) => x[0].localeCompare(y[0])).map(([d, [v, st]]) => ({ dia: d, venta: v, stock: st })),
      })
    }
    // base de comparación: venta por local-día con stock en los primeros 14 días de todos los ingresos de la línea juntos
    const porLinea = new Map()
    const todas = { v: 0, d: 0, n: 0 }
    for (const f of filas) {
      if (f.edad < 14 || f.aceptado < p.min) continue
      const l = porLinea.get(f.linea) ?? { v: 0, d: 0, n: 0 }
      l.v += f.v14; l.d += f.con14; l.n++; porLinea.set(f.linea, l)
      todas.v += f.v14; todas.d += f.con14; todas.n++
    }
    for (const f of filas) {
      const l = porLinea.get(f.linea)
      const usa = l && l.n >= 3 ? l : todas
      const base = usa.d ? usa.v / usa.d : null
      f.base_linea = usa === todas ? 'todas' : 'línea'
      f.base_vpl = base == null ? null : Math.round(base * 100) / 100
      f.x_linea = base ? f.vpl14 / base : null
      f.agota = f.stock <= 0 ? 0 : f.vel7 > 0 ? f.stock / f.vel7 : null
      const motivos = []
      const p14 = f.edad <= 14 ? f.pct : f.pct14
      if (p14 >= p.pct14) motivos.push(`${Math.round(p14 * 100)} % vendido en ${Math.min(f.edad, 14)} días`)
      const porVenta = f.pct >= p.pct14 // se vació vendiendo, no por transferencias
      if (f.stock <= 0) { if (porVenta) motivos.push('Ya está agotado') }
      else if (f.agota != null && f.agota < p.lt) motivos.push(`Se agota en ${Math.round(f.agota)} días y la recompra tarda ${p.lt} (supuesto)`)
      f.aviso = f.stock <= 0 && !porVenta ? `Sin stock pero vendió solo ${f.vendido} de ${f.aceptado}: el resto salió por transferencia o ajuste` : null
      if (f.x_linea != null && f.x_linea >= p.mult && f.pct >= p.pct14 / 2) motivos.push(`Vende ${r1(f.x_linea)}× su ${f.base_linea === 'línea' ? 'línea' : 'promedio'}`)
      f.motivos = motivos
      let q = Math.max(0, Math.ceil(f.vel7 * (p.lt + p.rev) - Math.max(0, f.stock)))
      f.recompra = q
      f.inversion = f.costo ? Math.round(q * f.costo) : null
      if (f.vendido < p.vend_min) motivos.length = 0
      f.estado = f.aceptado < p.min ? (motivos.length ? 'muestra' : 'normal')
        : !motivos.length ? 'normal'
        : (f.stock <= 0 && motivos.includes('Ya está agotado')) || (f.stock > 0 && f.agota != null && f.agota < p.lt / 2) ? 'urgente' : 'vuela'
      f.vel = r1(f.vel); f.vel7 = r1(f.vel7); f.vpl14 = Math.round(f.vpl14 * 100) / 100
      f.x_linea = f.x_linea == null ? null : r1(f.x_linea); f.agota = f.agota == null ? null : Math.round(f.agota)
      delete f.v14; delete f.con14
      f.pct = Math.round(f.pct * 1000) / 10; f.pct14 = Math.round(f.pct14 * 1000) / 10
    }
    const alertas = filas.filter((f) => f.estado === 'urgente' || f.estado === 'vuela')
      .sort((a, b) => (a.agota ?? 1e9) - (b.agota ?? 1e9) || b.pct - a.pct)
    const observacion = filas.filter((f) => !alertas.includes(f)).sort((a, b) => b.vendido - a.vendido).slice(0, 60)
    for (const f of observacion) { delete f.serie }
    return {
      estado: 'listo', actualizando, en: new Date(datos.en).toISOString(), hoy: datos.hoy, venta_hasta: datos.ayer, parametros: { ...p, pct14: p.pct14 * 100 },
      resumen: {
        ingresos: filas.length, aceptado: filas.reduce((t, f) => t + f.aceptado, 0), vuelan: alertas.length,
        urgentes: alertas.filter((f) => f.estado === 'urgente').length, agotados: alertas.filter((f) => f.stock <= 0).length,
        recompra_u: alertas.reduce((t, f) => t + f.recompra, 0), recompra_inv: alertas.reduce((t, f) => t + (f.inversion ?? 0), 0),
        sin_costo: alertas.filter((f) => f.inversion == null).length,
      },
      alertas, observacion,
      bases: datos.bases, faltan_dias: datos.faltan,
      supuestos: [
        `Lead time ${p.lt} días para todos (no está cargado en Dragon) y ciclo de revisión ${p.rev} días.`,
        'La recompra usa la venta de los últimos 7 días con stock y supone que se sostiene.',
        'Venta hasta ayer (días cerrados de Análisis ventas); stock y aceptaciones, de hoy.',
        'Promociones: no hay dato; un pico por promo se ve como si volara.',
      ],
    }
  }

  return { accion }
}

module.exports = { crear }
