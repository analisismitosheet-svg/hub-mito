import { useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { COMPS, EVENTOS, type CompMotivo, type Evento } from '@/lib/cambiosHorario'
import type { Motivo } from './datos'

/* RR. HH. / admin: crear, editar y borrar los motivos de los cambios de horario.
 * Cada motivo dice para qué casos se puede elegir y qué habilita. */

const COLORES = ['#f87171', '#fb923c', '#f59e0b', '#22c55e', '#14b8a6', '#0ea5e9', '#8b5cf6', '#ec4899', '#a78bfa', '#94a3b8']
const FLAGS: { k: 'reemplazo' | 'comprobante' | 'descuenta'; t: string }[] = [
  { k: 'reemplazo', t: 'Hay que cubrir las horas' },
  { k: 'comprobante', t: 'Pide comprobante (foto)' },
  { k: 'descuenta', t: 'Se le descuentan las horas' },
]
type Edit = Omit<Motivo, 'id'> & { id?: number }
const NUEVO: Edit = { nombre: '', color: '#0ea5e9', eventos: ['antes', 'tarde', 'falta', 'rato'], reemplazo: true, comprobante: false, descuenta: false, comp: 'eleccion', activo: true, orden: 99 }
const chip = (on: boolean) => `btn-press rounded-lg border px-3 py-1.5 text-xs transition ${on ? 'border-violet-500/60 bg-violet-500/15 font-semibold text-ink' : 'border-line bg-surface2 text-sub hover:text-ink'}`

export default function MotivosCambio({ motivos, onCambio }: { motivos: Motivo[]; onCambio: () => void }) {
  const [ed, setEd] = useState<Edit | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  async function guardar() {
    if (!supabase || !ed) return
    if (!ed.nombre.trim()) { setError('Poné el nombre del motivo.'); return }
    if (!ed.eventos.length) { setError('Elegí al menos un caso donde se puede usar.'); return }
    setGuardando(true); setError(null)
    const { id, ...fila } = ed
    const { error: e } = id
      ? await supabase.from('rrhh_motivos_cambio').update({ ...fila, nombre: fila.nombre.trim() }).eq('id', id)
      : await supabase.from('rrhh_motivos_cambio').insert({ ...fila, nombre: fila.nombre.trim(), orden: motivos.length + 1 })
    setGuardando(false)
    if (e) { setError(e.message); return }
    setEd(null); onCambio()
  }
  async function borrar(m: Motivo) {
    if (!supabase || !confirm(`¿Borrar «${m.nombre}»? Los cambios ya cargados conservan el nombre.`)) return
    const { error: e } = await supabase.from('rrhh_motivos_cambio').delete().eq('id', m.id)
    if (e) { setError(e.message); return }
    onCambio()
  }
  async function alternarActivo(m: Motivo) {
    if (!supabase) return
    await supabase.from('rrhh_motivos_cambio').update({ activo: !m.activo }).eq('id', m.id)
    onCambio()
  }

  return (
    <div>
      <div className="mb-3 rounded-2xl border border-line bg-surface p-4">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-ink">Motivos</h2>
            <p className="text-sm text-sub">Lo que elige el local al cargar un cambio. Cada motivo decide qué se habilita.</p>
          </div>
          <button onClick={() => { setEd({ ...NUEVO }); setError(null) }} className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg bg-violet-600 px-3 text-sm font-semibold text-white">
            <Plus size={15} /> Nuevo motivo
          </button>
        </div>
        {error && !ed && <p role="alert" className="mb-2 text-sm text-red-400">{error}</p>}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[46rem] text-sm">
            <thead className="text-left text-[10px] uppercase tracking-wider text-sub/70">
              <tr><th className="py-1.5 pr-2">Motivo</th><th className="pr-2">Casos</th><th className="pr-2">Cubrir</th><th className="pr-2">Comprobante</th><th className="pr-2">Descuenta</th><th className="pr-2">Horas del que cubre</th><th /></tr>
            </thead>
            <tbody>
              {motivos.map((m) => (
                <tr key={m.id} className={`border-t border-line ${m.activo ? '' : 'opacity-50'}`}>
                  <td className="py-2 pr-2"><span className="mr-1.5 inline-block size-2 rounded-full" style={{ background: m.color }} /><b className="text-ink">{m.nombre}</b>{!m.activo && <span className="ml-1 text-xs text-sub">(apagado)</span>}</td>
                  <td className="pr-2 text-xs text-sub">{m.eventos.map((e) => EVENTOS.find((x) => x.id === e)?.t).join(', ')}</td>
                  {(['reemplazo', 'comprobante', 'descuenta'] as const).map((k) => <td key={k} className={`pr-2 ${m[k] ? 'font-semibold text-emerald-500' : 'text-sub'}`}>{m[k] ? 'Sí' : 'No'}</td>)}
                  <td className="pr-2 text-ink">{COMPS[m.comp]}</td>
                  <td className="whitespace-nowrap py-1 text-right">
                    <button onClick={() => void alternarActivo(m)} className="mr-1 rounded-lg border border-line px-2 py-1 text-xs text-sub hover:text-ink">{m.activo ? 'Apagar' : 'Prender'}</button>
                    <button onClick={() => { setEd({ ...m }); setError(null) }} className="mr-1 inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-xs text-ink hover:bg-surface2"><Pencil size={12} /> Editar</button>
                    <button onClick={() => void borrar(m)} className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-xs text-red-400 hover:bg-red-500/10"><Trash2 size={12} /> Borrar</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {ed && (
        <div className="rounded-2xl border border-violet-500/40 bg-violet-500/5 p-4">
          <h3 className="mb-3 font-display text-base font-semibold text-ink">{ed.id ? `Editar «${ed.nombre}»` : 'Nuevo motivo'}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              <span className="mb-1 block text-[11px] uppercase tracking-wider text-sub/70">Nombre</span>
              <input autoFocus value={ed.nombre} onChange={(e) => setEd({ ...ed, nombre: e.target.value })} placeholder="Ej.: Donación de sangre"
                className="h-10 w-full rounded-xl border border-line bg-surface2 px-3 text-sm text-ink" />
            </label>
            <div>
              <span className="mb-1 block text-[11px] uppercase tracking-wider text-sub/70">Color</span>
              <div className="flex flex-wrap gap-1.5">
                {COLORES.map((c) => (
                  <button key={c} type="button" onClick={() => setEd({ ...ed, color: c })} aria-label={`Color ${c}`}
                    className={`grid size-9 place-items-center rounded-lg border ${ed.color === c ? 'border-white/60' : 'border-line'}`}><span className="size-4 rounded-full" style={{ background: c }} /></button>
                ))}
              </div>
            </div>
          </div>
          <p className="mb-1 mt-3 text-[11px] uppercase tracking-wider text-sub/70">Para qué casos se puede elegir</p>
          <div className="flex flex-wrap gap-1.5">
            {EVENTOS.map((e) => {
              const on = ed.eventos.includes(e.id)
              return <button key={e.id} type="button" className={chip(on)} onClick={() => setEd({ ...ed, eventos: on ? ed.eventos.filter((x) => x !== e.id) : [...ed.eventos, e.id as Evento] })}>{e.t}</button>
            })}
          </div>
          <p className="mb-1 mt-3 text-[11px] uppercase tracking-wider text-sub/70">Qué habilita</p>
          <div className="flex flex-wrap gap-1.5">
            {FLAGS.map((f) => <button key={f.k} type="button" className={chip(ed[f.k])} onClick={() => setEd({ ...ed, [f.k]: !ed[f.k] })}>{ed[f.k] ? '✓' : '○'} {f.t}</button>)}
          </div>
          <p className="mb-1 mt-3 text-[11px] uppercase tracking-wider text-sub/70">Las horas del que cubre (o las de más)</p>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(COMPS) as CompMotivo[]).map((k) => <button key={k} type="button" className={chip(ed.comp === k)} onClick={() => setEd({ ...ed, comp: k })}>{COMPS[k]}</button>)}
          </div>
          {error && <p role="alert" className="mt-2 text-sm text-red-400">{error}</p>}
          <div className="mt-4 flex gap-2">
            <button disabled={guardando} onClick={() => void guardar()} className="btn-press h-9 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white disabled:opacity-50">Guardar</button>
            <button onClick={() => setEd(null)} className="h-9 rounded-lg border border-line px-4 text-sm text-ink">Cancelar</button>
          </div>
        </div>
      )}
    </div>
  )
}
