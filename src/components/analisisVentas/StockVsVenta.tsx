import { useEffect, useRef, useState } from 'react'
import { Boxes, Loader2, TriangleAlert } from 'lucide-react'
import { pedirCierres, type Cierres, type PedidoAnalisis, type PuntoCierre } from '@/lib/analisisVentas'

/**
 * Análisis ventas > «Stock a fecha vs venta»: stock en unidades al cierre de cada mes (o domingo) del año contra la venta
 * en unidades de ese mes/semana, con el año anterior punteado y la cobertura (stock ÷ venta) abajo.
 * El stock sale como el de «Stock a una fecha» (stock de hoy − movimientos posteriores de ADT_COMB), pero todas las fechas
 * de una sola lectura: accion 'analisis_cierres', puente-sql/sql/stock-cierres.sql. Mismos filtros que la pantalla.
 * Maqueta: mockups/analisis-ventas-lineas.html
 */

const AMBAR = '#f59e0b', VERDE = '#a3e635', TEAL = '#2dd4bf'
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
const nf = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const num = (n: number) => nf.format(Math.round(n))
const corto = (n: number) => (Math.abs(n) >= 1e4 ? `${(n / 1e3).toLocaleString('es-AR', { maximumFractionDigits: 0 })} k` : num(n))
const dec = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 1 })
const pct = (a: number, b: number | null | undefined) => (b ? (a / b - 1) * 100 : null)
const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`

function Var({ v }: { v: number | null }) {
  if (v == null || !isFinite(v)) return null
  return (
    <span className={`font-semibold ${v >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
      {v >= 0 ? '▲' : '▼'} {Math.abs(v).toLocaleString('es-AR', { maximumFractionDigits: 1 })}%
    </span>
  )
}

function Seg<T extends string | number>({ valor, opciones, onChange }: { valor: T; opciones: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex overflow-hidden rounded-lg border border-line" role="radiogroup">
      {opciones.map(([k, t], i) => (
        <button key={String(k)} type="button" role="radio" aria-checked={valor === k} onClick={() => onChange(k)}
          className={`h-8 px-3 text-xs ${valor === k ? 'bg-lime-500/15 font-semibold text-lime-300' : 'text-sub hover:text-ink'} ${i ? 'border-l border-line' : ''}`}>
          {t}
        </button>
      ))}
    </div>
  )
}

