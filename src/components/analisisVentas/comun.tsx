import { useState, type ReactNode } from 'react'

/**
 * Piezas chicas compartidas por los cuadros que se replicaron del Power BI INDONESIA
 * (participación, rango horario, comparativo, Stock y venta, Histórico de precios).
 */

const nf = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
export const num = (n: number) => nf.format(Math.round(n))
export const plata = (n: number) => `$ ${nf.format(Math.round(n))}`
export const millones = (n: number) =>
  Math.abs(n) >= 1e6 ? `$ ${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M` : plata(n)
export const pct1 = (n: number) => `${n.toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`
export const varPct = (a: number, b: number | null | undefined) => (b ? (a / b - 1) * 100 : null)
export const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`

/** Colores de las porciones y series (bien distintos entre sí; el último, gris, es «Otros»). */
export const SERIES = ['#0ea5e9', '#84cc16', '#a855f7', '#f97316', '#ec4899', '#14b8a6', '#eab308', '#6366f1', '#ef4444', '#10b981', '#64748b']

export function Variacion({ v, sufijo = '%' }: { v: number | null; sufijo?: string }) {
  if (v == null || !isFinite(v)) return <span className="text-sub">—</span>
  const cls = v > 0.5 ? 'text-emerald-400' : v < -0.5 ? 'text-red-400' : 'text-sub'
  return (
    <span className={`font-semibold ${cls}`}>
      {v > 0 ? '▲' : v < 0 ? '▼' : '='} {Math.abs(v).toLocaleString('es-AR', { maximumFractionDigits: 1 })} {sufijo}
    </span>
  )
}

export function Seg<T extends string>({ valor, opciones, onChange }: { valor: T; opciones: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex flex-wrap overflow-hidden rounded-lg border border-line" role="radiogroup">
      {opciones.map(([v, t], i) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={valor === v}
          onClick={() => onChange(v)}
          className={`h-8 px-3 text-xs ${valor === v ? 'bg-lime-500/15 font-semibold text-lime-300' : 'text-sub hover:text-ink'} ${i ? 'border-l border-line' : ''}`}
        >
          {t}
        </button>
      ))}
    </div>
  )
}

/** Recuadro de sección con título e íconos a la derecha. */
export function Seccion({ icono, titulo, derecha, children, className = '' }: {
  icono: ReactNode; titulo: string; derecha?: ReactNode; children: ReactNode; className?: string
}) {
  return (
    <section className={`rounded-2xl border border-line bg-surface p-3 ${className}`}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sub">
          {icono} {titulo}
        </h2>
        {derecha && <div className="ml-auto flex flex-wrap items-center gap-2">{derecha}</div>}
      </div>
      {children}
    </section>
  )
}

/** Torta con agujero (dona) y su leyenda. valores ya ordenados; «Otros» va en gris. */
export function Dona({ titulo, items, fmt }: {
  titulo: string
  items: { etiqueta: string; valor: number; otros?: boolean }[]
  fmt: (v: number) => string
}) {
  const [sobre, setSobre] = useState<number | null>(null)
  const total = items.reduce((a, x) => a + Math.max(0, x.valor), 0)
  const R = 46, r = 28, C = 50
  let ang = -Math.PI / 2
  const arcos = items.map((x, i) => {
    const frac = total > 0 ? Math.max(0, x.valor) / total : 0
    const a0 = ang, a1 = ang + frac * Math.PI * 2
    ang = a1
    const largo = a1 - a0 > Math.PI ? 1 : 0
    const p = (rad: number, a: number) => `${C + rad * Math.cos(a)} ${C + rad * Math.sin(a)}`
    const d = frac >= 0.9999
      ? `M ${p(R, 0)} A ${R} ${R} 0 1 1 ${p(R, Math.PI)} A ${R} ${R} 0 1 1 ${p(R, 0)} M ${p(r, 0)} A ${r} ${r} 0 1 0 ${p(r, Math.PI)} A ${r} ${r} 0 1 0 ${p(r, 0)} Z`
      : `M ${p(R, a0)} A ${R} ${R} 0 ${largo} 1 ${p(R, a1)} L ${p(r, a1)} A ${r} ${r} 0 ${largo} 0 ${p(r, a0)} Z`
    return { d, frac, color: x.otros ? SERIES[SERIES.length - 1] : SERIES[i % (SERIES.length - 1)] }
  })
  const s = sobre != null ? items[sobre] : null
  return (
    <div className="rounded-xl border border-line bg-surface2/40 p-2.5">
      <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-sub">{titulo}</div>
      {total <= 0 ? (
        <div className="py-8 text-center text-xs text-sub">Sin venta</div>
      ) : (
        <div className="flex items-center gap-3">
          <svg viewBox="0 0 100 100" className="h-28 w-28 shrink-0" onMouseLeave={() => setSobre(null)} role="img" aria-label={titulo}>
            {arcos.map((a, i) => (
              <path key={i} d={a.d} fill={a.color} fillRule="evenodd" opacity={sobre == null || sobre === i ? 1 : 0.35} onMouseEnter={() => setSobre(i)} />
            ))}
            <text x="50" y="47" textAnchor="middle" fontSize="8" className="fill-sub">{s ? pct1((Math.max(0, s.valor) / total) * 100) : 'Total'}</text>
            <text x="50" y="58" textAnchor="middle" fontSize="8.5" fontWeight="700" className="fill-ink">{fmt(s ? s.valor : total)}</text>
          </svg>
          <ul className="min-w-0 flex-1 space-y-0.5 text-[11px]">
            {items.map((x, i) => (
              <li key={i} className={`flex items-center gap-1.5 ${sobre === i ? 'text-ink' : 'text-sub'}`} onMouseEnter={() => setSobre(i)} onMouseLeave={() => setSobre(null)}>
                <i className="h-2 w-2 shrink-0 rounded-sm" style={{ background: arcos[i].color }} />
                <span className="truncate" title={x.etiqueta}>{x.etiqueta}</span>
                <b className="ml-auto pl-1 tabular-nums text-ink">{pct1(arcos[i].frac * 100)}</b>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/** Fondo de una celda de mapa de calor (0..1). */
export const calor = (v: number, max: number, rgb = '132,204,22') => (max > 0 && v > 0 ? `rgba(${rgb},${0.08 + 0.62 * Math.min(1, v / max)})` : undefined)
