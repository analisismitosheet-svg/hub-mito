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
 */
const SEMANAS = 12
const STOCK_MS = 3_600_000
const ESPERA_MS = 20_000
// depósitos y bases internas: no son venta al público ni al mayorista (las mismas de «Solo locales», menos MITO)
const FUERA = new Set(['POLO52', 'INDO', 'INDOD', 'TX-POLO', 'FABRICA', 'CENTRALD', 'NOMED', 'OUTLETD'])
const EXCLUIR = /^REDO/ // redondeos (y las bolsas por nombre)

const txt = (v) => (v == null ? '' : String(v).trim())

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
  return { accion }
}

module.exports = { crear }
