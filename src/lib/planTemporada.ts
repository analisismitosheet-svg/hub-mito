/**
 * Compras > Planificación de compras > Por temporada: cuánto comprar para una temporada (por ejemplo el invierno
 * 2027) con la venta real de la misma temporada del año anterior (el invierno 2026).
 * Datos: Puente SQL, accion 'planificacion_compras' con { temporada: { desde, hasta, temps } }
 * (puente-sql/planificacion.js): por artículo de esas temporadas del maestro, venta de la ventana por mes y talle
 * y el stock de hoy. Todo el cálculo está acá, así cambiar un parámetro recalcula al instante.
 * Ver docs/mapa/Planificación de compras.md.
 */
import { postAnalisis } from './analisisVentas'

/* ------------------------------ datos ------------------------------ */

export interface ArtTemp {
  art: string; nombre: string; prov: string; mat: string; temp: string; anio: string; linea: string; gen: string; grupo: string
  stock: number // unidades de hoy (incluye tránsito)
  transito: number
  costo: number | null
  unid: number; monto: number // venta de la ventana base; monto con IVA
  mes: number[] | null // unidades por mes de la ventana
  tal: Map<number, number> // índice de talle -> unidades
  pri: string | null; ult: string | null // primer y último día con venta en la ventana
}
export interface DatosTemporada {
  articulos: ArtTemp[]
  meses: string[] // 'AAAA-MM'
  talles: string[]
  nombres: Record<'prov' | 'mat' | 'linea' | 'grupo' | 'temp', Record<string, string>>
  temps: string[]
  desde: string; hasta: string
  faltan_dias: string[]
  stock_en: string
  actualizando: boolean
}
type Crudo = Omit<DatosTemporada, 'articulos'> & { estado: 'listo'; columnas: string[]; filas: unknown[][] }

export const TEMPORADAS: Record<string, string> = { '1': 'Verano', '2': 'Continuo', '3': 'Invierno', '4': 'Primavera' }

export async function pedirTemporada(desde: string, hasta: string, temps: string[], signal?: AbortSignal): Promise<DatosTemporada | { estado: 'calculando' }> {
  const r = await postAnalisis<Crudo | { estado: 'calculando' } | { estado?: string; modo?: string }>({ modo: 'plan', temporada: { desde, hasta, temps } }, signal)
  if (r.estado === 'calculando') return { estado: 'calculando' }
  if (r.estado !== 'listo' || !('filas' in r) || (r as { modo?: string }).modo !== 'temporada') {
    throw new Error('El Puente SQL todavía no tiene la planificación por temporada: hay que reiniciarlo.')
  }
  const i = Object.fromEntries(r.columnas.map((c, k) => [c, k])) as Record<string, number>
  const articulos: ArtTemp[] = r.filas.map((f) => {
    const t = (f[i.tal] as number[] | null) ?? []
    const tal = new Map<number, number>()
    for (let k = 0; k + 1 < t.length; k += 2) tal.set(t[k], t[k + 1])
    return {
      art: f[i.art] as string, nombre: f[i.nombre] as string, prov: f[i.prov] as string, mat: f[i.mat] as string, temp: f[i.temp] as string,
      anio: f[i.anio] as string, linea: f[i.linea] as string, gen: f[i.gen] as string, grupo: f[i.grupo] as string,
      stock: f[i.stock] as number, transito: f[i.transito] as number, costo: f[i.costo] as number | null,
      unid: f[i.unid] as number, monto: f[i.monto] as number, mes: f[i.mes] as number[] | null, tal,
      pri: f[i.pri] as string | null, ult: f[i.ult] as string | null,
    }
  })
  const { columnas: _c, filas: _f, estado: _e, ...resto } = r
  return { ...resto, articulos }
}

/* ------------------------------ temporadas ------------------------------ */

/** Ventana base de una temporada a planificar: la misma temporada un año antes. */
export function ventanaBase(tipo: 'invierno' | 'verano', anio: number): { desde: string; hasta: string; temps: string[]; titulo: string; base: string } {
  if (tipo === 'invierno') {
    return { desde: `${anio - 1}-03-01`, hasta: `${anio - 1}-09-30`, temps: ['3'], titulo: `Invierno ${anio}`, base: `Invierno ${anio - 1}` }
  }
  const fin = new Date(anio, 2, 0).getDate() // último día de febrero de `anio`
  return { desde: `${anio - 1}-09-01`, hasta: `${anio}-02-${String(fin).padStart(2, '0')}`, temps: ['1'], titulo: `Verano ${anio}/${String(anio + 1).slice(2)}`, base: `Verano ${anio - 1}/${String(anio).slice(2)}` }
}

/* ------------------------------ cálculo ------------------------------ */

export type DimTemp = 'prov' | 'linea' | 'grupo' | 'gen' | 'mat'
export const DIMS_TEMP: [DimTemp, string][] = [['prov', 'Proveedor'], ['linea', 'Línea'], ['grupo', 'Grupo'], ['gen', 'Género'], ['mat', 'Material']]

