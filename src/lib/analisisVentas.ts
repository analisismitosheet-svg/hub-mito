/**
 * Compras > Análisis ventas: tipos y llamada a /api/sql/analisis-ventas (→ Puente SQL, accion 'analisis_ventas').
 * El cálculo vive en puente-sql/analisis-ventas.js; acá solo se pide y se tipa.
 */
import { supabase } from '@/lib/supabase'
import type { OpcionFiltro } from '@/lib/reparto'

export type Comparar = 'anio' | 'anterior' | 'nada'
export type Gran = 'dia' | 'sem' | 'mes' | 'anio'
export type DimFiltro = 'prov' | 'mat' | 'temp' | 'anio' | 'linea' | 'flia' | 'gen' | 'grupo'
export type Dim = DimFiltro | 'local' | 'art'
export type Origen = '' | 'MITO' | 'MARCAS'

export interface Totales { monto: number; unid: number; tickets: number }
export interface PuntoSerie extends Totales { lab: string; desde: string; hasta: string; dow?: number; comp: Totales | null }
export interface FilaTabla {
  cod: string; nom: string; monto: number; unid: number; tickets: number; comp: number | null; stock: number | null
  comp_unid?: number | null // unidades del comparado (falta si el puente no está actualizado)
  dev?: number // unidades devueltas, en positivo
}
export interface AnioMarcas {
  anio: number
  hasta: string
  MITO: { unid: number; monto: number }
  MARCAS: { unid: number; monto: number }
  faltan: number
}

/** Cuadro «Artículos vendidos»: artículo con su apertura por color y talle. */
export interface SkuVendido { col: string; coln: string; tal: string; unid: number; monto: number; stock: number | null }
export interface ArtVendido { cod: string; nom: string; unid: number; monto: number; comp: number | null; stock: number | null; skus: SkuVendido[] }
export interface ArticulosVendidos {
  filas: ArtVendido[]
  total: { arts: number; unid: number; monto: number }
  encontrados: number
  sin_talle: number // días del período que todavía no tienen color ni talle (el puente los relee)
  stock_sku: boolean // false = stock del artículo en todas las bases (todavía no hay foto por SKU y local)
  talles: string[] // talles de los artículos mostrados, ya ordenados
}
export interface OpcionesArts { orden: 'unid' | 'monto'; top: number; buscar: string }

export interface Analisis {
  estado: 'listo'
  desde: string
  hasta: string
  ayer: string
  desde_min: string
  comparado: { desde: string; hasta: string } | null
  kpis: { actual: Totales; comp: Totales | null }
  serie: PuntoSerie[]
  /** Evolución año contra año (falta si el puente no está actualizado) */
  anios?: VentaAnio[]
  dow: { monto: number; tickets: number; unid: number; dias: number }[] // 0 = domingo
  tabla: { dim: Dim; filas: FilaTabla[]; stock: boolean }
  anio: { desde: string; hasta: string; actual: Totales; comp: Totales | null }
  marcas: AnioMarcas[]
  faltan: { periodo: number; comparado: number }
  carga: { leyendo: boolean; desde: string | null; hasta: string | null; error: string | null; pendientes: number; sin_talle?: number }
  maestro: string | null
  locales: { cod: string; nom: string }[]
  opciones?: Record<DimFiltro, OpcionFiltro[]> | null
  articulos?: ArticulosVendidos // falta si el puente no está actualizado
  // Lo replicado del Power BI INDONESIA (faltan si el puente no está actualizado)
  part?: Record<DimPart, FilaPart[]>
  canal?: MesCanal[]
  locmat?: LocMat
  /** Análisis unidades (pedido con unidades: true; falta si el puente no está actualizado) */
  uni?: {
    kpis: { actual: TotUnidades; comp: TotUnidades | null }
    dow_comp: number[] | null // unidades promedio por día de la semana del comparado (0 = domingo)
  }
}
export interface LocMat { mats: string[]; locales: { cod: string; nom: string }[]; celdas: [string, string, number, number][] }
export interface TotUnidades { vend: number; dev: number; arts: number }

