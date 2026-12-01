import type { ReactNode } from 'react'
import { Trophy, UserPlus } from 'lucide-react'
import type { Emp } from '@/lib/horarios'
import { GRUPOS, NOVEDADES, cargoDe, colorPct, colorPuntaje, detalleRank, grupoDe, type Cargo, type Pesos, type Rank } from '@/lib/rankLegajos'

/* ------------------------------------------------------------------ */
/*  Tarjetas de legajos sugeridos para sumar a un local, ordenados por  */
/*  rank (conducta + tickets por hora). Lo usa PlanillaMensual en el    */
/*  panel «Sugeridos para sumar» y en «Agregar legajo» por categoría.   */
/* ------------------------------------------------------------------ */

export interface Candidato { emp: Emp; locales: string[]; cargo: Cargo }

interface Props {
  candidatos: Candidato[]
  rank: Map<string, Rank>
  ventaPorLegajo: (local: string) => number | null
  textoBoton: (c: Candidato) => string
  onSumar: (c: Candidato) => void
  vacio: string
  deshabilitado?: boolean
  cuantos?: number
  pie?: ReactNode
  pesos?: Pesos
}

const millones = (n: number) => `$ ${(n / 1e6).toFixed(1).replace('.', ',')} M`

export default function SugeridosLocal({ candidatos, rank, ventaPorLegajo, textoBoton, onSumar, vacio, deshabilitado, cuantos = 6, pie, pesos }: Props) {
  const lista = candidatos
    .map((c) => ({ ...c, r: rank.get(c.emp.legajo) }))
    .filter((c): c is Candidato & { r: Rank } => !!c.r)
    .sort((a, b) => b.r.puntaje - a.r.puntaje)
    .slice(0, cuantos)

  if (!lista.length) return <p className="text-sm text-sub">{vacio}</p>
  return (
    <>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {lista.map((c, i) => {
          const vpl = c.locales.length ? ventaPorLegajo(c.locales[0]) : null
          return (
            <div key={c.emp.legajo} className={`flex flex-col gap-1.5 rounded-xl border bg-surface2 p-2.5 ${i === 0 ? 'border-emerald-500/50' : 'border-transparent'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1 text-[13px] font-semibold text-ink">
                    {i === 0 && <Trophy size={13} className="shrink-0 text-amber-500" aria-label="Mejor rank" />} {c.emp.nombre}
                  </p>
                  <p className="text-[11px] text-sub">
                    {c.emp.legajo} · {cargoDe(c.cargo).n} ·{' '}
                    {c.locales.length
                      ? <>hoy en <b className="text-ink">{c.locales.join(' y ')}</b>{vpl != null && <> ({millones(vpl)}/legajo)</>}</>
                      : <b className="text-amber-500">sin local</b>}
                  </p>
                </div>
                <span className={`shrink-0 rounded-lg px-1.5 text-lg font-extrabold tabular-nums ${colorPuntaje(c.r.puntaje)}`} title={detalleRank(c.r, c.cargo, pesos)}>{c.r.puntaje}</span>
              </div>
              <p className="text-[11px] text-sub">
                Conducta <b className="text-ink">{c.r.conducta}</b> · Tickets/h{' '}
                <span className={`rounded px-1 font-bold ${colorPct(c.r.pct)}`}>{c.r.pct == null ? 'sin dato' : `${c.r.pct} %`}</span>
                {c.r.pct != null && <> del mejor de {GRUPOS[grupoDe(c.cargo)]}</>}
              </p>
              <div className="flex flex-wrap gap-1">
                {c.r.nov.some(Boolean)
                  ? NOVEDADES.map((n, j) => c.r.nov[j] ? (
                    <span key={n.k} className="rounded px-1.5 text-[10px] font-semibold" style={{ color: n.color, background: `${n.color}22` }}>{n.n} {c.r.nov[j]}</span>
                  ) : null)
                  : <span className="rounded bg-emerald-500/15 px-1.5 text-[10px] font-semibold text-emerald-500">Sin novedades</span>}
              </div>
              <button
                disabled={deshabilitado} onClick={() => onSumar(c)}
                className="btn-press mt-auto flex items-center gap-1.5 self-start rounded-lg bg-indigo-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-600 disabled:opacity-50"
              >
                <UserPlus size={13} aria-hidden /> {textoBoton(c)}
              </button>
            </div>
          )
        })}
      </div>
      {pie}
    </>
  )
}
