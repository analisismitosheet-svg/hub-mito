/**
 * Compras > Planificación de compras: datos del Puente SQL (accion 'planificacion_compras', puente-sql/planificacion.js)
 * por POST /api/sql/analisis-ventas { modo: 'plan', locales? } + MOQ / múltiplo / ofertas por proveedor (tabla
 * compras_proveedor_param; su columna lead_time ya no se usa: el 11/12/2026 se sacó, no le servía a Compras).
 * Todos los cálculos (cobertura, rotación, stock de seguridad, punto de pedido,
 * cantidad sugerida, prioridad, sobrestock, obsoletos) se hacen acá, al instante, con los parámetros elegidos.
 * Maqueta: mockups/compras-planificacion.html. Ver docs/mapa/Planificación de compras.md.
 */
import { supabase } from '@/lib/supabase'
import { postAnalisis } from './analisisVentas'

/* ------------------------------ datos ------------------------------ */

export interface ArticuloPlan {
  art: string; nombre: string; prov: string; linea: string; grupo: string
  stock: number // unidades (incluye tránsito)
  transito: number
  costo: number | null
  sem: number[] | null // unidades vendidas por semana (12, la última termina ayer)
  unid: number; monto: number // 12 semanas; monto con IVA
  ult: string | null // último día con venta (desde 2024)
  mat: string; temp: string; anio: string; flia: string; gen: string // tipificaciones de Dragon (filtros)
}
/** Filtros de siempre de Dragon (los del Reparto manual / Análisis ventas), por artículo. */
export type DimPlan = 'prov' | 'mat' | 'temp' | 'anio' | 'linea' | 'flia' | 'gen' | 'grupo'
export interface DatosPlan {
  estado: 'listo'
  actualizando: boolean
  articulos: ArticuloPlan[]
  proveedores: { cod: string; nombre: string }[]
  semanas: number
  stock_en: string
  venta_desde: string
  venta_hasta: string
  faltan_dias: string[]
  fuera: string[]
  nombres: Partial<Record<DimPlan, Record<string, string>>>
  locales: { cod: string; base: string }[] // locales con stock (filtro Locales)
  elegidos: string[] // locales con los que vino calculado (vacío = todos)
}
type Crudo = Omit<DatosPlan, 'articulos'> & { columnas: string[]; filas: unknown[][] }

export async function pedirPlanificacion(forzar = false, signal?: AbortSignal, locales: string[] = []): Promise<DatosPlan | { estado: 'calculando' }> {
  const r = await postAnalisis<Crudo | { estado: 'calculando' } | { estado?: string }>({ modo: 'plan', forzar, ...(locales.length ? { locales } : {}) }, signal)
  if (r.estado === 'calculando') return { estado: 'calculando' }
  if (r.estado !== 'listo' || !('filas' in r)) throw new Error('El Puente SQL no tiene la planificación de compras todavía: hay que reiniciarlo.')
  const i = Object.fromEntries(r.columnas.map((c, k) => [c, k])) as Record<string, number>
  const articulos = r.filas.map((f) => ({
    art: f[i.art] as string, nombre: f[i.nombre] as string, prov: f[i.prov] as string, linea: f[i.linea] as string, grupo: f[i.grupo] as string,
    stock: f[i.stock] as number, transito: f[i.transito] as number, costo: f[i.costo] as number | null,
    sem: f[i.sem] as number[] | null, unid: f[i.unid] as number, monto: f[i.monto] as number, ult: f[i.ult] as string | null,
    // un puente sin reiniciar no manda estas columnas: quedan vacías y los filtros no las ofrecen
    mat: i.mat == null ? '' : (f[i.mat] as string), temp: i.temp == null ? '' : (f[i.temp] as string), anio: i.anio == null ? '' : (f[i.anio] as string),
    flia: i.flia == null ? '' : (f[i.flia] as string), gen: i.gen == null ? '' : (f[i.gen] as string),
  }))
  const { columnas: _c, filas: _f, ...resto } = r
  return { ...resto, nombres: resto.nombres ?? {}, locales: resto.locales ?? [], elegidos: resto.elegidos ?? [], articulos }
}