/* ---------------- Talles (Análisis unidades) ---------------- */
/** cualquier dimensión de «Abrir por», o «total»: todos los talles juntos (solo con los filtros de arriba) */
export type DimTalles = Dim | 'total'
export interface FilaTalle { tal: string; otros: boolean; venta: number; comp: number | null; stock: number }
export type Talles =
  | { estado: 'calculando'; desde: string; dim: DimTalles; cod: string; valores: { cod: string; unid: number }[] }
  | {
      estado: 'listo'
      /** la usada: si el período no da 2 meses va por semanas, y si no da 2 semanas, por días */
      gran: 'mes' | 'sem' | 'dia'
      dim: DimTalles
      cod: string
      valores: { cod: string; unid: number }[]
      calculado: string
      desde: string
      hasta: string
      comparado: { desde: string; hasta: string } | null
      semanas: number
      talles: string[]
      puntos: { lab: string; desde: string; hasta: string; cierre: string; venta: (number | null)[]; stock: (number | null)[] }[]
      tabla: FilaTalle[]
      sin_talle: number
      fallidas: { base: string; error: string | null }[]
      sin_historial: { base: string; desde: string }[]
    }
export async function pedirTalles(
  p: Pick<PedidoAnalisis, 'desde' | 'hasta' | 'comparar' | 'filtros' | 'camino'> & { dim: DimTalles; cod: string; gran: 'mes' | 'sem' },
  signal?: AbortSignal,
): Promise<Talles> {
  const r = await postAnalisis<Talles & { estado?: string }>({ modo: 'talles', ...p }, signal)
  if (r.estado === 'calculando') return r
  if (r.estado !== 'listo' || !('puntos' in r)) throw new Error('El Puente SQL no tiene el cuadro de talles todavía: hay que reiniciarlo.')
  return r
}

/* ---------------- Evolución año contra año y stock al cierre vs venta ---------------- */
/** [monto, unidades, tickets]; null = ese mes/semana todavía no llegó */
export type TotAnio = [number, number, number] | null
export interface VentaAnio {
  anio: number
  hasta: string
  mes: TotAnio[] // 12
  sem: TotAnio[] // semanas ISO (52 o 53)
  /** solo el año actual: el mes/semana de ayer está a medias; «ant» = mismos días del año anterior */
  ant: { mes: TotAnio; sem: TotAnio } | null
  mes_parcial?: number | null
  sem_parcial?: number | null
}
export interface PuntoCierre {
  lab: string; desde: string; hasta: string; cierre: string
  stock: number; venta: number | null; parcial: boolean
  ant: { stock: number; venta: number | null } | null
}
export type Cierres =
  | { estado: 'calculando'; desde: string }
  | {
      estado: 'listo'
      anio: number
      gran: 'mes' | 'sem'
      calculado: string
      desde_min: string
      puntos: (PuntoCierre | null)[]
      fallidas: { base: string; error: string | null }[]
      sin_historial: { base: string; desde: string }[]
    }
export async function pedirCierres(
  p: Pick<PedidoAnalisis, 'filtros' | 'camino'> & { anio: number; gran: 'mes' | 'sem' },
  signal?: AbortSignal,
): Promise<Cierres> {
  const r = await postAnalisis<Cierres & { estado?: string }>({ modo: 'cierres', ...p }, signal)
  if (r.estado === 'calculando') return r
  if (r.estado !== 'listo' || !('puntos' in r)) throw new Error('El Puente SQL no tiene el stock al cierre todavía: hay que reiniciarlo.')
  return r
}

/* ---------------- Participación, canal y local × material ---------------- */
export type DimPart = 'local' | 'mat' | 'gen' | 'temp' | 'prov' | 'col'
export interface FilaPart { cod: string; nom: string; monto: number; unid: number; otros?: boolean }
export type Canal = 'LOC' | 'MAY' | 'POLO'
export interface MesCanal extends Record<Canal, { monto: number; unid: number }> { lab: string; desde: string; hasta: string; faltan: number }

/* ---------------- Rango horario ---------------- */
export type Horario =
  | { estado: 'calculando'; desde: string; hasta: string }
  | {
      estado: 'listo'
      desde: string
      hasta: string
      calculado: string
      recortado: boolean
      grid: [number, number, number, number][] // hora, día (0 = domingo), unidades, $
      locales: [string, number, number, number][] // local, hora, unidades, $
      dias: number[] // cuántos de cada día de la semana tiene el período
      nombres: Record<string, string>
      fallidas: { base: string; error: string | null }[]
    }
