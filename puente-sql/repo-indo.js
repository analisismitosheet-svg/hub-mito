'use strict'
/**
 * REPO DE INDO POR CORTE (lunes y jueves) — 10/12/2026.
 *
 * Antes Indo donaba en la cascada de todos los días, pero veía la repo recién el lunes (venta de
 * jueves a domingo) o el jueves (lunes a miércoles). Para entonces parte de ese stock ya se había
 * ido en otros remitos y le pedían cosas que no tenía. Ahora funciona como la repo de Mayorista:
 *
 *   - La cascada diaria corre SIN Indo (cascada.js, donante_principal.modo = 'corte'). Lo que los
 *     locales no cubren de cada día queda guardado en Supabase (indo_repo_falta).
 *   - El día de corte, después de la cascada, se suma lo guardado de los días del corte y se
 *     reparte con el stock de Dragon INDOD DE ESE MOMENTO, por prioridad de local (como el PASE 0
 *     de la cascada: sin quedarse con nada ni topes; no le manda a un local que ya tiene el SKU
 *     —«No recibe si ya tiene»— ni lo que le está llegando en tránsito).
 *   - Antes, lo que Indo todavía tiene pendiente de cortes anteriores se come el stock primero (lo
 *     más viejo primero). Un renglón pendiente que ya no tiene NADA de stock se marca ✕ Faltante
 *     automático («sin stock»): Indo no lo ve y no le cuenta como error suyo.
 *   - Stock = COCANT de DRAGONFISH_INDOD menos lo que Indo marcó ✓ Hecho hoy y todavía no tiene
 *     remito en Dragon (el 07/12 se tildó a las 09:57 y el remito se cargó a las 12:08).
 *
 * Funciones puras: programador.js les pasa los datos.
 */

const DIAS_CORTE = [1, 4] // lunes, jueves (getDay: 1 = lunes … 4 = jueves)

const txt = (v) => (v == null ? '' : String(v).trim())
const sku = (a, c, t) => `${txt(a)} ${txt(c)} ${txt(t)}`
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

/** ¿Hoy ('YYYY-MM-DD') es día de corte? */
const esDiaDeCorte = (hoy) => DIAS_CORTE.includes(new Date(`${hoy}T12:00:00`).getDay())

/**
 * @param d.faltas      [{ id, dia, base, articulo, color, talle, cantidad, descripcion, material }]
 *                      lo que quedó sin cubrir en las cascadas de los días del corte
 * @param d.pendientes  [{ id, lote_creado, destino, articulo, color, talle, cantidad }] renglones de
 *                      Indo pendientes (cortes anteriores sin terminar)
 * @param d.stockIndo   Map 'ART COLOR TALLE' → unidades (COCANT > 0 de DRAGONFISH_INDOD)
 * @param d.hechoSinRemito Map 'ART COLOR TALLE' → unidades tildadas hoy sin remito todavía
 * @param d.stockLocales Map 'BASE|ART COLOR TALLE' → stock del local (foto del DWH)
 * @param d.transito    Set 'BASE|ART COLOR TALLE' con algo en camino
 * @param d.params      parámetros de la cascada normalizados (prioridad, receptor_max, respetar_transito, donante_principal)
 */