export default function StockVsVenta({
  filtros, camino, color, anioMin,
}: {
  filtros: PedidoAnalisis['filtros']
  camino: PedidoAnalisis['camino']
  color: string
  anioMin: number
}) {
  const anioHoy = Number(new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Cordoba' }).slice(0, 4))
  const [anio, setAnio] = useState(anioHoy)
  const [gran, setGran] = useState<'mes' | 'sem'>('mes')
  const [conAnt, setConAnt] = useState(true)
  const [etiquetas, setEtiquetas] = useState(false)
  const [datos, setDatos] = useState<Cierres | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const [vuelta, setVuelta] = useState(0)
  const [sobre, setSobre] = useState<number | null>(null)
  const pedidoActual = useRef(0)

  const clave = JSON.stringify({ anio, gran, filtros, camino })
  useEffect(() => {
    const id = ++pedidoActual.current
    const ctrl = new AbortController()
    setCargando(true)
    const t = setTimeout(() => {
      pedirCierres({ anio, gran, filtros, camino }, ctrl.signal)
        .then((d) => {
          if (id !== pedidoActual.current) return
          setDatos(d)
          setError(null)
        })
        .catch((e: Error) => { if (id === pedidoActual.current && e.name !== 'AbortError') setError(e.message) })
        .finally(() => { if (id === pedidoActual.current) setCargando(false) })
    }, 300)
    return () => { clearTimeout(t); ctrl.abort() }
  }, [clave, vuelta])

  // mientras el puente lee los movimientos, se vuelve a preguntar
  const calculando = datos?.estado === 'calculando'
  useEffect(() => {
    if (!calculando) return
    const t = setTimeout(() => setVuelta((v) => v + 1), 4000)
    return () => clearTimeout(t)
  }, [calculando, datos])

  const anios = Array.from({ length: anioHoy - anioMin + 1 }, (_, i) => anioHoy - i)
  const listo = datos?.estado === 'listo' ? datos : null
  const pts = (listo?.puntos ?? []).filter((p): p is PuntoCierre => !!p)
  const verAnt = conAnt && pts.some((p) => p.ant)
  const n = listo ? listo.puntos.length : gran === 'mes' ? 12 : 52
  const unidad = listo?.gran === 'sem' ? 'semanas' : 'meses'
  // la cobertura de un período a medias se calcula con la venta llevada al período entero
  const ventaEntera = (p: PuntoCierre) => {
    if (p.venta == null) return null
    if (!p.parcial) return p.venta
    const total = Math.round((new Date(`${p.hasta}T12:00:00`).getTime() - new Date(`${p.desde}T12:00:00`).getTime()) / 864e5) + 1
    const pasados = Math.round((new Date(`${p.cierre}T12:00:00`).getTime() - new Date(`${p.desde}T12:00:00`).getTime()) / 864e5)
    return pasados > 0 ? (p.venta * total) / pasados : null
  }
  const cob = (p: PuntoCierre) => { const v = ventaEntera(p); return v ? p.stock / v : null }
  // cobertura del mismo período del año anterior (con la venta entera del período)
  const cobAnt = (p: PuntoCierre) => {
    if (!p.ant?.venta) return null
    const v = p.parcial ? ventaEntera({ ...p, venta: p.ant.venta }) : p.ant.venta
    return v ? p.ant.stock / v : null
  }
  /** se está acumulando: más de 15 % de cobertura que el mismo período del año anterior */
  const alta = (p: PuntoCierre) => { const c = cob(p), a = cobAnt(p); return c != null && a != null && c > a * 1.15 }

  const W = 1300, H = 400, P = { l: 60, r: 60, t: 22, b: 26 }, HB = 70, GAP = 24
  const yTop = P.t, yBot = H - P.b - HB - GAP
  const mxS = Math.max(1, ...pts.map((p) => p.stock), ...(verAnt ? pts.map((p) => p.ant?.stock ?? 0) : [])) * 1.1
  const mxV = Math.max(1, ...pts.map((p) => p.venta ?? 0), ...(verAnt ? pts.map((p) => p.ant?.venta ?? 0) : [])) * 1.25
  const x = (i: number) => P.l + (i * (W - P.l - P.r)) / Math.max(1, n - 1)
  const yS = (v: number) => yBot - (v / mxS) * (yBot - yTop)
  const yV = (v: number) => yBot - (v / mxV) * (yBot - yTop)
  const cobs = pts.map(cob).filter((c): c is number => c != null)
  const mxC = Math.max(1, ...cobs) * 1.1
  const cb0 = H - P.b - HB, cb1 = H - P.b - 4
  const bw = Math.min(40, ((W - P.l - P.r) / n) * 0.6)
  const idx = (p: PuntoCierre) => listo!.puntos.indexOf(p)
  const linea = (f: (p: PuntoCierre) => number | null, yf: (v: number) => number) =>
    pts.map((p) => { const v = f(p); return v == null ? null : `${x(idx(p))},${yf(v)}` }).filter(Boolean).join(' ')

  const ult = pts[pts.length - 1]
  const vtaTot = pts.reduce((s, p) => s + (p.venta ?? 0), 0)
  const vtaAnt = pts.reduce((s, p) => s + (p.ant?.venta ?? 0), 0)
  const stockProm = pts.length ? pts.reduce((s, p) => s + p.stock, 0) / pts.length : 0
  const p = sobre != null && listo ? listo.puntos[sobre] : null
  const sinHist = (listo?.sin_historial ?? []).filter((b) => b.desde > `${anio - 1}-01-01`)

  return (
    <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sub">
          <Boxes size={15} style={{ color }} aria-hidden /> Stock a fecha vs venta
        </h2>
        {cargando && <Loader2 size={14} className="animate-spin text-sub" aria-label="Cargando" />}
        <div className="ml-auto flex flex-wrap gap-2">
          <Seg valor={anio} onChange={setAnio} opciones={anios.map((a) => [a, String(a)] as [number, string])} />
          <Seg valor={gran} onChange={setGran} opciones={[['mes', 'Meses'], ['sem', 'Semanas']]} />
        </div>
      </div>
      <div className="mb-1 flex flex-wrap items-center gap-3 text-[11px] text-sub">
        <span><i className="mr-1 inline-block h-[3px] w-3 rounded align-middle" style={{ background: AMBAR }} />Stock al cierre (u.)</span>
        <span><i className="mr-1 inline-block h-[3px] w-3 rounded align-middle" style={{ background: VERDE }} />Venta (u.)</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm align-middle" style={{ background: TEAL }} />Cobertura ({unidad})</span>
        <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5">
          <input type="checkbox" checked={conAnt} onChange={(e) => setConAnt(e.target.checked)} className="accent-lime-500" /> Año anterior (punteado)
        </label>
        <label className={`inline-flex cursor-pointer items-center gap-1.5 ${gran === 'mes' ? '' : 'opacity-40'}`}>
          <input type="checkbox" checked={etiquetas} disabled={gran !== 'mes'} onChange={(e) => setEtiquetas(e.target.checked)} className="accent-lime-500" /> Mostrar valores
        </label>
      </div>

      {error && (
        <p className="my-6 flex items-center justify-center gap-2 text-xs text-red-300"><TriangleAlert size={14} aria-hidden /> {error}</p>
      )}
      {!error && !listo && (
        <p className="my-10 flex items-center justify-center gap-2 text-xs text-sub">
          <Loader2 size={14} className="animate-spin" aria-hidden />
          {calculando ? 'Leyendo los movimientos de stock de cada base (la primera vez tarda ~1 minuto; después queda guardado 3 horas)…' : 'Cargando…'}
        </p>
      )}
      {!error && listo && (
        <>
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
                  <text x={P.l - 6} y={yS((mxS * k) / 4) + 4} fontSize="10" textAnchor="end" fill={AMBAR}>{corto((mxS * k) / 4)}</text>
                  <text x={W - P.r + 6} y={yV((mxV * k) / 4) + 4} fontSize="10" fill={VERDE}>{corto((mxV * k) / 4)}</text>
                </g>
              ))}
              <text x={P.l - 6} y={yTop - 7} fontSize="9" textAnchor="end" fontWeight="800" fill={AMBAR}>STOCK</text>
              <text x={W - P.r + 6} y={yTop - 7} fontSize="9" fontWeight="800" fill={VERDE}>VENTA</text>
              {Array.from({ length: n }, (_, i) => (gran === 'mes' || i % 4 === 0) && (
                <text key={i} x={x(i)} y={H - 8} fontSize="10" textAnchor="middle" className="fill-sub">{listo.gran === 'mes' ? MESES[i] : `S${i + 1}`}</text>
              ))}
              {sobre != null && <line x1={x(sobre)} x2={x(sobre)} y1={yTop} y2={H - P.b} stroke="rgba(255,255,255,.25)" strokeDasharray="3 3" />}
              {pts.length > 0 && (
                <polygon points={`${x(idx(pts[0]))},${yBot} ${linea((q) => q.stock, yS)} ${x(idx(ult))},${yBot}`} fill="rgba(245,158,11,.08)" />
              )}
              {verAnt && (
                <>
                  <polyline points={linea((q) => q.ant?.stock ?? null, yS)} fill="none" stroke={AMBAR} strokeWidth="1.5" strokeDasharray="5 4" opacity=".55" />
                  <polyline points={linea((q) => q.ant?.venta ?? null, yV)} fill="none" stroke={VERDE} strokeWidth="1.5" strokeDasharray="5 4" opacity=".55" />
                </>
              )}
              <polyline points={linea((q) => q.stock, yS)} fill="none" stroke={AMBAR} strokeWidth="2.6" strokeLinejoin="round" />
              <polyline points={linea((q) => q.venta, yV)} fill="none" stroke={VERDE} strokeWidth="2.6" strokeLinejoin="round" />
              {pts.map((q) => {
                const i = idx(q)
                const mostrar = listo.gran === 'mes' || q.parcial || sobre === i
                return (
                  <g key={i} pointerEvents="none">
                    {mostrar && <circle cx={x(i)} cy={yS(q.stock)} r={q.parcial ? 4.2 : 3.2} fill={q.parcial ? 'var(--paper, #050508)' : AMBAR} stroke={AMBAR} strokeWidth="1.8" />}
                    {mostrar && q.venta != null && <circle cx={x(i)} cy={yV(q.venta)} r={q.parcial ? 4.2 : 3.2} fill={q.parcial ? 'var(--paper, #050508)' : VERDE} stroke={VERDE} strokeWidth="1.8" />}
                    {etiquetas && listo.gran === 'mes' && (
                      <>
                        <text x={x(i)} y={yS(q.stock) - 8} fontSize="9.5" textAnchor="middle" fontWeight="700" fill={AMBAR}>{corto(q.stock)}</text>
                        {q.venta != null && <text x={x(i)} y={yV(q.venta) + 15} fontSize="9.5" textAnchor="middle" fontWeight="700" fill={VERDE}>{corto(q.venta)}</text>}
                      </>
                    )}
                  </g>
                )
              })}
              <text x={P.l - 6} y={cb0 + 10} fontSize="9" textAnchor="end" fontWeight="800" fill={TEAL}>COBERT.</text>
              {pts.map((q) => {
                const c = cob(q)
                if (c == null) return null
                const i = idx(q)
                const h = (c / mxC) * (cb1 - cb0 - 12)
                const alto = alta(q)
                return (
                  <g key={`c${i}`} pointerEvents="none">
                    <rect x={x(i) - bw / 2} y={cb1 - h} width={bw} height={h} rx="3" fill={alto ? 'rgba(248,113,113,.55)' : 'rgba(45,212,191,.5)'} />
                    {listo.gran === 'mes' && <text x={x(i)} y={cb1 - h - 3} fontSize="9.5" textAnchor="middle" fontWeight="700" fill={alto ? '#fca5a5' : '#5eead4'}>{dec(c)}</text>}
                  </g>
                )
              })}
            </svg>
            {p && (
              <div className="pointer-events-none absolute top-0 min-w-[210px] rounded-lg border border-line bg-[var(--surface-solid)] px-3 py-2 text-xs shadow-xl"
                style={{ left: `min(calc(${(x(sobre!) / W) * 100}% + 14px), calc(100% - 240px))` }}>
                <b className="mb-1 block text-ink">
                  {listo.gran === 'mes' ? MESES[sobre!] : `Semana ${sobre! + 1}`} {listo.anio}
                  <span className="font-normal text-sub"> · cierre {fechaCorta(p.cierre)}{p.parcial ? ' (hoy)' : ''}</span>
                </b>
                <div className="flex justify-between gap-4 tabular-nums text-ink">
                  <span className="flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full" style={{ background: AMBAR }} />Stock</span>
                  <span>{num(p.stock)} u. <Var v={pct(p.stock, p.ant?.stock)} /></span>
                </div>
                <div className="flex justify-between gap-4 tabular-nums text-ink">
                  <span className="flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full" style={{ background: VERDE }} />Venta{p.parcial ? ' (a medias)' : ''}</span>
                  <span>{p.venta == null ? '—' : `${num(p.venta)} u.`} {p.venta != null && <Var v={pct(p.venta, p.ant?.venta)} />}</span>
                </div>
                <div className="flex justify-between gap-4 tabular-nums text-ink">
                  <span className="flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-sm" style={{ background: TEAL }} />Cobertura</span>
                  <span>{cob(p) == null ? '—' : `${dec(cob(p)!)} ${unidad}`} {cobAnt(p) != null && <span className="text-sub">({dec(cobAnt(p)!)} en {listo.anio - 1})</span>}</span>
                </div>
                {p.ant && <div className="mt-1 text-[10.5px] text-sub">Variación contra {listo.anio - 1}{p.parcial ? ' (mismos días)' : ''}</div>}
              </div>
            )}
          </div>

          {ult && (
            <div className="mt-2 grid grid-cols-2 gap-2 lg:grid-cols-4">
              <div className="rounded-xl border border-line px-3 py-2">
                <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-sub">Stock al {fechaCorta(ult.cierre)}</div>
                <div className="text-lg font-extrabold tabular-nums text-ink">{num(ult.stock)} u.</div>
                {ult.ant && <div className="text-[11px]"><Var v={pct(ult.stock, ult.ant.stock)} /> <span className="text-sub">vs {listo.anio - 1}</span></div>}
              </div>
              <div className="rounded-xl border border-line px-3 py-2">
                <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-sub">Venta del año</div>
                <div className="text-lg font-extrabold tabular-nums text-ink">{num(vtaTot)} u.</div>
                {vtaAnt > 0 && <div className="text-[11px]"><Var v={pct(vtaTot, vtaAnt)} /> <span className="text-sub">mismo corte</span></div>}
              </div>
              <div className="rounded-xl border border-line px-3 py-2">
                <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-sub">Cobertura actual</div>
                <div className="text-lg font-extrabold tabular-nums text-ink">{cob(ult) == null ? '—' : `${dec(cob(ult)!)} ${unidad}`}</div>
                <div className="text-[11px] text-sub">stock ÷ venta {listo.gran === 'mes' ? 'del mes' : 'de la semana'}</div>
              </div>
              <div className="rounded-xl border border-line px-3 py-2">
                <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-sub">Rotación</div>
                <div className="text-lg font-extrabold tabular-nums text-ink">{stockProm ? `${dec(vtaTot / stockProm)} veces` : '—'}</div>
                <div className="text-[11px] text-sub">venta ÷ stock promedio</div>
              </div>
            </div>
          )}
          <p className="mt-2 text-[11px] text-sub">
            Stock = unidades al cierre de cada {listo.gran === 'mes' ? 'mes' : 'semana (domingo)'}: stock de hoy menos lo que se movió después,
            según la auditoría de stock de cada base (igual que «Stock a una fecha»; el del mes en curso es el de hoy). Venta = unidades vendidas en
            ese {listo.gran === 'mes' ? 'mes' : 'semana'}. Eje izquierdo stock, derecho venta. Cobertura = cuántos {unidad} de venta alcanza el stock
            de ese cierre (en el período a medias, con la venta llevada al período entero); en rojo cuando supera en más de 15 % la del mismo {listo.gran === 'mes' ? 'mes' : 'semana'} del año anterior (se está acumulando mercadería).
            Mismos filtros que la pantalla, sin importar el período. Calculado {new Date(listo.calculado).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}.
          </p>
          {(sinHist.length > 0 || listo.fallidas.length > 0) && (
            <p className="mt-1 flex items-start gap-1.5 text-[11px] text-amber-300">
              <TriangleAlert size={13} className="mt-px shrink-0" aria-hidden />
              <span>
                {sinHist.length > 0 && `Sin historial de stock antes de: ${sinHist.map((b) => `${b.base} (${fechaCorta(b.desde)})`).join(', ')}; antes de esa fecha el stock de esas bases no es confiable. `}
                {listo.fallidas.length > 0 && `No se pudieron leer: ${listo.fallidas.map((b) => b.base).join(', ')}.`}
              </span>
            </p>
          )}
        </>
      )}
    </section>
  )
}
