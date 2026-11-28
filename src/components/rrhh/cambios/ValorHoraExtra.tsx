import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { ddmm, iso } from '@/lib/horarios'
import { pesos, type Area } from '@/lib/cambiosHorario'

/* RR. HH. / admin: valor de la hora extra por área (fábrica / locales), día (semana / sábado, domingo y feriado)
 * y franja (diurna / nocturna). Se guarda con la fecha desde la que rige; el informe usa el vigente a cada fecha. */

export interface FilaValor {
  id?: number; area: Area; vigente_desde: string; sem_diurna: number; sem_nocturna: number; finde_diurna: number; finde_nocturna: number
  nocturno_desde: string; nocturno_hasta: string; cargado_at?: string
}
const COLS: { k: 'sem_diurna' | 'sem_nocturna' | 'finde_diurna' | 'finde_nocturna'; t: string }[] = [
  { k: 'sem_diurna', t: 'Día de semana · diurna' },
  { k: 'sem_nocturna', t: 'Día de semana · nocturna' },
  { k: 'finde_diurna', t: 'Sábado, domingo y feriado · diurna' },
  { k: 'finde_nocturna', t: 'Sábado, domingo y feriado · nocturna' },
]
const AREAS: { a: Area; t: string; regla: string }[] = [
  { a: 'fabrica', t: 'Fábrica', regla: 'se paga cada 30 min' },
  { a: 'locales', t: 'Locales', regla: 'solo horas completas' },
]
const hoy = () => { const d = new Date(); return iso(d.getFullYear(), d.getMonth(), d.getDate()) }
const vacia = (a: Area): FilaValor => ({ area: a, vigente_desde: hoy(), sem_diurna: 0, sem_nocturna: 0, finde_diurna: 0, finde_nocturna: 0, nocturno_desde: '21:00', nocturno_hasta: '06:00' })

