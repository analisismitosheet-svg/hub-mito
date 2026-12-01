/* Datos compartidos de la planilla de cambios de horario (tipos y lectura). */
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { localDe } from '@/lib/horarios'
import type { Comp, CompMotivo, Evento } from '@/lib/cambiosHorario'

export interface Motivo {
  id: number; nombre: string; color: string; eventos: Evento[]; reemplazo: boolean; comprobante: boolean
  descuenta: boolean; comp: CompMotivo; activo: boolean; orden: number
}
export interface Cobertura {
  id?: number; cambio_id?: number; legajo: string; local: string | null; desde: string; hasta: string; minutos: number; comp: Comp
  horario_antes: string | null; horario_nuevo: string | null; horas_nuevo: number
}
export interface Cambio {
  id: number; local: string; fecha: string; legajo: string; evento: Evento; hora_a: string | null; hora_b: string | null
  horario_antes: string | null; horario_nuevo: string | null; horas_nuevo: number; hueco: string | null; minutos_hueco: number
  motivo_id: number | null; motivo_nombre: string | null; motivo_color: string | null; descuenta: boolean
  comprobante_path: string | null; detalle: string | null; cargado_por_legajo: string | null
  estado: 'pendiente' | 'aprobado' | 'rechazado'; motivo_rechazo: string | null; cargado_at: string; resuelto_at: string | null
  rrhh_cambios_cobertura: Cobertura[]
}
export interface Leg { legajo: string; nombre: string; local: string; horasSem: number | null }
interface Asig { legajo: string; local: string; desde: string; hasta: string | null }

/** Legajos activos (solo nombre, legajo, local y horas) y en qué local está cada uno según el mes */
export function useLegajos() {
  const [legs, setLegs] = useState<Leg[]>([])
  const [asig, setAsig] = useState<Asig[]>([])
  useEffect(() => {
    if (!supabase) return
    void supabase.rpc('rrhh_legajos_activos').then(({ data }) => {
      type F = { legajo: string; nombre: string; lugar: string | null; area_sector: string | null; horas: number | null }
      setLegs(((data as F[] | null) ?? []).map((f) => ({
        legajo: String(f.legajo).trim(), nombre: f.nombre, local: localDe(f.lugar, f.area_sector), horasSem: f.horas == null ? null : Number(f.horas),
      })).sort((a, b) => a.nombre.localeCompare(b.nombre)))
    })
    void supabase.from('rrhh_planilla_locales').select('legajo,local,desde,hasta').then(({ data }) => setAsig((data as Asig[] | null) ?? []))
  }, [])
  /** Locales del legajo en el mes de la fecha (Carga horaria → agregar / mover legajos) */
  const localesDe = useCallback((l: Leg, fecha: string): string[] => {
    // el mes de RR. HH. va del 26 al 25: del 26 en adelante ya es el mes siguiente
    const d = new Date(`${fecha.slice(0, 7)}-01T12:00:00Z`)
    if (Number(fecha.slice(8, 10)) >= 26) d.setUTCMonth(d.getUTCMonth() + 1)
    const mes1 = `${d.toISOString().slice(0, 7)}-01`
    const rs = asig.filter((a) => a.legajo === l.legajo)
    if (!rs.length) return [l.local]
    return rs.filter((a) => a.desde <= mes1 && (!a.hasta || a.hasta >= mes1)).map((a) => a.local)
  }, [asig])
  const nombre = useCallback((leg: string | null | undefined) => legs.find((l) => l.legajo === leg)?.nombre ?? leg ?? '', [legs])
  return { legs, localesDe, nombre }
}

export function useMotivos() {
  const [motivos, setMotivos] = useState<Motivo[]>([])
  const leer = useCallback(async () => {
    if (!supabase) return
    const { data } = await supabase.from('rrhh_motivos_cambio').select('*').order('orden').order('nombre')
    setMotivos((data as Motivo[] | null) ?? [])
  }, [])
  useEffect(() => { void leer() }, [leer])
  return { motivos, leerMotivos: leer }
}

export const SELECT_CAMBIO = '*, rrhh_cambios_cobertura(*)'