export interface ParamProveedor {
  proveedor: string; moq: number | null; multiplo: number | null
  oferta: string | null; oferta_hasta: string | null; nota: string | null; updated_at?: string
}
export async function leerParamProveedores(): Promise<Map<string, ParamProveedor>> {
  if (!supabase) throw new Error('Supabase no está configurado.')
  const { data, error } = await supabase.from('compras_proveedor_param').select('*')
  if (error) throw new Error(error.message)
  return new Map((data as ParamProveedor[]).map((p) => [p.proveedor, p]))
}
export async function guardarParamProveedor(p: ParamProveedor): Promise<void> {
  if (!supabase) throw new Error('Supabase no está configurado.')
  const vacio = p.moq == null && p.multiplo == null && !p.oferta && !p.nota
  if (vacio) {
    const { error } = await supabase.from('compras_proveedor_param').delete().eq('proveedor', p.proveedor)
    if (error) throw new Error(error.message)
    return
  }
  const { error } = await supabase.from('compras_proveedor_param').upsert({
    proveedor: p.proveedor, moq: p.moq, multiplo: p.multiplo,
    oferta: p.oferta || null, oferta_hasta: p.oferta_hasta || null, nota: p.nota || null,
  })
  if (error) throw new Error(error.message)
}

/* ------------------------------ cálculo ------------------------------ */

export interface ParamsPlan {
  z: number // nivel de servicio (1,28 / 1,65 / 2,05)
  cubrir: number // días de venta que tiene que cubrir la compra (stock + tránsito + lo que se compra)
  critico: number // crítico si la cobertura es menor a estos días
  sobre: number // sobrestock si cobertura > días
  obs: number // obsoleto si sin venta > días
  agotado: number // en 0 y sin venta hace más de estos días: agotado viejo (fin de temporada o discontinuado), no se sugiere comprar
}
export const PARAMS_PLAN: ParamsPlan = { z: 1.65, cubrir: 45, critico: 15, sobre: 120, obs: 90, agotado: 28 }

export type EstadoPlan = 'quiebre' | 'critico' | 'reponer' | 'ok' | 'sobre' | 'obsoleto'
export type Prioridad = 'P1' | 'P2' | 'P3' | 'NO' | 'LIQ'
export const ESTADOS: Record<EstadoPlan, [string, string]> = {
  quiebre: ['Quiebre', 'bg-rose-500/25 text-rose-300'],
  critico: ['Crítico', 'bg-rose-500/20 text-rose-300'],
  reponer: ['Reponer', 'bg-amber-500/20 text-amber-300'],
  ok: ['OK', 'bg-emerald-500/15 text-emerald-300'],
  sobre: ['Sobrestock', 'bg-sky-500/20 text-sky-300'],
  obsoleto: ['Obsoleto', 'bg-fuchsia-500/20 text-fuchsia-300'],
}
export const PRIOS: Record<Prioridad, [string, string]> = {
  P1: ['P1 · hoy', 'bg-rose-500 text-white'],
  P2: ['P2 · esta semana', 'bg-amber-500 text-slate-900'],
  P3: ['P3 · planificar', 'bg-sky-500/80 text-white'],
  NO: ['No comprar', 'bg-surface2 text-sub'],
  LIQ: ['Liquidar', 'bg-fuchsia-500/80 text-white'],
}
const RANGO: Record<Prioridad, number> = { P1: 0, P2: 1, P3: 2, NO: 3, LIQ: 4 }

