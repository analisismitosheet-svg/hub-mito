import { useEffect, useState } from 'react'
import { History, Loader2, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'

/**
 * Auditoría (sql/salud_y_auditoria.sql): quién cambió qué y cuándo.
 *  - <CambiosAuditoria fila />: muestra un cambio (campo: antes → después) o la fila dada de alta/baja.
 *  - <BotonHistorial tabla registro />: botón «Historial» que abre los cambios de un registro.
 *    Solo se muestra a quien tiene sistemas.auditoria.view (el admin siempre).
 */

export interface FilaAuditoria {
  id: number
  fecha: string
  tabla: string
  registro: string
  accion: 'alta' | 'cambio' | 'baja'
  usuario_id: string | null
  usuario_email: string | null
  cambios: Record<string, unknown>
}

export const ACCION_UI: Record<FilaAuditoria['accion'], { label: string; cls: string }> = {
  alta: { label: 'Alta', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500' },
  cambio: { label: 'Cambio', cls: 'border-amber-500/30 bg-amber-500/10 text-amber-500' },
  baja: { label: 'Baja', cls: 'border-rose-500/30 bg-rose-500/10 text-rose-500' },
}

export function valorTexto(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'boolean') return v ? 'sí' : 'no'
  if (typeof v === 'string') return /^\d{4}-\d{2}-\d{2}T/.test(v) ? new Date(v).toLocaleString('es-AR') : v
  if (typeof v === 'number') return String(v)
  return JSON.stringify(v)
}

export const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })

export function CambiosAuditoria({ fila }: { fila: FilaAuditoria }) {
  const entradas = Object.entries(fila.cambios ?? {})
  if (fila.accion === 'cambio') {
    return (
      <ul className="space-y-0.5 text-xs">
        {entradas.map(([campo, par]) => {
          const [antes, despues] = Array.isArray(par) ? par : [undefined, par]
          return (
            <li key={campo} className="break-words">
              <span className="font-semibold text-ink">{campo}</span>
              <span className="text-sub">: </span>
              <span className="text-rose-400 line-through decoration-rose-400/50">{valorTexto(antes)}</span>
              <span className="text-sub"> → </span>
              <span className="text-emerald-500">{valorTexto(despues)}</span>
            </li>
          )
        })}
      </ul>
    )
  }
  // Alta / baja: la fila entera, sin lo vacío
  const conDato = entradas.filter(([, v]) => v !== null && v !== '' && !(Array.isArray(v) && v.length === 0))
  return (
    <ul className="grid gap-x-4 gap-y-0.5 text-xs sm:grid-cols-2">
      {conDato.map(([campo, v]) => (
        <li key={campo} className="truncate" title={valorTexto(v)}>
          <span className="text-sub">{campo}: </span>
          <span className="text-ink">{valorTexto(v)}</span>
        </li>
      ))}
    </ul>
  )
}

export function BotonHistorial({ tabla, registro, className = '' }: { tabla: string; registro: string | number; className?: string }) {
  const { can, isAdmin } = useAuth()
  const [abierto, setAbierto] = useState(false)
  if (!isAdmin && !can('sistemas.auditoria.view')) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className={`btn-press inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-surface2 px-2.5 text-xs font-medium text-ink transition hover:bg-line ${className}`}
        title="Quién cambió qué y cuándo"
      >
        <History size={13} aria-hidden /> Historial
      </button>
      {abierto && <ModalHistorial tabla={tabla} registro={String(registro)} onClose={() => setAbierto(false)} />}
    </>
  )
}

function ModalHistorial({ tabla, registro, onClose }: { tabla: string; registro: string; onClose: () => void }) {
  const [filas, setFilas] = useState<FilaAuditoria[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    if (!supabase) return
    void supabase.rpc('historial_registro', { p_tabla: tabla, p_registro: registro }).then(({ data, error: e }) => {
      if (!vivo) return
      if (e) setError(e.message)
      else setFilas((data ?? []) as FilaAuditoria[])
    })
    return () => {
      vivo = false
    }
  }, [tabla, registro])

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-[130] flex items-start justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div className="mt-10 w-full max-w-2xl rounded-2xl border border-line bg-surface p-4 shadow-soft" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center gap-2">
          <History size={18} className="text-cyan-500" aria-hidden />
          <h2 className="font-display text-lg font-semibold text-ink">Historial</h2>
          <span className="truncate text-xs text-sub">
            {tabla} · {registro}
          </span>
          <button type="button" onClick={onClose} className="ml-auto rounded-lg p-1 text-sub hover:bg-surface2" aria-label="Cerrar">
            <X size={18} />
          </button>
        </div>
        {error && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-400">{error}</p>}
        {!filas && !error && (
          <div className="flex items-center gap-2 py-6 text-sm text-sub">
            <Loader2 size={16} className="animate-spin" aria-hidden /> Cargando…
          </div>
        )}
        {filas?.length === 0 && (
          <p className="py-6 text-sm text-sub">Sin cambios registrados. La auditoría empezó el 09/12/2026: lo anterior no figura.</p>
        )}
        {filas && filas.length > 0 && (
          <ol className="space-y-2">
            {filas.map((f) => (
              <li key={f.id} className="rounded-xl border border-line bg-surface2 p-3">
                <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${ACCION_UI[f.accion].cls}`}>
                    {ACCION_UI[f.accion].label}
                  </span>
                  <span className="font-medium text-ink">{f.usuario_email ?? 'sin usuario'}</span>
                  <span className="ml-auto tabular-nums text-sub">{fechaHora(f.fecha)}</span>
                </div>
                <CambiosAuditoria fila={f} />
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  )
}