export interface ParamsTemp {
  crec: number // % de crecimiento esperado sobre la venta base
  colchon: number // % extra para curva, exhibición y reposición
  aprov: number // % del stock de hoy que se espera vender en la temporada que viene
  perdida: boolean // sumar la venta perdida por quiebre en la temporada base
  minPerdida: number // días sin vender hasta el fin de la ventana para considerar que se agotó
}
export const PARAMS_TEMP: ParamsTemp = { crec: 0, colchon: 10, aprov: 70, perdida: true, minPerdida: 14 }

const DIA = 86_400_000
const dias = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / DIA)

/** Venta que se perdió porque el artículo se agotó antes de terminar la temporada base (estimada con su ritmo). */
export function ventaPerdida(a: ArtTemp, hasta: string, p: ParamsTemp): number {
  if (!p.perdida || a.stock > 0 || a.unid < 6 || !a.pri || !a.ult) return 0
  const resto = dias(a.ult, hasta)
  if (resto <= p.minPerdida) return 0
  const ritmo = a.unid / Math.max(14, dias(a.pri, a.ult) + 1)
  return Math.min(a.unid, Math.round(ritmo * resto))
}

export interface GrupoTemp {
  cod: string; nombre: string
  arts: ArtTemp[]
  venta: number; ventaNeta: number // unidades y $ sin IVA de la temporada base
  perdida: number
  stock: number; stockCosto: number
  costoProm: number | null // costo promedio ponderado por la venta (o por el stock si no vendió)
  precioProm: number | null // precio real cobrado sin IVA
  margen: number | null
  demanda: number // (venta + perdida) × (1 + crec)
  objetivo: number // demanda × (1 + colchón)
  usable: number // stock × aprovechamiento
  comprar: number
  inversion: number | null
  st: number | null // sell-through de la base: venta ÷ (venta + stock de hoy)
  meses: number[]
  talles: number[]
  sinCosto: number // unidades a comprar sin costo conocido
}

export function agrupar(d: DatosTemporada, p: ParamsTemp, dim: DimTemp, anios: Set<string> | null): GrupoTemp[] {
  const m = new Map<string, ArtTemp[]>()
  for (const a of d.articulos) {
    if (anios && !anios.has(a.anio)) continue
    const k = a[dim] || '(sin dato)'
    const l = m.get(k)
    if (l) l.push(a)
    else m.set(k, [a])
  }
  const nombres = dim === 'gen' ? {} : d.nombres[dim] ?? {}
  const out: GrupoTemp[] = []
  for (const [cod, arts] of m) {
    let venta = 0, monto = 0, perdida = 0, stock = 0, stockCosto = 0, cv = 0, uv = 0, cs = 0, us = 0
    const meses = new Array(d.meses.length).fill(0)
    const talles = new Array(d.talles.length).fill(0)
    for (const a of arts) {
      venta += a.unid; monto += a.monto
      perdida += ventaPerdida(a, d.hasta, p)
      stock += a.stock
      if (a.costo != null) {
        stockCosto += a.stock * a.costo
        if (a.unid > 0) { cv += a.unid * a.costo; uv += a.unid }
        if (a.stock > 0) { cs += a.stock * a.costo; us += a.stock }
      }
      if (a.mes) a.mes.forEach((u, i) => { meses[i] += u })
      for (const [t, u] of a.tal) talles[t] += u
    }
    const costoProm = uv > 0 ? cv / uv : us > 0 ? cs / us : null
    const ventaNeta = monto / 1.21
    const precioProm = venta > 0 ? ventaNeta / venta : null
    const demanda = (venta + perdida) * (1 + p.crec / 100)
    const objetivo = demanda * (1 + p.colchon / 100)
    const usable = stock * (p.aprov / 100)
    const comprar = Math.max(0, Math.round(objetivo - usable))
    out.push({
      cod, nombre: nombres[cod] ?? '', arts,
      venta, ventaNeta, perdida, stock, stockCosto, costoProm, precioProm,
      margen: precioProm && costoProm ? 1 - costoProm / precioProm : null,
      demanda, objetivo, usable, comprar,
      inversion: costoProm != null ? comprar * costoProm : null,
      st: venta + stock > 0 ? venta / (venta + Math.max(0, stock)) : null,
      meses, talles,
      sinCosto: costoProm == null ? comprar : 0,
    })
  }
  return out.sort((a, b) => (b.inversion ?? 0) - (a.inversion ?? 0) || b.comprar - a.comprar || b.venta - a.venta)
}

/** Primer mes en que la venta acumulada pasa el `pct` de la temporada (cuándo tiene que estar la mercadería). */
export function mesInicio(meses: number[], pct = 0.05): number {
  const total = meses.reduce((t, u) => t + Math.max(0, u), 0)
  if (!total) return -1
  let acc = 0
  for (let i = 0; i < meses.length; i++) {
    acc += Math.max(0, meses[i])
    if (acc / total >= pct) return i
  }
  return -1
}
