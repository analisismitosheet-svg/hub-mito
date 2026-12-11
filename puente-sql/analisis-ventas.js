/**
 * ANÁLISIS VENTAS (hub: Compras > Análisis ventas, solo admin). SOLO LECTURA.
 *
 *   accion 'analisis_ventas' body: {
 *     desde, hasta ('YYYY-MM-DD'; hasta como mucho ayer), comparar: 'anio' | 'anterior' | 'nada',
 *     gran: 'dia' | 'sem' | 'mes' | 'anio', dim: 'prov' | 'linea' | ... | 'local' | 'art',
 *     camino: [{ dim, cod }] (apertura: fila tocada en la tabla), corte: 'dia' | 'anio' (cuadro por año),
 *     filtros: { prov[], mat[], temp[], anio[], linea[], flia[], gen[], grupo[], locales[], excluir[] (locales que no entran),
 *                origen: ''|'MITO'|'MARCAS', art: 'A|B' },
 *     opciones: true (también manda las opciones de los filtros),
 *     arts: { orden: 'unid'|'monto', top, buscar } (cuadro «Artículos vendidos», por color y talle) }
 *   -> { estado: 'listo', kpis, serie, dow, tabla, anio, marcas, faltan, carga, articulos, ... }
 *
 *   accion 'analisis_stock' body: { fecha, dim: 'local'|'prov'|'linea'|'grupo'|'art'|'sku', filtros, camino, buscar, top }
 *   -> { estado: 'listo', fecha, kpis, filas, ... } | { estado: 'calculando' } (la pantalla vuelve a preguntar)
 *   Stock al cierre de «fecha» = stock de hoy (COMB) − los movimientos anotados después (ADT_COMB,
 *   la auditoría de stock de cada base Dragon). Ver sql/stock-fecha.sql.
 *
 *   accion 'analisis_cierres' body: { anio, gran: 'mes'|'sem', filtros, camino }
 *   -> stock al cierre de cada mes/semana del año y la venta en unidades (cuadro «Stock a fecha vs venta»), con el
 *   año anterior. Lee de una vez los movimientos desde PUENTE_ANALISIS_DESDE por artículo y tramo (sql/stock-cierres.sql).
 *   La respuesta de 'analisis_ventas' trae además «anios» (venta por año, mes y semana ISO: «Evolución año contra año»).
 *
 * De dónde sale: sql/analisis-ventas.sql lee COMPROBANTEV/DET de cada base Dragon (las mismas que
 * vw_FACT_VENTAS_STOCK y que la venta del Chat IA) agrupado por comprobante, artículo, color y talle.
 * Cada día cerrado queda guardado en D:\memoria ia\analisis\AAAA-MM-DD.json y no se vuelve a pedir al SQL.
 * Por detrás se completa el historial desde PUENTE_ANALISIS_DESDE (2024-01-01) de a 14 días.
 * Los días guardados antes del 30/11/2026 no traen color ni talle (formato 1): se usan igual y se
 * vuelven a leer solos por detrás (los del período pedido primero) hasta que todos son formato 2.
 *
 * Criterios (los de la vista del DWH):
 *   monto    = MNTPTOT * SIGNOMOV (con IVA, devoluciones restan)
 *   unidades = FCANT * SIGNOMOV (0 si el SKU no existe en la COMB de la base)
 *   ticket   = comprobante de venta distinto (TFC/FEN/FCV); una devolución no suma ticket.
 *              Al abrir por proveedor/línea/etc. un ticket cuenta en cada valor que tenga.
 *   MITO (Zimith / Captain Fin) = proveedores que empiezan con MO; Marcas = el resto.
 */
const fs = require('fs')
const path = require('path')
const memoria = require('./memoria-ia')

const SQL_VENTAS = path.join(__dirname, 'sql', 'analisis-ventas.sql')
const SQL_ARTS = path.join(__dirname, 'sql', 'analisis-articulos.sql')
const SQL_STOCK = path.join(__dirname, 'sql', 'stock-fecha.sql')
const FORMATO = 2 // 2 = renglones con color y talle
const STOCK_MS = 30 * 60_000 // una foto de stock a una fecha se reusa media hora
// si alguna base no se pudo leer (p. ej. estaba un momento fuera de línea), se reintenta a los 3 minutos
// en vez de mostrar el faltante media hora; mientras tanto se sigue mostrando lo que ya se leyó
const STOCK_FALLA_MS = 3 * 60_000
const vigente = (d, vida) => Date.now() - d.en < (d.bases?.some((b) => !b.ok) ? Math.min(vida, STOCK_FALLA_MS) : vida)
const STOCK_ESPERA_MS = 22_000 // lo que espera el pedido antes de contestar «calculando»
const STOCK_PARALELO = 4 // bases leídas a la vez por servidor
const STOCK_FECHA_MIN = '2020-01-01'
// Bases viejas reemplazadas por otra del mismo local (su stock quedó congelado): no suman stock.
// Son las mismas que saca el Stock valorizado.
const STOCK_FUERA = new Set((process.env.PUENTE_STOCK_FUERA ?? 'DRAGONFISH_NVOCED,DRAGONFISH_9DEJULIO').split(',').map((b) => b.trim().toUpperCase()).filter(Boolean))
const MAX_ARTS = 500
const DESDE_MIN = /^\d{4}-\d{2}-\d{2}$/.test(process.env.PUENTE_ANALISIS_DESDE ?? '') ? process.env.PUENTE_ANALISIS_DESDE : '2024-01-01'
const TRAMO_DIAS = 14 // si un tramo pasa el tiempo del SQL (15 s), se reintenta con la mitad de días
const MAESTRO_MS = 6 * 3_600_000
const ABIERTO_MS = 10 * 60_000 // un día todavía no cerrado se relee después de 10 minutos
const ERROR_MS = 30 * 60_000 // un día leído con bases en error se reintenta a la media hora
const DIMS = ['prov', 'mat', 'temp', 'anio', 'linea', 'flia', 'gen', 'grupo']
const DIMS_TABLA = [...DIMS, 'local', 'art']
const MAX_FILAS_TABLA = 2000
const LOCAL_ALIAS = { NVOCED2: 'NVOCED', '9DEJUL2': '9DEJULIO', RUTA9D2: 'RUTA9D' }
const NOMBRE_LOCAL = { MITO: 'MITO (mayorista)', INDOD: 'INDOD (Indo)', INDO: 'INDO', POLO52: 'POLO 52' }

const txt = (v) => (v == null ? '' : String(v).trim())
const esDia = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s ?? ''))
const localDe = (tienda) => {
  const b = txt(tienda).toUpperCase().replace(/^DRAGONFISH_/, '')
  return LOCAL_ALIAS[b] ?? b
}
const esMito = (prov) => txt(prov).toUpperCase().startsWith('MO')