export interface Fila extends ArticuloPlan {
  provNombre: string
  fisico: number // stock sin tránsito
  d: number // venta diaria (12 semanas)
  dEst: number // venta diaria estimada (sin las semanas en 0 de un quiebre)
  sd: number // desvío diario
  cob: number // días (Infinity sin venta)
  rot: number | null // vueltas por año
  moq: number | null; multiplo: number | null
  ss: number; rop: number
  q: number // cantidad sugerida (la corregida a mano si la hay)
  qCalc: number // la calculada, antes de ponerla en 0 por sobrestock, obsoleto, agotado viejo o dato roto
  agotadoViejo: boolean // en 0 y sin venta hace más de «agotado» días: hay que confirmar si se repone
  inv: number | null // inversión a costo
  precio: number | null // precio neto real (sin IVA)
  margen: number | null // margen bruto (0..1); null si no hay costo o el costo parece el precio de venta
  costoEsPrecio: boolean // la lista Compra tiene ≈ el precio de venta sin IVA (inversión sobreestimada)
  margenMes: number // $ de margen por mes
  capital: number // stock × costo
  tend: number // últimas 4 semanas vs primeras 4
  diasSinVenta: number | null
  estado: EstadoPlan
  abc: 'A' | 'B' | 'C'
  partes: { riesgo: number; margen: number; venta: number }
  score: number
  prio: Prioridad
  flags: [string, string][] // [título, detalle] de datos faltantes o inconsistentes
  redondeo: string
  motivo: string
  accion: string
  oferta: string | null
}

const diasEntre = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86_400_000)
const n0 = (n: number) => Math.round(n).toLocaleString('es-AR')
const n1 = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 1 })
const plata = (n: number) => (Math.abs(n) >= 1e6 ? `$ ${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M` : `$ ${n0(n)}`)