export const pedirHorario = (p: Pick<PedidoAnalisis, 'desde' | 'hasta' | 'filtros' | 'camino'>, signal?: AbortSignal) =>
  postAnalisis<Horario>({ modo: 'horario', ...p }, signal)

/* ---------------- Comparativo año contra año ---------------- */
export type DimComp = 'local' | 'mes' | 'sem' | 'mat' | 'prov' | 'linea' | 'grupo' | 'nada'
export interface FilaComp { k1: string; n1: string; k2: string; n2: string; unid: number; unidAnt: number; monto: number; montoAnt: number }
export interface Comparativo {
  estado: 'listo'
  desde: string
  hasta: string
  comp: { desde: string; hasta: string }
  f1: DimComp
  f2: DimComp
  filas: FilaComp[]
  cantidad: number
  total: { unid: number; unidAnt: number; monto: number; montoAnt: number }
  faltan: { periodo: number; comparado: number }
}
export const pedirComparativo = (p: Pick<PedidoAnalisis, 'desde' | 'hasta' | 'filtros' | 'camino'> & { f1: DimComp; f2: DimComp }, signal?: AbortSignal) =>
  postAnalisis<Comparativo>({ modo: 'comparativo', ...p }, signal)

/* ---------------- Stock y venta ---------------- */
export type DimSV = 'local' | 'prov' | 'mat' | 'col' | 'grupo' | 'tal' | 'gen' | 'flia' | 'linea' | 'temp'
/** lo que se puede tildar en Stock y venta: las tarjetas y los artículos de la tabla */
export type DimSelSV = DimSV | 'art'
/** orden de una visual de Stock y venta: por venta (unidades) o por stock + tránsito, de mayor a menor o al revés */
export interface OrdenSV { campo: 'venta' | 'stock'; asc: boolean }
export interface FilaSV { cod: string; nom: string; stock: number; tra: number; unid: number; monto: number }
export interface SkuSV { col: string; coln: string; tal: string; stock: number; tra: number; unid: number }
export interface ArtSV { cod: string; nom: string; prov: string; stock: number; tra: number; unid: number; monto: number; skus: SkuSV[] }
/** Bloque «Compras del artículo» de Stock y venta (pedidos de compra, ingresos, cancelaciones INDO y fallas) */
/** artículo dentro de un ingreso, cancelación o falla, con su color y talle */
export interface ArtMovSV { art: string; nom: string; cant: number; skus: { col: string; tal: string; cant: number }[] }
/** arts = null: sin detalle (demasiados artículos sin filtrar) */
export interface MovCompraSV { f: string; nro: string; cant: number; arts: ArtMovSV[] | null }
export interface OcSV {
  f: string; num: number; obs: string; prov: string; ped: number; pend: number
  skus: { art: string; col: string; tal: string; ped: number; pend: number }[]
}
export type ComprasSV =
  | { estado: 'calculando' }
  | { estado: 'error'; error: string }
  | {
      estado: 'listo'
      leido: string
      pedidos: { total: { ped: number; pend: number }; n: number; filas: OcSV[] }
      remitos: { total: number; bases: { base: string; cant: number; fechas: { f: string; cant: number; arts: ArtMovSV[] | null }[] }[] }
      cancel: { total: number; n: number; filas: MovCompraSV[] }
      fallas: { total: number; n: number; filas: MovCompraSV[] }
    }
export type StockVenta =
  | { estado: 'calculando'; desde: string }
  | {
      estado: 'listo'
      desde: string
      hasta: string
      stock_al: string
      con_transito: boolean
      kpis: { stock: number; tra: number; unid: number; monto: number }
      por: Record<DimSV, FilaSV[]>
      arts: ArtSV[]
      encontrados: number
      faltan: number
      fallidas: { base: string; error: string | null }[]
      locales: { cod: string; nom: string }[]
      opciones?: Record<DimFiltro, OpcionFiltro[]> | null
      /** solo si se pidió compras (pantalla de Compras) */
      compras?: ComprasSV
    }
