import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Ruler, TriangleAlert } from 'lucide-react'
import { pedirTalles, type DimTalles, type PedidoAnalisis, type Talles as DatosTalles } from '@/lib/analisisVentas'

/**
 * Análisis unidades > «Talles · venta y stock en el tiempo»: una línea por talle de UN material (remeras, pantalones,
 * calzado…: cada uno tiene sus talles), mes a mes o semana a semana (últimos 12 meses / 52 semanas hasta el «hasta» de la pantalla).
 * Venta, stock al cierre o semanas de stock, en unidades o como % de la curva. Abajo, la curva de venta del período contra
 * la curva de stock de hoy: talle que vende más % del que tiene en stock = se queda corto (rojo); al revés, sobra (ámbar).
 * Puente: accion 'analisis_talles' (puente-sql/analisis-ventas.js, sql/stock-cierres-talle.sql).
 * Maqueta: mockups/analisis-unidades.html
 */

const PALETA = ['#a78bfa', '#38bdf8', '#22c55e', '#f59e0b', '#f472b6', '#2dd4bf', '#f87171', '#84cc16', '#fb923c', '#e879f9', '#60a5fa', '#facc15', '#94a3b8']
const nf = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const num = (n: number) => nf.format(Math.round(n))
const corto = (n: number) => (Math.abs(n) >= 1e4 ? `${(n / 1e3).toLocaleString('es-AR', { maximumFractionDigits: 1 })} k` : num(n))
const dec = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })

type Metrica = 'venta' | 'stock' | 'cob'

function Seg<T extends string>({ valor, opciones, onChange }: { valor: T; opciones: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex overflow-hidden rounded-lg border border-line" role="radiogroup">
      {opciones.map(([k, t], i) => (
        <button key={k} type="button" role="radio" aria-checked={valor === k} onClick={() => onChange(k)}
          className={`h-8 px-3 text-xs ${valor === k ? 'bg-violet-500/15 font-semibold text-violet-300' : 'text-sub hover:text-ink'} ${i ? 'border-l border-line' : ''}`}>
          {t}
        </button>
      ))}
    </div>
  )
}

