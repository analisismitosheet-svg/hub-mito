/* ------------------------------------------------------------------ */
/*  Armados de pedidos (sql/mayorista_armados.sql)                     */
/*  El mayorista pide el armado de uno o varios pedidos de venta;      */
/*  la tarea entra a Mi repo de todos los legajos y el primero que     */
/*  la acepta se la queda. A medida que escanea, el avance se guarda   */
/*  acá y Pedidos de venta lo muestra en verde.                        */
/* ------------------------------------------------------------------ */
import { supabase } from '@/lib/supabase'

export type PrioridadArmado = 'urgente' | 'normal' | 'baja'
export type EstadoArmado = 'pendiente' | 'aceptado' | 'hecho'
export type EstadoItemArmado = 'pendiente' | 'hecho' | 'faltante'

export interface Armado {
  id: string
  pedido_codigo: string
  pedido_numero: number | null
  cliente: string | null
  cliente_nombre: string | null
  prioridad: PrioridadArmado
  estado: EstadoArmado
  obs: string | null
  creado_at: string
  creado_por: string | null
  aceptado_at: string | null
  aceptado_por: string | null
  aceptado_legajo: string | null
  aceptado_nombre: string | null
  hecho_at: string | null
  faltantes: number
  /** Responsable del local en Repos Mayorista (sql/armado_responsable.sql): si está, el armado es solo suyo */
  asignado_legajo: string | null
  asignado_nombre: string | null
  asignado_local: string | null
  /** true = no es un armado: es la repo diaria (pedido VTD) que se hace en Repos Mayorista / Mi repo */
  repo?: boolean
  /** Última vez que un legajo soltó este armado estando en curso (sql/armado_rechazar.sql) */
  liberado_motivo?: string | null
  liberado_nombre?: string | null
  liberado_at?: string | null
  /** Cuántas veces se soltó; > 0 = alguna vez lo soltaron */
  liberado_veces?: number
  /** Armado de un corte nuevo (sql/cortes_pedir_armado.sql): solo ese artículo */
  corte_articulo?: string | null
  /** Corte «todo junto»: los armados del mismo grupo los arma un solo legajo, en bolsas por cliente */
  corte_grupo?: string | null
}

/** Renglón del pedido copiado al armado, con su avance. */
export interface ArmadoItem {
  armado_id?: string
  linea: number
  articulo: string | null
  descripcion: string | null
  color: string | null
  talle: string | null
  cantidad: number
  escaneadas: number
  estado: EstadoItemArmado
}

export interface AvanceArmado {
  lineas: number
  lineasOk: number
  unidades: number
  unidadesOk: number
}

export const COLUMNAS_ARMADO =
  'id,pedido_codigo,pedido_numero,cliente,cliente_nombre,prioridad,estado,obs,creado_at,creado_por,' +
  'aceptado_at,aceptado_por,aceptado_legajo,aceptado_nombre,hecho_at,faltantes,asignado_legajo,asignado_nombre,asignado_local,' +
  'liberado_motivo,liberado_nombre,liberado_at,liberado_veces,corte_articulo,corte_grupo'

export const COLUMNAS_ITEM_ARMADO = 'armado_id,linea,articulo,descripcion,color,talle,cantidad,escaneadas,estado'

export const PRIORIDADES: Record<PrioridadArmado, { label: string; color: string; icono: string; pitidos: number }> = {
  urgente: { label: 'Urgente', color: '#ef4444', icono: '🚨', pitidos: 3 },
  normal: { label: 'Normal', color: '#f59e0b', icono: '⏰', pitidos: 2 },
  baja: { label: 'Baja', color: '#38bdf8', icono: '🌙', pitidos: 1 },
}

const RANK: Record<PrioridadArmado, number> = { urgente: 0, normal: 1, baja: 2 }

/** Urgente arriba, después Normal y Baja; dentro de la misma, el más viejo. */
export function ordenArmados(a: Armado, b: Armado): number {
  return RANK[a.prioridad] - RANK[b.prioridad] || a.creado_at.localeCompare(b.creado_at)
}

/** ¿Le toca a este legajo? Los asignados, solo a su responsable; los sin asignar, a todos. */
export const paraLegajo = (a: Armado, legajo: string | null | undefined): boolean =>
  !a.asignado_legajo || String(a.asignado_legajo).trim() === String(legajo ?? '').trim()

export const esMio = (a: Armado, uid: string | null | undefined): boolean => !!uid && a.aceptado_por === uid