export function calcular(datos: DatosPlan, provs: Map<string, ParamProveedor>, p: ParamsPlan, manual: Record<string, number>): Fila[] {
  const nombres = new Map(datos.proveedores.map((x) => [x.cod, x.nombre]))
  const hoy = datos.venta_hasta
  const dias = datos.semanas * 7
  const filas: Fila[] = datos.articulos.map((a) => {
    const sem = a.sem ?? new Array(datos.semanas).fill(0)
    const d = Math.max(0, a.unid) / dias
    const media = a.unid / datos.semanas
    const sdSem = Math.sqrt(sem.reduce((t, x) => t + (x - media) ** 2, 0) / Math.max(1, datos.semanas - 1))
    const sd = sdSem / Math.sqrt(7)
    const pp = provs.get(a.prov)
    const fisico = Math.max(0, a.stock - a.transito)
    const cob = d > 0 ? a.stock / d : Infinity
    const ss = p.z * sd * Math.sqrt(p.cubrir)
    const rop = d * p.cubrir + ss
    // venta cortada por quiebre: la demanda real es la de las semanas con venta
    const ultimas = sem.slice(-3)
    const cortada = a.stock <= 0 && d > 0 && ultimas.every((x) => x <= 0)
    const conVenta = sem.filter((x) => x > 0)
    const dEst = cortada && conVenta.length ? conVenta.reduce((t, x) => t + x, 0) / conVenta.length / 7 : d
    let q = Math.max(0, dEst * p.cubrir + ss - a.stock)
    let redondeo = ''
    const moq = pp?.moq ?? null, mult = pp?.multiplo ?? null
    if (q > 0) {
      let r = Math.ceil(q)
      if (mult && mult > 1) r = Math.ceil(r / mult) * mult
      if (moq && r < moq) { r = moq; redondeo = `subió al MOQ (${moq})` } else if (mult && mult > 1 && r !== Math.ceil(q)) redondeo = `múltiplo de ${mult}`
      q = r
    }
    const precio = a.unid > 0 && a.monto > 0 ? a.monto / a.unid / 1.21 : null
    // precio real ÷ costo: en ~930 artículos de marcas la lista Compra (LISTA0) tiene el precio de venta sin IVA (cociente ≈ 1),
    // no un costo; ahí el margen no se puede medir. Por debajo de 0,8 el dato está mal y no se sugiere comprar.
    const cociente = precio && a.costo ? precio / a.costo : null
    const costoEsPrecio = cociente != null && cociente >= 0.8 && cociente < 1.05
    const margen = precio && a.costo && !costoEsPrecio ? (precio - a.costo) / precio : null
    const ini = sem.slice(0, 4).reduce((t, x) => t + x, 0), fin = sem.slice(-4).reduce((t, x) => t + x, 0)
    const tend = ini > 0 ? (fin - ini) / ini : fin > 0 ? 1 : 0
    const diasSinVenta = a.ult ? diasEntre(a.ult, hoy) : null
    const flags: [string, string][] = []
    if (a.costo == null && a.stock > 0) flags.push(['Sin costo', 'No tiene costo en la lista: no se puede valorizar ni medir el margen.'])
    if (margen != null && margen < 0) flags.push(['Costo mayor al precio', `Costo $ ${n0(a.costo ?? 0)} contra precio real $ ${n0(precio ?? 0)} sin IVA (cobra menos del 80 % del costo): lista de costo o precio mal cargado.`])
    if (costoEsPrecio) flags.push(['Costo ≈ precio de venta', `La lista Compra dice $ ${n0(a.costo ?? 0)} y se cobró $ ${n0(precio ?? 0)} sin IVA: parece el precio de venta, no el costo. Margen sin medir e inversión sobreestimada.`])
    if (cortada) flags.push(['Venta cortada por quiebre', 'Las últimas semanas en 0 son por falta de stock: se usó la venta de las semanas con stock.'])

    let estado: EstadoPlan
    if (a.stock > 0 && (diasSinVenta == null || diasSinVenta > p.obs)) estado = 'obsoleto'
    else if (a.stock <= 0) estado = 'quiebre'
    else if (cob < p.critico) estado = 'critico'
    else if (a.stock <= rop) estado = 'reponer'
    else if (cob > p.sobre) estado = 'sobre'
    else estado = 'ok'
    const datoRoto = margen != null && margen < 0
    const agotadoViejo = a.stock <= 0 && (diasSinVenta == null || diasSinVenta > p.agotado)
    if (agotadoViejo) flags.push(['Agotado hace tiempo', `Sin stock y sin venta hace ${diasSinVenta ?? 'más de'} días: fin de temporada o discontinuado. No se sugiere comprar hasta confirmar.`])
    const qFinal = manual[a.art] ?? (estado === 'sobre' || estado === 'obsoleto' || datoRoto || agotadoViejo ? 0 : q)
    const fila: Fila = {
      ...a, provNombre: nombres.get(a.prov) ?? '', fisico, d, dEst, sd, cob, rot: a.stock > 0 ? (d * 365) / a.stock : null,
      moq, multiplo: mult, ss, rop, q: qFinal, inv: a.costo ? qFinal * a.costo : null,
      precio, margen, costoEsPrecio, margenMes: precio && a.costo && !costoEsPrecio ? Math.max(0, precio - a.costo) * dEst * 30 : 0, capital: Math.max(0, a.stock) * (a.costo ?? 0),
      tend, diasSinVenta, estado, abc: 'C', partes: { riesgo: 0, margen: 0, venta: 0 }, score: 0, prio: 'NO',
      flags, redondeo, motivo: '', accion: '', oferta: pp?.oferta ? `${pp.oferta}${pp.oferta_hasta ? ` (hasta ${pp.oferta_hasta.slice(8, 10)}/${pp.oferta_hasta.slice(5, 7)})` : ''}` : null,
      qCalc: q, agotadoViejo,
    }
    return fila
  })
  // ABC por margen aportado y puntaje de prioridad
  const orden = [...filas].sort((a, b) => b.margenMes - a.margenMes)
  const total = orden.reduce((t, f) => t + f.margenMes, 0) || 1
  let acum = 0
  for (const f of orden) { acum += f.margenMes; f.abc = acum / total <= 0.7 ? 'A' : acum / total <= 0.9 ? 'B' : 'C' }
  const maxM = Math.max(1, ...filas.map((f) => f.margenMes)), maxD = Math.max(1e-9, ...filas.map((f) => f.dEst))
  for (const f of filas) {
    const riesgo = f.estado === 'quiebre' ? (f.agotadoViejo ? 0 : 1) : f.estado === 'critico' ? 0.85 : f.estado === 'reponer' ? 0.55 : 0
    const castigo = f.estado === 'sobre' || f.estado === 'obsoleto' ? 30 : 0
    f.partes = { riesgo: 45 * riesgo, margen: 35 * (f.margenMes / maxM), venta: 20 * (f.dEst / maxD) }
    f.score = Math.max(0, Math.round(f.partes.riesgo + f.partes.margen + f.partes.venta - castigo))
    if (f.estado === 'obsoleto') f.prio = 'LIQ'
    else if (f.estado === 'sobre') f.prio = f.cob > 2 * p.sobre ? 'LIQ' : 'NO'
    else if (f.q <= 0) f.prio = 'NO'
    // quiebre o crítico van a P1 si venden algo que importe (≥ 3 u. por mes); si no, manda el puntaje
    else if (((f.estado === 'quiebre' || f.estado === 'critico') && f.dEst * 30 >= 3) || f.score >= 60) f.prio = 'P1'
    else if (f.score >= 40) f.prio = 'P2'
    else f.prio = 'P3'
    f.motivo = motivo(f)
    f.accion = accion(f, p)
  }
  return filas.sort(porPrioridad)
}

