import { useState } from 'react'
import { Check, Loader2, Paperclip, Trash2, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { ddmm, dow } from '@/lib/horarios'
import { EVENTOS, aTramos, duracionTxt, tramosTxt } from '@/lib/cambiosHorario'
import type { Cambio } from './datos'

/* Planillas de cambios de horario: el local ve las suyas con el estado (y borra las pendientes);
 * RR. HH. / admin las de todos los locales con Aprobar / Rechazar. */

const DIA = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const ESTADO = {
  pendiente: { t: 'Pendiente', c: 'bg-amber-500/15 text-amber-500' },
  aprobado: { t: 'Aprobado', c: 'bg-emerald-500/15 text-emerald-500' },
  rechazado: { t: 'Rechazado', c: 'bg-red-500/15 text-red-400' },
}
const COMP_TXT = { pagar: 'se paga', devuelve: 'se devuelve', arreglan: 'arreglan' }

interface Props {
  cambios: Cambio[]
  aprobar: boolean           // RR. HH. / admin
  mostrarLocal: boolean
  nombre: (leg: string | null | undefined) => string
  onCambio: () => void
}

export default function ListaCambios({ cambios, aprobar, mostrarLocal, nombre, onCambio }: Props) {
  const [ocupado, setOcupado] = useState<number | null>(null)
  const [rechazando, setRechazando] = useState<{ id: number; motivo: string } | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function resolver(c: Cambio, si: boolean, motivo?: string) {
    if (!supabase) return
    setOcupado(c.id); setError(null)
    const { error: e } = await supabase.rpc('rrhh_resolver_cambio', { p_id: c.id, p_aprobar: si, p_motivo: motivo ?? null })
    setOcupado(null)
    if (e) { setError(e.message); return }
    setRechazando(null)
    onCambio()
  }
  async function borrar(c: Cambio) {
    if (!supabase || !confirm('¿Borrar esta planilla?')) return
    setOcupado(c.id)
    const { error: e } = await supabase.from('rrhh_cambios_horario').delete().eq('id', c.id)
    setOcupado(null)
    if (e) { setError(e.message); return }
    onCambio()
  }
  async function verComprobante(path: string) {
    if (!supabase) return
    const { data, error: e } = await supabase.storage.from('cambios-comprobantes').createSignedUrl(path, 300)
    if (e || !data) { setError('No se pudo abrir el comprobante.'); return }
    window.open(data.signedUrl, '_blank', 'noopener')
  }

  if (!cambios.length) return <p className="rounded-2xl border border-line bg-surface p-4 text-sm text-sub">No hay planillas.</p>
  return (
    <div className="space-y-2">
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {cambios.map((c) => {
        const ev = EVENTOS.find((e) => e.id === c.evento)
        const hueco = aTramos(c.hueco)
        const cob = c.rrhh_cambios_cobertura ?? []
        return (
          <div key={c.id} className="rounded-2xl border border-line bg-surface p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-sub">
              <b className="text-sm text-ink">{DIA[dow(c.fecha)]} {ddmm(c.fecha)}</b>
              {mostrarLocal && <span>{c.local}</span>}
              <span className={`rounded-full px-2 py-0.5 font-semibold ${ESTADO[c.estado].c}`}>{ESTADO[c.estado].t}</span>
              {c.motivo_nombre && <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full" style={{ background: c.motivo_color ?? '#888' }} />{c.motivo_nombre}</span>}
              {c.descuenta && hueco.length > 0 && <span className="text-red-400">descuenta {duracionTxt(c.minutos_hueco)}</span>}
              {c.comprobante_path && (
                <button onClick={() => void verComprobante(c.comprobante_path!)} className="inline-flex items-center gap-1 text-sky-500 hover:underline"><Paperclip size={12} /> comprobante</button>
              )}
            </div>
            <p className="mt-1 text-sm text-ink">
              <b>{nombre(c.legajo)}</b> · {ev?.t.toLowerCase()}
              {hueco.length > 0 && <> · deja <b>{tramosTxt(hueco)}</b></>}
              {c.evento === 'extra' && cob.length > 0 && <> · {cob.map((x) => `${x.desde} a ${x.hasta}`).join(', ')}</>}
              {c.evento === 'cambio' && <> · trabaja {c.horario_nuevo ? tramosTxt(aTramos(c.horario_nuevo)) : '—'}</>}
            </p>
            {c.evento !== 'extra' && cob.length > 0 && (
              <p className="text-xs text-sub">Cubren: {cob.map((x) => `${nombre(x.legajo)} de ${x.desde} a ${x.hasta} (${COMP_TXT[x.comp]})`).join(' · ')}</p>
            )}
            {c.detalle && <p className="text-xs text-sub">{c.detalle}</p>}
            <p className="text-xs text-sub">
              Lo cargó {nombre(c.cargado_por_legajo) || '—'}
              {c.estado === 'aprobado' && c.resuelto_at && ` · aprobado el ${ddmm(c.resuelto_at.slice(0, 10))}`}
              {c.estado === 'rechazado' && <span className="text-red-400"> · rechazado{c.motivo_rechazo ? `: ${c.motivo_rechazo}` : ''}</span>}
            </p>
            {c.estado === 'pendiente' && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {aprobar && (rechazando?.id === c.id ? (
                  <>
                    <input autoFocus value={rechazando.motivo} onChange={(e) => setRechazando({ id: c.id, motivo: e.target.value })} placeholder="Motivo del rechazo"
                      className="h-8 w-56 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
                    <button disabled={ocupado === c.id} onClick={() => void resolver(c, false, rechazando.motivo)} className="h-8 rounded-lg bg-red-500 px-3 text-xs font-semibold text-white disabled:opacity-50">Rechazar</button>
                    <button onClick={() => setRechazando(null)} className="grid size-8 place-items-center rounded-lg text-sub hover:text-ink" aria-label="Cancelar"><X size={14} /></button>
                  </>
                ) : (
                  <>
                    <button disabled={ocupado === c.id} onClick={() => void resolver(c, true)} className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white disabled:opacity-50">
                      {ocupado === c.id ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Aprobar
                    </button>
                    <button onClick={() => setRechazando({ id: c.id, motivo: '' })} className="h-8 rounded-lg border border-line px-3 text-xs text-red-400 hover:bg-red-500/10">Rechazar</button>
                  </>
                ))}
                {rechazando?.id !== c.id && (
                  <button disabled={ocupado === c.id} onClick={() => void borrar(c)} className="inline-flex h-8 items-center gap-1 rounded-lg border border-line px-3 text-xs text-sub hover:text-red-400">
                    <Trash2 size={13} /> Borrar
                  </button>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
