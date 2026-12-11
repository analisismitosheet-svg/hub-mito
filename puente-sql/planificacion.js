/**
 * PLANIFICACIÓN DE COMPRAS (hub: Compras > Planificación de compras). SOLO LECTURA.
 *
 *   accion 'planificacion_compras' body: { forzar?: true (vuelve a pedir el stock valorizado) }
 *   -> { estado: 'listo', columnas, filas: [[...], ...], proveedores: [{cod, nombre}], stock_en, venta_desde, venta_hasta, faltan_dias, ... }
 *    | { estado: 'calculando' } (el stock valorizado se está leyendo: la pantalla vuelve a preguntar)
 *
 * El puente solo junta los datos por artículo; cobertura, stock de seguridad, punto de pedido, cantidad
 * sugerida, prioridad, sobrestock y obsoletos los calcula la pantalla con el lead time y MOQ de cada
 * proveedor (tabla compras_proveedor_param del hub) y los parámetros que elija el comprador.
 *
 * De dónde sale cada columna:
 *   stock, transito, costo, proveedor: último Stock valorizado (todas las bases que lee esa pantalla;
 *     stock = unidades > 0 de la COMB + tránsito; costo = lista de costo). Se renueva si tiene más de 1 h.
 *   sem (12 semanas), unid, monto: memoria de Análisis ventas (días cerrados hasta ayer), locales + MITO
 *     mayorista, sin depósitos ni bases internas. monto con IVA; la pantalla saca el precio neto ÷ 1,21.
 *   ult: último día con venta (memoria desde 2024; null = no vendió desde entonces).
 *   nombre, linea, grupo: maestro de artículos de Análisis ventas.
 *
 *   accion 'planificacion_compras' body: { temporada: { desde, hasta, temps: ['3'] } }  (Planificación por temporada)
 *   -> { estado: 'listo', modo: 'temporada', columnas, filas, meses, talles, nombres, ... }
 *   Venta real de la ventana (por ejemplo el invierno 2026: 01/03 a 30/09) de los artículos de esas temporadas
 *   del maestro (1 Verano, 2 Continuo, 3 Invierno, 4 Primavera; cualquier año de colección), por mes y talle, y
 *   el stock de hoy de esos artículos. La compra para la próxima temporada la calcula la pantalla.
 */
const memoria = require('./memoria-ia')
const SEMANAS = 12
const STOCK_MS = 3_600_000
const ESPERA_MS = 20_000
// depósitos y bases internas: no son venta al público ni al mayorista (las mismas de «Solo locales», menos MITO)
const FUERA = new Set(['POLO52', 'INDO', 'INDOD', 'TX-POLO', 'FABRICA', 'CENTRALD', 'NOMED', 'OUTLETD'])
const EXCLUIR = /^REDO/ // redondeos (y las bolsas por nombre)

const txt = (v) => (v == null ? '' : String(v).trim())
const esDia = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s ?? ''))
const TEMPS = new Set(['0', '1', '2', '3', '4'])
const MAX_VENTANA_DIAS = 400

/** Nombres de proveedor, material, línea, grupo y temporada (filtros del Reparto manual, guardados por reparto.js). */
function nombres() {
  const d = memoria.leer('reparto-opciones')
  const op = d?.datos ?? d ?? {}
  const out = {}
  for (const k of ['prov', 'mat', 'linea', 'grupo', 'temp']) {
    out[k] = Object.fromEntries((Array.isArray(op[k]) ? op[k] : []).filter((x) => x?.nom).map((x) => [txt(x.cod), txt(x.nom)]))
  }
  return out
}