export const porPrioridad = (a: Fila, b: Fila) => RANGO[a.prio] - RANGO[b.prio] || b.score - a.score || b.capital - a.capital

function motivo(f: Fila): string {
  const t = f.estado === 'quiebre' ? '' : f.tend > 0.25 ? ` Venta en subida (+${n0(f.tend * 100)} % últ. 4 sem).` : f.tend < -0.25 ? ` Venta en baja (${n0(f.tend * 100)} %).` : ''
  const cobT = f.cob === Infinity ? 'sin venta' : `${n0(f.cob)} días`
  switch (f.estado) {
    case 'quiebre': return f.agotadoViejo ? `Sin stock y sin venta hace ${f.diasSinVenta ?? 'mucho'} días (vendía ${n1(f.dEst)} u./día cuando había).` : f.dEst > 0 ? `Sin stock en ninguna base. Vendía ${n1(f.dEst)} u./día: se pierden ventas.` : 'Sin stock.'
    case 'critico': return `Cubre solo ${cobT}: se queda sin stock enseguida.${t}`
    case 'reponer': return `Stock + tránsito (${n0(f.stock)}) por debajo del punto de pedido (${n0(f.rop)}).${t}`
    case 'ok': return `Cobertura de ${cobT}, arriba del punto de pedido.${t}`
    case 'sobre': return `${cobT} de cobertura, rotación ${f.rot != null ? n1(f.rot) : '—'}x/año. ${plata(f.capital)} inmovilizados.${t}`
    case 'obsoleto': return f.diasSinVenta == null ? `No vendió desde 2024. ${plata(f.capital)} inmovilizados.` : `Última venta hace ${f.diasSinVenta} días. ${plata(f.capital)} inmovilizados.`
  }
}
function accion(f: Fila, p: ParamsPlan): string {
  if (f.margen != null && f.margen < 0 && f.q === 0 && f.estado !== 'sobre' && f.estado !== 'obsoleto') return `Corregir costo o precio en Dragon antes de comprar (necesitaría ${n0(f.qCalc)} u.).`
  if (f.estado === 'quiebre' && f.agotadoViejo && f.q === 0) return f.qCalc > 0 ? `Confirmar si se sigue trabajando; si se repone, serían ${n0(f.qCalc)} u.` : 'Confirmar si se discontinúa.'
  if (f.estado === 'quiebre') return f.q > 0 ? `Comprar ${n0(f.q)} u. ya; pedir entrega parcial urgente.` : 'Sin venta reciente: revisar si se discontinúa.'
  if (f.estado === 'critico') return `Comprar ${n0(f.q)} u.${f.transito > 0 ? ' y apurar el tránsito.' : '; mientras, transferir de locales con sobrante.'}`
  if (f.estado === 'reponer') return `Emitir OC por ${n0(f.q)} u. esta semana.`
  if (f.estado === 'ok') return f.oferta ? 'No hace falta ahora; ver la oferta del proveedor.' : 'No comprar. Revisar en el próximo ciclo.'
  if (f.estado === 'sobre') return f.cob > 2 * p.sobre ? 'Frenar compras y armar promo o transferir a locales que venden.' : `Frenar compras hasta bajar a ${p.sobre} días.`
  return 'Liquidar (outlet / 2x1) o devolver al proveedor.'
}