function Var({ v }: { v: number | null }) {
  if (v == null || !isFinite(v)) return <span className="text-sub">—</span>
  return <span className={`font-semibold ${v > 0.5 ? 'text-emerald-400' : v < -0.5 ? 'text-red-400' : 'text-sub'}`}>{v > 0 ? '▲' : v < 0 ? '▼' : '='} {Math.abs(v).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %</span>
}

export default function Talles({
  pedido, color, etiqueta,
}: {
  pedido: Pick<PedidoAnalisis, 'desde' | 'hasta' | 'comparar' | 'filtros' | 'camino'>
  color: string
  etiqueta: (dim: DimTalles, cod: string) => string
}) {
  const dim: DimTalles = 'mat'
  const [linea, setLinea] = useState('')
  const [gran, setGran] = useState<'mes' | 'sem'>('mes')
  const [met, setMet] = useState<Metrica>('venta')
  const [pctCurva, setPctCurva] = useState(false)
  const [foco, setFoco] = useState<number | null>(null)
  const [sobre, setSobre] = useState<number | null>(null)
  const [datos, setDatos] = useState<DatosTalles | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const [vuelta, setVuelta] = useState(0)
  const pedidoActual = useRef(0)

  // si el material elegido ya no está en el filtro (p. ej. se filtró otro arriba), vuelve a «el que más vende»
  const filtroLinea = pedido.filtros.mat
  useEffect(() => { if (filtroLinea?.length && linea && !filtroLinea.includes(linea)) setLinea('') }, [filtroLinea, linea])

  const clave = JSON.stringify({ pedido, linea, gran })
  useEffect(() => {
    const id = ++pedidoActual.current
    const ctrl = new AbortController()
    setCargando(true)
    const t = setTimeout(() => {
      pedirTalles({ ...pedido, dim, cod: linea, gran }, ctrl.signal)
        .then((d) => { if (id === pedidoActual.current) { setDatos(d); setError(null) } })
        .catch((e: Error) => { if (id === pedidoActual.current && e.name !== 'AbortError') setError(e.message) })
        .finally(() => { if (id === pedidoActual.current) setCargando(false) })
    }, 300)
    return () => { clearTimeout(t); ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, vuelta])

  // la primera lectura del stock por talle tarda: se vuelve a preguntar
  useEffect(() => {
    if (datos?.estado !== 'calculando') return
    const t = setTimeout(() => setVuelta((v) => v + 1), 8000)
    return () => clearTimeout(t)
  }, [datos])

  useEffect(() => setFoco(null), [datos && datos.estado === 'listo' ? datos.cod : ''])

  const listo = datos?.estado === 'listo' ? datos : null
  const lineas = datos?.valores ?? []
  const lineaActual = datos?.cod ?? linea

  // series por talle según la métrica
  const series = useMemo(() => {
    if (!listo) return []
    const semPorPunto = (k: number) => {
      const p = listo.puntos[k]
      return Math.max(1, (new Date(`${p.hasta}T12:00:00`).getTime() - new Date(`${p.desde}T12:00:00`).getTime()) / 86_400_000 + 1) / 7
    }
    return listo.talles.map((tal, j) => {
      const vals = listo.puntos.map((p, k) => {
        if (met === 'cob') {
          const v = p.venta[j], s = p.stock[j]
          if (v == null || s == null) return null
          const porSem = v / semPorPunto(k)
          return porSem > 0 ? s / porSem : null
        }
        const v = p[met][j]
        if (v == null) return null
        if (!pctCurva) return v
        const tot = p[met].reduce<number>((a, x) => a + Math.max(0, x ?? 0), 0)
        return tot > 0 ? (Math.max(0, v) / tot) * 100 : null
      })
      return { tal, color: PALETA[j % PALETA.length], vals }
    })
  }, [listo, met, pctCurva])

  const tabla = useMemo(() => {
    if (!listo) return null
    const tv = listo.tabla.reduce((a, f) => a + Math.max(0, f.venta), 0)
    const ts = listo.tabla.reduce((a, f) => a + Math.max(0, f.stock), 0)
    const tc = listo.tabla.reduce((a, f) => a + (f.comp ?? 0), 0)
    return {
      tv, ts, tc,
      filas: listo.tabla.map((f, j) => {
        const pv = tv ? (Math.max(0, f.venta) / tv) * 100 : 0
        const ps = ts ? (Math.max(0, f.stock) / ts) * 100 : 0
        const porSem = f.venta / listo.semanas
        return { ...f, j, pv, ps, dif: Math.round((ps - pv) * 10) / 10 || 0, sem: porSem > 0 ? f.stock / porSem : null }
      }),
    }
  }, [listo])

  const fmtV = (v: number) => (met === 'cob' ? dec(v) : pctCurva ? `${v.toLocaleString('es-AR', { maximumFractionDigits: 0 })} %` : corto(v))

  // gráfico
  const W = 1300, H = 300, P = { l: 58, r: 40, t: 16, b: 26 }
  const n = listo?.puntos.length ?? 0
  const vis = series.filter((_, j) => foco == null || foco === j)
  const mx = Math.max(1, ...vis.flatMap((s) => s.vals.filter((v): v is number => v != null))) * 1.1
  const x = (i: number) => P.l + (n > 1 ? (i * (W - P.l - P.r)) / (n - 1) : 0)
  const y = (v: number) => H - P.b - (v / mx) * (H - P.t - P.b)

  return (
    <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sub">
          <Ruler size={15} style={{ color }} aria-hidden /> Talles · venta y stock en el tiempo
        </h2>
        <select value={lineaActual} onChange={(e) => setLinea(e.target.value)} aria-label="Material"
          className="h-8 max-w-[260px] rounded-lg border border-line bg-surface2 px-2 text-xs text-ink">
          {!lineas.some((l) => l.cod === lineaActual) && <option value={lineaActual}>{lineaActual ? etiqueta(dim, lineaActual) : '—'}</option>}
          {lineas.map((l) => <option key={l.cod} value={l.cod}>{etiqueta(dim, l.cod)} ({num(l.unid)} u.)</option>)}
        </select>
        {cargando && <Loader2 size={14} className="animate-spin text-sub" />}
        <div className="ml-auto flex flex-wrap gap-2">
          <Seg valor={met} onChange={setMet} opciones={[['venta', 'Venta'], ['stock', 'Stock'], ['cob', 'Semanas de stock']]} />
          {met !== 'cob' && <Seg valor={pctCurva ? 'p' : 'u'} onChange={(v) => setPctCurva(v === 'p')} opciones={[['u', 'Unidades'], ['p', '% de la curva']]} />}
          <Seg valor={gran} onChange={setGran} opciones={[['mes', 'Meses'], ['sem', 'Semanas']]} />
        </div>
      </div>

      {error && (
        <div className="mb-2 flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-2 text-xs text-red-300">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}
      {datos?.estado === 'calculando' && (
        <div className="flex items-center gap-2 py-10 text-xs text-amber-200">
          <Loader2 size={14} className="animate-spin" /> Leyendo el stock por talle de todas las bases (la primera vez tarda alrededor de un minuto; después queda 3 horas).
        </div>
      )}
      {!datos && !error && <div className="flex items-center gap-2 py-10 text-xs text-sub"><Loader2 size={14} className="animate-spin" /> Calculando…</div>}

      {listo && series.length === 0 && <p className="py-8 text-center text-xs text-sub">Sin venta ni stock por talle para este material con los filtros elegidos.</p>}

      {listo && series.length > 0 && tabla && (
        <>
          <div className="mb-1 flex flex-wrap gap-1.5 text-xs">
            {series.map((s, j) => (
              <button key={s.tal} type="button" aria-pressed={foco === j} onClick={() => setFoco(foco === j ? null : j)}
                className={`inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-0.5 font-bold text-ink ${foco != null && foco !== j ? 'opacity-35' : ''}`}>
                <i className="inline-block h-[3px] w-3.5 rounded" style={{ background: s.color }} />{s.tal}
              </button>
            ))}
          </div>
          <div className="relative">
            <svg viewBox={`0 0 ${W} ${H}`} className="h-[300px] w-full" preserveAspectRatio="none" onMouseLeave={() => setSobre(null)}>
              {[0, 1, 2, 3, 4].map((k) => {
                const v = (mx * k) / 4
                return (
                  <g key={k}>
                    <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke="rgba(255,255,255,.06)" />
                    <text x={P.l - 6} y={y(v) + 4} fontSize="10" textAnchor="end" className="fill-sub">{fmtV(v)}</text>
                  </g>
                )
              })}
              {listo.puntos.map((p, i) => (gran === 'mes' || i % 4 === 0) && (
                <text key={i} x={x(i)} y={H - 8} fontSize="10" textAnchor="middle" className="fill-sub">{p.lab}</text>
              ))}
              {sobre != null && <line x1={x(sobre)} x2={x(sobre)} y1={P.t} y2={H - P.b} stroke="rgba(255,255,255,.18)" />}
              {series.map((s, j) => {
                const op = foco == null || foco === j ? 1 : 0.12
                const pts = s.vals.map((v, i) => (v == null ? null : `${x(i)},${y(v)}`)).filter(Boolean).join(' ')
                let ult = s.vals.length - 1
                while (ult >= 0 && s.vals[ult] == null) ult--
                return (
                  <g key={s.tal} opacity={op}>
                    <polyline points={pts} fill="none" stroke={s.color} strokeWidth={foco === j ? 3 : 1.8} />
                    {ult >= 0 && <text x={x(ult) + 4} y={y(s.vals[ult] as number) + 3} fontSize="10" fontWeight="800" fill={s.color}>{s.tal}</text>}
                  </g>
                )
              })}
              {listo.puntos.map((_, i) => (
                <rect key={i} x={x(i) - (W - P.l - P.r) / Math.max(1, n - 1) / 2} y={P.t} width={(W - P.l - P.r) / Math.max(1, n - 1)} height={H - P.t - P.b}
                  fill="transparent" onMouseEnter={() => setSobre(i)} />
              ))}
            </svg>
            {sobre != null && listo.puntos[sobre] && (
              <div className="pointer-events-none absolute top-2 z-10 rounded-xl border border-line2 bg-[#0b0f17] p-2 text-xs shadow-xl"
                style={sobre > n / 2 ? { right: `${((W - x(sobre)) / W) * 100 + 1}%` } : { left: `${(x(sobre) / W) * 100 + 1}%` }}>
                <b className="text-ink">{listo.puntos[sobre].lab}</b> <span className="text-sub">· stock al {listo.puntos[sobre].cierre.slice(8)}/{listo.puntos[sobre].cierre.slice(5, 7)}</span>
                {listo.talles.map((t, j) => (
                  <div key={t} className="tabular-nums text-ink">
                    <span style={{ color: series[j]?.color }}>●</span> {t}: venta {listo.puntos[sobre].venta[j] == null ? '—' : num(listo.puntos[sobre].venta[j] as number)} · stock {listo.puntos[sobre].stock[j] == null ? '—' : num(listo.puntos[sobre].stock[j] as number)}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[860px] text-[13px] tabular-nums [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
              <thead className="text-[10px] uppercase tracking-wider text-sub">
                <tr className="border-b border-line">
                  <th className="px-2 py-2 text-left">Talle</th>
                  <th className="px-2 py-2 text-right">Venta período</th>
                  {listo.comparado && <th className="px-2 py-2 text-right">Var. vs comp.</th>}
                  <th className="px-2 py-2 text-right">% curva venta</th>
                  <th className="px-2 py-2 text-right">Stock hoy</th>
                  <th className="px-2 py-2 text-right">% curva stock</th>
                  <th className="px-2 py-2 text-right" title="% curva stock − % curva venta">Dif. pp</th>
                  <th className="px-2 py-2 text-right">Semanas stock</th>
                  <th className="px-2 py-2 text-left">Curva venta vs stock</th>
                </tr>
              </thead>
              <tbody>
                {tabla.filas.map((f) => (
                  <tr key={f.tal} onClick={() => setFoco(foco === f.j ? null : f.j)}
                    className={`cursor-pointer border-b border-line hover:bg-white/[.04] ${foco === f.j ? 'bg-violet-500/10' : ''}`}>
                    <td className="px-2 py-1.5 font-bold" style={{ color: series[f.j]?.color }}>{f.tal}</td>
                    <td className="px-2 py-1.5 text-right font-semibold text-ink">{num(f.venta)}</td>
                    {listo.comparado && <td className="px-2 py-1.5 text-right"><Var v={f.comp ? (f.venta / f.comp - 1) * 100 : null} /></td>}
                    <td className="px-2 py-1.5 text-right">{dec(f.pv)} %</td>
                    <td className="px-2 py-1.5 text-right">{num(f.stock)}</td>
                    <td className="px-2 py-1.5 text-right">{dec(f.ps)} %</td>
                    <td className={`px-2 py-1.5 text-right font-bold ${f.dif < -2 ? 'text-red-400' : f.dif > 2 ? 'text-amber-400' : 'text-sub'}`}>
                      {f.dif.toLocaleString('es-AR', { maximumFractionDigits: 1, signDisplay: 'always' })}
                    </td>
                    <td className={`px-2 py-1.5 text-right ${f.sem == null ? '' : f.sem < 2 ? 'font-bold text-red-400' : f.sem > 12 ? 'text-amber-400' : ''}`}>
                      {f.sem == null ? '—' : dec(f.sem)}
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="grid min-w-[140px] gap-0.5">
                        <div className="relative h-1.5 rounded bg-line"><i className="absolute inset-y-0 left-0 rounded" style={{ width: `${Math.min(100, f.pv * 3)}%`, background: series[f.j]?.color }} /></div>
                        <div className="relative h-1.5 rounded bg-line"><i className="absolute inset-y-0 left-0 rounded bg-slate-500" style={{ width: `${Math.min(100, f.ps * 3)}%` }} /></div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-bold text-ink">
                  <td className="px-2 py-2">Total</td>
                  <td className="px-2 py-2 text-right">{num(tabla.tv)}</td>
                  {listo.comparado && <td className="px-2 py-2 text-right"><Var v={tabla.tc ? (tabla.tv / tabla.tc - 1) * 100 : null} /></td>}
                  <td className="px-2 py-2 text-right">100 %</td>
                  <td className="px-2 py-2 text-right">{num(tabla.ts)}</td>
                  <td className="px-2 py-2 text-right">100 %</td>
                  <td />
                  <td className="px-2 py-2 text-right">{tabla.tv > 0 ? dec(tabla.ts / (tabla.tv / listo.semanas)) : '—'}</td>
                  <td className="px-2 py-2 text-[11px] font-normal text-sub">barra de color = venta · gris = stock</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="mt-2 text-[11px] text-sub">
            Tocá un talle (leyenda o tabla) para resaltarlo. Dif. pp en rojo: el talle vende más % del que tiene en stock (se queda corto); en ámbar: sobra.
            Stock al cierre de cada mes / domingo (stock de hoy menos los movimientos posteriores); el del período en curso es el de hoy.
            La tabla es del período elegido arriba; el gráfico, de los últimos {gran === 'mes' ? '12 meses' : '52 semanas'} hasta esa fecha.
            {listo.tabla.some((f) => f.otros) && ' «Otros» junta los talles con menos del 0,3 % de la venta y del stock.'}
            {listo.sin_talle > 0 && ` ${listo.sin_talle} días del período todavía no tienen talle (se releen solos por detrás): esa venta cae en «(sin talle)».`}
            {listo.fallidas.length > 0 && ` Bases sin leer: ${listo.fallidas.map((b) => b.base).join(', ')}.`}
            {listo.sin_historial.length > 0 && ` Sin historial de stock completo: ${listo.sin_historial.map((b) => `${b.base} (desde ${b.desde})`).join(', ')}.`}
          </p>
        </>
      )}
    </section>
  )
}