export const pedirStockVenta = (
  p: Pick<PedidoAnalisis, 'desde' | 'hasta' | 'filtros' | 'camino'> & {
    buscar: string
    top: number
    opciones?: boolean
    /** lo tildado en las tarjetas: cada tarjeta respeta lo de las otras (filtro cruzado) */
    sel?: Partial<Record<DimSelSV, string[]>>
    /** sumar el bloque de compras (solo Compras › Stock y venta) */
    compras?: boolean
    /** orden de la tabla de artículos (se aplica antes del tope); por defecto más vendidos */
    orden?: OrdenSV
  },
  signal?: AbortSignal,
) => postAnalisis<StockVenta>({ modo: 'stock_venta', ...p }, signal)

/* ---------------- Histórico de precios ---------------- */
export interface FilaPrecio {
  num: number; fecha: string; vig: string; hora: string; usr: string; art: string; nom: string; col: string; tal: string
  lista: string; lnom: string; ant: number; nue: number
}
export type Precios =
  | { estado: 'calculando' }
  | {
      estado: 'listo'
      desde: string
      hasta: string
      desde_min: string
      leido: string
      kpis: { cambios: number; arts: number; mods: number; altas: number; quitados: number; suben: number; bajan: number; pct_med: number | null }
      ultima: { fecha: string; hora: string; usr: string; num: number } | null
      serie: { desde: string; n: number; altas: number; quitados: number; suben: number; bajan: number; ant: number | null; nue: number | null; pct: number | null }[]
      listas: { lista: string; nom: string; n: number; arts: number; pct: number | null }[]
      filas: FilaPrecio[]
      encontrados: number
      opciones_usuarios: { cod: string; n: number }[]
      opciones_listas: { cod: string; nom: string; n: number }[]
      opciones?: Record<DimFiltro, OpcionFiltro[]> | null
    }
export interface PedidoPrecios {
  desde: string
  hasta: string
  filtros: PedidoAnalisis['filtros']
  listas: string[]
  usuarios: string[]
  buscar: string
  gran: 'sem' | 'mes'
  top: number
  forzar?: boolean
  opciones?: boolean
}
export const pedirPrecios = (p: PedidoPrecios, signal?: AbortSignal) => postAnalisis<Precios>({ modo: 'precios', ...p }, signal)

/* ---------------- Listado de artículos ---------------- */
/** [cod, nom, precio público, outlet, prov, mat, grupo, línea, año, total stock, stock (bases elegidas), venta 12 meses,
 *   venta 7 meses, pedidos este año, último ingreso (YYYY-MM-DD o ''), total ingresado, temporada, publicado (1/0), familia, género] */
export type FilaListado = [string, string, number, number, string, string, string, string, string, number, number, number, number, number, string, number, string, number, string, string]
export type Listado =
  | { estado: 'calculando' }
  | {
      estado: 'listo'
      hoy: string
      ayer: string
      d12: string
      d7: string
      desde_ing: string
      datos_al: string
      stock_al: string
      kpis: { arts: number; total: number; stock: number; v12: number; v7: number; ped: number }
      filas: FilaListado[]
      encontrados: number
      faltan: number
      fallidas: { base: string; error: string | null }[]
      locales: { cod: string; nom: string }[]
      opciones?: Record<DimFiltro, OpcionFiltro[]> | null
    }
export const pedirListado = (
  p: {
    filtros: PedidoAnalisis['filtros']; buscar: string; todos: boolean; top: number
    /** col = posición en FilaListado (14 = último ingreso); el puente ordena antes de cortar en top */
    orden?: { col: number; desc: boolean }
    forzar?: boolean; opciones?: boolean
  },
  signal?: AbortSignal,
) => postAnalisis<Listado>({ modo: 'listado', ...p }, signal)