function crear(deps) {
  async function accion(body) {
    let st = deps.stock()
    const viejo = !st.datos || Date.now() - (st.en || 0) > STOCK_MS
    if (body?.forzar === true || viejo) {
      const prom = deps.refrescarStock(body?.forzar === true)
      if (!st.datos) {
        await Promise.race([prom, new Promise((ok) => setTimeout(ok, ESPERA_MS))])
        st = deps.stock()
        if (!st.datos) return { estado: 'calculando' }
      }
    }
    await deps.asegurarMaestro()
    if (body?.temporada) return temporada(body.temporada, st)
    const hasta = deps.diaLocal(1) // ayer: el último día cerrado
    const ventas = await deps.resumenVentas(hasta, SEMANAS, FUERA)

    const columnas = ['art', 'nombre', 'prov', 'linea', 'grupo', 'stock', 'transito', 'costo', 'sem', 'unid', 'monto', 'ult']
    const filas = []
    const vistos = new Set()
    const fila = (art, s) => {
      const v = ventas.arts.get(art)
      const m = deps.nombreArticulo(art)
      if (/BOLSA/i.test(txt(s?.descripcion) || txt(m?.[0]))) return // bolsas: insumo, no se planifican acá
      const costo = s?.costo ?? deps.costoArticulo(art)
      filas.push([
        art, txt(s?.descripcion) || txt(m?.[0]), txt(s?.proveedor) || txt(m?.[1]), txt(m?.[5]), txt(m?.[8]),
        Math.round(Number(s?.unidades) || 0), Math.round(Number(s?.transito) || 0), costo > 0 ? Math.round(costo * 100) / 100 : null,
        v && v.unid !== 0 ? v.sem : null, v ? v.unid : 0, v ? Math.round(v.monto) : 0, v?.ult ?? null,
      ])
    }
    for (const s of st.datos.articulos ?? []) {
      const art = txt(s.articulo)
      if (!art || EXCLUIR.test(art) || vistos.has(art) || !(Number(s.unidades) > 0)) continue
      vistos.add(art)
      fila(art, s)
    }
    // vendió en las 12 semanas pero hoy no tiene stock en ninguna base (quiebre total)
    for (const [art, v] of ventas.arts) {
      if (vistos.has(art) || EXCLUIR.test(art) || !(v.unid > 0)) continue
      vistos.add(art)
      fila(art, null)
    }
    const proveedores = (st.datos.clasificaciones ?? []).filter((c) => c.tipo === 'prov').map((c) => ({ cod: txt(c.codigo), nombre: txt(c.nombre) }))
    return {
      estado: 'listo',
      actualizando: !!deps.stockEnCurso(),
      columnas, filas, proveedores,
      semanas: SEMANAS,
      stock_en: new Date(st.en).toISOString(),
      venta_desde: ventas.desde, venta_hasta: ventas.hasta, faltan_dias: ventas.faltan,
      fuera: [...FUERA],
    }
  }
  /** Planificación por temporada: venta de la ventana + stock de hoy, por artículo de esas temporadas. */
  async function temporada(t, st) {
    const ayer = deps.diaLocal(1)
    const desde = txt(t?.desde), hasta0 = txt(t?.hasta)
    if (!esDia(desde) || !esDia(hasta0)) throw new Error('Fechas de la temporada inválidas')
    const hasta = hasta0 > ayer ? ayer : hasta0
    if (desde > hasta) throw new Error('La temporada base todavía no empezó')
    if ((new Date(hasta) - new Date(desde)) / 86_400_000 > MAX_VENTANA_DIAS) throw new Error('La temporada base puede tener hasta 400 días')
    const temps = new Set((Array.isArray(t?.temps) ? t.temps : []).map(txt).filter((x) => TEMPS.has(x)))
    if (!temps.size) throw new Error('Elegí al menos una temporada')

    const maestroDe = (art) => deps.nombreArticulo(art)
    const ok = (art) => {
      const m = maestroDe(art)
      return !!m && temps.has(txt(m[3])) && !EXCLUIR.test(art) && !/BOLSA/i.test(txt(m[0]))
    }
    const v = await deps.ventasVentana(desde, hasta, FUERA, ok)
    const stock = new Map()
    for (const s of st.datos.articulos ?? []) {
      const art = txt(s.articulo)
      if (!art || stock.has(art) || !ok(art)) continue
      if (Number(s.unidades) > 0 || Number(s.transito) > 0) stock.set(art, s)
    }
    // [nombre, prov, mat, temp, anio, linea, flia, gen, grupo]
    const columnas = ['art', 'nombre', 'prov', 'mat', 'temp', 'anio', 'linea', 'gen', 'grupo', 'stock', 'transito', 'costo', 'unid', 'monto', 'mes', 'tal', 'pri', 'ult']
    const filas = []
    for (const art of new Set([...v.arts.keys(), ...stock.keys()])) {
      const x = v.arts.get(art)
      const s = stock.get(art)
      if (!s && !(x && x.unid > 0)) continue
      const m = maestroDe(art) ?? []
      const costo = s?.costo ?? deps.costoArticulo(art)
      filas.push([
        art, txt(s?.descripcion) || txt(m[0]), txt(m[1]) || txt(s?.proveedor), txt(m[2]), txt(m[3]), txt(m[4]), txt(m[5]), txt(m[7]), txt(m[8]),
        Math.round(Number(s?.unidades) || 0), Math.round(Number(s?.transito) || 0), costo > 0 ? Math.round(costo * 100) / 100 : null,
        x ? x.unid : 0, x ? Math.round(x.monto) : 0,
        x && x.unid ? x.mes : null,
        x && x.tal.size ? [...x.tal].filter(([, u]) => u > 0).flat() : null,
        x?.pri ?? null, x?.ult ?? null,
      ])
    }
    return {
      estado: 'listo', modo: 'temporada',
      actualizando: !!deps.stockEnCurso(),
      columnas, filas,
      meses: v.meses, talles: v.talles, nombres: nombres(),
      temps: [...temps], desde, hasta, faltan_dias: v.faltan,
      stock_en: new Date(st.en).toISOString(),
      fuera: [...FUERA],
    }
  }

  return { accion }
}

module.exports = { crear }