/** Avance de un armado a partir de sus renglones. */
export function avanceDe(items: Pick<ArmadoItem, 'cantidad' | 'escaneadas' | 'estado'>[]): AvanceArmado {
  let lineas = 0
  let lineasOk = 0
  let unidades = 0
  let unidadesOk = 0
  for (const i of items) {
    lineas++
    unidades += i.cantidad
    const ok = i.estado === 'hecho' || i.escaneadas >= i.cantidad
    if (ok) lineasOk++
    unidadesOk += Math.min(i.escaneadas, i.cantidad)
  }
  return { lineas, lineasOk, unidades, unidadesOk }
}

/**
 * Avance de varios armados de una sola consulta (para la lista de Pedidos de
 * venta: el mayorista quiere ver el pedido ponerse en verde en vivo).
 */
export async function avanceDeArmados(ids: string[]): Promise<Record<string, AvanceArmado>> {
  const out: Record<string, AvanceArmado> = {}
  if (!supabase || ids.length === 0) return out
  const porId = new Map<string, Pick<ArmadoItem, 'cantidad' | 'escaneadas' | 'estado'>[]>()
  for (let i = 0; i < ids.length; i += 100) {
    const lote = ids.slice(i, i + 100)
    // Se pagina porque un lote de 100 armados puede tener más de 1000 renglones:
    // con un tope fijo el avance quedaba cortado y el pedido no se ponía en verde.
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await supabase
        .from('mayorista_armados_items')
        .select('armado_id,linea,cantidad,escaneadas,estado')
        .in('armado_id', lote)
        .order('armado_id', { ascending: true })
        .order('linea', { ascending: true })
        .range(desde, desde + 999)
      if (error || !data) break
      for (const f of data as { armado_id: string; cantidad: number; escaneadas: number; estado: EstadoItemArmado }[]) {
        const arr = porId.get(f.armado_id) ?? []
        arr.push(f)
        porId.set(f.armado_id, arr)
      }
      if (data.length < 1000) break
    }
  }
  for (const [id, its] of porId) out[id] = avanceDe(its)
  return out
}

/** "N° 10032" o el código, si el pedido no trae número. */
export const nroDePedido = (a: Pick<Armado, 'pedido_numero' | 'pedido_codigo'>): string =>
  a.pedido_numero != null ? String(a.pedido_numero) : a.pedido_codigo

/**
 * Junta los armados de un corte «todo junto» (mismo corte_grupo) en uno solo:
 * el primero del grupo (el pedido más viejo) hace de cabeza y lleva a los demás
 * en `miembros`, en el orden de las bolsas. Los demás armados quedan como vienen.
 */
export function juntarCortes<T extends Armado>(lista: T[]): (T & { miembros?: T[] })[] {
  const grupos = new Map<string, T[]>()
  for (const a of lista) if (a.corte_grupo) grupos.set(a.corte_grupo, [...(grupos.get(a.corte_grupo) ?? []), a])
  const out: (T & { miembros?: T[] })[] = []
  const vistos = new Set<string>()
  for (const a of lista) {
    if (!a.corte_grupo) { out.push(a); continue }
    if (vistos.has(a.corte_grupo)) continue
    vistos.add(a.corte_grupo)
    const miembros = [...(grupos.get(a.corte_grupo) ?? [a])].sort((x, y) => x.creado_at.localeCompare(y.creado_at) || x.id.localeCompare(y.id))
    out.push({ ...miembros[0], miembros })
  }
  return out
}

/** «GPAZD · Nombre del cliente» (o «Pedido N° 10032» si el armado no trae cliente). */
export const clienteDeArmado = (a: Pick<Armado, 'pedido_numero' | 'pedido_codigo' | 'cliente' | 'cliente_nombre'>): string => {
  const cod = (a.cliente ?? '').trim()
  const nom = (a.cliente_nombre ?? '').trim()
  if (cod && nom && cod.toUpperCase() !== nom.toUpperCase()) return `${cod} · ${nom}`
  return cod || nom || `Pedido N° ${nroDePedido(a)}`
}

/** «Corte ZH265706» / «GPAZD · Nombre del cliente» */
export const tituloArmado = (
  a: Pick<Armado, 'pedido_numero' | 'pedido_codigo' | 'corte_articulo' | 'cliente' | 'cliente_nombre'> & { miembros?: unknown[] },
): string =>
  a.corte_articulo
    ? `Corte ${a.corte_articulo}${a.miembros && a.miembros.length > 1 ? ` · ${a.miembros.length} clientes` : ''}`
    : clienteDeArmado(a)