/* ---------------- Supervisores (Power BI SUPERVISORES) ---------------- */
/** [local, vendedor, artículo / material / «art|color|talle», promo, semana (índice de semanas), unidades, $, promos] */
/** [local, vendedor, clave, promo, semana (o día), unidades, monto, promos, tickets (solo nivel 'sku')] */
export type FilaSup = [string, string, string, string, number, number, number, number, number?]
export type Supervisores =
  | { estado: 'calculando'; desde: string; hasta: string }
  | {
      estado: 'listo'
      desde: string
      hasta: string
      recortado: boolean
      calculado: string
      nivel: 'art' | 'mat' | 'sku'
      filas: FilaSup[]
      semanas: string[]
      vendedores: Record<string, string>
      promos: Record<string, string>
      nombres: Record<string, string>
      /** con nivel 'sku': nombre de cada color */
      colores?: Record<string, string>
      /** con nivel 'sku': tickets de venta distintos por local y por 'local|vendedor' (para el ticket promedio) */
      tickets?: { loc: Record<string, number>; ven: Record<string, number> }
      /** 'dia' si el puente agrupó por día (pedido con por: 'dia'); un puente sin reiniciar no lo manda */
      por?: 'dia' | 'sem'
      fallidas: { base: string; error: string }[]
      opciones?: Record<DimFiltro, OpcionFiltro[]> | null
    }
export interface PedidoSupervisores {
  desde: string
  hasta: string
  filtros: PedidoAnalisis['filtros']
  /** 'art' = por artículo (zapas), 'mat' = por material (vendedores), 'sku' = artículo|color|talle de los que empiezan con pre */
  nivel: 'art' | 'mat' | 'sku'
  pre?: string
  /** 'fuera' = sin web ni pv 1 (vendedores), 'local' = la web (pv 39) como local «WEB» (zapas) */
  web: 'fuera' | 'local'
  /** 'dia' (pestaña Semanas): sin vendedor y la quinta columna es el día (0 = desde) en vez de la semana */
  por?: 'dia'
  opciones?: boolean
}
export const pedirSupervisores = (p: PedidoSupervisores, signal?: AbortSignal) =>
  postAnalisis<Supervisores>({ modo: 'supervisores', ...p }, signal)

export interface PedidoAnalisis {
  desde: string
  hasta: string
  comparar: Comparar
  gran: Gran
  dim: Dim
  camino: { dim: Dim; cod: string }[]
  corte: 'dia' | 'anio'
  filtros: Partial<Record<DimFiltro, string[]>> & { locales?: string[]; excluir?: string[]; origen?: Origen; art?: string }
  opciones?: boolean
  arts?: OpcionesArts
  unidades?: boolean // Análisis unidades
}

/* ---------------- Stock a una fecha ---------------- */
export type DimStock = 'local' | 'prov' | 'linea' | 'grupo' | 'art' | 'sku'
export interface PedidoStock {
  fecha: string
  dim: DimStock
  camino: PedidoAnalisis['camino']
  filtros: PedidoAnalisis['filtros']
  buscar: string
  top: number
}
export interface FilaStock {
  cod: string; col: string; tal: string; nom: string
  stock: number; hoy: number; ent: number; sal: number; ven: number // ent/sal/ven: movimientos después de la fecha, con signo
  valor: number; sin_costo: number
}
export type StockFecha =
  | { estado: 'calculando'; fecha: string; desde: string }
  | {
      estado: 'listo'
      fecha: string
      dim: DimStock
      calculado: string
      kpis: { stock: number; hoy: number; ent: number; sal: number; ven: number; valor: number; sin_costo: number }
      cantidad: number
      filas: FilaStock[]
      fallidas: { base: string; error: string | null }[]
      sin_historial: { base: string; desde: string }[]
      costos: boolean
    }

export async function postAnalisis<T>(cuerpo: unknown, signal?: AbortSignal): Promise<T> {
  if (!supabase) throw new Error('Supabase no está configurado.')
  const { data } = await supabase.auth.getSession()
  const t = data.session?.access_token
  if (!t) throw new Error('Sesión vencida: volvé a entrar.')
  const res = await fetch('/api/sql/analisis-ventas', {
    method: 'POST',
    headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
    signal,
  })
  const j = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (!res.ok || !j) throw new Error(j?.error ?? `Error ${res.status}`)
  return j
}

export const pedirAnalisis = (p: PedidoAnalisis, signal?: AbortSignal) => postAnalisis<Analisis>(p, signal)