function calcularRepoIndo(d) {
  const P = d.params
  const donante = P.donante_principal.bases[0] ?? 'INDOD'
  const PRIO = new Map(P.prioridad.map((b, i) => [b, i + 1]))
  const prio = (b) => PRIO.get(b) ?? 999

  // Stock que Indo tiene de verdad para repartir
  const stock = new Map()
  for (const [k, u] of d.stockIndo) if (u > 0) stock.set(k, u)
  let hechoSinRemito = 0
  for (const [k, u] of d.hechoSinRemito ?? []) {
    const tiene = stock.get(k) ?? 0
    const resta = Math.min(tiene, u)
    if (resta > 0) stock.set(k, tiene - resta)
    hechoSinRemito += Math.max(0, resta)
  }
  const stockInicial = new Map(stock)

  // 1) Lo pendiente de cortes anteriores: lo más viejo primero, después por prioridad de local
  const sinStock = []
  let pendienteCubierto = 0
  const pend = [...(d.pendientes ?? [])].sort(
    (a, b) => cmp(String(a.lote_creado), String(b.lote_creado)) || prio(a.destino) - prio(b.destino) || cmp(sku(a.articulo, a.color, a.talle), sku(b.articulo, b.color, b.talle)),
  )
  for (const r of pend) {
    const k = sku(r.articulo, r.color, r.talle)
    const tiene = stock.get(k) ?? 0
    if (tiene <= 0) {
      sinStock.push(r.id)
      continue
    }
    // Si alcanza para una parte, el renglón queda (Indo marca el resto como faltante si no aparece)
    const n = Math.min(tiene, r.cantidad)
    stock.set(k, tiene - n)
    pendienteCubierto += n
  }

  // 2) Lo nuevo: suma de lo que quedó sin cubrir en los días del corte, por local y SKU
  const necesidad = new Map()
  for (const f of d.faltas ?? []) {
    if (!(f.cantidad > 0)) continue
    const k = `${f.base}|${sku(f.articulo, f.color, f.talle)}`
    const x = necesidad.get(k)
    if (x) x.cantidad += f.cantidad
    else necesidad.set(k, { base: f.base, sku: sku(f.articulo, f.color, f.talle), articulo: txt(f.articulo), color: txt(f.color), talle: txt(f.talle), cantidad: f.cantidad, descripcion: f.descripcion, material: f.material })
  }
  const motivos = { transito: 0, ya_tiene: 0, sin_stock: 0 }
  const filas = []
  const orden = [...necesidad.values()].sort((a, b) => prio(a.base) - prio(b.base) || cmp(a.sku, b.sku))
  for (const n of orden) {
    if (P.respetar_transito && d.transito?.has(`${n.base}|${n.sku}`)) {
      motivos.transito += n.cantidad
      continue
    }
    if (P.receptor_max.activo && (d.stockLocales?.get(`${n.base}|${n.sku}`) ?? 0) >= P.receptor_max.valor) {
      motivos.ya_tiene += n.cantidad
      continue
    }
    const tiene = stock.get(n.sku) ?? 0
    const u = Math.min(tiene, n.cantidad)
    if (u < n.cantidad) motivos.sin_stock += n.cantidad - u
    if (u <= 0) continue
    stock.set(n.sku, tiene - u)
    filas.push({
      donante, receptor: n.base, articulo: n.articulo, color: n.color, talle: n.talle, sku: n.sku,
      cantidad: u, tipo: 'VENTA', descripcion: n.descripcion ?? null, material: n.material ?? null,
      pedido: n.cantidad, stock_donante: stockInicial.get(n.sku) ?? 0,
    })
  }

  // Control: nunca más de lo que hay
  const usado = new Map()
  for (const f of filas) usado.set(f.sku, (usado.get(f.sku) ?? 0) + f.cantidad)
  for (const [k, u] of usado) if (u > (stockInicial.get(k) ?? 0)) throw new Error(`Repo Indo: ${k} manda ${u} y hay ${stockInicial.get(k) ?? 0}`)

  const pedido = orden.reduce((s, n) => s + n.cantidad, 0)
  return {
    filas,
    unidades: filas.reduce((s, f) => s + f.cantidad, 0),
    pedido,
    no_cubierto: motivos,
    sin_stock_ids: sinStock,
    pendiente_cubierto: pendienteCubierto,
    hecho_sin_remito: hechoSinRemito,
  }
}

/** «261214 - REPO INDO 11 AL 13-12» (días de venta del corte) */
function nombreLoteIndo(hoy, dias) {
  const ds = [...dias].sort()
  const u = ds[ds.length - 1]
  const dd = (x) => x.slice(8, 10)
  const tramo = ds.length > 1 ? `${dd(ds[0])} AL ${dd(u)}-${u.slice(5, 7)}` : `${dd(u)}-${u.slice(5, 7)}`
  return `${hoy.slice(2, 4)}${hoy.slice(5, 7)}${hoy.slice(8, 10)} - REPO INDO ${tramo}`
}

module.exports = { calcularRepoIndo, nombreLoteIndo, esDiaDeCorte, DIAS_CORTE }
