import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, Loader2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { ddmm, dow, iso } from '@/lib/horarios'
import { areaDe, calcularExtra, duracionTxt, horaEscrita, pesos, type Area, type Valores } from '@/lib/cambiosHorario'
import type { Cambio, Leg } from './datos'
import { SELECT_CAMBIO } from './datos'
import type { FilaValor } from './ValorHoraExtra'

/* RR. HH. / admin: informe del mes (del 26 al 25) con las horas de cada legajo y las horas extra
 * a pagar (cambios aprobados con «pagar»), redondeadas según fábrica / locales y al valor vigente ese día. */

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
const periodo = (anio: number, mes: number) => { const a = new Date(anio, mes - 1, 26); return { desde: iso(a.getFullYear(), a.getMonth(), 26), hasta: iso(anio, mes, 25) } }
const mesDe = (d: Date) => { const x = d.getDate() >= 26 ? new Date(d.getFullYear(), d.getMonth() + 1, 1) : d; return { anio: x.getFullYear(), mes: x.getMonth() } }
const COL_EXTRA = [
  { k: 'sd', t: 'semana diurna', c: '#0ea5e9' }, { k: 'sn', t: 'semana nocturna', c: '#6366f1' },
  { k: 'fd', t: 'finde diurna', c: '#f59e0b' }, { k: 'fn', t: 'finde nocturna', c: '#ef4444' },
] as const
type K = (typeof COL_EXTRA)[number]['k']

interface Fila {
  legajo: string; nombre: string; local: string; contrato: number | null; plan: number; marcadas: number
  falto: number; cubrio: number; ex: Record<K, number>; plata: number
}

async function todo<T>(tabla: string, campos: string, desde: string, hasta: string): Promise<T[]> {
  const out: T[] = []
  for (let p = 0; supabase; p += 1000) {
    const { data, error } = await supabase.from(tabla).select(campos).gte('fecha', desde).lte('fecha', hasta).order('id').range(p, p + 999)
    if (error) throw error
    out.push(...((data as T[] | null) ?? []))
    if ((data?.length ?? 0) < 1000) break
  }
  return out
}