export async function pedirStock(p: PedidoStock, signal?: AbortSignal): Promise<StockFecha> {
  const r = await postAnalisis<StockFecha & { estado?: string }>({ modo: 'stock', ...p }, signal)
  // un puente sin la acción nueva contesta el análisis de ventas de siempre
  if (r.estado !== 'listo' && r.estado !== 'calculando') throw new Error('El Puente SQL no tiene el stock a una fecha todavía: hay que reiniciarlo.')
  if (r.estado === 'listo' && !('filas' in r)) throw new Error('El Puente SQL no tiene el stock a una fecha todavía: hay que reiniciarlo.')
  return r
}

/** Orden de talles: letras de chico a grande, después números, después el resto (igual que el puente). */
const TALLES_LETRA = ['XXXS', 'XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', 'XXXXL', '4XL', '5XL']
export function ordenTalle(a: string, b: string) {
  const ia = TALLES_LETRA.indexOf(a), ib = TALLES_LETRA.indexOf(b)
  if (ia >= 0 || ib >= 0) return ia < 0 ? 1 : ib < 0 ? -1 : ia - ib
  const na = Number(a.replace(',', '.')), nb = Number(b.replace(',', '.'))
  const ea = a !== '' && isFinite(na), eb = b !== '' && isFinite(nb)
  if (ea && eb) return na - nb
  if (ea !== eb) return ea ? -1 : 1
  return a.localeCompare(b)
}

/** Último día del mes anterior a hoy (Córdoba). */
export function finMesPasado() {
  return sumarDias(`${hoy().slice(0, 8)}01`, -1)
}
export const hoyISO = () => hoy()

/** Depósitos, mayorista y bases que no son locales a la calle (afuera por defecto). */
export const NO_MINORISTAS = ['MITO', 'POLO52', 'INDO', 'INDOD', 'TX-POLO', 'FABRICA', 'CENTRALD', 'NOMED', 'OUTLETD']

export const TITULO_DIM: Record<Dim, string> = {
  prov: 'Proveedor', linea: 'Línea', grupo: 'Grupo', mat: 'Material', flia: 'Familia',
  temp: 'Temporada', anio: 'Año', gen: 'Género', local: 'Local', art: 'Artículo',
}
/** Orden de las pestañas «Abrir por» y a qué se abre una fila al tocarla. */
export const DIMS_TABLA: Dim[] = ['prov', 'linea', 'grupo', 'mat', 'flia', 'temp', 'anio', 'gen', 'local', 'art']
export const SIGUIENTE: Record<Dim, Dim | null> = {
  prov: 'linea', linea: 'grupo', grupo: 'art', mat: 'linea', flia: 'linea', temp: 'linea', anio: 'linea', gen: 'linea', local: 'prov', art: null,
}

const hoy = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Cordoba' })
export function sumarDias(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00`)
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString('sv-SE')
}
export const ayerISO = () => sumarDias(hoy(), -1)

export type Rapido = 'ayer' | 'semana' | 'mes' | 'mes_pasado' | 'anio' | '12m'
export const RAPIDOS: [Rapido, string][] = [
  ['ayer', 'Ayer'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['mes_pasado', 'Mes pasado'], ['anio', 'Este año'], ['12m', 'Últ. 12 meses'],
]
/** Rango de un botón rápido (siempre hasta ayer: el día de hoy no está cerrado). */
export function rangoRapido(r: Rapido): [string, string] {
  const a = ayerISO()
  if (r === 'ayer') return [a, a]
  if (r === 'semana') {
    const d = new Date(`${a}T12:00:00`)
    const lunes = sumarDias(a, -((d.getDay() + 6) % 7))
    return [lunes, a]
  }
  if (r === 'mes') return [`${a.slice(0, 8)}01`, a]
  if (r === 'mes_pasado') {
    const ini = new Date(`${a.slice(0, 8)}01T12:00:00`)
    ini.setMonth(ini.getMonth() - 1)
    const d = ini.toLocaleDateString('sv-SE')
    return [d, sumarDias(`${a.slice(0, 8)}01`, -1)]
  }
  if (r === 'anio') return [`${a.slice(0, 4)}-01-01`, a]
  return [sumarDias(a, -364), a]
}
