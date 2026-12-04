/**
 * Stock > Remitos entre locales: cliente de POST /api/sql/remitos-locales (Puente SQL, accion 'remitos_locales',
 * puente-sql/remitos-locales.js). Ver docs/mapa/Remitos entre locales.md.
 */
import { supabase } from './supabase'

export type EstadoRemito = 'nollego' | 'sin' | 'falta' | 'mas' | 'huerf' | 'ok' | 'reciente'

export interface LineaRemito { art: string; col: string; tal: string; env: number; rec: number }
export interface RemitoLocal {
  rem: string
  orig: string
  dest: string
  /** 'AAAA-MM-DDTHH:MM:SS' (hora de Dragon) */
  salida: string | null
  base: string | null
  acept: string | null
  usr: string | null
  estado: EstadoRemito
  lineas: LineaRemito[]
}
export type RemitosLocales =
  | { estado: 'calculando' }
  | {
      estado: 'listo'
      en: string
      actualizando: boolean
      desde: string
      hasta: string
      todo: boolean
      remitos: RemitoLocal[]
      ok: number
      recientes: number
      total: number
      /** código del local -> fecha de la última transferencia que entró a su base */
      ultima: Record<string, string>
      bases: { base: string; local: string | null; ok: boolean; error: string | null }[]
      /** código del local -> nombre */
      locales: Record<string, string>
    }

export async function pedirRemitosLocales(
  p: { desde: string; hasta: string; todo: boolean; forzar?: boolean },
  signal?: AbortSignal,
): Promise<RemitosLocales> {
  if (!supabase) throw new Error('Supabase no está configurado.')
  const { data } = await supabase.auth.getSession()
  const t = data.session?.access_token
  if (!t) throw new Error('Sesión vencida: volvé a entrar.')
  const res = await fetch('/api/sql/remitos-locales', {
    method: 'POST',
    headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(p),
    signal,
  })
  const j = (await res.json().catch(() => null)) as (RemitosLocales & { error?: string }) | null
  if (!res.ok || !j) throw new Error(j?.error ?? `Error ${res.status}`)
  return j
}

/** Fecha local 'AAAA-MM-DD' de hace n días. */
export function diaLocal(n = 0): string {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const horasEntre = (a: string, b: string | Date) => ((b instanceof Date ? b.getTime() : new Date(b).getTime()) - new Date(a).getTime()) / 3_600_000
export const demora = (h: number) => (h < 24 ? `${Math.max(0, Math.round(h))} h` : `${Math.round(h / 24)} d`)
export const fechaCorta = (iso: string | null) =>
  iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)} ${iso.slice(11, 16)}` : '—'
export const unidades = (r: RemitoLocal, k: 'env' | 'rec') => r.lineas.reduce((t, l) => t + l[k], 0)