export default function InformeCambios({ legs, localesDe, locales }: { legs: Leg[]; localesDe: (l: Leg, f: string) => string[]; locales: string[] }) {
  const ini = mesDe(new Date())
  const [anio, setAnio] = useState(ini.anio)
  const [mes, setMes] = useState(ini.mes)
  const [local, setLocal] = useState('')
  const [datos, setDatos] = useState<{ cambios: Cambio[]; plan: Map<string, number>; marcas: Map<string, number>; valores: FilaValor[]; feriados: Set<string> } | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const { desde, hasta } = periodo(anio, mes)

  // al cambiar de mes rápido, una respuesta vieja no pisa la del mes que se ve
  const pedido = useRef(0)
  const leer = useCallback(async () => {
    if (!supabase) return
    const yo = ++pedido.current
    setCargando(true); setError(null)
    try {
      const [cambios, carga, marcas, val, fer] = await Promise.all([
        supabase.from('rrhh_cambios_horario').select(SELECT_CAMBIO).eq('estado', 'aprobado').gte('fecha', desde).lte('fecha', hasta).then((r) => { if (r.error) throw r.error; return (r.data as Cambio[]) ?? [] }),
        todo<{ legajo: string; horas: number }>('rrhh_carga_horaria', 'legajo,horas', desde, hasta),
        todo<{ legajo: string; horas: number }>('rrhh_marcaciones', 'legajo,horas', desde, hasta),
        supabase.from('rrhh_valor_hora_extra').select('*').order('vigente_desde', { ascending: false }).then((r) => (r.data as FilaValor[]) ?? []),
        supabase.from('objetivos_feriados').select('fecha').is('local', null).gte('fecha', desde).lte('fecha', hasta).then((r) => new Set(((r.data as { fecha: string }[]) ?? []).map((x) => x.fecha))),
      ])
      if (yo !== pedido.current) return
      const suma = (xs: { legajo: string; horas: number }[]) => { const m = new Map<string, number>(); for (const x of xs) m.set(x.legajo, (m.get(x.legajo) ?? 0) + Number(x.horas) * 60); return m }
      setDatos({ cambios, plan: suma(carga), marcas: suma(marcas), valores: val, feriados: fer })
    } catch (e) {
      if (yo === pedido.current) setError((e as Error).message)
    } finally {
      if (yo === pedido.current) setCargando(false)
    }
  }, [desde, hasta])
  useEffect(() => { void leer() }, [leer])

  const valorA = useCallback((area: Area, fecha: string): Valores | null => {
    const v = datos?.valores.find((x) => x.area === area && x.vigente_desde <= fecha)
    return v ? { ...v, sem_diurna: Number(v.sem_diurna), sem_nocturna: Number(v.sem_nocturna), finde_diurna: Number(v.finde_diurna), finde_nocturna: Number(v.finde_nocturna) } : null
  }, [datos])

  const { filas, porLocal, porMotivo, faltanValores } = useMemo(() => {
    const m = new Map<string, Fila>()
    const dias = Math.round((Date.parse(hasta) - Date.parse(desde)) / 86400000) + 1
    const fila = (leg: string): Fila => {
      let f = m.get(leg)
      if (!f) {
        const l = legs.find((x) => x.legajo === leg)
        f = { legajo: leg, nombre: l?.nombre ?? leg, local: l ? localesDe(l, iso(anio, mes, 1))[0] ?? l.local : '', contrato: l?.horasSem != null ? (l.horasSem * dias) / 7 * 60 : null,
          plan: 0, marcadas: 0, falto: 0, cubrio: 0, ex: { sd: 0, sn: 0, fd: 0, fn: 0 }, plata: 0 }
        m.set(leg, f)
      }
      return f
    }
    const porLocal = new Map<string, Record<K, number>>()
    const porMotivo = new Map<string, { n: number; c: string }>()
    let faltanValores = false
    if (datos) {
      for (const [leg, v] of datos.plan) fila(leg).plan = v
      for (const [leg, v] of datos.marcas) fila(leg).marcadas = v
      for (const c of datos.cambios) {
        if (c.minutos_hueco) fila(c.legajo).falto += c.minutos_hueco
        const mo = porMotivo.get(c.motivo_nombre ?? 'Sin motivo') ?? { n: 0, c: c.motivo_color ?? '#888' }
        mo.n++; porMotivo.set(c.motivo_nombre ?? 'Sin motivo', mo)
        const finde = [0, 6].includes(dow(c.fecha)) || datos.feriados.has(c.fecha)
        for (const k of c.rrhh_cambios_cobertura ?? []) {
          const f = fila(k.legajo)
          if (k.legajo !== c.legajo) f.cubrio += k.minutos
          if (k.comp !== 'pagar') continue
          const de = horaEscrita(k.desde), a = horaEscrita(k.hasta)
          if (de == null || a == null) continue
          const area = areaDe(k.local ?? f.local)
          const v = valorA(area, c.fecha)
          if (!v) faltanValores = true
          const ex = calcularExtra([de, a > de ? a : a + 1440], area, finde, v)
          f.ex[finde ? 'fd' : 'sd'] += ex.diurnas
          f.ex[finde ? 'fn' : 'sn'] += ex.nocturnas
          f.plata += ex.plata
          const loc = k.local ?? f.local
          const pl = porLocal.get(loc) ?? { sd: 0, sn: 0, fd: 0, fn: 0 }
          pl[finde ? 'fd' : 'sd'] += ex.diurnas; pl[finde ? 'fn' : 'sn'] += ex.nocturnas
          porLocal.set(loc, pl)
        }
      }
    }
    const filas = [...m.values()].filter((f) => !local || f.local === local).sort((a, b) => a.local.localeCompare(b.local) || a.nombre.localeCompare(b.nombre))
    return { filas, porLocal, porMotivo, faltanValores }
  }, [datos, legs, localesDe, desde, hasta, local, valorA, anio, mes])

  const totalExtra = filas.reduce((s, f) => s + f.ex.sd + f.ex.sn + f.ex.fd + f.ex.fn, 0)
  const totalPlata = filas.reduce((s, f) => s + f.plata, 0)
  const totalCubrio = filas.reduce((s, f) => s + f.cubrio, 0)
  const totalFalto = filas.reduce((s, f) => s + f.falto, 0)
  const h = (m: number) => (m ? `${Math.round((m / 60) * 10) / 10}`.replace('.', ',') : '—')

  async function excel() {
    const XLSX = await import('xlsx')
    const ws = XLSX.utils.json_to_sheet(filas.map((f) => ({
      Legajo: f.legajo, Nombre: f.nombre, Local: f.local, 'Contrato (h)': f.contrato ? +(f.contrato / 60).toFixed(1) : '', 'Planificadas (h)': +(f.plan / 60).toFixed(1),
      'Marcadas (h)': +(f.marcadas / 60).toFixed(1), 'Faltó (h)': +(f.falto / 60).toFixed(1), 'Cubrió (h)': +(f.cubrio / 60).toFixed(1),
      'Extra semana diurna': f.ex.sd / 60, 'Extra semana nocturna': f.ex.sn / 60, 'Extra finde diurna': f.ex.fd / 60, 'Extra finde nocturna': f.ex.fn / 60, 'A pagar ($)': Math.round(f.plata),
    })))
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Horas')
    XLSX.writeFile(wb, `Horas ${MESES[mes]} ${anio}${local ? ` - ${local}` : ''}.xlsx`)
  }

  const maxLocal = Math.max(1, ...[...porLocal.values()].map((v) => v.sd + v.sn + v.fd + v.fn))
  const maxMot = Math.max(1, ...[...porMotivo.values()].map((v) => v.n))

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-xl border border-line bg-surface p-1">
          <button onClick={() => { const d = new Date(anio, mes - 1, 1); setAnio(d.getFullYear()); setMes(d.getMonth()) }} className="btn-press rounded-lg p-1.5 text-sub hover:text-ink" aria-label="Mes anterior"><ChevronLeft size={18} /></button>
          <span className="min-w-[11rem] px-1 text-center leading-tight">
            <span className="block text-sm font-semibold text-ink">{MESES[mes]} {anio}</span>
            <span className="block text-[11px] tabular-nums text-sub">del {ddmm(desde)} al {ddmm(hasta)}</span>
          </span>
          <button onClick={() => { const d = new Date(anio, mes + 1, 1); setAnio(d.getFullYear()); setMes(d.getMonth()) }} className="btn-press rounded-lg p-1.5 text-sub hover:text-ink" aria-label="Mes siguiente"><ChevronRight size={18} /></button>
        </div>
        <select value={local} onChange={(e) => setLocal(e.target.value)} className="h-10 rounded-xl border border-line bg-surface px-2 text-sm text-ink" aria-label="Local">
          <option value="">Todos los locales</option>
          {locales.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
        <button onClick={() => void excel()} disabled={!filas.length} className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-sm text-ink disabled:opacity-50">
          <Download size={15} className="text-emerald-500" /> Descargar Excel
        </button>
      </div>

      {error && <p role="alert" className="mb-3 text-sm text-red-400">{error}</p>}
      {faltanValores && <p className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-500">Falta cargar el valor de la hora extra (pestaña Valor hora extra): las horas están, pero la plata da $ 0.</p>}

      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[['Horas extra a pagar', duracionTxt(totalExtra)], ['A pagar', pesos(totalPlata)], ['Horas cubiertas', duracionTxt(totalCubrio)], ['Horas que faltaron', duracionTxt(totalFalto)]].map(([t, v]) => (
          <div key={t} className="rounded-2xl border border-line bg-surface px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-sub/70">{t}</p>
            <p className="text-xl font-bold tabular-nums text-ink">{v}</p>
          </div>
        ))}
      </div>

      <div className="mb-3 grid gap-3 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="mb-2 text-[11px] uppercase tracking-wider text-sub/70">Horas extra por local</p>
          {[...porLocal.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([l, v]) => (
            <div key={l} className="my-1 grid grid-cols-[7rem_1fr_3.5rem] items-center gap-2 text-xs">
              <span className="truncate text-ink">{l}</span>
              <div className="flex h-3 overflow-hidden rounded-md bg-white/5">{COL_EXTRA.map((c) => <i key={c.k} style={{ width: `${(v[c.k] / maxLocal) * 100}%`, background: c.c }} />)}</div>
              <span className="text-right tabular-nums text-sub">{duracionTxt(v.sd + v.sn + v.fd + v.fn)}</span>
            </div>
          ))}
          {!porLocal.size && <p className="text-sm text-sub">Sin horas extra aprobadas en el mes.</p>}
          <p className="mt-2 flex flex-wrap gap-3 text-[11px] text-sub">{COL_EXTRA.map((c) => <span key={c.k}><i className="mr-1 inline-block size-2 rounded-full" style={{ background: c.c }} />{c.t}</span>)}</p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="mb-2 text-[11px] uppercase tracking-wider text-sub/70">Motivos más usados</p>
          {[...porMotivo.entries()].sort((a, b) => b[1].n - a[1].n).map(([n, v]) => (
            <div key={n} className="my-1 grid grid-cols-[10rem_1fr_4rem] items-center gap-2 text-xs">
              <span className="truncate text-ink">{n}</span>
              <div className="h-3 overflow-hidden rounded-md bg-white/5"><i className="block h-full" style={{ width: `${(v.n / maxMot) * 100}%`, background: v.c }} /></div>
              <span className="text-right tabular-nums text-sub">{v.n} {v.n === 1 ? 'vez' : 'veces'}</span>
            </div>
          ))}
          {!porMotivo.size && <p className="text-sm text-sub">Sin cambios aprobados en el mes.</p>}
        </div>
      </div>

      <div className="rounded-2xl border border-line bg-surface p-4">
        <p className="mb-2 text-[11px] uppercase tracking-wider text-sub/70">Horas de cada legajo</p>
        {cargando ? <p className="flex items-center gap-2 py-6 text-sm text-sub"><Loader2 size={16} className="animate-spin" /> Cargando…</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[60rem] text-sm">
              <thead className="text-[10px] uppercase tracking-wider text-sub/70">
                <tr className="text-right">
                  <th className="py-1.5 pr-2 text-left">Legajo</th><th className="pr-2 text-left">Local</th><th className="pr-2">Contrato</th><th className="pr-2">Planif.</th><th className="pr-2">Marcadas</th>
                  <th className="pr-2">Faltó</th><th className="pr-2">Cubrió</th><th className="pr-2">Extra sem.</th><th className="pr-2">Extra finde</th><th className="pr-2">Nocturnas</th><th>A pagar</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => {
                  const sem = f.ex.sd + f.ex.sn, fin = f.ex.fd + f.ex.fn, noc = f.ex.sn + f.ex.fn
                  return (
                    <tr key={f.legajo} className="border-t border-line text-right tabular-nums">
                      <td className="py-1.5 pr-2 text-left"><b className="text-ink">{f.nombre}</b> <span className="text-xs text-sub">{f.legajo}</span></td>
                      <td className="pr-2 text-left text-xs text-sub">{f.local}</td>
                      <td className="pr-2 text-sub">{f.contrato ? h(f.contrato) : '—'}</td>
                      <td className="pr-2 text-ink">{h(f.plan)}</td>
                      <td className="pr-2 text-ink">{h(f.marcadas)}</td>
                      <td className={`pr-2 ${f.falto ? 'text-red-400' : 'text-sub'}`}>{h(f.falto)}</td>
                      <td className="pr-2 text-ink">{h(f.cubrio)}</td>
                      <td className={`pr-2 ${sem ? 'font-semibold text-violet-400' : 'text-sub'}`}>{h(sem)}</td>
                      <td className={`pr-2 ${fin ? 'font-semibold text-violet-400' : 'text-sub'}`}>{h(fin)}</td>
                      <td className={`pr-2 ${noc ? 'font-semibold text-violet-400' : 'text-sub'}`}>{h(noc)}</td>
                      <td className="font-semibold text-ink">{f.plata ? pesos(f.plata) : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!filas.length && <p className="py-4 text-sm text-sub">No hay horas cargadas en este período.</p>}
          </div>
        )}
        <p className="mt-2 text-xs text-sub">Horas en horas (1,5 = 1 h 30). Las extra solo cuentan cambios aprobados con «pagar», redondeadas según fábrica (cada 30 min) o local (hora completa).</p>
      </div>
    </div>
  )
}
