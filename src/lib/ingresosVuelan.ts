/**
 * Compras > Ingresos que vuelan: lo que arma el Puente SQL (accion 'ingresos_vuelan', puente-sql/ingresos-vuelan.js)
 * por POST /api/sql/analisis-ventas { modo: 'vuelan', ... } (mismo permiso que Análisis ventas).
 * Fecha de ingreso = cuando el local acepta la mercadería. Ver docs/mapa/Ingresos de mercadería.md.
 */
import { postAnalisis } from './analisisVentas'

export interface ParamsVuelan {
  ventana: number // días desde la aceptación
  min: number // unidades aceptadas mínimas
  pct14: number // % vendido en 14 días para alertar
  mult: number // vende × su línea
  lt: number // lead time (supuesto: no está en Dragon)
  rev: number // ciclo de revisión
  vend_min: number // unidades vendidas mínimas para alertar
}
export const PARAMS_INICIALES: ParamsVuelan = { ventana: 30, min: 20, pct14: 40, mult: 2, lt: 30, rev: 14, vend_min: 5 }

export type EstadoIngreso = 'urgente' | 'vuela' | 'muestra' | 'normal'
export interface LocalIngreso { loc: string; aceptado_el: string; edad: number; aceptado: number; vendido: number; stock: number; dias_con_stock: number; dias: number }
export interface TalleIngreso { tal: string; ing: number; vend: number; stock: number }
export interface Ingreso {
  art: string; nombre: string; prov: string; linea: string; grupo: string; costo: number | null
  primer: string; edad: number; aceptado: number; vendido: number; stock: number
  pct: number; pct14: number; vel: number; vel7: number; vpl14: number
  dias_sin_stock: number
  x_linea: number | null; base_linea: 'línea' | 'todas'; base_vpl: number | null
  agota: number | null
  motivos: string[]; aviso: string | null
  recompra: number; inversion: number | null
  estado: EstadoIngreso
  locales: LocalIngreso[]
  talles: TalleIngreso[]
  serie?: { dia: string; venta: number; stock: number }[]
}
export type Vuelan =
  | { estado: 'calculando' }
  | {
      estado: 'listo'
      actualizando: boolean
      en: string
      hoy: string
      venta_hasta: string
      parametros: ParamsVuelan
      resumen: { ingresos: number; aceptado: number; vuelan: number; urgentes: number; agotados: number; recompra_u: number; recompra_inv: number; sin_costo: number }
      alertas: Ingreso[]
      observacion: Ingreso[]
      bases: { base: string; ok: boolean; error: string | null }[]
      faltan_dias: string[]
      supuestos: string[]
    }

export async function pedirVuelan(p: ParamsVuelan & { forzar?: boolean }, signal?: AbortSignal): Promise<Vuelan> {
  const r = await postAnalisis<Vuelan | { estado: 'error'; error?: string }>({ modo: 'vuelan', ...p }, signal)
  if (r.estado === 'error') throw new Error(`Puente SQL: ${'error' in r && r.error ? r.error : 'error'}`)
  // un puente sin la acción nueva contesta el análisis de ventas de siempre
  if (r.estado !== 'listo' && r.estado !== 'calculando') throw new Error('El Puente SQL no tiene «Ingresos que vuelan» todavía: hay que reiniciarlo.')
  return r
}
