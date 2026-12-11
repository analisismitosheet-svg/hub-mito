import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Ruler, TriangleAlert } from 'lucide-react'
import { DIMS_TABLA, TITULO_DIM, pedirTalles, type Dim, type DimTalles, type PedidoAnalisis, type Talles as DatosTalles } from '@/lib/analisisVentas'

/**
 * Análisis unidades > «Talles · venta y stock en el tiempo»: los talles de UN valor de «Abrir por» (un material —remeras,
 * calzado…—, un proveedor, una línea, un local, un artículo…), mes a mes o semana a semana dentro del período de arriba
 * (si no da 2 meses va por semanas; si no da 2 semanas, por días).
 * Venta, stock al cierre o semanas de stock, en unidades o como % de la curva. Abajo, la curva de venta del período contra
 * la curva de stock de hoy: talle que vende más % del que tiene en stock = se queda corto (rojo); al revés, sobra (ámbar).
 * Puente: accion 'analisis_talles' (puente-sql/analisis-ventas.js, sql/stock-cierres-talle.sql).
 * Maqueta: mockups/analisis-unidades.html
 */

const PALETA = ['#a78bfa', '#38bdf8', '#22c55e', '#f59e0b', '#f472b6', '#2dd4bf', '#f87171', '#84cc16', '#fb923c', '#e879f9', '#60a5fa', '#facc15', '#94a3b8']
const nf = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const num = (n: number) => nf.format(Math.round(n))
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
  etiqueta: (dim: Dim, cod: string) => string
}) {
  const [dim, setDimSel] = useState<DimTalles>('total')
  const [linea, setLinea] = useState('')
  const setDim = (d: DimTalles) => { setDimSel(d); setLinea('') }
  const [gran, setGran] = useState<'mes' | 'sem'>('mes')
  const [met, setMet] = useState<Metrica>('venta')
  const [pctCurva, setPctCurva] = useState(false)
  // talles elegidos (vacío = todos)
  const [elegidos, setElegidos] = useState<Set<number>>(new Set())
  // «vs»: una línea de stock y una de venta de los talles elegidos (como Stock a fecha vs venta); «talle»: una línea por talle
  const [vista, setVista] = useState<'vs' | 'talle'>('vs')
  const alternar = (j: number) => setElegidos((s) => { const t = new Set(s); if (t.has(j)) t.delete(j); else t.add(j); return t })
  const hayEleccion = elegidos.size > 0
  const visible = (j: number) => !hayEleccion || elegidos.has(j)
  const [sobre, setSobre] = useState<number | null>(null)
  const [datos, setDatos] = useState<DatosTalles | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const [vuelta, setVuelta] = useState(0)
  const pedidoActual = useRef(0)

  // si el material elegido ya no está en el filtro (p. ej. se filtró otro arriba), vuelve a «el que más vende»
  const filtroLinea = dim === 'local' ? pedido.filtros.locales : dim === 'art' || dim === 'total' ? undefined : (pedido.filtros as Record<string, string[] | undefined>)[dim]
  useEffect(() => { if (filtroLinea?.length && linea && !filtroLinea.includes(linea)) setLinea('') }, [filtroLinea, linea])

  const clave = JSON.stringify({ pedido, dim, linea, gran })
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

  useEffect(() => setElegidos(new Set()), [datos && datos.estado === 'listo' ? datos.cod : ''])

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

  const selTabla = useMemo(() => {
    if (!tabla || !hayEleccion) return null
    const fs = tabla.filas.filter((f) => elegidos.has(f.j))
    const v = fs.reduce((a, f) => a + f.venta, 0), st = fs.reduce((a, f) => a + f.stock, 0), c = fs.reduce((a, f) => a + (f.comp ?? 0), 0)
    return { v, s: st, c, pv: fs.reduce((a, f) => a + f.pv, 0), ps: fs.reduce((a, f) => a + f.ps, 0) }
  }, [tabla, elegidos, hayEleccion])

  const fmtV = (v: number) => (met === 'cob' ? dec(v) : pctCurva ? `${v.toLocaleString('es-AR', { maximumFractionDigits: 0 })} %` : num(v))

  // gráfico
  const W = 1300, H = 300, P = { l: 58, r: 40, t: 16, b: 26 }
  const n = listo?.puntos.length ?? 0
  const vis = series.filter((_, j) => visible(j))
  const mx = Math.max(1, ...vis.flatMap((s) => s.vals.filter((v): v is number => v != null))) * 1.1
  const x = (i: number) => P.l + (n > 1 ? (i * (W - P.l - P.r)) / (n - 1) : 0)
  const y = (v: number) => H - P.b - (v / mx) * (H - P.t - P.b)

  return (
    <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sub">
          <Ruler size={15} style={{ color }} aria-hidden /> Talles · venta y stock en el tiempo
        </h2>
        {dim !== 'total' && <select value={lineaActual} onChange={(e) => setLinea(e.target.value)} aria-label={TITULO_DIM[dim]}
          className="h-8 max-w-[260px] rounded-lg border border-line bg-surface2 px-2 text-xs text-ink">
          {!lineas.some((l) => l.cod === lineaActual) && <option value={lineaActual}>{lineaActual ? etiqueta(dim, lineaActual) : '—'}</option>}
          {lineas.map((l) => <option key={l.cod} value={l.cod}>{etiqueta(dim, l.cod)} ({num(l.unid)} u.)</option>)}
        </select>}
        {cargando && <Loader2 size={14} className="animate-spin text-sub" />}
        <div className="ml-auto flex flex-wrap gap-2">
          <Seg valor={vista} onChange={setVista} opciones={[['vs', 'Venta y stock'], ['talle', 'Por talle']]} />
          {vista === 'talle' && <Seg valor={met} onChange={setMet} opciones={[['venta', 'Venta'], ['stock', 'Stock'], ['cob', 'Semanas de stock']]} />}
          {vista === 'talle' && met !== 'cob' && <Seg valor={pctCurva ? 'p' : 'u'} onChange={(v) => setPctCurva(v === 'p')} opciones={[['u', 'Unidades'], ['p', '% de la curva']]} />}
          <Seg valor={gran} onChange={setGran} opciones={[['mes', 'Meses'], ['sem', 'Semanas']]} />
        </div>
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[11px] font-bold uppercase tracking-wider text-sub">Abrir por</span>
        <button type="button" aria-pressed={dim === 'total'} onClick={() => setDim('total')}
          className={`rounded-full border px-3 py-1 text-xs ${dim === 'total' ? 'border-violet-400/70 bg-violet-500/15 font-semibold text-ink' : 'border-line text-sub hover:text-ink'}`}>
          Total talles
        </button>
        {DIMS_TABLA.map((d) => (
          <button key={d} type="button" aria-pressed={dim === d} onClick={() => setDim(d)}
            className={`rounded-full border px-3 py-1 text-xs ${dim === d ? 'border-violet-400/70 bg-violet-500/15 font-semibold text-ink' : 'border-line text-sub hover:text-ink'}`}>
            {TITULO_DIM[d]}
          </button>
        ))}
        {listo && listo.gran !== gran && (
          <span className="ml-auto text-[11px] text-amber-300">El período es corto: va por {listo.gran === 'sem' ? 'semanas' : 'días'}.</span>
        )}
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

      {listo && series.length === 0 && <p className="py-8 text-center text-xs text-sub">Sin venta ni stock por talle con los filtros elegidos.</p>}

      {listo && series.length > 0 && tabla && (
        <>
          <div className="mb-1 flex flex-wrap items-center gap-1.5 text-xs">
            {series.map((s, j) => (
              <button key={s.tal} type="button" aria-pressed={elegidos.has(j)} onClick={() => alternar(j)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-bold text-ink ${elegidos.has(j) ? 'border-violet-400/70 bg-violet-500/15' : 'border-line'} ${hayEleccion && !elegidos.has(j) ? 'opacity-35' : ''}`}>
                <i className="inline-block h-[3px] w-3.5 rounded" style={{ background: s.color }} />{s.tal}
              </button>
            ))}
          </div>
          <div className="mb-1 flex flex-wrap items-center gap-3 text-xs text-sub">
            <span>{hayEleccion ? `${elegidos.size} talle${elegidos.size > 1 ? 's' : ''} elegido${elegidos.size > 1 ? 's' : ''}` : 'Tocá uno o varios talles para ver solo esos'}</span>
            {hayEleccion && <button type="button" className="text-sky-400 underline" onClick={() => setElegidos(new Set())}>Ver todos</button>}
            <button type="button" className="text-sky-400 underline" onClick={() => setElegidos(new Set(series.map((_, j) => j).filter((j) => !elegidos.has(j))))}>Invertir</button>
          </div>
          {vista === 'vs' && dim === 'total' && !hayEleccion && (() => {
            // «Total talles» sin talles elegidos: una sola línea de stock y una de venta con la suma de todos
            const suma = (arr: (number | null)[]) => (arr.every((v) => v == null) ? null : arr.reduce<number>((a, v) => a + (v ?? 0), 0))
            const puntos = listo.puntos.map((p) => ({ ...p, venta: [suma(p.venta)], stock: [suma(p.stock)] }))
            return <VentaStock puntos={puntos} js={[0]} gran={listo.gran} talles={['Total']} colores={['#f59e0b']} total />
          })()}
          {vista === 'vs' && !(dim === 'total' && !hayEleccion) && <VentaStock puntos={listo.puntos} js={hayEleccion ? [...elegidos].sort((a, b) => a - b) : listo.talles.map((_, j) => j)} gran={listo.gran}
            talles={listo.talles} colores={series.map((x) => x.color)} />}
          {vista === 'talle' && <div className="relative">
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
              {listo.puntos.map((p, i) => (n <= 16 || i % Math.ceil(n / 13) === 0) && (
                <text key={i} x={x(i)} y={H - 8} fontSize="10" textAnchor="middle" className="fill-sub">{p.lab}</text>
              ))}
              {sobre != null && <line x1={x(sobre)} x2={x(sobre)} y1={P.t} y2={H - P.b} stroke="rgba(255,255,255,.18)" />}
              {series.map((s, j) => {
                if (!visible(j)) return null
                const pts = s.vals.map((v, i) => (v == null ? null : `${x(i)},${y(v)}`)).filter(Boolean).join(' ')
                let ult = s.vals.length - 1
                while (ult >= 0 && s.vals[ult] == null) ult--
                return (
                  <g key={s.tal}>
                    <polyline points={pts} fill="none" stroke={s.color} strokeWidth={hayEleccion ? 2.4 : 1.8} />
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
              <div className="pointer-events-none absolute top-2 z-10 rounded-lg border border-line bg-[var(--surface-solid)] px-3 py-2 text-xs shadow-xl"
                style={sobre > n / 2 ? { right: `${((W - x(sobre)) / W) * 100 + 1}%` } : { left: `${(x(sobre) / W) * 100 + 1}%` }}>
                <b className="text-ink">{listo.puntos[sobre].lab}</b> <span className="text-sub">· stock al {listo.puntos[sobre].cierre.slice(8)}/{listo.puntos[sobre].cierre.slice(5, 7)}</span>
                {listo.talles.map((t, j) => visible(j) && (
                  <div key={t} className="tabular-nums text-ink">
                    <span style={{ color: series[j]?.color }}>●</span> {t}: venta {listo.puntos[sobre].venta[j] == null ? '—' : num(listo.puntos[sobre].venta[j] as number)} · stock {listo.puntos[sobre].stock[j] == null ? '—' : num(listo.puntos[sobre].stock[j] as number)}
                  </div>
                ))}
              </div>
            )}
          </div>}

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
                  <tr key={f.tal} onClick={() => alternar(f.j)}
                    className={`cursor-pointer border-b border-line hover:bg-white/[.04] ${elegidos.has(f.j) ? 'bg-violet-500/10' : ''}`}>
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
                {selTabla && (
                  <tr className="border-b border-line bg-violet-500/10 font-bold text-ink">
                    <td className="px-2 py-2">Selección ({elegidos.size})</td>
                    <td className="px-2 py-2 text-right">{num(selTabla.v)}</td>
                    {listo.comparado && <td className="px-2 py-2 text-right"><Var v={selTabla.c ? (selTabla.v / selTabla.c - 1) * 100 : null} /></td>}
                    <td className="px-2 py-2 text-right">{dec(selTabla.pv)} %</td>
                    <td className="px-2 py-2 text-right">{num(selTabla.s)}</td>
                    <td className="px-2 py-2 text-right">{dec(selTabla.ps)} %</td>
                    <td className={`px-2 py-2 text-right ${selTabla.ps - selTabla.pv < -2 ? 'text-red-400' : selTabla.ps - selTabla.pv > 2 ? 'text-amber-400' : 'text-sub'}`}>
                      {(Math.round((selTabla.ps - selTabla.pv) * 10) / 10 || 0).toLocaleString('es-AR', { maximumFractionDigits: 1, signDisplay: 'always' })}
                    </td>
                    <td className="px-2 py-2 text-right">{selTabla.v > 0 ? dec(selTabla.s / (selTabla.v / listo.semanas)) : '—'}</td>
                    <td />
                  </tr>
                )}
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
            Tocá uno o varios talles (arriba o en la tabla) para ver solo esos: «Venta y stock» muestra de cada talle su stock (línea llena) y su venta (punteada); la fila «Selección» de la tabla los suma. Dif. pp en rojo: el talle vende más % del que tiene en stock (se queda corto); en ámbar: sobra.
            Stock al cierre de cada mes / domingo (stock de hoy menos los movimientos posteriores); el del período en curso es el de hoy.
            La tabla y el gráfico son del período elegido arriba (el gráfico, {listo.gran === 'mes' ? 'mes a mes' : listo.gran === 'sem' ? 'semana a semana' : 'día a día'}; el último tramo puede estar a medias).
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


/**
 * Por cada talle elegido, su stock al cierre (línea llena, eje izq.) y su venta (punteada, eje der.), del color del talle.
 * No suma talles: cada uno tiene sus dos líneas.
 */
function VentaStock({ puntos, js, gran, talles, colores, total = false }: {
  puntos: { lab: string; desde: string; hasta: string; cierre: string; venta: (number | null)[]; stock: (number | null)[] }[]
  js: number[]
  gran: 'mes' | 'sem' | 'dia'
  talles: string[]
  colores: string[]
  /** suma de todos los talles: stock ámbar y venta verde, las dos llenas (como «Stock a fecha vs venta») */
  total?: boolean
}) {
  const [sobre, setSobre] = useState<number | null>(null)
  const cS = (j: number) => (total ? '#f59e0b' : colores[j])
  const cV = (j: number) => (total ? '#a3e635' : colores[j])
  const n = puntos.length
  const unidad = gran === 'mes' ? 'meses' : gran === 'sem' ? 'semanas' : 'días'
  const W = 1300, H = 320, P = { l: 58, r: 58, t: 22, b: 26 }
  const yTop = P.t, yBot = H - P.b
  const x = (i: number) => P.l + (n > 1 ? (i * (W - P.l - P.r)) / (n - 1) : 0)
  const mxS = Math.max(1, ...puntos.flatMap((p) => js.map((j) => p.stock[j] ?? 0))) * 1.1
  const mxV = Math.max(1, ...puntos.flatMap((p) => js.map((j) => p.venta[j] ?? 0))) * 1.1
  const yS = (v: number) => yBot - (v / mxS) * (yBot - yTop)
  const yV = (v: number) => yBot - (v / mxV) * (yBot - yTop)
  const linea = (arr: (j: number, i: number) => number | null, j: number, yf: (v: number) => number) =>
    puntos.map((_, i) => { const v = arr(j, i); return v == null ? null : `${x(i)},${yf(v)}` }).filter(Boolean).join(' ')
  const p = sobre != null ? puntos[sobre] : null
  const muchos = js.length > 8

  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center gap-3 text-[11px] text-sub">
        <span><svg width="22" height="6" className="mr-1 inline align-middle"><line x1="0" x2="22" y1="3" y2="3" stroke={total ? '#f59e0b' : 'currentColor'} strokeWidth="2.6" /></svg>Stock al cierre (eje izq.)</span>
        <span><svg width="22" height="6" className="mr-1 inline align-middle"><line x1="0" x2="22" y1="3" y2="3" stroke={total ? '#a3e635' : 'currentColor'} strokeWidth={total ? 2.6 : 2} strokeDasharray={total ? undefined : '5 3'} /></svg>Venta (eje der.)</span>
        <span>{total ? 'Suma de todos los talles. Tocá talles arriba para verlos por separado.' : `Cada talle con su color.${muchos ? ' Con muchos talles se vuelve difícil de leer: elegí algunos arriba.' : ''}`}</span>
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" onMouseLeave={() => setSobre(null)}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            const sx = ((e.clientX - r.left) / r.width) * W
            setSobre(Math.max(0, Math.min(n - 1, Math.round(((sx - P.l) / (W - P.l - P.r)) * (n - 1)))))
          }}>
          {[0, 1, 2, 3, 4].map((k) => (
            <g key={k}>
              <line x1={P.l} x2={W - P.r} y1={yS((mxS * k) / 4)} y2={yS((mxS * k) / 4)} stroke="currentColor" className="text-line" />
              <text x={P.l - 6} y={yS((mxS * k) / 4) + 4} fontSize="10" textAnchor="end" className="fill-sub">{num((mxS * k) / 4)}</text>
              <text x={W - P.r + 6} y={yV((mxV * k) / 4) + 4} fontSize="10" className="fill-sub">{num((mxV * k) / 4)}</text>
            </g>
          ))}
          <text x={P.l - 6} y={yTop - 8} fontSize="9" textAnchor="end" fontWeight="800" className="fill-sub">STOCK</text>
          <text x={W - P.r + 6} y={yTop - 8} fontSize="9" fontWeight="800" className="fill-sub">VENTA</text>
          {puntos.map((q, i) => (n <= 16 || i % Math.ceil(n / 13) === 0) && (
            <text key={i} x={x(i)} y={H - 8} fontSize="10" textAnchor="middle" className="fill-sub">{q.lab}</text>
          ))}
          {sobre != null && <line x1={x(sobre)} x2={x(sobre)} y1={yTop} y2={yBot} stroke="currentColor" className="text-sub" strokeDasharray="3 3" opacity=".5" />}
          {js.map((j) => (
            <g key={j}>
              <polyline points={linea((jj, i) => puntos[i].stock[jj], j, yS)} fill="none" stroke={cS(j)} strokeWidth="2.6" strokeLinejoin="round" />
              <polyline points={linea((jj, i) => puntos[i].venta[jj], j, yV)} fill="none" stroke={cV(j)} strokeWidth={total ? 2.6 : 2} strokeDasharray={total ? undefined : '6 4'} strokeLinejoin="round" />
              {n <= 24 && puntos.map((q, i) => (
                <g key={i}>
                  {q.stock[j] != null && <circle cx={x(i)} cy={yS(q.stock[j] as number)} r="3.2" fill={cS(j)} />}
                  {q.venta[j] != null && <circle cx={x(i)} cy={yV(q.venta[j] as number)} r="3.2" fill={total ? cV(j) : 'var(--surface-solid)'} stroke={cV(j)} strokeWidth="1.8" />}
                </g>
              ))}
              {(() => {
                let u = n - 1
                while (u >= 0 && puntos[u].stock[j] == null) u--
                return u >= 0 && !muchos && !total ? <text x={x(u) + 5} y={yS(puntos[u].stock[j] as number) + 3} fontSize="10" fontWeight="800" fill={colores[j]}>{talles[j]}</text> : null
              })()}
            </g>
          ))}
        </svg>
        {p && sobre != null && (
          <div className="pointer-events-none absolute top-0 z-10 rounded-lg border border-line bg-[var(--surface-solid)] px-3 py-2 text-xs shadow-xl"
            style={sobre > n / 2 ? { right: `${((W - x(sobre)) / W) * 100 + 1}%` } : { left: `${(x(sobre) / W) * 100 + 1}%` }}>
            <b className="text-ink">{p.lab}</b> <span className="text-sub">· stock al {p.cierre.slice(8)}/{p.cierre.slice(5, 7)}{sobre === n - 1 ? ' (venta a medias)' : ''}</span>
            <table className="mt-1 tabular-nums">
              <thead className="text-[10px] uppercase text-sub"><tr><th className="pr-3 text-left">Talle</th><th className="pr-3 text-right">Stock</th><th className="pr-3 text-right">Venta</th><th className="text-right">Cobert.</th></tr></thead>
              <tbody>
                {js.map((j) => {
                  const st = p.stock[j], v = p.venta[j]
                  return (
                    <tr key={j} className="text-ink">
                      <td className="pr-3 font-bold" style={{ color: colores[j] }}>{talles[j]}</td>
                      <td className="pr-3 text-right">{st == null ? '—' : num(st)}</td>
                      <td className="pr-3 text-right">{v == null ? '—' : num(v)}</td>
                      <td className="text-right">{st != null && v ? `${dec(st / v)} ${unidad === 'meses' ? 'm' : unidad === 'semanas' ? 'sem' : 'd'}` : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