export default function ValorHoraExtra({ onCambio }: { onCambio: () => void }) {
  const [historial, setHistorial] = useState<FilaValor[]>([])
  const [form, setForm] = useState<Record<Area, FilaValor>>({ fabrica: vacia('fabrica'), locales: vacia('locales') })
  const [desde, setDesde] = useState(hoy())
  const [noct, setNoct] = useState({ d: '21', h: '6' })
  const [guardando, setGuardando] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)

  async function leer() {
    if (!supabase) return
    const { data } = await supabase.from('rrhh_valor_hora_extra').select('*').order('vigente_desde', { ascending: false }).order('area')
    const filas = ((data as FilaValor[] | null) ?? []).map((f) => ({ ...f, sem_diurna: Number(f.sem_diurna), sem_nocturna: Number(f.sem_nocturna), finde_diurna: Number(f.finde_diurna), finde_nocturna: Number(f.finde_nocturna) }))
    setHistorial(filas)
    const ult = (a: Area) => filas.find((f) => f.area === a)
    setForm({ fabrica: ult('fabrica') ?? vacia('fabrica'), locales: ult('locales') ?? vacia('locales') })
    const u = ult('locales') ?? ult('fabrica')
    if (u) setNoct({ d: String(Number(u.nocturno_desde.slice(0, 2))), h: String(Number(u.nocturno_hasta.slice(0, 2))) })
  }
  useEffect(() => { void leer() }, [])

  async function guardar() {
    if (!supabase) return
    const d = Number(noct.d), h = Number(noct.h)
    if (!(d >= 0 && d <= 23 && h >= 0 && h <= 23)) { setMsg({ ok: false, t: 'El horario nocturno no es válido.' }); return }
    setGuardando(true); setMsg(null)
    const filas = AREAS.map(({ a }) => {
      const f = form[a]
      return {
        area: a, vigente_desde: desde, sem_diurna: f.sem_diurna, sem_nocturna: f.sem_nocturna, finde_diurna: f.finde_diurna, finde_nocturna: f.finde_nocturna,
        nocturno_desde: `${String(d).padStart(2, '0')}:00`, nocturno_hasta: `${String(h).padStart(2, '0')}:00`,
      }
    })
    const { error } = await supabase.from('rrhh_valor_hora_extra').upsert(filas, { onConflict: 'area,vigente_desde' })
    setGuardando(false)
    if (error) { setMsg({ ok: false, t: error.message }); return }
    setMsg({ ok: true, t: `Valores guardados, rigen desde el ${ddmm(desde)}.` })
    await leer(); onCambio()
  }

  const num = (s: string) => Number(s.replace(/[^\d,]/g, '').replace(',', '.')) || 0
  const vigencias = [...new Set(historial.map((f) => f.vigente_desde))]

  return (
    <div>
      <div className="mb-3 rounded-2xl border border-line bg-surface p-4">
        <h2 className="font-display text-lg font-semibold text-ink">Valor de la hora extra</h2>
        <p className="mb-3 text-sm text-sub">Lo que se paga por cada hora extra según dónde, qué día y a qué hora. El informe del mes multiplica las horas por el valor que regía ese día.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[44rem] text-sm">
            <thead className="text-left text-[10px] uppercase tracking-wider text-sub/70">
              <tr><th className="py-1.5 pr-2" />{COLS.map((c) => <th key={c.k} className="pr-2">{c.t}</th>)}</tr>
            </thead>
            <tbody>
              {AREAS.map(({ a, t, regla }) => (
                <tr key={a} className="border-t border-line">
                  <td className="py-2 pr-2"><b className="text-ink">{t}</b><p className="text-xs text-sub">{regla}</p></td>
                  {COLS.map((c) => (
                    <td key={c.k} className="pr-2">
                      <div className="flex h-10 items-center rounded-xl border border-line bg-surface2 px-2">
                        <span className="text-sub">$</span>
                        <input
                          inputMode="decimal" value={form[a][c.k] ? form[a][c.k].toLocaleString('es-AR') : ''} placeholder="0"
                          onChange={(e) => setForm({ ...form, [a]: { ...form[a], [c.k]: num(e.target.value) } })}
                          className="w-full bg-transparent px-1 text-right text-sm tabular-nums text-ink outline-none" aria-label={`${t} ${c.t}`}
                        />
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mb-3 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="mb-2 text-[11px] uppercase tracking-wider text-sub/70">Horario nocturno</p>
          <div className="flex items-center gap-2 text-sm text-sub">
            de <input value={noct.d} onChange={(e) => setNoct({ ...noct, d: e.target.value })} className="h-10 w-16 rounded-xl border border-line bg-surface2 text-center text-ink" aria-label="Nocturno desde" />
            a <input value={noct.h} onChange={(e) => setNoct({ ...noct, h: e.target.value })} className="h-10 w-16 rounded-xl border border-line bg-surface2 text-center text-ink" aria-label="Nocturno hasta" /> hs
          </div>
          <p className="mt-1 text-xs text-sub">La parte de la hora extra que cae en este horario se paga como nocturna.</p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4 text-sm">
          <p className="mb-2 text-[11px] uppercase tracking-wider text-sub/70">Cómo se cuentan</p>
          <p className="text-ink"><b>Fábrica:</b> por bloques de 30 min (1 h 40 → 1 h 30).</p>
          <p className="text-ink"><b>Locales:</b> solo horas enteras (1 h 40 → 1 h; 50 min → no se paga).</p>
          <label className="mt-2 flex items-center gap-2 text-sub">Rigen desde
            <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="h-9 rounded-lg border border-line bg-surface2 px-2 text-ink" />
          </label>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button disabled={guardando} onClick={() => void guardar()} className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white disabled:opacity-50">
          {guardando && <Loader2 size={14} className="animate-spin" />} Guardar valores
        </button>
        {msg && <span className={`text-sm ${msg.ok ? 'text-emerald-500' : 'text-red-400'}`}>{msg.t}</span>}
      </div>

      {vigencias.length > 0 && (
        <div className="mt-4 rounded-2xl border border-line bg-surface p-4">
          <p className="mb-2 text-[11px] uppercase tracking-wider text-sub/70">Historial</p>
          {vigencias.map((v) => (
            <p key={v} className="text-xs text-sub">
              Desde el {ddmm(v)}/{v.slice(0, 4)}: {historial.filter((f) => f.vigente_desde === v).map((f) => `${f.area === 'fabrica' ? 'Fábrica' : 'Locales'} ${pesos(f.sem_diurna)} / ${pesos(f.sem_nocturna)} / ${pesos(f.finde_diurna)} / ${pesos(f.finde_nocturna)}`).join(' · ')}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}
