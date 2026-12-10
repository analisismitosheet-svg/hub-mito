import { useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { pedirSupervisores, type FilaSup, type PedidoSupervisores, type Supervisores } from '@/lib/analisisVentas'

/**
 * Datos de Supervisores (Locales > Supervisores, réplica del Power BI SUPERVISORES).
 * - useSupervisores: pide al puente (accion 'supervisores') y vuelve a preguntar mientras está «calculando».
 * - useLegajos: puesto, carga horaria (horas por semana del contrato; va como «Clasificación»), categoría y comisión
 *   de cada legajo (FVEN de Dragon = legajo).
 */

export type Listo = Extract<Supervisores, { estado: 'listo' }>

export function useSupervisores(pedido: PedidoSupervisores | null) {
  const [datos, setDatos] = useState<{ clave: string; d: Listo } | null>(null)
  const [calculando, setCalculando] = useState(false)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [vuelta, setVuelta] = useState(0)
  const id = useRef(0)
  // la clave no incluye «opciones» (pedirlas o no da los mismos números)
  const clave = pedido ? JSON.stringify({ ...pedido, opciones: undefined }) : ''
  useEffect(() => {
    if (!pedido) return
    const yo = ++id.current
    const ctrl = new AbortController()
    setCargando(true)
    const t = setTimeout(() => {
      pedirSupervisores(pedido, ctrl.signal)
        .then((d) => {
          if (yo !== id.current) return
          if (d.estado !== 'listo' && d.estado !== 'calculando') throw new Error('El Puente SQL todavía no tiene Supervisores: hay que reiniciarlo.')
          setError(null)
          if (d.estado === 'listo') { setDatos({ clave, d }); setCalculando(false) } else {
            setCalculando(true)
            setTimeout(() => { if (yo === id.current) setVuelta((v) => v + 1) }, 4000)
          }
        })
        .catch((e: Error) => { if (yo === id.current && e.name !== 'AbortError') setError(e.message) })
        .finally(() => { if (yo === id.current) setCargando(false) })
    }, 250)
    return () => { clearTimeout(t); ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, vuelta])
  // solo los datos de este pedido (al cambiar de pestaña o de fechas no se muestran los anteriores)
  return { datos: datos?.clave === clave ? datos.d : null, calculando, cargando, error, recargar: () => setVuelta((v) => v + 1) }
}

export interface Legajo { legajo: string; nombre: string; lugar: string; puesto: string; categoria: string; comision: string; carga: string }
// cargo de la planilla de RR. HH. (Carga horaria); sin fila = vendedor
const CARGO: Record<string, string> = { enc: 'Encargado', sub: 'Sub encargado', caj: 'Cajero', ven: 'Vendedor', ppp: 'PPP' }
type FilaLeg = Omit<Partial<Legajo>, 'carga'> & { cargo?: string | null; horas?: string | number | null }
/** legajo sin ceros adelante ni espacios (así se cruzan el FVEN de Dragon y el legajo de RR. HH.) */
export const claveLegajo = (s: string) => String(s ?? '').trim().toUpperCase().replace(/^0+(?=\d)/, '')

export function useLegajos() {
  const [mapa, setMapa] = useState<Map<string, Legajo>>(new Map())
  useEffect(() => {
    if (!supabase) return
    const sb = supabase
    let vivo = true
    ;(async () => {
      // primero la función (la ve quien tiene supervisores.view); si todavía no está aplicada, la tabla (admin / RR. HH.)
      let filas: FilaLeg[] | null = null
      const r = await sb.rpc('supervisores_legajos')
      if (!r.error) filas = r.data as FilaLeg[]
      else {
        const [t, c] = await Promise.all([
          sb.from('empleados').select('legajo,nombre,lugar,puesto,categoria,comision,horas').not('legajo', 'is', null).limit(5000),
          sb.from('rrhh_planilla_cargos').select('legajo,cargo,orden').order('orden').limit(5000),
        ])
        const cargos = new Map<string, string>()
        for (const x of (c.data ?? []) as { legajo: string; cargo: string }[]) if (!cargos.has(x.legajo)) cargos.set(x.legajo, x.cargo)
        if (!t.error) filas = (t.data as FilaLeg[]).map((f) => ({ ...f, cargo: cargos.get(f.legajo ?? '') ?? null }))
      }
      if (!vivo || !filas) return
      const m = new Map<string, Legajo>()
      for (const f of filas) {
        const k = claveLegajo(f.legajo ?? '')
        const puesto = f.puesto?.trim() || CARGO[f.cargo ?? 'ven'] || 'Vendedor'
        const h = f.horas == null || String(f.horas).trim() === '' ? NaN : Number(f.horas)
        const carga = Number.isFinite(h) && h > 0 ? `${String(h).replace('.', ',')} h` : ''
        if (k) m.set(k, { legajo: k, nombre: f.nombre ?? '', lugar: f.lugar ?? '', puesto, categoria: f.categoria ?? '', comision: f.comision ?? '', carga })
      }
      setMapa(m)
    })().catch(() => {})
    return () => { vivo = false }
  }, [])
  return mapa
}

/* ---------------- agrupado ---------------- */
export const I = { loc: 0, ven: 1, k: 2, promo: 3, sem: 4, unid: 5, monto: 6, prom: 7 } as const
export interface Suma { unid: number; monto: number; prom: number }
export const suma0 = (): Suma => ({ unid: 0, monto: 0, prom: 0 })
export const sumar = (s: Suma, f: FilaSup) => { s.unid += f[I.unid]; s.monto += f[I.monto]; s.prom += f[I.prom]; return s }

/** Agrupa filas por una clave -> [clave, suma] ordenado por la métrica (desc). */
export function agrupar(filas: FilaSup[], clave: (f: FilaSup) => string, orden: keyof Suma = 'unid') {
  const m = new Map<string, Suma>()
  for (const f of filas) {
    const k = clave(f)
    let s = m.get(k)
    if (!s) { s = suma0(); m.set(k, s) }
    sumar(s, f)
  }
  return [...m.entries()].sort((a, b) => b[1][orden] - a[1][orden])
}

/** El local donde más vendió cada vendedor (un vendedor puede aparecer en más de uno). */
export function localPrincipal(filas: FilaSup[]) {
  const m = new Map<string, Map<string, number>>()
  for (const f of filas) {
    let x = m.get(f[I.ven])
    if (!x) { x = new Map(); m.set(f[I.ven], x) }
    x.set(f[I.loc], (x.get(f[I.loc]) ?? 0) + Math.abs(f[I.monto]))
  }
  const out = new Map<string, string[]>()
  for (const [v, x] of m) out.set(v, [...x.entries()].sort((a, b) => b[1] - a[1]).map(([l]) => l))
  return out
}

export async function bajarExcel(nombre: string, hojas: [string, Record<string, unknown>[]][]) {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  for (const [t, filas] of hojas) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas), t.slice(0, 31))
  XLSX.writeFile(wb, nombre)
}