function fecha(dia) {
  return new Date(`${dia}T12:00:00`)
}
function iso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function sumarDia(dia, n) {
  const d = fecha(dia)
  d.setDate(d.getDate() + n)
  return iso(d)
}
function sumarAnios(dia, n) {
  const [y, m, d] = dia.split('-').map(Number)
  const ult = new Date(y + n, m, 0).getDate() // 29/02 -> 28/02
  return `${y + n}-${String(m).padStart(2, '0')}-${String(Math.min(d, ult)).padStart(2, '0')}`
}
function sumarMeses(dia, n) {
  const [y, m, d] = dia.split('-').map(Number)
  const t = new Date(y, m - 1 + n, 1)
  const ult = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate()
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(Math.min(d, ult)).padStart(2, '0')}`
}
const diasEntre = (a, b) => Math.round((fecha(b) - fecha(a)) / 86_400_000)
const mesesEntre = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7))
function* rango(desde, hasta) {
  for (let d = desde; d <= hasta; d = sumarDia(d, 1)) yield d
}
/** Orden de talles: letras de chico a grande, después números, después el resto. */
const TALLES_LETRA = ['XXXS', 'XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', 'XXXXL', '4XL', '5XL']
function ordenTalle(a, b) {
  const ia = TALLES_LETRA.indexOf(a), ib = TALLES_LETRA.indexOf(b)
  if (ia >= 0 || ib >= 0) return ia < 0 ? 1 : ib < 0 ? -1 : ia - ib
  const na = Number(a.replace(',', '.')), nb = Number(b.replace(',', '.'))
  const ea = a !== '' && isFinite(na), eb = b !== '' && isFinite(nb)
  if (ea && eb) return na - nb
  if (ea !== eb) return ea ? -1 : 1
  return a.localeCompare(b)
}
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

/** Lunes de la semana ISO 1 de un año (la semana que tiene el 4 de enero). */
function lunesSem1(y) {
  const d = `${y}-01-04`
  return sumarDia(d, -((fecha(d).getDay() + 6) % 7))
}
/** Semanas ISO de un año: [[lunes, domingo], ...] (52 o 53). */
function semanasISO(y) {
  const out = []
  const fin = lunesSem1(y + 1)
  for (let d = lunesSem1(y); d < fin; d = sumarDia(d, 7)) out.push([d, sumarDia(d, 6)])
  return out
}
/** Meses de un año: [[1°, último día], ...]. */
function mesesDe(y) {
  return Array.from({ length: 12 }, (_, i) => {
    const ini = `${y}-${String(i + 1).padStart(2, '0')}-01`
    return [ini, sumarDia(sumarMeses(ini, 1), -1)]
  })
}

function crear(deps) {
  /* ------------------------------ diccionarios ------------------------------ */
  const locales = [] // idx -> código de local
  const localIdx = new Map()
  const arts = [] // idx -> código de artículo
  const artIdx = new Map()
  const idxLocal = (l) => {
    let i = localIdx.get(l)
    if (i == null) { i = locales.length; locales.push(l); localIdx.set(l, i) }
    return i
  }
  const idxArt = (a) => {
    let i = artIdx.get(a)
    if (i == null) { i = arts.length; arts.push(a); artIdx.set(a, i) }
    return i
  }
  const cols = [] // idx -> código de color
  const colIdx = new Map()
  const tals = [] // idx -> talle
  const talIdx = new Map()
  const idxCol = (c) => {
    let i = colIdx.get(c)
    if (i == null) { i = cols.length; cols.push(c); colIdx.set(c, i) }
    return i
  }
  const idxTal = (t) => {
    let i = talIdx.get(t)
    if (i == null) { i = tals.length; tals.push(t); talIdx.set(t, i) }
    return i
  }

  /**
   * dia -> { fijo, viejo, en, error?, n, l: Int16Array, k: Int32Array (ticket del día), v: Uint8Array, a: Int32Array,
   *          o: Int32Array (color), t: Int32Array (talle), c: Int32Array, m: Float64Array }
   * viejo = guardado sin color ni talle (formato 1): vale para todo lo demás y se relee por detrás.
   */
  const dias = new Map()

  /** filas: [local, tk, v, art, cant, monto, color, talle] */
  function armarDia(dia, filas, fijo, error, viejo = false) {
    const n = filas.length
    const r = { dia, fijo, viejo, en: Date.now(), error: error || null, n,
      l: new Int16Array(n), k: new Int32Array(n), v: new Uint8Array(n), a: new Int32Array(n), o: new Int32Array(n), t: new Int32Array(n),
      c: new Int32Array(n), m: new Float64Array(n) }
    filas.forEach((f, i) => {
      r.l[i] = idxLocal(f[0]); r.k[i] = f[1]; r.v[i] = f[2]; r.a[i] = idxArt(f[3]); r.c[i] = f[4]; r.m[i] = f[5]
      r.o[i] = idxCol(f[6] ?? ''); r.t[i] = idxTal(f[7] ?? '')
    })
    return r
  }

  /** Disco (formato 2): { dia, f: 2, locales, arts, cols, tals, r:[[li, tk, v, ai, cant, monto, oi, ti], ...] } con diccionarios del día. */
  function guardarDia(dia, filas) {
    const ls = [], li = new Map(), as = [], ai = new Map(), os = [], oi = new Map(), ts = [], ti = new Map()
    const ix = (lista, mapa, x) => { let i = mapa.get(x); if (i == null) { i = lista.length; lista.push(x); mapa.set(x, i) } return i }
    const r = filas.map((f) => [ix(ls, li, f[0]), f[1], f[2], ix(as, ai, f[3]), f[4], Math.round(f[5] * 100) / 100, ix(os, oi, f[6]), ix(ts, ti, f[7])])
    return memoria.guardar(`analisis/${dia}`, { dia, f: FORMATO, locales: ls, arts: as, cols: os, tals: ts, r, guardado: new Date().toISOString() })
  }

  function leerDiaDisco(dia) {
    const d = memoria.leer(`analisis/${dia}`)
    if (d?.dia !== dia || !Array.isArray(d.r)) return null
    if (d.f === FORMATO) {
      return armarDia(dia, d.r.map((x) => [d.locales[x[0]], x[1], x[2], d.arts[x[3]], x[4], x[5], d.cols[x[6]], d.tals[x[7]]]), true)
    }
    // formato 1 (sin color ni talle): sirve para todo lo demás hasta que se relea
    return armarDia(dia, d.r.map((x) => [d.locales[x[0]], x[1], x[2], d.arts[x[3]], x[4], x[5], '', '']), false, null, true)
  }

  // Al arrancar se cargan del disco los días ya guardados (por detrás, para no frenar el puente)
  let cargadoDisco = false
  let cargandoDisco = null
  function cargarDisco() {
    if (cargadoDisco) return Promise.resolve()
    if (!cargandoDisco) {
      cargandoDisco = (async () => {
        let nombres = []
        try { nombres = fs.readdirSync(path.join(memoria.DIR, 'analisis')).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)) } catch { /* todavía no hay nada */ }
        let i = 0
        for (const f of nombres) {
          const dia = f.slice(0, 10)
          const ya = dias.get(dia)
          if (!ya || (!ya.fijo && ya.viejo)) {
            const r = leerDiaDisco(dia)
            if (r) dias.set(dia, r)
          }
          if (++i % 40 === 0) await new Promise((ok) => setImmediate(ok))
        }
        cargadoDisco = true
      })().finally(() => { cargandoDisco = null })
    }
    return cargandoDisco
  }

  /* ------------------------------ lectura del SQL ------------------------------ */

  const ayer = () => deps.diaLocal(1)
  /** ¿Hay que (re)leer ese día? */
  function falta(dia) {
    const r = dias.get(dia)
    if (!r) return true
    if (r.viejo) return !r.reintento || Date.now() - r.reintento > ERROR_MS
    if (r.fijo) return false
    if (r.error) return Date.now() - r.en > ERROR_MS
    return Date.now() - r.en > ABIERTO_MS
  }

  async function leerTramo(desde, hasta) {
    const partes = await Promise.all(deps.servidores().map(async ({ srv, bases }) => {
      if (!bases.length) return { filas: [], estado: [] }
      await deps.asegurarConexion(srv)
      const r = await srv.pool
        .request()
        .input('desde', srv.sql.VarChar(10), desde)
        .input('hasta', srv.sql.VarChar(10), hasta)
        .input('bases', srv.sql.NVarChar(4000), bases.join(','))
        .query(fs.readFileSync(SQL_VENTAS, 'utf8'))
      const [filas = [], estado = []] = r.recordsets ?? []
      return { filas, estado }
    }))
    const fallidas = partes.flatMap((p) => p.estado.filter((e) => !e.ok).map((e) => `${txt(e.base)}: ${txt(e.error)}`))
    if (partes.every((p) => !p.estado.some((e) => e.ok))) throw new Error(`no se leyó ninguna base: ${fallidas.slice(0, 3).join('; ')}`)
    // por día: tickets numerados dentro del día
    const porDia = new Map()
    for (const d of rango(desde, hasta)) porDia.set(d, { filas: [], tks: new Map() })
    for (const p of partes) {
      for (const f of p.filas) {
        const x = porDia.get(txt(f.dia))
        if (!x) continue
        const loc = localDe(f.Tienda)
        const clave = `${loc}|${txt(f.tk)}`
        let tk = x.tks.get(clave)
        if (tk == null) { tk = x.tks.size; x.tks.set(clave, tk) }
        x.filas.push([loc, tk, f.v ? 1 : 0, txt(f.art), Number(f.cant) || 0, Number(f.monto) || 0, txt(f.col), txt(f.tal)])
      }
    }
    for (const [dia, x] of porDia) {
      // un día viejo (completo, sin color ni talle) no se pisa con una lectura a la que le faltaron bases
      const ya = dias.get(dia)
      if (ya?.viejo && fallidas.length) { ya.reintento = Date.now(); continue }
      const cerrado = deps.diaCerrado(dia)
      const fijo = cerrado && !fallidas.length && guardarDia(dia, x.filas)
      dias.set(dia, armarDia(dia, x.filas, !!fijo, fallidas.length ? fallidas.join('; ') : null))
    }
  }

  /* Cola de lectura: primero lo que pidió la pantalla, después el historial (del más nuevo al más viejo) */
  const prioridad = new Set()
  const carga = { leyendo: false, desde: null, hasta: null, error: null, ultimo: null }
  let corriendo = null

  function pendientes() {
    const out = []
    for (let d = ayer(); d >= DESDE_MIN; d = sumarDia(d, -1)) if (falta(d)) out.push(d)
    return out
  }

  /** El próximo tramo a leer: días consecutivos que faltan (hasta TRAMO_DIAS). */
  let tramoDias = TRAMO_DIAS
  function proximoTramo() {
    const lista = [...prioridad].filter(falta).sort()
    const base = lista.length ? lista : pendientes().reverse()
    if (!base.length) return null
    // del pedido, el tramo empieza en el primero que falta; del historial, en el más nuevo hacia atrás
    if (lista.length) {
      const desde = lista[0]
      let hasta = desde
      while (hasta < ayer() && diasEntre(desde, sumarDia(hasta, 1)) < tramoDias && falta(sumarDia(hasta, 1))) hasta = sumarDia(hasta, 1)
      return [desde, hasta]
    }
    const hasta = base[base.length - 1]
    let desde = hasta
    while (desde > DESDE_MIN && diasEntre(sumarDia(desde, -1), hasta) < tramoDias && falta(sumarDia(desde, -1))) desde = sumarDia(desde, -1)
    return [desde, hasta]
  }

  function completar() {
    if (corriendo) return corriendo
    corriendo = (async () => {
      await cargarDisco()
      let errores = 0
      for (;;) {
        const t = proximoTramo()
        if (!t) break
        carga.leyendo = true; carga.desde = t[0]; carga.hasta = t[1]
        try {
          await leerTramo(t[0], t[1])
          for (const d of rango(t[0], t[1])) prioridad.delete(d)
          carga.error = null
          errores = 0
          tramoDias = TRAMO_DIAS
        } catch (e) {
          carga.error = e.message
          console.error('[puente] análisis ventas:', e.message)
          tramoDias = Math.max(1, Math.floor(tramoDias / 2))
          if (++errores >= 5) break
          await new Promise((ok) => setTimeout(ok, 10_000))
        }
        await new Promise((ok) => setTimeout(ok, 800))
      }
      carga.leyendo = false; carga.ultimo = new Date().toISOString()
    })().finally(() => { corriendo = null })
    return corriendo
  }

  function iniciar() {
    setTimeout(() => completar().catch(() => {}), 90_000).unref?.()
    setInterval(() => completar().catch(() => {}), 3 * 3_600_000).unref?.()
  }

  /* ------------------------------ maestro de artículos ------------------------------ */

  // colores: código -> nombre · costos: artículo -> costo (lista Compra de INDOD). Vacíos en un maestro guardado antes del 30/11.
  let maestro = { en: 0, mapa: null, colores: new Map(), costos: new Map(), enCurso: null }
  try {
    const g = memoria.leer('analisis-articulos')
    if (g?.arts) {
      // guardado antes del 30/11 con el género viejo (categoría de Dragon): sirve, pero se renueva ya
      maestro = { en: g.genero === 'grupo' ? Number(g.en) || 0 : 0, mapa: new Map(Object.entries(g.arts)), colores: new Map(Object.entries(g.colores ?? {})),
        costos: new Map(Object.entries(g.costos ?? {})), enCurso: null }
    }
  } catch { /* se lee del SQL */ }

  async function leerMaestro() {
    const pool = await deps.conexionLarga()
    try {
      const r = await pool.request().query(fs.readFileSync(SQL_ARTS, 'utf8'))
      const [artsR = [], colR = [], costoR = []] = r.recordsets ?? []
      const mapa = new Map()
      for (const f of artsR) {
        // [nombre, prov, mat, temp, anio, linea, flia, gen, grupo]
        mapa.set(txt(f.ID_ART), [txt(f.ARTICULO), txt(f.ID_PROV), txt(f.ID_MATERIAL), txt(f.ID_TEMPORADA), txt(f.ANIO) === '0' ? '' : txt(f.ANIO),
          txt(f.ID_LINEA), txt(f.ID_FLIA), txt(f.GEN), txt(f.ID_GRUPO)])
      }
      const colores = new Map(colR.map((f) => [txt(f.col), txt(f.nom)]))
      const costos = new Map(costoR.map((f) => [txt(f.art), Math.round((Number(f.costo) || 0) * 100) / 100]))
      return { mapa, colores, costos }
    } finally {
      await pool.close().catch(() => {})
    }
  }
  function refrescarMaestro() {
    if (!maestro.enCurso) {
      maestro.enCurso = leerMaestro()
        .then(({ mapa, colores, costos }) => {
          maestro = { en: Date.now(), mapa, colores, costos, enCurso: null }
          infoArt.length = 0
          memoria.guardar('analisis-articulos', { en: maestro.en, genero: 'grupo', arts: Object.fromEntries(mapa), colores: Object.fromEntries(colores), costos: Object.fromEntries(costos) })
        })
        .catch((e) => { maestro.enCurso = null; throw e })
    }
    return maestro.enCurso
  }
  async function asegurarMaestro() {
    if (!maestro.mapa) await refrescarMaestro()
    else if (Date.now() - maestro.en > MAESTRO_MS || !maestro.colores.size) {
      refrescarMaestro().catch((e) => console.error('[puente] análisis ventas maestro:', e.message))
    }
  }
  const nombreColor = (c) => maestro.colores.get(c) ?? ''
  const POS = { nombre: 0, prov: 1, mat: 2, temp: 3, anio: 4, linea: 5, flia: 6, gen: 7, grupo: 8 }
  const infoArt = [] // idx de artículo -> fila del maestro (o vacía)
  const VACIO = ['', '', '', '', '', '', '', '', '']
  const info = (ai) => infoArt[ai] ?? (infoArt[ai] = maestro.mapa?.get(arts[ai]) ?? VACIO)

  /* ------------------------------ cálculo ------------------------------ */

  function normalizar(body) {
    const hoyMenos1 = ayer()
    let hasta = esDia(body?.hasta) ? body.hasta : hoyMenos1
    if (hasta > hoyMenos1) hasta = hoyMenos1
    let desde = esDia(body?.desde) ? body.desde : `${hasta.slice(0, 8)}01`
    if (desde > hasta) desde = hasta
    if (desde < DESDE_MIN) desde = DESDE_MIN
    const f = body?.filtros ?? {}
    const lista = (x) => (Array.isArray(x) ? x.map((v) => txt(v).toUpperCase()).filter((v) => /^[A-Z0-9Ñ ._/-]{1,40}$/.test(v)) : [])
    const filtros = {}
    for (const k of DIMS) { const l = lista(f[k]); if (l.length) filtros[k] = new Set(l) }
    const loc = lista(f.locales)
    const excluir = lista(f.excluir)
    const camino = (Array.isArray(body?.camino) ? body.camino : [])
      .filter((c) => DIMS_TABLA.includes(c?.dim) && txt(c?.cod).length <= 60)
      .slice(0, 6)
      .map((c) => ({ dim: c.dim, cod: txt(c.cod).toUpperCase() }))
    return {
      desde, hasta,
      comparar: ['anio', 'anterior', 'nada'].includes(body?.comparar) ? body.comparar : 'anio',
      gran: ['dia', 'sem', 'mes', 'anio'].includes(body?.gran) ? body.gran : 'dia',
      dim: DIMS_TABLA.includes(body?.dim) ? body.dim : 'prov',
      corte: body?.corte === 'anio' ? 'anio' : 'dia',
      filtros,
      locales: loc.length ? new Set(loc) : null,
      excluir: new Set(excluir),
      origen: ['MITO', 'MARCAS'].includes(f.origen) ? f.origen : '',
      art: txt(f.art).toUpperCase().split('|').map((s) => s.trim()).filter((s) => /^[A-Z0-9._/-]{1,40}$/.test(s)).slice(0, 50),
      camino,
    }
  }

  /** Prueba de artículo (filtros de tipificación, origen, artículo y apertura); cache por idx. */
  function pruebaArt(q, { conOrigen = true, conCamino = true } = {}) {
    const cache = new Int8Array(arts.length + 1024) // 0 = sin ver, 1 = pasa, -1 = no
    return (ai) => {
      if (ai < cache.length && cache[ai]) return cache[ai] > 0
      const x = info(ai)
      let ok = true
      for (const k in q.filtros) if (!q.filtros[k].has(x[POS[k]])) { ok = false; break }
      if (ok && conOrigen && q.origen) ok = (q.origen === 'MITO') === esMito(x[POS.prov])
      if (ok && q.art.length) ok = q.art.some((p) => arts[ai].toUpperCase().startsWith(p))
      if (ok && conCamino) {
        for (const c of q.camino) {
          if (c.dim === 'local') continue
          const v = c.dim === 'art' ? arts[ai].toUpperCase() : x[POS[c.dim]]
          if (v !== c.cod) { ok = false; break }
        }
      }
      if (ai < cache.length) cache[ai] = ok ? 1 : -1
      return ok
    }
  }
  function pruebaLocal(q, { conCamino = true } = {}) {
    const caminoLocal = conCamino ? q.camino.find((c) => c.dim === 'local')?.cod : null
    return locales.map((l) => (!q.locales || q.locales.has(l)) && !q.excluir.has(l) && (!caminoLocal || caminoLocal === l))
  }

  /** Recorre los renglones de los días [desde..hasta] que pasan los filtros. cb(r, i, dia, ordinal) */
  function recorrer(desde, hasta, artOk, locOk, cb) {
    let faltan = 0
    for (const d of rango(desde, hasta)) {
      const r = dias.get(d)
      if (!r) { faltan++; continue }
      for (let i = 0; i < r.n; i++) if (locOk[r.l[i]] && artOk(r.a[i])) cb(r, i, d)
    }
    return faltan
  }

  /** Totales de un rango: monto, unidades, tickets (distintos). */
  function totales(desde, hasta, artOk, locOk) {
    const t = { monto: 0, unid: 0, tickets: 0 }
    let actual = null, vistos = null
    const faltan = recorrer(desde, hasta, artOk, locOk, (r, i) => {
      if (r !== actual) { actual = r; vistos = new Set() }
      t.monto += r.m[i]; t.unid += r.c[i]
      if (r.v[i] && !vistos.has(r.k[i])) { vistos.add(r.k[i]); t.tickets++ }
    })
    return { ...t, faltan }
  }

  /** Períodos de la serie: [{desde, hasta, lab}] según la granularidad. */
  function cubetas(q) {
    const out = []
    if (q.gran === 'anio') {
      for (let y = Number(DESDE_MIN.slice(0, 4)); y <= Number(q.hasta.slice(0, 4)); y++) {
        const h = `${y}-12-31` < q.hasta ? `${y}-12-31` : q.hasta
        out.push({ desde: `${y}-01-01` < DESDE_MIN ? DESDE_MIN : `${y}-01-01`, hasta: h, lab: h === q.hasta && h.slice(5) !== '12-31' ? `${y} (al ${h.slice(8)}/${h.slice(5, 7)})` : String(y) })
      }
      return out
    }
    if (q.gran === 'mes') {
      // período corto: se muestran los últimos 12 meses hasta el mes de «hasta»
      let ini = q.desde
      if (mesesEntre(q.desde, q.hasta) < 2) ini = sumarMeses(`${q.hasta.slice(0, 8)}01`, -11)
      if (ini < DESDE_MIN) ini = DESDE_MIN
      for (let m = `${ini.slice(0, 8)}01`; m <= q.hasta; m = sumarMeses(m, 1)) {
        const fin = sumarDia(sumarMeses(m, 1), -1)
        out.push({ desde: m < ini ? ini : m, hasta: fin > q.hasta ? q.hasta : fin, lab: `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}` })
      }
      return out
    }
    const paso = q.gran === 'sem' ? 7 : 1
    for (let d = q.desde; d <= q.hasta; d = sumarDia(d, paso)) {
      const fin = sumarDia(d, paso - 1)
      out.push({ desde: d, hasta: fin > q.hasta ? q.hasta : fin, lab: `${d.slice(8)}/${d.slice(5, 7)}`, dow: fecha(d).getDay() })
    }
    return out
  }

  /** Rango comparado de un rango. */
  function comparado(q, desde, hasta) {
    if (q.comparar === 'anio') return [sumarAnios(desde, -1), sumarAnios(hasta, -1)]
    if (q.comparar === 'anterior') {
      const n = diasEntre(desde, hasta) + 1
      return [sumarDia(desde, -n), sumarDia(desde, -1)]
    }
    return null
  }

  /**
   * Cuadro «Evolución año contra año»: venta de cada año (desde DESDE_MIN hasta ayer) por mes y por semana ISO,
   * con los filtros y la apertura de la pantalla pero sin importar el período. Cada valor: [monto, unid, tickets] o null
   * (todavía no llegó). El último mes/semana del año actual es parcial: «ant» trae el mismo corte del año anterior.
   */
  function porAnio(artOk, locOk) {
    const hasta = ayer()
    // un recorrido por día: el resto se suma de acá
    const dia = new Map()
    for (const d of rango(DESDE_MIN, hasta)) {
      if (!dias.has(d)) continue
      dia.set(d, totales(d, d, artOk, locOk))
    }
    const suma = (a, b) => {
      if (a < DESDE_MIN) a = DESDE_MIN
      if (b > hasta) b = hasta
      if (a > b) return null
      const t = [0, 0, 0]
      let alguno = false
      for (const d of rango(a, b)) {
        const x = dia.get(d)
        if (!x) continue
        alguno = true
        t[0] += x.monto; t[1] += x.unid; t[2] += x.tickets
      }
      return alguno ? [Math.round(t[0]), t[1], t[2]] : null
    }
    const out = []
    const yFin = Number(hasta.slice(0, 4))
    for (let y = Number(DESDE_MIN.slice(0, 4)); y <= yFin; y++) {
      const meses = mesesDe(y)
      const sems = semanasISO(y)
      const x = { anio: y, hasta: y === yFin ? hasta : `${y}-12-31`, mes: meses.map(([a, b]) => suma(a, b)), sem: sems.map(([a, b]) => suma(a, b)), ant: null }
      if (y === yFin) {
        // corte parcial: el mes y la semana de ayer contra los mismos días del año anterior
        const im = Number(hasta.slice(5, 7)) - 1
        const is = sems.findIndex(([a, b]) => a <= hasta && hasta <= b)
        const mesParcial = hasta !== meses[im][1]
        const semParcial = is >= 0 && hasta !== sems[is][1]
        const semAnt = is >= 0 ? semanasISO(y - 1)[is] : null
        x.ant = {
          mes: mesParcial ? suma(sumarAnios(meses[im][0], -1), sumarAnios(hasta, -1)) : null,
          sem: semParcial && semAnt ? suma(semAnt[0], sumarDia(semAnt[0], diasEntre(sems[is][0], hasta))) : null,
        }
        x.mes_parcial = mesParcial ? im : null
        x.sem_parcial = semParcial ? is : null
      }
      out.push(x)
    }
    return out
  }

  function claveDim(dim, r, i) {
    if (dim === 'local') return locales[r.l[i]]
    if (dim === 'art') return arts[r.a[i]]
    return info(r.a[i])[POS[dim]]
  }

  /** Tabla «Abrir por»: una fila por valor de la tipificación. */
  function tabla(q, artOk, locOk, cmp) {
    const filas = new Map()
    const fila = (k) => {
      let f = filas.get(k)
      if (!f) { f = { cod: k, monto: 0, unid: 0, tickets: 0, comp: 0, compU: 0, dev: 0, artsSet: new Set() }; filas.set(k, f) }
      return f
    }
    let actual = null, vistos = null
    recorrer(q.desde, q.hasta, artOk, locOk, (r, i) => {
      if (r !== actual) { actual = r; vistos = new Set() }
      const k = claveDim(q.dim, r, i)
      const f = fila(k)
      f.monto += r.m[i]; f.unid += r.c[i]
      if (r.c[i] < 0) f.dev -= r.c[i]
      f.artsSet.add(r.a[i])
      const kt = `${k}|${r.k[i]}`
      if (r.v[i] && !vistos.has(kt)) { vistos.add(kt); f.tickets++ }
    })
    if (cmp) recorrer(cmp[0], cmp[1], artOk, locOk, (r, i) => {
      const f = filas.get(claveDim(q.dim, r, i))
      if (f) { f.comp += r.m[i]; f.compU += r.c[i] }
    })
    const stock = q.dim === 'local' ? null : deps.stock()
    const lista = [...filas.values()].sort((a, b) => b.monto - a.monto).slice(0, MAX_FILAS_TABLA)
    return lista.map((f) => {
      let st = null
      if (stock) { st = 0; for (const ai of f.artsSet) st += stock.get(arts[ai]) ?? 0 }
      const nom = q.dim === 'art' ? info(artIdx.get(f.cod) ?? -1)?.[0] ?? '' : q.dim === 'local' ? NOMBRE_LOCAL[f.cod] ?? '' : ''
      // comp_unid y dev: para Análisis unidades (unidades del comparado y devueltas, en positivo)
      return { cod: f.cod, nom, monto: Math.round(f.monto), unid: f.unid, tickets: f.tickets, comp: cmp ? Math.round(f.comp) : null, stock: st,
        comp_unid: cmp ? f.compU : null, dev: f.dev }
    })
  }

  /* ------------------------------ stock a una fecha ------------------------------ */

  /**
   * Foto de stock al cierre de una fecha, por base y SKU (sql/stock-fecha.sql), en memoria media hora:
   * { fecha, en, n, l, a, o, t: Int32Array/Int16Array, hoy, ent, sal, ven: Int32Array, bases: [{ base, ok, error, desde }] }
   * stock a la fecha = hoy − ent − sal − ven (los movimientos posteriores, con su signo).
   */
  const fotos = new Map() // fecha -> { en, prom, datos, error }

  async function leerFoto(fecha) {
    const sqlTxt = fs.readFileSync(SQL_STOCK, 'utf8')
    const filas = []
    const bases = []
    await Promise.all(deps.servidores().map(async ({ srv, bases: todas }) => {
      const cola = todas.filter((b) => !STOCK_FUERA.has(b.toUpperCase()))
      if (!cola.length) return
      await deps.asegurarConexion(srv)
      const trabajar = async () => {
        // conexión propia con tiempo largo (el pool de siempre corta a los 15 s y una base grande tarda más)
        const larga = await new srv.sql.ConnectionPool({ ...srv.pool.config, requestTimeout: 180_000, pool: { max: 1, min: 0, idleTimeoutMillis: 1000 } }).connect()
        try {
          for (let b = cola.shift(); b; b = cola.shift()) {
            try {
              const r = await larga.request()
                .input('fecha', srv.sql.VarChar(10), fecha)
                .input('bases', srv.sql.NVarChar(4000), b)
                .query(sqlTxt)
              const [rs = [], est = []] = r.recordsets ?? []
              for (const f of rs) filas.push(f)
              if (est.length) for (const e of est) bases.push({ base: txt(e.base), ok: !!e.ok, error: e.error ? txt(e.error) : null, desde: e.desde ? txt(e.desde) : null })
              else bases.push({ base: b, ok: false, error: 'No está en este servidor', desde: null })
            } catch (e) {
              bases.push({ base: b, ok: false, error: e.message, desde: null })
            }
          }
        } finally {
          await larga.close().catch(() => {})
        }
      }
      await Promise.all(Array.from({ length: Math.min(STOCK_PARALELO, cola.length) }, trabajar))
    }))
    if (!bases.some((b) => b.ok)) throw new Error(`no se leyó ninguna base: ${bases.slice(0, 3).map((b) => `${b.base}: ${b.error}`).join('; ')}`)
    const n = filas.length
    const d = { fecha, en: Date.now(), n, l: new Int16Array(n), a: new Int32Array(n), o: new Int32Array(n), t: new Int32Array(n),
      hoy: new Int32Array(n), ent: new Int32Array(n), sal: new Int32Array(n), ven: new Int32Array(n), tra: new Int32Array(n),
      bases: bases.sort((x, y) => x.base.localeCompare(y.base)) }
    filas.forEach((f, i) => {
      d.l[i] = idxLocal(localDe(f.Tienda)); d.a[i] = idxArt(txt(f.art)); d.o[i] = idxCol(txt(f.col)); d.t[i] = idxTal(txt(f.tal))
      d.hoy[i] = Number(f.hoy) || 0; d.ent[i] = Number(f.ent) || 0; d.sal[i] = Number(f.sal) || 0; d.ven[i] = Number(f.ven) || 0
      d.tra[i] = Number(f.tra) || 0 // tránsito de hoy hacia la base (0 si el .sql es anterior al 07/12/2026)
    })
    return d
  }

  /** La foto de esa fecha: la guardada si es reciente; si no, la pide (una sola vez aunque pregunten varios). */
  function foto(fecha) {
    let x = fotos.get(fecha)
    if (x?.datos && vigente(x.datos, STOCK_MS)) return x
    if (x?.prom) return x
    if (x?.error && Date.now() - x.en < 60_000) return x
    x = { en: Date.now(), prom: null, datos: x?.datos ?? null, error: null }
    x.prom = leerFoto(fecha)
      .then((d) => { x.datos = d; x.error = null })
      .catch((e) => { x.error = e.message; console.error('[puente] stock a una fecha:', e.message) })
      .finally(() => { x.prom = null; x.en = Date.now() })
    fotos.set(fecha, x)
    // no se acumulan fotos viejas
    for (const [f, y] of fotos) if (f !== fecha && !y.prom && Date.now() - (y.datos?.en ?? y.en) > STOCK_MS) fotos.delete(f)
    return x
  }

  /** La foto más nueva que haya (cualquier fecha): su columna «hoy» es el stock actual por local y SKU. */
  function fotoMasNueva() {
    let m = null
    for (const y of fotos.values()) if (y.datos && (!m || y.datos.en > m.en)) m = y.datos
    return m && Date.now() - m.en < 2 * STOCK_MS ? m : null
  }

  const hoyDia = () => deps.diaLocal(0)

  async function accionStock(body) {
    await cargarDisco()
    await asegurarMaestro()
    const q = normalizar(body)
    let fecha = esDia(body?.fecha) ? body.fecha : sumarDia(`${hoyDia().slice(0, 8)}01`, -1)
    if (fecha > hoyDia()) fecha = hoyDia()
    if (fecha < STOCK_FECHA_MIN) fecha = STOCK_FECHA_MIN
    const dim = ['local', 'prov', 'linea', 'grupo', 'art', 'sku'].includes(body?.dim) ? body.dim : 'local'
    const top = Math.min(5000, Math.max(20, Number(body?.top) || 100))
    const buscar = txt(body?.buscar).toUpperCase().slice(0, 60)

    const x = foto(fecha)
    if (x.prom) await Promise.race([x.prom, new Promise((ok) => setTimeout(ok, STOCK_ESPERA_MS))])
    if (!x.datos) {
      if (x.error) throw new Error(x.error)
      return { estado: 'calculando', fecha, desde: new Date(x.en).toISOString() }
    }
    const d = x.datos
    const artOk = pruebaArt(q)
    const locOk = pruebaLocal(q) // después de leer la foto: incluye los locales que solo tienen stock

    const filas = new Map()
    const tot = { stock: 0, hoy: 0, ent: 0, sal: 0, ven: 0, valor: 0, sinCosto: 0 }
    for (let i = 0; i < d.n; i++) {
      if (!locOk[d.l[i]] || !artOk(d.a[i])) continue
      const art = arts[d.a[i]]
      let k
      if (dim === 'local') k = locales[d.l[i]]
      else if (dim === 'art') k = art
      else if (dim === 'sku') k = `${art}|${cols[d.o[i]]}|${tals[d.t[i]]}`
      else k = info(d.a[i])[POS[dim]]
      const st = d.hoy[i] - d.ent[i] - d.sal[i] - d.ven[i]
      const costo = maestro.costos.get(art)
      let f = filas.get(k)
      if (!f) { f = { cod: k, ai: d.a[i], stock: 0, hoy: 0, ent: 0, sal: 0, ven: 0, valor: 0, sinCosto: 0 }; filas.set(k, f) }
      f.stock += st; f.hoy += d.hoy[i]; f.ent += d.ent[i]; f.sal += d.sal[i]; f.ven += d.ven[i]
      if (costo) f.valor += st * costo
      else if (st > 0) f.sinCosto += st
    }
    let lista = [...filas.values()]
    const nombre = (f) => {
      if (dim === 'local') return NOMBRE_LOCAL[f.cod] ?? ''
      if (dim === 'art') return info(f.ai)[0]
      if (dim === 'sku') {
        const [, c] = f.cod.split('|')
        return `${info(f.ai)[0]}${c ? ` · ${nombreColor(c) || c}` : ''}`
      }
      return ''
    }
    if (buscar) lista = lista.filter((f) => f.cod.toUpperCase().includes(buscar) || nombre(f).toUpperCase().includes(buscar))
    // los totales siguen a la búsqueda
    for (const f of lista) {
      tot.stock += f.stock; tot.hoy += f.hoy; tot.ent += f.ent; tot.sal += f.sal; tot.ven += f.ven; tot.valor += f.valor; tot.sinCosto += f.sinCosto
    }
    const cant = lista.length
    lista = lista.filter((f) => f.stock || f.hoy || f.ent || f.sal || f.ven)
      .sort((a, b) => b.stock - a.stock || a.cod.localeCompare(b.cod))
      .slice(0, top)
    const ok = d.bases.filter((b) => b.ok)
    return {
      estado: 'listo',
      fecha, dim, calculado: new Date(d.en).toISOString(),
      kpis: { stock: tot.stock, hoy: tot.hoy, ent: tot.ent, sal: tot.sal, ven: tot.ven, valor: Math.round(tot.valor), sin_costo: tot.sinCosto },
      cantidad: cant,
      filas: lista.map((f) => {
        const [art, col, tal] = dim === 'sku' ? f.cod.split('|') : [f.cod, '', '']
        return { cod: dim === 'sku' ? art : f.cod, col, tal, nom: nombre(f), stock: f.stock, hoy: f.hoy, ent: f.ent, sal: f.sal, ven: f.ven,
          valor: Math.round(f.valor), sin_costo: f.sinCosto }
      }),
      // bases que no se pudieron leer y bases cuya auditoría empieza después de la fecha (ahí el stock reconstruido no es confiable)
      // solo las de locales que entran en el filtro (una base que no existe y está fuera del filtro no avisa)
      fallidas: d.bases
        .filter((b) => { const l = localDe(b.base); return !b.ok && (!q.locales || q.locales.has(l)) && !q.excluir.has(l) })
        .map((b) => ({ base: localDe(b.base), error: b.error })),
      sin_historial: ok.filter((b) => b.desde).map((b) => ({ base: localDe(b.base), desde: b.desde })),
      costos: maestro.costos.size > 0,
    }
  }

  /* ------------------------------ stock al cierre de cada mes / semana vs venta ------------------------------ */

  const SQL_CIERRES = path.join(__dirname, 'sql', 'stock-cierres.sql')
  const CIERRES_MS = 3 * 3_600_000 // lo pasado no cambia: solo se mueve el stock de hoy
  const cierres = new Map()

  async function leerCierres(desde) {
    const { filas, bases } = await leerPorBase(fs.readFileSync(SQL_CIERRES, 'utf8'), { desde }, STOCK_FUERA)
    // tramos: índice de día desde «desde»; -1 = stock de hoy
    const n = filas.length
    const d = { desde, en: Date.now(), n, l: new Int16Array(n), a: new Int32Array(n), b: new Int32Array(n), q: new Int32Array(n), bases }
    filas.forEach((f, i) => {
      d.l[i] = idxLocal(localDe(f.Tienda)); d.a[i] = idxArt(txt(f.art))
      const b = txt(f.b)
      d.b[i] = esDia(b) ? diasEntre(desde, b) : -1
      d.q[i] = Number(f.q) || 0
    })
    return d
  }

  /**
   * accion 'analisis_cierres' body: { anio, gran: 'mes'|'sem', filtros, camino }
   * -> { estado: 'listo', anio, gran, puntos: [{ lab, desde, hasta, cierre, stock, venta, ant: { stock, venta } | null }], ... }
   *    | { estado: 'calculando' }
   * Stock (unidades) al cierre de cada mes o domingo del año, y la venta en unidades de ese mes/semana. Con el año anterior.
   */
  async function accionCierres(body) {
    await cargarDisco()
    await asegurarMaestro()
    const q = normalizar(body)
    const hoy = hoyDia()
    const yHoy = Number(hoy.slice(0, 4))
    const yMin = Number(DESDE_MIN.slice(0, 4))
    const anio = Math.min(yHoy, Math.max(yMin, Number(body?.anio) || yHoy))
    let gran = body?.gran === 'sem' ? 'sem' : 'mes'
    // una sola lectura desde el 1/1 del año anterior al más viejo que se puede pedir (sirve para todos los años)
    const desde = `${yMin}-01-01`
    const x = cacheLectura(cierres, desde, () => leerCierres(desde), CIERRES_MS)
    const d = await esperar(x)
    if (!d) return { estado: 'calculando', desde: new Date(x.en).toISOString() }

    const artOk = pruebaArt(q)
    const locOk = pruebaLocal(q)
    // movimientos por tramo (filtrados) y stock de hoy
    let stockHoy = 0
    const porTramo = new Map()
    for (let i = 0; i < d.n; i++) {
      if (!locOk[d.l[i]] || !artOk(d.a[i])) continue
      if (d.b[i] < 0) stockHoy += d.q[i]
      else porTramo.set(d.b[i], (porTramo.get(d.b[i]) ?? 0) + d.q[i])
    }
    const tramos = [...porTramo.keys()].sort((a, b) => a - b)
    // posterior[k] = Σ movimientos de los tramos k..fin
    const posterior = new Float64Array(tramos.length + 1)
    for (let k = tramos.length - 1; k >= 0; k--) posterior[k] = posterior[k + 1] + porTramo.get(tramos[k])
    const stockAl = (dia) => {
      if (dia >= hoy) return stockHoy
      const idx = diasEntre(desde, dia)
      // primer tramo que empieza después de «dia»
      let lo = 0, hi = tramos.length
      while (lo < hi) { const m = (lo + hi) >> 1; if (tramos[m] > idx) hi = m; else lo = m + 1 }
      return stockHoy - posterior[lo]
    }
    const ventaDe = (a, b) => {
      const h = ayer()
      if (b > h) b = h
      if (a < DESDE_MIN) a = DESDE_MIN
      if (a > b) return null
      let u = 0
      recorrer(a, b, artOk, locOk, (r, i) => { u += r.c[i] })
      return u
    }
    const periodos = (y) => (gran === 'mes' ? mesesDe(y) : semanasISO(y))
    const punto = ([a, b]) => {
      if (a > hoy) return null
      const cierre = b >= hoy ? hoy : b
      return { cierre, stock: stockAl(cierre), venta: ventaDe(a, b) }
    }
    const ant = anio - 1 >= yMin ? periodos(anio - 1) : null
    const puntos = periodos(anio).map(([a, b], i) => {
      const p = punto([a, b])
      if (!p) return null
      // año anterior: mismo mes / misma semana (cortado igual si este está a medias)
      let pa = null
      if (ant?.[i]) {
        const [aa, ba] = ant[i]
        pa = b >= hoy
          ? { stock: stockAl(sumarDia(aa, diasEntre(a, hoy))), venta: ventaDe(aa, sumarDia(aa, diasEntre(a, ayer()))) }
          : { stock: stockAl(ba), venta: ventaDe(aa, ba) }
      }
      return {
        lab: gran === 'mes' ? MESES[i] : `S${i + 1}`, desde: a, hasta: b, ...p, parcial: b >= hoy, ant: pa,
      }
    })
    const ok = d.bases.filter((b) => b.ok)
    return {
      estado: 'listo', anio, gran, calculado: new Date(d.en).toISOString(), desde_min: desde,
      puntos,
      fallidas: d.bases
        .filter((b) => { const l = localDe(b.base); return !b.ok && (!q.locales || q.locales.has(l)) && !q.excluir.has(l) })
        .map((b) => ({ base: localDe(b.base), error: b.error })),
      sin_historial: ok
        .filter((b) => { const l = localDe(b.base); return b.desde && (!q.locales || q.locales.has(l)) && !q.excluir.has(l) })
        .map((b) => ({ base: localDe(b.base), desde: b.desde })),
    }
  }

  /* ------------------------------ participación, canal y local × material (Power BI INDONESIA) ------------------------------ */

  const DIMS_PART = ['local', 'mat', 'gen', 'temp', 'prov', 'col']
  const TOP_PART = 10
  /** Clave de un renglón de venta para las dimensiones de participación y stock (incluye color y talle). */
  function claveVenta(dim, r, i) {
    if (dim === 'col') return cols[r.o[i]]
    if (dim === 'tal') return tals[r.t[i]]
    return claveDim(dim, r, i)
  }
  const nombreDe = (dim, cod) => (dim === 'col' ? nombreColor(cod) : dim === 'local' ? NOMBRE_LOCAL[cod] ?? '' : '')

  /** Venta del período repartida por local, material, género, temporada, proveedor y color (las tortas del PBI). */
  function participacion(q, artOk, locOk) {
    const acc = Object.fromEntries(DIMS_PART.map((d) => [d, new Map()]))
    recorrer(q.desde, q.hasta, artOk, locOk, (r, i) => {
      for (const d of DIMS_PART) {
        const k = claveVenta(d, r, i)
        let x = acc[d].get(k)
        if (!x) { x = { monto: 0, unid: 0 }; acc[d].set(k, x) }
        x.monto += r.m[i]; x.unid += r.c[i]
      }
    })
    const out = {}
    for (const d of DIMS_PART) {
      const lista = [...acc[d].entries()].map(([cod, x]) => ({ cod, nom: nombreDe(d, cod), monto: Math.round(x.monto), unid: x.unid }))
        .sort((a, b) => b.monto - a.monto)
      const top = lista.slice(0, TOP_PART)
      const resto = lista.slice(TOP_PART)
      if (resto.length) top.push({ cod: '', nom: `Otros (${resto.length})`, monto: resto.reduce((a, x) => a + x.monto, 0), unid: resto.reduce((a, x) => a + x.unid, 0), otros: true })
      out[d] = top
    }
    return out
  }

  // Canal de cada local (como la columna Min/May del PBI). Depósitos y bases internas no entran.
  const DEPOSITOS = new Set(['INDO', 'INDOD', 'FABRICA', 'CENTRALD', 'NOMED', 'OUTLETD'])
  // bases que no son locales a la calle: Supervisores no las lee
  const DEPOSITOS_BASE = new Set(['DRAGONFISH_INDO', 'DRAGONFISH_INDOD', 'DRAGONFISH_FABRICA', 'DRAGONFISH_CENTRALD', 'DRAGONFISH_NOMED', 'DRAGONFISH_OUTLETD', 'DRAGONFISH_MITO'])
  const canalDe = (l) => (l === 'MITO' ? 'MAY' : l === 'POLO52' || l === 'TX-POLO' ? 'POLO' : DEPOSITOS.has(l) ? null : 'LOC')

  /**
   * Venta por mes de Locales / Mayorista / Polo 52 (página PARTICIPACION del PBI). Respeta tipificaciones y artículo,
   * no los locales elegidos ni «Solo locales» (es justamente el reparto entre canales).
   * Meses del período; con menos de 2 meses, los últimos 12.
   */
  function canalPorMes(q, artOk) {
    const canal = locales.map(canalDe)
    const todos = locales.map(() => true)
    return cubetas({ ...q, gran: 'mes' }).map((c) => {
      const x = { lab: c.lab, desde: c.desde, hasta: c.hasta, LOC: { monto: 0, unid: 0 }, MAY: { monto: 0, unid: 0 }, POLO: { monto: 0, unid: 0 } }
      const falt = recorrer(c.desde, c.hasta, artOk, todos, (r, i) => {
        const k = canal[r.l[i]] ?? canalDe(locales[r.l[i]])
        if (!k) return
        x[k].monto += r.m[i]; x[k].unid += r.c[i]
      })
      for (const k of ['LOC', 'MAY', 'POLO']) x[k].monto = Math.round(x[k].monto)
      x.faltan = falt
      return x
    })
  }

  /** Unidades y $ por local × material (cuadro «Cantidad por local y material» del PBI). dim: otra tipificación (Análisis unidades: línea). */
  function localPorMaterial(q, artOk, locOk, dim = 'mat') {
    const celdas = new Map(), mats = new Map(), locs = new Map()
    recorrer(q.desde, q.hasta, artOk, locOk, (r, i) => {
      const l = locales[r.l[i]], m = info(r.a[i])[POS[dim]]
      const k = `${l}|${m}`
      let x = celdas.get(k)
      if (!x) { x = { unid: 0, monto: 0 }; celdas.set(k, x) }
      x.unid += r.c[i]; x.monto += r.m[i]
      mats.set(m, (mats.get(m) ?? 0) + r.c[i])
      locs.set(l, (locs.get(l) ?? 0) + r.c[i])
    })
    const ms = [...mats.entries()].sort((a, b) => b[1] - a[1]).map(([m]) => m)
    const ls = [...locs.entries()].sort((a, b) => b[1] - a[1]).map(([l]) => l)
    return {
      mats: ms,
      locales: ls.map((l) => ({ cod: l, nom: NOMBRE_LOCAL[l] ?? '' })),
      celdas: ls.flatMap((l) => ms.map((m) => {
        const x = celdas.get(`${l}|${m}`)
        return x ? [l, m, x.unid, Math.round(x.monto)] : null
      }).filter(Boolean)),
    }
  }

  /* ------------------------------ lectura base por base con conexión larga ------------------------------ */

  /** Corre un .sql en cada base (de a STOCK_PARALELO por servidor, conexión propia de 3 min). -> { filas, bases } */
  async function leerPorBase(sqlTxt, params, fuera = new Set()) {
    const filas = []
    const bases = []
    await Promise.all(deps.servidores().map(async ({ srv, bases: todas }) => {
      const cola = todas.filter((b) => !fuera.has(b.toUpperCase()))
      if (!cola.length) return
      await deps.asegurarConexion(srv)
      const trabajar = async () => {
        const larga = await new srv.sql.ConnectionPool({ ...srv.pool.config, requestTimeout: 180_000, pool: { max: 1, min: 0, idleTimeoutMillis: 1000 } }).connect()
        try {
          for (let b = cola.shift(); b; b = cola.shift()) {
            try {
              const rq = larga.request()
              for (const [k, v] of Object.entries(params)) rq.input(k, srv.sql.VarChar(20), v)
              const r = await rq.input('bases', srv.sql.NVarChar(4000), b).query(sqlTxt)
              const [rs = [], est = []] = r.recordsets ?? []
              for (const f of rs) filas.push(f)
              if (est.length) for (const e of est) bases.push({ base: txt(e.base), ok: !!e.ok, error: e.error ? txt(e.error) : null, desde: e.desde ? txt(e.desde) : null })
              else bases.push({ base: b, ok: false, error: 'No está en este servidor', desde: null })
            } catch (e) {
              bases.push({ base: b, ok: false, error: e.message })
            }
          }
        } finally {
          await larga.close().catch(() => {})
        }
      }
      await Promise.all(Array.from({ length: Math.min(STOCK_PARALELO, cola.length) }, trabajar))
    }))
    if (!bases.some((b) => b.ok)) throw new Error(`no se leyó ninguna base: ${bases.slice(0, 3).map((b) => `${b.base}: ${b.error}`).join('; ')}`)
    return { filas, bases }
  }

  /** Cache «una sola lectura a la vez» con el patrón calculando/listo de la foto de stock. */
  function cacheLectura(mapa, clave, leer, vida) {
    let x = mapa.get(clave)
    if (x?.datos && vigente(x.datos, vida)) return x
    if (x?.prom) return x
    if (x?.error && Date.now() - x.en < 60_000) return x
    x = { en: Date.now(), prom: null, datos: x?.datos ?? null, error: null }
    x.prom = leer()
      .then((d) => { x.datos = d; x.error = null })
      .catch((e) => { x.error = e.message; console.error('[puente] análisis ventas:', e.message) })
      .finally(() => { x.prom = null; x.en = Date.now() })
    mapa.set(clave, x)
    for (const [k, y] of mapa) if (k !== clave && !y.prom && Date.now() - (y.datos?.en ?? y.en) > vida) mapa.delete(k)
    return x
  }
  async function esperar(x) {
    if (x.prom) await Promise.race([x.prom, new Promise((ok) => setTimeout(ok, STOCK_ESPERA_MS))])
    if (!x.datos && x.error) throw new Error(x.error)
    return x.datos
  }

  /* ------------------------------ rango horario ------------------------------ */

  const SQL_HORARIO = path.join(__dirname, 'sql', 'analisis-horario.sql')
  const HORARIO_MAX_DIAS = 120
  const horarios = new Map()

  async function leerHorario(desde, hasta) {
    const { filas, bases } = await leerPorBase(fs.readFileSync(SQL_HORARIO, 'utf8'), { desde, hasta })
    const n = filas.length
    const d = { en: Date.now(), n, l: new Int16Array(n), dw: new Int8Array(n), hh: new Int8Array(n), a: new Int32Array(n), c: new Int32Array(n), m: new Float64Array(n), bases }
    filas.forEach((f, i) => {
      d.l[i] = idxLocal(localDe(f.Tienda)); d.dw[i] = Number(f.dw) || 0; d.hh[i] = Number(f.hh); d.a[i] = idxArt(txt(f.art))
      d.c[i] = Number(f.cant) || 0; d.m[i] = Number(f.monto) || 0
    })
    return d
  }

  /**
   * accion 'analisis_horario': venta por hora (filas) y día de la semana (columnas), y por local y hora.
   * body: { desde, hasta, filtros, camino } (como el análisis). Período de hasta 120 días (se recorta desde).
   * -> { estado: 'calculando' } | { estado: 'listo', desde, hasta, grid: [[hh, dw, unid, monto]], locales: [[local, hh, unid, monto]], dias: [7], fallidas }
   */
  async function accionHorario(body) {
    await asegurarMaestro()
    const q = normalizar(body)
    if (diasEntre(q.desde, q.hasta) >= HORARIO_MAX_DIAS) q.desde = sumarDia(q.hasta, -(HORARIO_MAX_DIAS - 1))
    const x = cacheLectura(horarios, `${q.desde}|${q.hasta}`, () => leerHorario(q.desde, q.hasta), STOCK_MS)
    const d = await esperar(x)
    if (!d) return { estado: 'calculando', desde: q.desde, hasta: q.hasta }
    const artOk = pruebaArt(q)
    const locOk = pruebaLocal(q)
    const grid = new Map(), porLocal = new Map()
    for (let i = 0; i < d.n; i++) {
      if (!locOk[d.l[i]] || !artOk(d.a[i])) continue
      const kg = d.hh[i] * 10 + d.dw[i]
      let g = grid.get(kg)
      if (!g) { g = [d.hh[i], d.dw[i], 0, 0]; grid.set(kg, g) }
      g[2] += d.c[i]; g[3] += d.m[i]
      const kl = `${locales[d.l[i]]}|${d.hh[i]}`
      let p = porLocal.get(kl)
      if (!p) { p = [locales[d.l[i]], d.hh[i], 0, 0]; porLocal.set(kl, p) }
      p[2] += d.c[i]; p[3] += d.m[i]
    }
    const dias = [0, 0, 0, 0, 0, 0, 0]
    for (const dd of rango(q.desde, q.hasta)) dias[fecha(dd).getDay()]++
    const red = (v) => [v[0], v[1], v[2], Math.round(v[3])]
    return {
      estado: 'listo', desde: q.desde, hasta: q.hasta, calculado: new Date(d.en).toISOString(), recortado: q.desde !== normalizar(body).desde,
      grid: [...grid.values()].map(red), locales: [...porLocal.values()].map(red), dias,
      nombres: Object.fromEntries([...new Set([...porLocal.values()].map((p) => p[0]))].map((l) => [l, NOMBRE_LOCAL[l] ?? ''])),
      fallidas: d.bases.filter((b) => !b.ok).map((b) => ({ base: localDe(b.base), error: b.error })),
    }
  }

  /* ------------------------------ supervisores (Power BI SUPERVISORES) ------------------------------ */

  const SQL_SUPER = path.join(__dirname, 'sql', 'supervisores.sql')
  const SQL_SUPER_SKU = path.join(__dirname, 'sql', 'supervisores-sku.sql')
  const SUPER_MAX_DIAS = 93
  const supers = new Map()

  /** pre = comienzo de código: lee por SKU (color y talle) solo esos artículos (pestaña SR) */
  async function leerSupervisores(desde, hasta, pre = '') {
    const sqlTxt = fs.readFileSync(pre ? SQL_SUPER_SKU : SQL_SUPER, 'utf8')
    const { filas, bases } = await leerPorBase(sqlTxt, pre ? { desde, hasta, art: pre } : { desde, hasta }, DEPOSITOS_BASE)
    const n = filas.length
    const d = {
      en: Date.now(), n, bases,
      l: new Int16Array(n), pv: new Int16Array(n), v: new Int32Array(n), a: new Int32Array(n), p: new Int32Array(n), f: new Int32Array(n),
      c: new Int32Array(n), m: new Float64Array(n), pr: new Float64Array(n),
      vens: [], vnom: new Map(), promos: [], pdesc: new Map(), sku: pre ? new Array(n) : null,
      // con pre (pestaña SR): ticket de venta de cada fila (índice; -1 = nota de crédito o sin dato), para el ticket promedio
      tk: pre ? new Int32Array(n) : null,
    }
    const vIdx = new Map(), pIdx = new Map(), tIdx = new Map(), tks = []
    const idx = (mapa, lista, k) => { let i = mapa.get(k); if (i == null) { i = lista.length; lista.push(k); mapa.set(k, i) } return i }
    filas.forEach((r, i) => {
      const l = localDe(r.Tienda)
      const ven = txt(r.ven).toUpperCase(), promo = txt(r.promo).toUpperCase()
      d.l[i] = idxLocal(l); d.pv[i] = Number(r.pv) || 0
      d.v[i] = idx(vIdx, d.vens, `${ven}`)
      if (r.vnom && !d.vnom.has(ven)) d.vnom.set(ven, txt(r.vnom))
      d.a[i] = idxArt(txt(r.art)); d.p[i] = idx(pIdx, d.promos, promo)
      if (d.sku) d.sku[i] = `${txt(r.art)}|${txt(r.col)}|${txt(r.tal)}`
      if (d.tk) d.tk[i] = txt(r.tk) ? idx(tIdx, tks, `${r.Tienda}|${txt(r.tk)}`) : -1
      if (r.pdesc && !d.pdesc.has(promo)) d.pdesc.set(promo, txt(r.pdesc))
      d.f[i] = diasEntre(desde, txt(r.f))
      d.c[i] = Number(r.cant) || 0; d.m[i] = Number(r.monto) || 0; d.pr[i] = Number(r.prom) || 0
    })
    return d
  }

  /**
   * accion 'supervisores': venta por local, vendedor, artículo (o material) y promo, con la semana.
   * body: { desde, hasta, filtros (tipificaciones, locales, excluir), nivel: 'art'|'mat'|'sku', pre (con 'sku'), web: 'fuera'|'local' }
   *   nivel 'sku': la clave es «art|color|talle» y solo entran los artículos que empiezan con pre (sql/supervisores-sku.sql).
   *   web 'fuera' (páginas de vendedores del PBI): sin los puntos de venta 1 y 39 ni el 94 de CFD.
   *   web 'local' (páginas de zapas): el punto de venta 39 cuenta como el local «WEB»; el 94 de CFD afuera.
   *   por 'dia' (pestaña Semanas): sin vendedor (va '') y la quinta columna es el día (0 = desde) en vez de la semana.
   * -> { estado: 'calculando' } | { estado: 'listo', filas: [[local, ven, art|mat, promo, semana, unid, monto, promos, (sku: tickets)]],
   *      con nivel 'sku': tickets: { loc: {local: n}, ven: {'local|ven': n} } (tickets de venta distintos),
   *      vendedores: {cod: nombre}, promos: {cod: desc}, nombres: {art: nombre}, semanas: [desde], fallidas }
   */
  async function accionSupervisores(body) {
    await asegurarMaestro()
    const q = normalizar(body)
    const original = q.desde
    if (diasEntre(q.desde, q.hasta) >= SUPER_MAX_DIAS) q.desde = sumarDia(q.hasta, -(SUPER_MAX_DIAS - 1))
    const nivel = body?.nivel === 'art' || body?.nivel === 'sku' ? body.nivel : 'mat'
    // nivel 'sku': solo los artículos que empiezan con «pre» (letras y números), por color y talle
    const pre = nivel === 'sku' ? txt(body?.pre).toUpperCase() : ''
    if (nivel === 'sku' && !/^[A-Z0-9]{1,20}$/.test(pre)) throw new Error('Falta el comienzo del código de artículo (pre)')
    const x = cacheLectura(supers, `${q.desde}|${q.hasta}|${pre}`, () => leerSupervisores(q.desde, q.hasta, pre), 10 * 60_000)
    const d = await esperar(x)
    if (!d) return { estado: 'calculando', desde: q.desde, hasta: q.hasta }
    const web = body?.web === 'local' ? 'local' : 'fuera'
    const porDia = body?.por === 'dia'
    const artOk = pruebaArt(q, { conCamino: false })
    const locOk = pruebaLocal(q, { conCamino: false })
    const acc = new Map()
    const artsVistos = new Set()
    // nivel 'sku' con tickets: tickets distintos por fila, por local y por local|vendedor (un ticket con varios SKU cuenta una vez)
    const conTk = nivel === 'sku' && !!d.tk
    const tkFila = new Map(), tkLoc = new Map(), tkVen = new Map()
    const anotar = (m, k, t) => { let s = m.get(k); if (!s) { s = new Set(); m.set(k, s) } s.add(t) }
    for (let i = 0; i < d.n; i++) {
      if (!artOk(d.a[i])) continue
      let l = locales[d.l[i]]
      const pv = d.pv[i]
      if (l === 'CFD' && pv === 94) continue
      if (web === 'fuera') {
        if (pv === 1 || pv === 39 || !locOk[d.l[i]]) continue
      } else if (pv === 39) {
        l = 'WEB'
        if ((q.locales && !q.locales.has('WEB')) || q.excluir.has('WEB')) continue
      } else if (!locOk[d.l[i]]) continue
      const k3 = nivel === 'sku' ? d.sku[i] : nivel === 'art' ? arts[d.a[i]] : info(d.a[i])[POS.mat]
      if (nivel !== 'mat') artsVistos.add(d.a[i])
      const sem = porDia ? d.f[i] : Math.floor(d.f[i] / 7)
      const k = `${l}|${porDia ? '' : d.v[i]}|${k3}|${d.p[i]}|${sem}`
      let y = acc.get(k)
      if (!y) { y = [l, porDia ? '' : d.vens[d.v[i]], k3, d.promos[d.p[i]], sem, 0, 0, 0]; acc.set(k, y) }
      y[5] += d.c[i]; y[6] += d.m[i]; y[7] += d.pr[i]
      if (conTk && d.tk[i] >= 0) { anotar(tkFila, k, d.tk[i]); anotar(tkLoc, l, d.tk[i]); anotar(tkVen, `${l}|${d.vens[d.v[i]]}`, d.tk[i]) }
    }
    if (conTk) for (const [k, y] of acc) y[8] = tkFila.get(k)?.size ?? 0
    const filas = [...acc.values()].map((y) => { y[6] = Math.round(y[6]); y[7] = Math.round(y[7]); return y })
    const semanas = []
    for (let s = 0; s * 7 <= diasEntre(q.desde, q.hasta); s++) semanas.push(sumarDia(q.desde, s * 7))
    return {
      estado: 'listo', desde: q.desde, hasta: q.hasta, recortado: q.desde !== original, calculado: new Date(d.en).toISOString(),
      nivel, por: porDia ? 'dia' : 'sem', filas, semanas,
      vendedores: Object.fromEntries(d.vnom),
      promos: Object.fromEntries(d.pdesc),
      nombres: Object.fromEntries([...artsVistos].map((ai) => [arts[ai], info(ai)[POS.nombre] ?? ''])),
      ...(conTk ? { tickets: { loc: Object.fromEntries([...tkLoc].map(([k, s]) => [k, s.size])), ven: Object.fromEntries([...tkVen].map(([k, s]) => [k, s.size])) } } : {}),
      ...(nivel === 'sku' ? { colores: Object.fromEntries([...new Set(filas.map((y) => y[2].split('|')[1]))].map((c) => [c, nombreColor(c)])) } : {}),
      fallidas: d.bases.filter((b) => !b.ok).map((b) => ({ base: localDe(b.base), error: b.error })),
      ...(body?.opciones ? { opciones: await deps.opciones().catch(() => null) } : {}),
    }
  }

  /* ------------------------------ comparativo año contra año ------------------------------ */

  const DIMS_COMP = ['local', 'mes', 'sem', 'mat', 'prov', 'linea', 'grupo', 'nada']
  /**
   * accion 'analisis_comparativo': cantidades y $ del período contra el mismo período del año anterior,
   * agrupado por una o dos claves (local, mes, semana, material, proveedor, línea, grupo).
   * Las de tiempo (mes, semana) se cuentan con la fecha llevada al año actual, así la fila de un mes junta los dos años.
   * body: { desde, hasta, filtros, camino, f1, f2 }
   * -> { desde, hasta, comp: {desde, hasta}, f1, f2, filas: [{ k1, n1, k2, n2, unid, unidAnt, monto, montoAnt }], total, faltan }
   */
  async function accionComparativo(body) {
    await cargarDisco()
    await asegurarMaestro()
    const q = normalizar(body)
    const f1 = DIMS_COMP.includes(body?.f1) ? body.f1 : 'local'
    const f2 = DIMS_COMP.includes(body?.f2) && body.f2 !== f1 ? body.f2 : 'nada'
    const cmp = [sumarAnios(q.desde, -1), sumarAnios(q.hasta, -1)]
    for (const [a, b] of [[q.desde, q.hasta], cmp]) for (const dd of rango(a < DESDE_MIN ? DESDE_MIN : a, b)) if (falta(dd)) prioridad.add(dd)
    if (prioridad.size) completar().catch(() => {})
    const artOk = pruebaArt(q)
    const locOk = pruebaLocal(q)
    const clave = (f, r, i, dia) => {
      if (f === 'nada') return ''
      if (f === 'mes') return dia.slice(0, 7)
      if (f === 'sem') return sumarDia(q.desde, Math.floor(diasEntre(q.desde, dia) / 7) * 7)
      return claveDim(f, r, i)
    }
    const nombre = (f, k) => {
      if (f === 'mes') return `${MESES[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`
      if (f === 'sem') return `Sem. del ${k.slice(8)}/${k.slice(5, 7)}`
      if (f === 'local') return NOMBRE_LOCAL[k] ?? ''
      return ''
    }
    const filas = new Map()
    const sumar = (r, i, dia, ant) => {
      const k1 = clave(f1, r, i, dia), k2 = clave(f2, r, i, dia)
      const k = `${k1}\u0001${k2}`
      let x = filas.get(k)
      if (!x) { x = { k1, n1: nombre(f1, k1), k2, n2: nombre(f2, k2), unid: 0, unidAnt: 0, monto: 0, montoAnt: 0 }; filas.set(k, x) }
      if (ant) { x.unidAnt += r.c[i]; x.montoAnt += r.m[i] } else { x.unid += r.c[i]; x.monto += r.m[i] }
    }
    const f1a = recorrer(q.desde, q.hasta, artOk, locOk, (r, i, dia) => sumar(r, i, dia, false))
    // el año anterior se cuenta con la fecha del año actual (mes y semana coinciden)
    const f2a = recorrer(cmp[0], cmp[1], artOk, locOk, (r, i, dia) => sumar(r, i, sumarAnios(dia, 1), true))
    const lista = [...filas.values()].map((x) => ({ ...x, monto: Math.round(x.monto), montoAnt: Math.round(x.montoAnt) }))
    const tiempo = (f) => f === 'mes' || f === 'sem'
    lista.sort((a, b) =>
      (tiempo(f1) ? a.k1.localeCompare(b.k1) : 0) || (!tiempo(f1) ? (b.monto + b.montoAnt) - (a.monto + a.montoAnt) : 0) ||
      (tiempo(f2) ? a.k2.localeCompare(b.k2) : (b.monto + b.montoAnt) - (a.monto + a.montoAnt)))
    const total = lista.reduce((t, x) => ({ unid: t.unid + x.unid, unidAnt: t.unidAnt + x.unidAnt, monto: t.monto + x.monto, montoAnt: t.montoAnt + x.montoAnt }),
      { unid: 0, unidAnt: 0, monto: 0, montoAnt: 0 })
    return {
      estado: 'listo', desde: q.desde, hasta: q.hasta, comp: { desde: cmp[0], hasta: cmp[1] }, f1, f2,
      filas: lista.slice(0, 3000), cantidad: lista.length, total, faltan: { periodo: f1a, comparado: f2a },
    }
  }

  /* ------------------------------ stock y venta ------------------------------ */

  /* --- bloque «Compras del artículo» (solo Compras › Stock y venta): pedidos, ingresos, cancelaciones y fallas --- */
  const SQL_COMPRAS_SV = path.join(__dirname, 'sql', 'stock-venta-compras.sql')
  const COMPRAS_SV_MS = 30 * 60_000
  const COMPRAS_SV_FILAS = 60
  const comprasSV = new Map()
  async function leerComprasSV() {
    const pool = await deps.conexionLarga()
    try {
      const r = await pool.request().query(fs.readFileSync(SQL_COMPRAS_SV, 'utf8'))
      const [ped = [], rem = [], can = [], fal = []] = r.recordsets ?? []
      const comun = (x) => ({ ai: idxArt(txt(x.art).toUpperCase()), col: txt(x.col), tal: txt(x.tal), f: txt(x.f) })
      return {
        en: Date.now(),
        pedidos: ped.map((x) => ({ ...comun(x), cod: txt(x.cod), num: Number(x.num) || 0, obs: txt(x.obs), prov: txt(x.prov), ped: Number(x.ped) || 0, pend: Number(x.pend) || 0 })),
        remitos: rem.map((x) => ({ ...comun(x), base: txt(x.base), cant: Number(x.cant) || 0 })),
        cancel: can.map((x) => ({ ...comun(x), nro: txt(x.nro), cant: Number(x.cant) || 0 })),
        fallas: fal.map((x) => ({ ...comun(x), nro: txt(x.nro), cant: Number(x.cant) || 0 })),
      }
    } finally {
      await pool.close().catch(() => {})
    }
  }
  /**
   * Las 4 tablas de compras con los filtros de artículo y lo tildado (salvo locales: las compras no son por local).
   * pasa(r) = el renglón (artículo, color, talle) entra. Devuelve totales y los últimos COMPRAS_SV_FILAS movimientos.
   */
  async function comprasStockVenta(pasa) {
    // no frena el resto de la pantalla: mientras lee (~12 s) contesta «calculando» y la pantalla vuelve a pedir
    const x = cacheLectura(comprasSV, 'todo', leerComprasSV, COMPRAS_SV_MS)
    const d = x.datos
    if (!d) {
      if (x.error && !x.prom) throw new Error(x.error)
      return { estado: 'calculando' }
    }
    const desc = (a, b) => (b.f || '').localeCompare(a.f || '')
    // pedidos: uno por OC, con sus SKU
    const ocs = new Map()
    for (const r of d.pedidos) {
      if (!pasa(r)) continue
      let o = ocs.get(r.cod)
      if (!o) { o = { f: r.f, num: r.num, obs: r.obs, prov: r.prov, ped: 0, pend: 0, skus: [] }; ocs.set(r.cod, o) }
      o.ped += r.ped; o.pend += r.pend
      o.skus.push({ art: arts[r.ai], col: r.col, tal: r.tal, ped: r.ped, pend: r.pend })
    }
    const listaOc = [...ocs.values()].sort(desc)
    for (const o of listaOc) o.skus.sort((a, b) => a.art.localeCompare(b.art) || a.col.localeCompare(b.col) || ordenTalle(a.tal, b.tal))
    // remitos: base › fecha
    const bases = new Map()
    for (const r of d.remitos) {
      if (!pasa(r)) continue
      let b = bases.get(r.base)
      if (!b) { b = { base: r.base, cant: 0, fechas: new Map() }; bases.set(r.base, b) }
      b.cant += r.cant
      let x = b.fechas.get(r.f)
      if (!x) { x = { f: r.f, cant: 0, arts: new Map() }; b.fechas.set(r.f, x) }
      x.cant += r.cant
      sumarArt(x.arts, r)
    }
    // cada movimiento se abre por artículo (y el artículo por color y talle)
    function sumarArt(m, r) {
      let a = m.get(r.ai)
      if (!a) { a = { cant: 0, skus: new Map() }; m.set(r.ai, a) }
      a.cant += r.cant
      const k = `${r.col}|${r.tal}`
      a.skus.set(k, (a.skus.get(k) ?? 0) + r.cant)
    }
    // tope de detalle por tabla (sin filtros el detalle completo pesa ~1 MB): pasado el tope, arts = null y la pantalla pide filtrar
    const DETALLE_MAX = 400
    const usado = { n: 0 }
    const listaArts = (m, cupo) => {
      if (cupo.n + m.size > DETALLE_MAX) return null
      cupo.n += m.size
      return listaArtsTodos(m)
    }
    const listaArtsTodos = (m) => [...m.entries()].sort((a, b) => b[1].cant - a[1].cant).map(([ai, a]) => ({
      art: arts[ai], nom: info(ai)[0], cant: a.cant,
      skus: [...a.skus.entries()].map(([k, cant]) => { const [col, tal] = k.split('|'); return { col, tal, cant } })
        .sort((x, y) => x.col.localeCompare(y.col) || ordenTalle(x.tal, y.tal)),
    }))
    const porNro = (filas) => {
      const m = new Map()
      for (const r of filas) {
        if (!pasa(r)) continue
        const k = `${r.nro}|${r.f}`
        let x = m.get(k)
        if (!x) { x = { f: r.f, nro: r.nro, cant: 0, arts: new Map() }; m.set(k, x) }
        x.cant += r.cant
        sumarArt(x.arts, r)
      }
      const l = [...m.values()].sort(desc)
      const cupo = { n: 0 }
      return { total: l.reduce((t, x) => t + x.cant, 0), n: l.length, filas: l.slice(0, COMPRAS_SV_FILAS).map((x) => ({ ...x, arts: listaArts(x.arts, cupo) })) }
    }
    return {
      estado: 'listo', leido: new Date(d.en).toISOString(),
      pedidos: {
        total: { ped: listaOc.reduce((t, o) => t + o.ped, 0), pend: listaOc.reduce((t, o) => t + o.pend, 0) }, n: listaOc.length,
        filas: listaOc.slice(0, COMPRAS_SV_FILAS).map((o) => ({ ...o, skus: o.skus.slice(0, 300) })),
      },
      remitos: {
        total: [...bases.values()].reduce((t, b) => t + b.cant, 0),
        bases: [...bases.values()].sort((a, b) => b.cant - a.cant).map((b) => ({
          base: b.base, cant: b.cant,
          fechas: [...b.fechas.values()].sort(desc).slice(0, COMPRAS_SV_FILAS).map((x) => ({ ...x, arts: listaArts(x.arts, usado) })),
        })),
      },
      cancel: porNro(d.cancel),
      fallas: porNro(d.fallas),
    }
  }

  const DIMS_SV = ['local', 'prov', 'mat', 'col', 'grupo', 'tal', 'gen', 'flia', 'linea', 'temp']
  /**
   * accion 'stock_venta' (Compras > Stock y venta, páginas VENTAS/STOCK, STOCK y VENTA DETALLADO del PBI):
   * stock de hoy + tránsito (foto de stock, todas las bases salvo las congeladas) contra la venta en unidades del período,
   * por local, proveedor, material, color, grupo, talle, género, familia, línea y temporada, y por artículo › color › talle.
   * body: { desde, hasta, filtros, camino, buscar, top, sel, orden: { campo: 'venta'|'stock', asc } (solo tabla de artículos) }
   *   sel: { dim: [cods] } lo tildado en las tarjetas (como el filtro cruzado del PBI): los KPIs y la tabla de artículos
   *   respetan todo lo tildado; cada tarjeta respeta lo tildado en las OTRAS, así la tocada sigue mostrando todos sus valores.
   *   sel.art: artículos tildados en la tabla (filtran KPIs y tarjetas; la tabla sigue mostrando todos, con los tildados siempre).
   * -> { estado: 'calculando' } | { estado: 'listo', kpis, por: { dim: [{cod, nom, stock, tra, unid, monto}] }, arts: [...], ... }
   */
  async function accionStockVenta(body) {
    await cargarDisco()
    await asegurarMaestro()
    const q = normalizar(body)
    for (const dd of rango(q.desde, q.hasta)) if (falta(dd)) prioridad.add(dd)
    if (prioridad.size) completar().catch(() => {})
    const x = foto(hoyDia())
    const f = await esperar(x)
    if (!f) return { estado: 'calculando', desde: new Date(x.en).toISOString() }
    const artOk = pruebaArt(q)
    const locOk = pruebaLocal(q)
    const buscar = txt(body?.buscar).toUpperCase().slice(0, 60)
    const top = Math.min(100000, Math.max(20, Number(body?.top) || 100)) // «Todos» manda 100000
    // selección de las tarjetas: [dim, Set(cods)] (valores de hasta 60 caracteres; '' = «sin dato»)
    const sel = [...DIMS_SV, 'art']
      .map((d) => [d, Array.isArray(body?.sel?.[d]) ? new Set(body.sel[d].map((v) => txt(v)).filter((v) => v.length <= 60).slice(0, 200)) : null])
      .filter(([, v]) => v && v.size)
    /** -1 = pasa toda la selección; índice en sel de la única dimensión que no pasa; -2 = no pasa dos o más */
    const fallaSel = (clave) => {
      let mal = -1
      for (let j = 0; j < sel.length; j++) {
        if (!sel[j][1].has(clave(sel[j][0]))) { if (mal >= 0) return -2; mal = j }
      }
      return mal
    }

    const por = Object.fromEntries(DIMS_SV.map((d) => [d, new Map()]))
    const fila = (d, k) => {
      let y = por[d].get(k)
      if (!y) { y = { stock: 0, tra: 0, unid: 0, monto: 0 }; por[d].set(k, y) }
      return y
    }
    const porArt = new Map() // ai -> { stock, tra, unid, monto, skus: Map(col|tal -> {...}) }
    const sku = (ai, col, tal) => {
      let a = porArt.get(ai)
      if (!a) { a = { ai, stock: 0, tra: 0, unid: 0, monto: 0, skus: new Map() }; porArt.set(ai, a) }
      const k = `${col}|${tal}`
      let s = a.skus.get(k)
      if (!s) { s = { col, tal, stock: 0, tra: 0, unid: 0, monto: 0 }; a.skus.set(k, s) }
      return [a, s]
    }
    const tot = { stock: 0, tra: 0, unid: 0, monto: 0 }
    // stock de hoy y tránsito
    for (let i = 0; i < f.n; i++) {
      if (!locOk[f.l[i]] || !artOk(f.a[i])) continue
      const st = f.hoy[i], tr = f.tra[i]
      if (!st && !tr) continue
      const inf = info(f.a[i])
      const col = cols[f.o[i]], tal = tals[f.t[i]]
      const clave = (d) => (d === 'local' ? locales[f.l[i]] : d === 'col' ? col : d === 'tal' ? tal : d === 'art' ? arts[f.a[i]] : inf[POS[d]])
      const mal = sel.length ? fallaSel(clave) : -1
      if (mal === -2) continue
      if (mal >= 0) {
        const d = sel[mal][0]
        if (d === 'art') { const [a, s] = sku(f.a[i], col, tal); a.stock += st; a.tra += tr; s.stock += st; s.tra += tr }
        else { const y = fila(d, clave(d)); y.stock += st; y.tra += tr }
        continue
      }
      for (const d of DIMS_SV) {
        const y = fila(d, clave(d)); y.stock += st; y.tra += tr
      }
      const [a, s] = sku(f.a[i], col, tal)
      a.stock += st; a.tra += tr; s.stock += st; s.tra += tr
      tot.stock += st; tot.tra += tr
    }
    // venta del período
    const faltan = recorrer(q.desde, q.hasta, artOk, locOk, (r, i) => {
      const cv = (d) => (d === 'art' ? arts[r.a[i]] : claveVenta(d, r, i))
      const mal = sel.length ? fallaSel(cv) : -1
      if (mal === -2) return
      if (mal >= 0) {
        const d = sel[mal][0]
        if (d === 'art') { const [a, s] = sku(r.a[i], cols[r.o[i]], tals[r.t[i]]); a.unid += r.c[i]; a.monto += r.m[i]; s.unid += r.c[i]; s.monto += r.m[i] }
        else { const y = fila(d, cv(d)); y.unid += r.c[i]; y.monto += r.m[i] }
        return
      }
      for (const d of DIMS_SV) { const y = fila(d, claveVenta(d, r, i)); y.unid += r.c[i]; y.monto += r.m[i] }
      const [a, s] = sku(r.a[i], cols[r.o[i]], tals[r.t[i]])
      a.unid += r.c[i]; a.monto += r.m[i]; s.unid += r.c[i]; s.monto += r.m[i]
      tot.unid += r.c[i]; tot.monto += r.m[i]
    })
    const salida = {}
    for (const d of DIMS_SV) {
      salida[d] = [...por[d].entries()]
        .map(([cod, y]) => ({ cod, nom: nombreDe(d, cod), stock: y.stock, tra: y.tra, unid: y.unid, monto: Math.round(y.monto) }))
        .filter((y) => y.stock || y.tra || y.unid)
        .sort((a, b) => (d === 'tal' ? ordenTalle(a.cod, b.cod) : (b.stock + b.tra + b.unid) - (a.stock + a.tra + a.unid)))
        // todas (hasta 600) para que el hub pueda ordenarlas por venta o stock, de mayor a menor o al revés (11/12/2026)
        .slice(0, d === 'tal' ? 200 : 600)
    }
    let lista = [...porArt.values()].filter((a) => a.stock || a.tra || a.unid)
    if (buscar) lista = lista.filter((a) => arts[a.ai].toUpperCase().includes(buscar) || info(a.ai)[0].toUpperCase().includes(buscar))
    const encontrados = lista.length
    // orden de la tabla: { campo: 'venta' | 'stock', asc } (por defecto más vendidos); se ordena antes del tope
    const ordCampo = body?.orden?.campo === 'stock' ? 'stock' : 'venta'
    const ordAsc = body?.orden?.asc === true
    const valor = (a) => (ordCampo === 'stock' ? a.stock + a.tra : a.unid)
    const otro = (a) => (ordCampo === 'stock' ? a.unid : a.stock + a.tra)
    lista = lista.sort((a, b) => (ordAsc ? valor(a) - valor(b) || otro(a) - otro(b) : valor(b) - valor(a) || otro(b) - otro(a)))
    // los artículos tildados siempre van, aunque queden fuera del top
    const artSel = sel.find(([d]) => d === 'art')?.[1]
    lista = [...lista.slice(0, top), ...(artSel ? lista.slice(top).filter((a) => artSel.has(arts[a.ai])) : [])]
    // Compras del artículo: filtros de artículo + todo lo tildado salvo locales (con color y talle del renglón)
    const selCompras = sel.filter(([d]) => d !== 'local')
    const compras = body?.compras === true
      ? await comprasStockVenta((r) => {
        if (!artOk(r.ai)) return false
        if (!selCompras.length) return true
        const inf = info(r.ai)
        return selCompras.every(([d, v]) => v.has(d === 'col' ? r.col : d === 'tal' ? r.tal : d === 'art' ? arts[r.ai] : inf[POS[d]]))
      }).catch((e) => ({ estado: 'error', error: e.message }))
      : undefined
    return {
      ...(compras ? { compras } : {}),
      estado: 'listo', desde: q.desde, hasta: q.hasta, stock_al: new Date(f.en).toISOString(), con_transito: f.tra.some((v) => v > 0),
      kpis: { stock: tot.stock, tra: tot.tra, unid: tot.unid, monto: Math.round(tot.monto) },
      por: salida,
      arts: lista.map((a) => ({
        cod: arts[a.ai], nom: info(a.ai)[0], prov: info(a.ai)[POS.prov], stock: a.stock, tra: a.tra, unid: a.unid, monto: Math.round(a.monto),
        skus: [...a.skus.values()].filter((s) => s.stock || s.tra || s.unid)
          .map((s) => ({ col: s.col, coln: nombreColor(s.col), tal: s.tal, stock: s.stock, tra: s.tra, unid: s.unid }))
          .sort((x1, x2) => x1.col.localeCompare(x2.col) || ordenTalle(x1.tal, x2.tal)),
      })),
      encontrados,
      faltan,
      fallidas: f.bases.filter((b) => { const l = localDe(b.base); return !b.ok && (!q.locales || q.locales.has(l)) && !q.excluir.has(l) })
        .map((b) => ({ base: localDe(b.base), error: b.error })),
      locales: [...locales].sort().map((l) => ({ cod: l, nom: NOMBRE_LOCAL[l] ?? '' })),
      ...(body?.opciones ? { opciones: await deps.opciones().catch(() => null) } : {}),
    }
  }

  /* ------------------------------ histórico de precios ------------------------------ */

  const SQL_PRECIOS = path.join(__dirname, 'sql', 'historico-precios.sql')
  const PRECIOS_DESDE = /^\d{4}-\d{2}-\d{2}$/.test(process.env.PUENTE_PRECIOS_DESDE ?? '') ? process.env.PUENTE_PRECIOS_DESDE : '2024-01-01'
  const PRECIOS_MS = 10 * 60_000
  const precios = new Map()

  async function leerPrecios() {
    const pool = await deps.conexionLarga()
    try {
      const r = await pool.request().input('desde', PRECIOS_DESDE).query(fs.readFileSync(SQL_PRECIOS, 'utf8'))
      const [filas = [], ls = []] = r.recordsets ?? []
      return {
        en: Date.now(),
        filas: filas.map((f) => ({ num: Number(f.num) || 0, fecha: txt(f.fecha), vig: txt(f.vig), hora: txt(f.hora), usr: txt(f.usr).toUpperCase(),
          art: txt(f.art).toUpperCase(), col: txt(f.col), tal: txt(f.tal), lista: txt(f.lista), ant: Number(f.ant) || 0, nue: Number(f.nue) || 0 })),
        listas: new Map(ls.map((l) => [txt(l.lista), txt(l.nombre)])),
      }
    } finally {
      await pool.close().catch(() => {})
    }
  }

  /**
   * accion 'historico_precios' (Compras > Histórico de precios, página HISTORICO DE PRECIOS del PBI).
   * body: { desde, hasta, listas[], usuarios[], filtros (tipificaciones y artículo), buscar, gran: 'sem'|'mes', top, forzar }
   */
  async function accionPrecios(body) {
    await asegurarMaestro()
    const x = cacheLectura(precios, 'todo', leerPrecios, body?.forzar === true ? 0 : PRECIOS_MS)
    const d = await esperar(x)
    if (!d) return { estado: 'calculando' }
    const q = normalizar({ ...body, hasta: hoyDia() })
    let desde = esDia(body?.desde) ? body.desde : sumarDia(hoyDia(), -89)
    let hasta = esDia(body?.hasta) ? body.hasta : hoyDia()
    if (desde < PRECIOS_DESDE) desde = PRECIOS_DESDE
    if (hasta < desde) hasta = desde
    const lista = (v) => (Array.isArray(v) ? new Set(v.map((s) => txt(s).toUpperCase()).filter(Boolean)) : new Set())
    const listas = lista(body?.listas), usuarios = lista(body?.usuarios)
    const buscar = txt(body?.buscar).toUpperCase().slice(0, 60)
    const gran = body?.gran === 'mes' ? 'mes' : 'sem'
    const top = Math.min(5000, Math.max(50, Number(body?.top) || 300))
    const artPasa = new Map()
    const pasaArt = (art) => {
      let ok = artPasa.get(art)
      if (ok != null) return ok
      const m = maestro.mapa?.get(art) ?? VACIO
      ok = true
      for (const k in q.filtros) if (!q.filtros[k].has(m[POS[k]])) { ok = false; break }
      if (ok && q.origen) ok = (q.origen === 'MITO') === esMito(m[POS.prov])
      if (ok && q.art.length) ok = q.art.some((p) => art.startsWith(p))
      if (ok && buscar) ok = art.includes(buscar) || m[POS.nombre].toUpperCase().includes(buscar)
      artPasa.set(art, ok)
      return ok
    }
    const sel = d.filas
    const elegidas = sel.filter((f) => f.fecha >= desde && f.fecha <= hasta && (!listas.size || listas.has(f.lista.toUpperCase())) &&
      (!usuarios.size || usuarios.has(f.usr)) && pasaArt(f.art))
    // opciones de usuarios y listas: del período, sin esos dos filtros
    const delPeriodo = sel.filter((f) => f.fecha >= desde && f.fecha <= hasta)
    const cuenta = (arr, k) => { const m = new Map(); for (const f of arr) m.set(f[k], (m.get(f[k]) ?? 0) + 1); return m }
    const optUsr = [...cuenta(delPeriodo, 'usr')].sort((a, b) => b[1] - a[1]).map(([cod, n]) => ({ cod, n }))
    const optLis = [...cuenta(delPeriodo, 'lista')].sort((a, b) => a[0].localeCompare(b[0])).map(([cod, n]) => ({ cod, nom: d.listas.get(cod) ?? '', n }))
    // KPIs
    // con precio antes y después (las altas no tenían precio; los «quitados» quedan en 0, típico de sacar una oferta)
    const conAnt = elegidas.filter((f) => f.ant > 0 && f.nue > 0)
    const pct = (f) => (f.nue - f.ant) / f.ant
    // mediana: un precio anterior casi en cero (ej. $1) daría aumentos de miles de % y arruinaría un promedio
    const mediana = (vals) => {
      if (!vals.length) return null
      const v = [...vals].sort((a, b) => a - b), m = v.length >> 1
      return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
    }
    const ultima = sel.reduce((u, f) => (!u || f.fecha > u.fecha || (f.fecha === u.fecha && f.hora > u.hora) ? f : u), null)
    // serie por semana (lunes) o mes
    const clave = (dia) => (gran === 'mes' ? `${dia.slice(0, 7)}-01` : sumarDia(dia, -((fecha(dia).getDay() + 6) % 7)))
    const serie = new Map()
    for (const f of elegidas) {
      const k = clave(f.fecha)
      let s = serie.get(k)
      if (!s) { s = { desde: k, n: 0, sumAnt: 0, sumNue: 0, pcts: [], altas: 0, quitados: 0, suben: 0, bajan: 0 }; serie.set(k, s) }
      s.n++
      if (f.ant > 0 && f.nue > 0) { s.sumAnt += f.ant; s.sumNue += f.nue; s.pcts.push(pct(f)); if (f.nue > f.ant) s.suben++; else s.bajan++ } else if (f.ant > 0) s.quitados++; else s.altas++
    }
    // por lista
    const porLista = new Map()
    for (const f of elegidas) {
      let y = porLista.get(f.lista)
      if (!y) { y = { lista: f.lista, nom: d.listas.get(f.lista) ?? '', n: 0, pcts: [], arts: new Set() }; porLista.set(f.lista, y) }
      y.n++; y.arts.add(f.art)
      if (f.ant > 0 && f.nue > 0) y.pcts.push(pct(f))
    }
    const orden = [...elegidas].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.hora.localeCompare(a.hora) || b.num - a.num || a.art.localeCompare(b.art))
    return {
      estado: 'listo', desde, hasta, desde_min: PRECIOS_DESDE, leido: new Date(d.en).toISOString(),
      kpis: {
        cambios: elegidas.length, arts: new Set(elegidas.map((f) => f.art)).size, mods: new Set(elegidas.map((f) => f.num)).size,
        altas: elegidas.filter((f) => f.ant <= 0).length, quitados: elegidas.filter((f) => f.ant > 0 && f.nue <= 0).length, suben: conAnt.filter((f) => f.nue > f.ant).length, bajan: conAnt.filter((f) => f.nue < f.ant).length,
        pct_med: mediana(conAnt.map(pct)),
      },
      ultima: ultima ? { fecha: ultima.fecha, hora: ultima.hora, usr: ultima.usr, num: ultima.num } : null,
      serie: [...serie.values()].sort((a, b) => a.desde.localeCompare(b.desde)).map((s) => ({
        desde: s.desde, n: s.n, altas: s.altas, quitados: s.quitados, suben: s.suben, bajan: s.bajan,
        ant: s.pcts.length ? Math.round(s.sumAnt / s.pcts.length) : null, nue: s.pcts.length ? Math.round(s.sumNue / s.pcts.length) : null, pct: mediana(s.pcts),
      })),
      listas: [...porLista.values()].sort((a, b) => b.n - a.n).map((y) => ({ lista: y.lista, nom: y.nom, n: y.n, arts: y.arts.size, pct: mediana(y.pcts) })),
      filas: orden.slice(0, top).map((f) => ({ ...f, nom: maestro.mapa?.get(f.art)?.[0] ?? '', lnom: d.listas.get(f.lista) ?? '' })),
      encontrados: orden.length,
      opciones_usuarios: optUsr,
      opciones_listas: optLis,
      ...(body?.opciones ? { opciones: await deps.opciones().catch(() => null) } : {}),
    }
  }

  /* ------------------------------ artículos vendidos (color y talle) ------------------------------ */

  function articulosVendidos(q, artOk, cmp, op) {
    const locOk = pruebaLocal(q)
    let viejos = 0
    for (const d of rango(q.desde, q.hasta)) if (dias.get(d)?.viejo) viejos++
    const porArt = new Map() // ai -> { monto, unid, comp, skus: Map(o*65536+t -> { o, t, monto, unid }) }
    recorrer(q.desde, q.hasta, artOk, locOk, (r, i) => {
      const ai = r.a[i]
      let x = porArt.get(ai)
      if (!x) { x = { ai, monto: 0, unid: 0, comp: 0, skus: new Map() }; porArt.set(ai, x) }
      x.monto += r.m[i]; x.unid += r.c[i]
      const k = r.o[i] * 65536 + r.t[i]
      let s = x.skus.get(k)
      if (!s) { s = { o: r.o[i], t: r.t[i], monto: 0, unid: 0 }; x.skus.set(k, s) }
      s.monto += r.m[i]; s.unid += r.c[i]
    })
    if (cmp) recorrer(cmp[0], cmp[1], artOk, locOk, (r, i) => {
      const x = porArt.get(r.a[i])
      if (x) x.comp += r.m[i]
    })
    let lista = [...porArt.values()]
    const total = { arts: lista.length, unid: 0, monto: 0 }
    for (const x of lista) { total.unid += x.unid; total.monto += x.monto }
    if (op.buscar) {
      lista = lista.filter((x) => arts[x.ai].toUpperCase().includes(op.buscar) || info(x.ai)[0].toUpperCase().includes(op.buscar) ||
        [...x.skus.values()].some((s) => nombreColor(cols[s.o]).toUpperCase().includes(op.buscar)))
    }
    const encontrados = lista.length
    lista = lista.sort((a, b) => (op.orden === 'monto' ? b.monto - a.monto : b.unid - a.unid || b.monto - a.monto)).slice(0, op.top)

    // stock de hoy por SKU en los locales elegidos (de la foto de stock más nueva); si no hay, se pide por detrás
    const f = fotoMasNueva()
    if (!f) foto(hoyDia())
    let stockSku = null
    if (f) {
      const locF = pruebaLocal(q)
      const quiero = new Set(lista.map((x) => x.ai))
      stockSku = new Map()
      for (let i = 0; i < f.n; i++) {
        if (!f.hoy[i] || !locF[f.l[i]] || !quiero.has(f.a[i])) continue
        const k = `${f.a[i]}|${cols[f.o[i]]}|${tals[f.t[i]]}`
        stockSku.set(k, (stockSku.get(k) ?? 0) + f.hoy[i])
      }
    }
    const stockArt = stockSku ? null : deps.stock()
    return {
      filas: lista.map((x) => {
        const skus = [...x.skus.values()]
          .map((s) => ({ col: cols[s.o], coln: nombreColor(cols[s.o]), tal: tals[s.t], unid: s.unid, monto: Math.round(s.monto),
            stock: stockSku ? stockSku.get(`${x.ai}|${cols[s.o]}|${tals[s.t]}`) ?? 0 : null }))
          .sort((a, b) => a.col.localeCompare(b.col) || ordenTalle(a.tal, b.tal))
        let st = null
        if (stockSku) { st = 0; for (const [k, v] of stockSku) if (k.startsWith(`${x.ai}|`)) st += v }
        else if (stockArt) st = stockArt.get(arts[x.ai]) ?? 0
        return { cod: arts[x.ai], nom: info(x.ai)[0], unid: x.unid, monto: Math.round(x.monto), comp: cmp ? Math.round(x.comp) : null, stock: st, skus }
      }),
      total: { arts: total.arts, unid: total.unid, monto: Math.round(total.monto) },
      encontrados,
      sin_talle: viejos, // días del período todavía sin color ni talle (se están releyendo)
      stock_sku: !!stockSku, // false = el stock es del artículo en todas las bases (todavía no hay foto por SKU)
      talles: [...new Set(lista.flatMap((x) => [...x.skus.values()].map((s) => tals[s.t])))].sort(ordenTalle),
    }
  }

  /**
   * Lo que suma Análisis unidades (body.unidades): vendidas y devueltas por separado, artículos distintos,
   * y el día de la semana del comparado. Todo de la venta guardada (sin ir al SQL).
   */
  function unidadesExtra(q, artOk, locOk, cmp) {
    const sumar = (a, b) => {
      const t = { vend: 0, dev: 0, arts: 0 }
      recorrer(a, b, artOk, locOk, (r, i) => {
        const c = r.c[i]
        if (c > 0) t.vend += c
        else t.dev -= c
      })
      // artículos con al menos una unidad neta en el período
      const neto = new Map()
      recorrer(a, b, artOk, locOk, (r, i) => { neto.set(r.a[i], (neto.get(r.a[i]) ?? 0) + r.c[i]) })
      for (const v of neto.values()) if (v > 0) t.arts++
      return t
    }
    let dowComp = null
    if (cmp) {
      const w = Array.from({ length: 7 }, () => ({ unid: 0, dias: 0 }))
      for (const d of rango(cmp[0] < DESDE_MIN ? DESDE_MIN : cmp[0], cmp[1])) {
        if (!dias.has(d)) continue
        const x = w[fecha(d).getDay()]
        x.unid += totales(d, d, artOk, locOk).unid; x.dias++
      }
      dowComp = w.map((x) => (x.dias ? Math.round(x.unid / x.dias) : 0))
    }
    return {
      kpis: { actual: sumar(q.desde, q.hasta), comp: cmp ? sumar(cmp[0] < DESDE_MIN ? DESDE_MIN : cmp[0], cmp[1]) : null },
      dow_comp: dowComp,
    }
  }

  /* ------------------------------ talles: venta y stock en el tiempo (Análisis unidades) ------------------------------ */

  const SQL_CIERRES_TALLE = path.join(__dirname, 'sql', 'stock-cierres-talle.sql')
  const cierresTalle = new Map()
  const TALLE_MIN_PART = 0.003 // talles con menos del 0,3 % de la venta y del stock van a «Otros»

  async function leerCierresTalle(desde) {
    const { filas, bases } = await leerPorBase(fs.readFileSync(SQL_CIERRES_TALLE, 'utf8'), { desde }, STOCK_FUERA)
    const n = filas.length
    const d = { desde, en: Date.now(), n, l: new Int16Array(n), a: new Int32Array(n), t: new Int32Array(n), b: new Int32Array(n), q: new Int32Array(n), bases }
    filas.forEach((f, i) => {
      d.l[i] = idxLocal(localDe(f.Tienda)); d.a[i] = idxArt(txt(f.art)); d.t[i] = idxTal(txt(f.tal))
      const b = txt(f.b)
      d.b[i] = esDia(b) ? diasEntre(desde, b) : -1
      d.q[i] = Number(f.q) || 0
    })
    return d
  }

  /**
   * accion 'analisis_talles' body: { desde, hasta, comparar, filtros, camino, dim: una de «Abrir por» (prov, mat, …, local, art; def. mat), cod, gran: 'mes'|'sem' }
   * -> { estado: 'listo', dim, cod, valores: [{ cod, unid }], talles: [...], puntos: [{ lab, desde, hasta, cierre, venta: [..], stock: [..] }],
   *      tabla: [{ tal, venta, comp, stock }], semanas } | { estado: 'calculando' }
   * Venta por talle (de la venta guardada) y stock por talle al cierre de cada mes / domingo del período desde..hasta
   * (si el período no llega a 2 meses va por semanas, y si no llega a 2 semanas, por días: «gran» devuelve la usada).
   * El stock sale de sql/stock-cierres-talle.sql (como stock-cierres.sql pero por talle).
   * Un valor por vez (cada material —remeras, pantalones, calzado— tiene sus talles); sin «cod» va el de más unidades del período.
   */
  async function accionTalles(body) {
    await cargarDisco()
    await asegurarMaestro()
    const q = normalizar(body)
    let gran = body?.gran === 'sem' ? 'sem' : 'mes'
    const hoy = hoyDia()
    const artBase = pruebaArt(q)
    const locOk = pruebaLocal(q)
    const cmp = comparado(q, q.desde, q.hasta)

    // valores del período (para el selector) y el elegido
    // «total»: todos los talles juntos (solo con los filtros de arriba), sin elegir un valor
    const dimT = body?.dim === 'total' ? 'total' : DIMS_TABLA.includes(body?.dim) ? body.dim : 'mat'
    const porValor = new Map()
    if (dimT !== 'total') recorrer(q.desde, q.hasta, artBase, locOk, (r, i) => {
      const l = claveDim(dimT, r, i)
      porValor.set(l, (porValor.get(l) ?? 0) + r.c[i])
    })
    const valores = [...porValor.entries()].filter(([, u]) => u > 0).sort((a, b) => b[1] - a[1]).slice(0, 300).map(([cod, unid]) => ({ cod, unid }))
    const pedido = txt(body?.cod).toUpperCase()
    const cod = pedido || valores[0]?.cod || ''
    const COD = String(cod).toUpperCase()
    const artOk = dimT === 'local' || dimT === 'total' ? artBase
      : dimT === 'art' ? (ai) => artBase(ai) && String(arts[ai]).toUpperCase() === COD
        : (ai) => artBase(ai) && info(ai)[POS[dimT]] === cod
    // con «local» el valor elegido es un local (los demás quedan afuera); se recalcula después de leer el stock (suma locales nuevos)
    const locDe = () => pruebaLocal(q).map((ok, li) => ok && (dimT !== 'local' || String(locales[li]).toUpperCase() === COD))
    let locT = locDe()

    // períodos: los del rango desde..hasta (meses; si son menos de 2, semanas; si son menos de 2, días)
    const recortar = (ini, fin) => ({ desde: ini < q.desde ? q.desde : ini, hasta: fin > q.hasta ? q.hasta : fin })
    const armar = (g) => {
      const out = []
      if (g === 'mes') {
        for (let ini = `${q.desde.slice(0, 8)}01`; ini <= q.hasta; ini = sumarMeses(ini, 1)) {
          out.push({ lab: `${MESES[Number(ini.slice(5, 7)) - 1]} ${ini.slice(2, 4)}`, ...recortar(ini, sumarDia(sumarMeses(ini, 1), -1)) })
        }
      } else if (g === 'sem') {
        for (let ini = sumarDia(q.desde, -((fecha(q.desde).getDay() + 6) % 7)); ini <= q.hasta; ini = sumarDia(ini, 7)) {
          const r = recortar(ini, sumarDia(ini, 6))
          out.push({ lab: `${r.desde.slice(8)}/${r.desde.slice(5, 7)}`, ...r })
        }
      } else {
        for (const dd of rango(q.desde, q.hasta)) out.push({ lab: `${dd.slice(8)}/${dd.slice(5, 7)}`, desde: dd, hasta: dd })
      }
      return out
    }
    let periodos = armar(gran)
    if (periodos.length < 2 && gran === 'mes') { gran = 'sem'; periodos = armar(gran) }
    if (periodos.length < 2) { gran = 'dia'; periodos = armar(gran) }

    // stock: una lectura desde 13 meses antes del mes en curso (o desde el mes de «desde», si es más viejo)
    const base13 = sumarMeses(`${hoy.slice(0, 8)}01`, -13)
    const desdeStock = `${q.desde.slice(0, 8)}01` < base13 ? `${q.desde.slice(0, 8)}01` : base13
    const x = cacheLectura(cierresTalle, desdeStock, () => leerCierresTalle(desdeStock), CIERRES_MS)
    const d = await esperar(x)
    if (!d) return { estado: 'calculando', desde: new Date(x.en).toISOString(), dim: dimT, cod, valores }
    locT = locDe()

    // venta por talle y período (más el período pedido y su comparado para la tabla)
    const ventaT = new Map() // ti -> Float64Array(periodos)
    const filaV = (ti) => { let v = ventaT.get(ti); if (!v) { v = new Float64Array(periodos.length); ventaT.set(ti, v) } return v }
    periodos.forEach((p, k) => {
      if (p.desde < DESDE_MIN) return
      recorrer(p.desde, p.hasta, artOk, locT, (r, i) => { filaV(r.t[i])[k] += r.c[i] })
    })
    const per = new Map(), perComp = new Map()
    recorrer(q.desde, q.hasta, artOk, locT, (r, i) => { per.set(r.t[i], (per.get(r.t[i]) ?? 0) + r.c[i]) })
    if (cmp) recorrer(cmp[0] < DESDE_MIN ? DESDE_MIN : cmp[0], cmp[1], artOk, locT, (r, i) => { perComp.set(r.t[i], (perComp.get(r.t[i]) ?? 0) + r.c[i]) })

    // stock por talle: hoy y movimientos por tramo
    const stockHoy = new Map()
    const movs = new Map() // ti -> Map(tramo -> q)
    for (let i = 0; i < d.n; i++) {
      if (!locT[d.l[i]] || !artOk(d.a[i])) continue
      const ti = d.t[i]
      if (d.b[i] < 0) stockHoy.set(ti, (stockHoy.get(ti) ?? 0) + d.q[i])
      else { let m = movs.get(ti); if (!m) { m = new Map(); movs.set(ti, m) } m.set(d.b[i], (m.get(d.b[i]) ?? 0) + d.q[i]) }
    }
    const stockAl = (ti, dia) => {
      let s = stockHoy.get(ti) ?? 0
      if (dia >= hoy) return s
      const idx = diasEntre(d.desde, dia)
      for (const [b, qq] of movs.get(ti) ?? []) if (b > idx) s -= qq
      return s
    }

    // talles: los que tienen venta o stock; los muy chicos a «Otros»
    const todos = new Set([...ventaT.keys(), ...stockHoy.keys(), ...movs.keys(), ...per.keys()])
    const totV = [...ventaT.values()].reduce((a, v) => a + v.reduce((x, y) => x + y, 0), 0) || 1
    const totS = [...stockHoy.values()].reduce((a, v) => a + Math.max(0, v), 0) || 1
    const grandes = [], chicos = []
    for (const ti of todos) {
      const v = (ventaT.get(ti) ?? []).reduce((a, x) => a + x, 0)
      const s = Math.max(0, stockHoy.get(ti) ?? 0)
      if (v / totV >= TALLE_MIN_PART || s / totS >= TALLE_MIN_PART) grandes.push(ti)
      else chicos.push(ti)
    }
    grandes.sort((a, b) => ordenTalle(tals[a], tals[b]))
    const grupos = grandes.map((ti) => ({ tal: tals[ti] || '(sin talle)', tis: [ti] }))
    if (chicos.length) grupos.push({ tal: `Otros (${chicos.length})`, tis: chicos, otros: true })

    const sumaG = (g, f) => g.tis.reduce((a, ti) => a + f(ti), 0)
    const puntos = periodos.map((p, k) => {
      const cierre = p.hasta >= hoy ? hoy : p.hasta
      const antes = p.hasta < desdeStock // sin movimientos tan viejos: no hay stock confiable
      return {
        lab: p.lab, desde: p.desde, hasta: p.hasta, cierre,
        venta: grupos.map((g) => (p.desde < DESDE_MIN ? null : Math.round(sumaG(g, (ti) => ventaT.get(ti)?.[k] ?? 0)))),
        stock: grupos.map((g) => (antes ? null : sumaG(g, (ti) => stockAl(ti, cierre)))),
      }
    })
    let viejos = 0
    for (const dd of rango(q.desde, q.hasta)) if (dias.get(dd)?.viejo) viejos++
    const ok = d.bases.filter((b) => b.ok)
    return {
      estado: 'listo', gran, dim: dimT, cod, valores, calculado: new Date(d.en).toISOString(),
      desde: q.desde, hasta: q.hasta, comparado: cmp ? { desde: cmp[0], hasta: cmp[1] } : null,
      semanas: (diasEntre(q.desde, q.hasta) + 1) / 7,
      talles: grupos.map((g) => g.tal),
      puntos,
      tabla: grupos.map((g) => ({
        tal: g.tal, otros: !!g.otros,
        venta: sumaG(g, (ti) => per.get(ti) ?? 0),
        comp: cmp ? sumaG(g, (ti) => perComp.get(ti) ?? 0) : null,
        stock: sumaG(g, (ti) => stockHoy.get(ti) ?? 0),
      })),
      sin_talle: viejos,
      fallidas: d.bases
        .filter((b) => { const l = localDe(b.base); return !b.ok && (!q.locales || q.locales.has(l)) && !q.excluir.has(l) })
        .map((b) => ({ base: localDe(b.base), error: b.error })),
      sin_historial: ok
        .filter((b) => { const l = localDe(b.base); return b.desde && (!q.locales || q.locales.has(l)) && !q.excluir.has(l) })
        .map((b) => ({ base: localDe(b.base), desde: b.desde })),
    }
  }

  async function accion(body) {
    await cargarDisco()
    await asegurarMaestro()
    const q = normalizar(body)
    const artOk = pruebaArt(q)
    const locOk = pruebaLocal(q)
    const cmp = comparado(q, q.desde, q.hasta)

    // días que hacen falta para esta pantalla: se piden primero
    const necesarios = [[q.desde, q.hasta]]
    if (cmp) necesarios.push(cmp)
    const pedir = (a, b) => { for (const d of rango(a < DESDE_MIN ? DESDE_MIN : a, b)) if (falta(d)) prioridad.add(d) }
    for (const [a, b] of necesarios) pedir(a, b)
    const faltanPeriodo = [...rango(q.desde, q.hasta)].filter((d) => !dias.has(d)).length
    const faltanComp = cmp ? [...rango(cmp[0] < DESDE_MIN ? DESDE_MIN : cmp[0], cmp[1])].filter((d) => !dias.has(d)).length : 0
    if (prioridad.size || pendientes().length) completar().catch(() => {})

    // KPIs
    const act = totales(q.desde, q.hasta, artOk, locOk)
    const ant = cmp ? totales(cmp[0], cmp[1], artOk, locOk) : null

    // Serie
    const serie = cubetas(q).map((c) => {
      const a = totales(c.desde, c.hasta, artOk, locOk)
      const cc = q.gran === 'anio' ? null : comparado(q, c.desde, c.hasta)
      const b = cc ? totales(cc[0], cc[1], artOk, locOk) : null
      return { lab: c.lab, desde: c.desde, hasta: c.hasta, dow: c.dow, monto: Math.round(a.monto), unid: a.unid, tickets: a.tickets,
        comp: b ? { monto: Math.round(b.monto), unid: b.unid, tickets: b.tickets } : null }
    })

    // Día de la semana (promedio por día calendario del período)
    const dow = Array.from({ length: 7 }, () => ({ monto: 0, tickets: 0, unid: 0, dias: 0 }))
    for (const d of rango(q.desde, q.hasta)) {
      const t = totales(d, d, artOk, locOk)
      const w = dow[fecha(d).getDay()]
      w.monto += t.monto; w.tickets += t.tickets; w.unid += t.unid; w.dias++
    }

    // Ticket promedio del año (1/1 hasta «hasta») contra el año anterior al mismo día. Sin apertura.
    const artSinCamino = pruebaArt(q, { conCamino: false })
    const locSinCamino = pruebaLocal(q, { conCamino: false })
    const y = q.hasta.slice(0, 4)
    const iniAnio = `${y}-01-01` < DESDE_MIN ? DESDE_MIN : `${y}-01-01`
    const anioAct = totales(iniAnio, q.hasta, artSinCamino, locSinCamino)
    const anioAnt = `${Number(y) - 1}-01-01` >= DESDE_MIN ? totales(`${Number(y) - 1}-01-01`, sumarAnios(q.hasta, -1), artSinCamino, locSinCamino) : null

    // Marcas vs Zimith / Captain Fin por año (sin período, sin origen, sin apertura)
    const artMarcas = pruebaArt(q, { conOrigen: false, conCamino: false })
    const marcas = []
    for (let yy = Number(DESDE_MIN.slice(0, 4)); yy <= Number(y); yy++) {
      let h = q.corte === 'dia' ? sumarAnios(q.hasta, yy - Number(y)) : `${yy}-12-31`
      if (h > q.hasta) h = q.hasta
      const ini = `${yy}-01-01` < DESDE_MIN ? DESDE_MIN : `${yy}-01-01`
      const x = { anio: yy, hasta: h, MITO: { unid: 0, monto: 0 }, MARCAS: { unid: 0, monto: 0 } }
      const falt = recorrer(ini, h, artMarcas, locSinCamino, (r, i) => {
        const g = esMito(info(r.a[i])[POS.prov]) ? x.MITO : x.MARCAS
        g.unid += r.c[i]; g.monto += r.m[i]
      })
      x.MITO.monto = Math.round(x.MITO.monto); x.MARCAS.monto = Math.round(x.MARCAS.monto)
      x.faltan = falt
      marcas.push(x)
    }

    const redondo = (t) => (t ? { monto: Math.round(t.monto), unid: t.unid, tickets: t.tickets } : null)
    const part = participacion(q, artOk, locOk)
    const out = {
      part,
      canal: canalPorMes(q, artSinCamino),
      locmat: localPorMaterial(q, artOk, locOk),
      estado: 'listo',
      desde: q.desde, hasta: q.hasta, ayer: ayer(), desde_min: DESDE_MIN,
      comparado: cmp ? { desde: cmp[0], hasta: cmp[1] } : null,
      kpis: { actual: redondo(act), comp: redondo(ant) },
      serie,
      anios: porAnio(artOk, locOk),
      dow: dow.map((w) => ({ monto: w.dias ? Math.round(w.monto / w.dias) : 0, tickets: w.dias ? Math.round(w.tickets / w.dias) : 0, unid: w.dias ? Math.round(w.unid / w.dias) : 0, dias: w.dias })),
      tabla: { dim: q.dim, filas: tabla(q, artOk, locOk, cmp), stock: !!deps.stock() && q.dim !== 'local' },
      anio: { desde: iniAnio, hasta: q.hasta, actual: redondo(anioAct), comp: anioAnt ? redondo(anioAnt) : null },
      marcas,
      faltan: { periodo: faltanPeriodo, comparado: faltanComp },
      carga: { ...carga, pendientes: pendientes().length, sin_talle: [...dias.values()].filter((r) => r.viejo).length },
      maestro: maestro.en ? new Date(maestro.en).toISOString() : null,
      locales: [...locales].sort().map((l) => ({ cod: l, nom: NOMBRE_LOCAL[l] ?? '' })),
    }
    if (body?.unidades) out.uni = unidadesExtra(q, artOk, locOk, cmp)
    if (body?.arts) {
      const a = body.arts
      out.articulos = articulosVendidos(q, artOk, cmp, {
        orden: a.orden === 'monto' ? 'monto' : 'unid',
        top: Math.min(MAX_ARTS, Math.max(10, Number(a.top) || 50)),
        buscar: txt(a.buscar).toUpperCase().slice(0, 60),
      })
    }
    if (body?.opciones) out.opciones = await deps.opciones().catch(() => null)
    return out
  }

  /* ------------------------------ listado de artículos ------------------------------ */

  const SQL_LISTADO = path.join(__dirname, 'sql', 'listado-articulos.sql')
  const LISTADO_MS = 60 * 60_000
  const LISTADO_MAX = 25_000
  const listados = new Map()

  async function leerListado() {
    const pool = await deps.conexionLarga()
    try {
      const r = await pool.request().query(fs.readFileSync(SQL_LISTADO, 'utf8'))
      const [artsR = [], outR = [], ingR = [], pedR = []] = r.recordsets ?? []
      const arts = new Map()
      for (const f of artsR) arts.set(txt(f.art).toUpperCase(), [txt(f.nom), Number(f.precio) || 0, Number(f.publ) ? 1 : 0])
      return {
        en: Date.now(),
        arts,
        outlet: new Map(outR.map((f) => [txt(f.art).toUpperCase(), Number(f.precio) || 0])),
        ing: new Map(ingR.map((f) => [txt(f.art).toUpperCase(), [txt(f.dia), Number(f.cant) || 0]])),
        ped: new Map(pedR.map((f) => [txt(f.art).toUpperCase(), Number(f.cant) || 0])),
      }
    } finally {
      await pool.close().catch(() => {})
    }
  }

  /**
   * accion 'listado_articulos' (Compras > Listado de artículos): una fila por artículo con precio público, outlet,
   * tipificaciones, stock (todas las bases y las elegidas), venta en unidades de los últimos 12 y 7 meses (bases elegidas),
   * unidades en pedidos de compra de este año, último ingreso y total ingresado, temporada y publicado (web).
   * body: { filtros (tipificaciones, origen, locales, excluir, art), buscar, todos: bool (también sin stock ni movimiento),
   *         orden: { col: índice de la fila, desc }, top (máx. 25.000; se corta después de ordenar), forzar, opciones }
   * -> { estado: 'calculando' } | { estado: 'listo', filas: [[...]], encontrados, ... }
   *   fila: [cod, nom, precio, outlet, prov, mat, grupo, linea, anio, total, stock, v12, v7, ped, ultIng, cuanto, temp, publ, flia, gen]
   */
  async function accionListado(body) {
    await cargarDisco()
    await asegurarMaestro()
    const xl = cacheLectura(listados, 'todo', leerListado, body?.forzar === true ? 0 : LISTADO_MS)
    const xf = foto(hoyDia())
    const [l, f] = await Promise.all([esperar(xl), esperar(xf)])
    if (!l || !f) return { estado: 'calculando' }
    const q = normalizar(body)
    const a = ayer()
    const d12 = sumarDia(sumarAnios(a, -1), 1)
    const d7 = sumarDia(sumarMeses(a, -7), 1)
    const faltanDias = [...rango(d12, a)].filter((d) => falta(d))
    for (const d of faltanDias) prioridad.add(d)
    if (faltanDias.length) completar().catch(() => {})
    const desdeIng = `${Number(hoyDia().slice(0, 4)) - 2}-01-01`

    // universo: el maestro (todos los artículos de Dragon) + lo que tenga stock o venta y no esté
    for (const cod of maestro.mapa.keys()) idxArt(cod)
    const artOk = pruebaArt(q)
    const locOk = pruebaLocal(q, { conCamino: false })
    const n = arts.length
    const total = new Float64Array(n), stock = new Float64Array(n), v12 = new Float64Array(n), v7 = new Float64Array(n)
    for (let i = 0; i < f.n; i++) {
      const ai = f.a[i]
      if (!artOk(ai)) continue
      total[ai] += f.hoy[i]
      if (locOk[f.l[i]]) stock[ai] += f.hoy[i]
    }
    const faltan = recorrer(d12, a, artOk, locOk, (r, i, d) => {
      v12[r.a[i]] += r.c[i]
      if (d >= d7) v7[r.a[i]] += r.c[i]
    })

    const palabras = txt(body?.buscar).toUpperCase().split(/\s+/).filter(Boolean).slice(0, 8)
    const todos = body?.todos === true
    const top = Math.min(LISTADO_MAX, Math.max(50, Number(body?.top) || 3000))
    const filas = []
    let encontrados = 0
    const kpis = { arts: 0, total: 0, stock: 0, v12: 0, v7: 0, ped: 0 }
    for (let ai = 0; ai < n; ai++) {
      if (!artOk(ai)) continue
      const cod = arts[ai]
      const cu = cod.toUpperCase()
      const x = l.arts.get(cu)
      const inf = info(ai)
      const ing = l.ing.get(cu)
      const ped = l.ped.get(cu) ?? 0
      if (!todos && !total[ai] && !v12[ai] && !ped && !(ing && ing[0] >= desdeIng)) continue
      const nom = x?.[0] || inf[POS.nombre]
      if (palabras.length) {
        const t = `${cod} ${nom}`.toUpperCase()
        if (!palabras.every((p) => t.includes(p))) continue
      }
      encontrados++
      kpis.total += total[ai]; kpis.stock += stock[ai]; kpis.v12 += v12[ai]; kpis.v7 += v7[ai]; kpis.ped += ped
      filas.push([cod, nom, x?.[1] ?? 0, l.outlet.get(cu) ?? 0, inf[POS.prov], inf[POS.mat], inf[POS.grupo], inf[POS.linea], inf[POS.anio],
        total[ai], stock[ai], v12[ai], v7[ai], ped, ing?.[0] ?? '', ing?.[1] ?? 0, inf[POS.temp], x ? x[2] : 0, inf[POS.flia], inf[POS.gen]])
    }
    kpis.arts = encontrados
    // orden pedido (columna de la fila; 'dias' = último ingreso al revés) y recién ahí el tope
    const col = Number.isInteger(body?.orden?.col) && body.orden.col >= 0 && body.orden.col < 20 ? body.orden.col : 0
    const desc = body?.orden?.desc === true
    filas.sort((p, s) => {
      const x = p[col], y = s[col]
      const c = typeof x === 'number' ? x - y : x < y ? -1 : x > y ? 1 : 0
      return (desc ? -c : c) || (p[0] < s[0] ? -1 : 1)
    })
    filas.length = Math.min(filas.length, top)
    return {
      estado: 'listo', hoy: hoyDia(), ayer: a, d12, d7, desde_ing: desdeIng,
      datos_al: new Date(l.en).toISOString(), stock_al: new Date(f.en).toISOString(),
      kpis, filas, encontrados, faltan,
      fallidas: f.bases.filter((b) => !b.ok).map((b) => ({ base: localDe(b.base), error: b.error })),
      locales: [...locales].sort().map((c) => ({ cod: c, nom: NOMBRE_LOCAL[c] ?? '' })),
      ...(body?.opciones ? { opciones: await deps.opciones().catch(() => null) } : {}),
    }
  }

  /**
   * Para Ingresos que vuelan (ingresos-vuelan.js): renglones de venta de esos artículos entre dos días,
   * de la memoria (sin ir al SQL). -> { filas: [[dia, local, art, talle, cant]], faltan: [días sin leer] }
   */
  async function ventasDe(artsSet, desde, hasta) {
    await cargarDisco()
    const ids = new Set()
    for (const a of artsSet) { const i = artIdx.get(a); if (i != null) ids.add(i) }
    const filas = [], faltan = []
    for (const d of rango(desde, hasta)) {
      const r = dias.get(d)
      if (!r) { faltan.push(d); continue }
      for (let i = 0; i < r.n; i++) if (ids.has(r.a[i])) filas.push([d, locales[r.l[i]], arts[r.a[i]], tals[r.t[i]], r.c[i]])
    }
    return { filas, faltan }
  }
  /** Nombre, proveedor, línea, grupo y costo (lista Compra de INDOD) de un artículo, del maestro. */
  async function articuloInfo(art) {
    await asegurarMaestro()
    const m = maestro.mapa?.get(art) ?? VACIO
    const costo = maestro.costos.get(art)
    return { nombre: m[POS.nombre], prov: m[POS.prov], linea: m[POS.linea], grupo: m[POS.grupo], costo: costo > 0 ? costo : null }
  }

  /**
   * Para Planificación de compras (planificacion.js): por artículo, unidades vendidas en cada una de las
   * `semanas` semanas que terminan en `hasta`, monto (con IVA) y unidades de ese período, y el último día con
   * venta en toda la memoria (desde 2024). Cuentan los locales y MITO (mayorista); los depósitos y bases
   * internas (fuera) no, igual que «Solo locales» de Análisis ventas pero sumando el mayorista.
   * -> { semanas, desde, hasta, arts: Map(art -> { sem: number[], unid, monto, ult }), faltan: [días sin leer en el período] }
   */
  async function resumenVentas(hasta, semanas, fuera) {
    await cargarDisco()
    const desde = sumarDia(hasta, -(semanas * 7 - 1))
    const afuera = new Set(locales.map((l, i) => (fuera.has(l) ? i : -1)).filter((i) => i >= 0))
    const out = new Map()
    const faltan = []
    const fila = (a) => {
      let x = out.get(a)
      if (!x) { x = { sem: new Array(semanas).fill(0), unid: 0, monto: 0, ult: null }; out.set(a, x) }
      return x
    }
    for (const d of rango(desde, hasta)) if (!dias.has(d)) faltan.push(d)
    for (const [d, r] of dias) {
      if (d > hasta) continue
      const enPeriodo = d >= desde
      const k = enPeriodo ? Math.floor(diasEntre(desde, d) / 7) : -1
      for (let i = 0; i < r.n; i++) {
        if (afuera.has(r.l[i])) continue
        const c = r.c[i]
        if (!enPeriodo && c <= 0) continue
        const x = fila(arts[r.a[i]])
        if (c > 0 && (!x.ult || d > x.ult)) x.ult = d
        if (enPeriodo) { x.sem[k] += c; x.unid += c; x.monto += r.m[i] }
      }
    }
    return { semanas, desde, hasta, arts: out, faltan }
  }
  /**
   * Para Planificación por temporada (planificacion.js): venta de una ventana de días (por ejemplo el invierno
   * 2026: 01/03 a 30/09) de los artículos que pasan `artOk(art)`, en locales + MITO (sin las bases `fuera`).
   * -> { desde, hasta, meses: ['2026-03', ...], talles: [...] (ordenados), faltan: [días sin leer],
   *      arts: Map(art -> { unid, monto, mes: number[], tal: Map(idx de talle -> unid), pri, ult }) }
   * pri / ult = primer y último día con venta (unidades > 0) dentro de la ventana.
   */
  async function ventasVentana(desde, hasta, fuera, artOk) {
    await cargarDisco()
    const afuera = new Set(locales.map((l, i) => (fuera.has(l) ? i : -1)).filter((i) => i >= 0))
    const meses = []
    for (let m = desde.slice(0, 7) + '-01'; m.slice(0, 7) <= hasta.slice(0, 7); m = sumarMeses(m, 1)) meses.push(m.slice(0, 7))
    const mesIdx = new Map(meses.map((m, i) => [m, i]))
    const okArt = new Map() // idx de artículo -> bool (cache)
    const talUsados = new Map() // idx global de talle -> idx de salida (se reordena al final)
    const out = new Map()
    const faltan = []
    for (const d of rango(desde, hasta)) {
      const r = dias.get(d)
      if (!r) { faltan.push(d); continue }
      const k = mesIdx.get(d.slice(0, 7))
      for (let i = 0; i < r.n; i++) {
        if (afuera.has(r.l[i])) continue
        const ai = r.a[i]
        let ok = okArt.get(ai)
        if (ok === undefined) { ok = !!artOk(arts[ai]); okArt.set(ai, ok) }
        if (!ok) continue
        const art = arts[ai]
        let x = out.get(art)
        if (!x) { x = { unid: 0, monto: 0, mes: new Array(meses.length).fill(0), tal: new Map(), pri: null, ult: null }; out.set(art, x) }
        const c = r.c[i]
        x.unid += c
        x.monto += r.m[i]
        x.mes[k] += c
        const t = tals[r.t[i]] ?? ''
        if (t) {
          if (!talUsados.has(r.t[i])) talUsados.set(r.t[i], -1)
          x.tal.set(r.t[i], (x.tal.get(r.t[i]) ?? 0) + c)
        }
        if (c > 0) {
          if (!x.pri || d < x.pri) x.pri = d
          if (!x.ult || d > x.ult) x.ult = d
        }
      }
    }
    // talles ordenados de chico a grande; los de cada artículo pasan a ese índice
    const orden = [...talUsados.keys()].sort((a, b) => ordenTalle(tals[a], tals[b]))
    const nuevo = new Map(orden.map((g, i) => [g, i]))
    for (const x of out.values()) {
      const t = new Map()
      for (const [g, u] of x.tal) t.set(nuevo.get(g), u)
      x.tal = t
    }
    return { desde, hasta, meses, talles: orden.map((g) => tals[g]), arts: out, faltan }
  }
  const nombreArticulo = (art) => maestro.mapa?.get(art) ?? null
  const nombreProveedor = async () => { await asegurarMaestro(); return maestro }

  return { accion, accionStock, accionCierres, accionTalles, accionHorario, accionSupervisores, accionComparativo, accionStockVenta, accionPrecios, accionListado, iniciar, completar, ventasDe, articuloInfo, resumenVentas, ventasVentana, asegurarMaestro, nombreArticulo, costoArticulo: (a) => maestro.costos.get(a) ?? null }
}

module.exports = { crear, localDe }
