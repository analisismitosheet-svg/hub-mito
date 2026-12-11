import { useMemo, useState } from 'react'
import { TrendingUp } from 'lucide-react'
import type { TotAnio, VentaAnio } from '@/lib/analisisVentas'

/**
 * Análisis ventas > «Evolución año contra año»: una línea por año (desde 2024), mes a mes o semana a semana (ISO),
 * con los filtros de la pantalla pero sin importar el período. Reemplaza al gráfico de barras del período (10/12/2026).
 * El último mes/semana del año actual está a medias: punto hueco, y el tooltip lo compara con los mismos días del año anterior.
 * Maqueta: mockups/analisis-ventas-lineas.html
 */

type Metrica = 'monto' | 'tickets' | 'unid' | 'tprom'
type Gran = 'mes' | 'sem'
type Tri = [number, number, number]

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
// del año más nuevo al más viejo (el actual siempre verde)
const COLORES = ['#a3e635', '#38bdf8', '#a78bfa', '#f472b6', '#64748b']

/** mes (0-11) de la semana ISO «sem» (1-53) del año: el del jueves de esa semana (si se pasa de año, Dic) */
const mesDeSemana = (anio: number, sem: number) => {
  const ene4 = new Date(Date.UTC(anio, 0, 4))
  const jue = new Date(ene4.getTime() + ((3 - ((ene4.getUTCDay() + 6) % 7)) + (sem - 1) * 7) * 864e5)
  return jue.getUTCFullYear() > anio ? 11 : jue.getUTCMonth()
}

const nf = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const corto = (n: number) =>
  Math.abs(n) >= 1e9 ? `${(n / 1e9).toLocaleString('es-AR', { maximumFractionDigits: 2 })} mil M`
    : Math.abs(n) >= 1e6 ? `${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 0 })} M`
      : Math.abs(n) >= 1e4 ? `${(n / 1e3).toLocaleString('es-AR', { maximumFractionDigits: 0 })} k`
        : nf.format(Math.round(n))
const fmt = (v: number, m: Metrica) => (m === 'monto' || m === 'tprom' ? `$ ${corto(v)}` : corto(v))
const valor = (t: Tri, m: Metrica) => (m === 'tprom' ? (t[2] ? t[0] / t[2] : 0) : t[m === 'monto' ? 0 : m === 'unid' ? 1 : 2])
const sumar = (a: Tri, b: TotAnio): Tri => (b ? [a[0] + b[0], a[1] + b[1], a[2] + b[2]] : a)
const pct = (a: number, b: number | null | undefined) => (b ? (a / b - 1) * 100 : null)

function Var({ v }: { v: number | null }) {
  if (v == null || !isFinite(v)) return null
  return (
    <span className={`font-semibold ${v >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
      {v >= 0 ? '▲' : '▼'} {Math.abs(v).toLocaleString('es-AR', { maximumFractionDigits: 1 })}%
    </span>
  )
}

function Seg<T extends string>({ valor: v, opciones, onChange }: { valor: T; opciones: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex overflow-hidden rounded-lg border border-line" role="radiogroup">
      {opciones.map(([k, t], i) => (
        <button key={k} type="button" role="radio" aria-checked={v === k} onClick={() => onChange(k)}
          className={`h-8 px-3 text-xs ${v === k ? 'bg-lime-500/15 font-semibold text-lime-300' : 'text-sub hover:text-ink'} ${i ? 'border-l border-line' : ''}`}>
          {t}
        </button>
      ))}
    </div>
  )
}

interface Linea {
  anio: number
  color: string
  pts: (Tri | null)[] // acumulado o no, según la tilde
  parcial: number | null // índice del punto a medias (año actual)
  /** para el punto a medias: lo mismo del año anterior con el mismo corte */
  antCorte: Tri | null
}

/** semana ISO (1-53) de una fecha AAAA-MM-DD */
const semIso = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`)
  const jue = new Date(d.getTime() + (3 - ((d.getUTCDay() + 6) % 7)) * 864e5)
  return Math.ceil(((jue.getTime() - Date.UTC(jue.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7)
}

/**
 * soloUnidades: Análisis unidades (sin el selector de métrica: siempre unidades).
 * rango: el período de arriba; si cae dentro de un mismo año, el gráfico muestra solo esos meses / semanas de cada año.
 */
export default function EvolucionAnios({ anios, color, soloUnidades = false, rango }: {
  anios: VentaAnio[] | undefined; color: string; soloUnidades?: boolean; rango?: { desde: string; hasta: string }
}) {
  const [metrica, setMetrica] = useState<Metrica>(soloUnidades ? 'unid' : 'monto')
  // Análisis unidades: las unidades completas (28.345), no «28 k»
  const fmtM = (v: number, m: Metrica) => (soloUnidades ? nf.format(Math.round(v)) : fmt(v, m))
  const [gran, setGran] = useState<Gran>('mes')
  const [apagados, setApagados] = useState<Set<number>>(new Set())
  const [acum, setAcum] = useState(false)
  const [etiquetas, setEtiquetas] = useState(true)
  const [sobre, setSobre] = useState<number | null>(null)

  const lineas = useMemo<Linea[]>(() => {
    if (!anios?.length) return []
    const orden = [...anios].sort((a, b) => b.anio - a.anio)
    return orden.map((y, k) => {
      const crudo = gran === 'mes' ? y.mes : y.sem
      const parcial = (gran === 'mes' ? y.mes_parcial : y.sem_parcial) ?? null
      const antP = y.ant ? (gran === 'mes' ? y.ant.mes : y.ant.sem) : null
      let pts: (Tri | null)[]
      let antCorte: Tri | null = null
      if (acum) {
        let s: Tri = [0, 0, 0]
        pts = crudo.map((t) => (t ? (s = sumar(s, t)) : null))
        // el año anterior acumulado hasta el punto de antes + los mismos días del punto a medias
        const prev = anios.find((x) => x.anio === y.anio - 1)
        if (parcial != null && prev && antP) {
          let p: Tri = [0, 0, 0]
          for (const t of (gran === 'mes' ? prev.mes : prev.sem).slice(0, parcial)) p = sumar(p, t)
          antCorte = sumar(p, antP)
        }
      } else {
        pts = crudo.map((t) => (t ? [...t] as Tri : null))
        antCorte = antP ? [...antP] as Tri : null
      }
      // corta lo que todavía no llegó al final (semanas del año actual que no pasaron)
      let ult = pts.length - 1
      while (ult >= 0 && !pts[ult]) ult--
      return { anio: y.anio, color: COLORES[Math.min(k, COLORES.length - 1)], pts: pts.slice(0, ult + 1), parcial, antCorte }
    })
  }, [anios, gran, acum])

  if (!anios) {
    return <p className="py-10 text-center text-xs text-sub">El Puente SQL todavía no manda la venta por año: hay que reiniciarlo.</p>
  }

  const vis = lineas.filter((l) => !apagados.has(l.anio))
  const n = gran === 'mes' ? 12 : Math.max(52, ...lineas.map((l) => l.pts.length))
  // ventana del período de arriba (solo si desde y hasta son del mismo año; si no, el año entero)
  const mismoAnio = !!rango && rango.desde.slice(0, 4) === rango.hasta.slice(0, 4)
  const i0 = !mismoAnio ? 0 : gran === 'mes' ? Number(rango!.desde.slice(5, 7)) - 1 : Math.min(n - 1, semIso(rango!.desde) > 50 && rango!.desde.slice(5, 7) === '01' ? 0 : semIso(rango!.desde) - 1)
  const i1 = !mismoAnio ? n - 1 : gran === 'mes' ? Number(rango!.hasta.slice(5, 7)) - 1 : Math.min(n - 1, semIso(rango!.hasta) === 1 && rango!.hasta.slice(5, 7) === '12' ? n - 1 : semIso(rango!.hasta) - 1)
  const dentro = (i: number) => i >= i0 && i <= i1
  const W = 1300, H = 340, P = { l: 64, r: 16, t: 22, b: 26 }
  const vals = vis.flatMap((l) => l.pts.filter((t, i): t is Tri => !!t && dentro(i)).map((t) => valor(t, metrica)))
  const mx = Math.max(1, ...vals) * 1.12
  const x = (i: number) => (i1 === i0 ? (P.l + W - P.r) / 2 : P.l + ((i - i0) * (W - P.l - P.r)) / (i1 - i0))
  const y = (v: number) => H - P.b - (v / mx) * (H - P.t - P.b)
  const conValores = etiquetas && gran === 'mes'

  // comparación de un punto contra el año anterior
  const comparar = (l: Linea, i: number) => {
    const t = l.pts[i]
    if (!t) return null
    const prev = lineas.find((z) => z.anio === l.anio - 1)
    const ref = i === l.parcial ? l.antCorte : prev?.pts[i] ?? null
    return ref ? pct(valor(t, metrica), valor(ref, metrica)) : null
  }

  // resumen (sobre los meses, sin acumulado)
  const resumen = (() => {
    if (!anios.length) return null
    const ord = [...anios].sort((a, b) => b.anio - a.anio)
    const [cur, prev] = ord
    if (!cur) return null
    const im = cur.mes_parcial ?? cur.mes.reduce((u, t, i) => (t ? i : u), -1)
    let a: Tri = [0, 0, 0], b: Tri = [0, 0, 0]
    for (let i = 0; i <= im; i++) a = sumar(a, cur.mes[i])
    if (prev) {
      for (let i = 0; i < im; i++) b = sumar(b, prev.mes[i])
      b = sumar(b, cur.mes_parcial != null ? cur.ant?.mes ?? null : prev.mes[im])
    }
    const meses = prev
      ? cur.mes.map((t, i) => (t && prev.mes[i] && i !== cur.mes_parcial ? { i, v: pct(valor(t, metrica), valor(prev.mes[i] as Tri, metrica)) } : null))
        .filter((z): z is { i: number; v: number } => z != null && z.v != null)
        .sort((p, q) => q.v - p.v)
      : []
    const pPrev = ord[2]
    let totPrev: Tri = [0, 0, 0], totPrev2: Tri = [0, 0, 0]
    if (prev) for (const t of prev.mes) totPrev = sumar(totPrev, t)
    if (pPrev) for (const t of pPrev.mes) totPrev2 = sumar(totPrev2, t)
    return { cur, prev, corte: cur.hasta, a, b, mejor: meses[0], peor: meses[meses.length - 1], totPrev, totPrev2: pPrev ? totPrev2 : null }
  })()

  const anioRef = lineas[0]?.anio ?? new Date().getFullYear()
  const tituloPunto = (i: number) => (gran === 'mes' ? MESES[i] : `${MESES[mesDeSemana(anioRef, i + 1)]} - Semana ${i + 1}`)
  const corteTxt = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sub">
          <TrendingUp size={15} style={{ color }} aria-hidden /> {soloUnidades ? 'Unidades · año contra año' : 'Evolución año contra año'}
        </h2>
        <div className="ml-auto flex flex-wrap gap-2">
          {!soloUnidades && <Seg valor={metrica} onChange={setMetrica} opciones={[['monto', '$ Venta'], ['tickets', 'Tickets'], ['unid', 'Unidades'], ['tprom', 'Ticket prom.']]} />}
          <Seg valor={gran} onChange={setGran} opciones={[['mes', 'Meses'], ['sem', 'Semanas']]} />
        </div>
      </div>
      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
        {lineas.map((l) => {
          const off = apagados.has(l.anio)
          return (
            <button key={l.anio} type="button" aria-pressed={!off}
              onClick={() => setApagados((s) => { const t = new Set(s); if (off) t.delete(l.anio); else t.add(l.anio); return t })}
              className={`inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 font-bold text-ink ${off ? 'opacity-35' : ''}`}>
              <i className="inline-block h-[3px] w-3.5 rounded" style={{ background: l.color }} />{l.anio}
            </button>
          )
        })}
        <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5 text-sub">
          <input type="checkbox" checked={acum} onChange={(e) => setAcum(e.target.checked)} className="accent-lime-500" /> Acumulado del año
        </label>
        <label className={`inline-flex cursor-pointer items-center gap-1.5 text-sub ${gran === 'mes' ? '' : 'opacity-40'}`}>
          <input type="checkbox" checked={etiquetas} disabled={gran !== 'mes'} onChange={(e) => setEtiquetas(e.target.checked)} className="accent-lime-500" /> Mostrar valores
        </label>
      </div>

      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" onMouseLeave={() => setSobre(null)}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            const sx = ((e.clientX - r.left) / r.width) * W
            setSobre(Math.max(i0, Math.min(i1, i0 + Math.round(((sx - P.l) / (W - P.l - P.r)) * (i1 - i0)))))
          }}>
          {[0, 1, 2, 3, 4].map((k) => {
            const v = (mx * k) / 4
            return (
              <g key={k}>
                <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke="currentColor" className="text-line" />
                <text x={P.l - 6} y={y(v) + 4} fontSize="10" textAnchor="end" className="fill-sub">{fmtM(v, metrica)}</text>
              </g>
            )
          })}
          {Array.from({ length: n }, (_, i) => dentro(i) && (gran === 'mes' || i1 - i0 < 14 || i % 4 === 0) && (
            <text key={i} x={x(i)} y={H - 8} fontSize="10" textAnchor="middle" className="fill-sub">{gran === 'mes' ? MESES[i] : `${MESES[mesDeSemana(anioRef, i + 1)]} - S${i + 1}`}</text>
          ))}
          {sobre != null && <line x1={x(sobre)} x2={x(sobre)} y1={P.t} y2={H - P.b} stroke="rgba(255,255,255,.25)" strokeDasharray="3 3" />}
          {[...vis].reverse().map((l) => {
            const actual = l.anio === lineas[0]?.anio
            // tramos continuos (un mes sin datos corta la línea); el tramo al punto a medias va punteado
            const segs: string[][] = []
            let s: string[] = []
            l.pts.forEach((t, i) => {
              if (!t || i === l.parcial || !dentro(i)) { if (s.length) segs.push(s); s = []; return }
              s.push(`${x(i)},${y(valor(t, metrica))}`)
            })
            if (s.length) segs.push(s)
            const tp = l.parcial != null ? l.pts[l.parcial] : null
            const tAntes = l.parcial != null && l.parcial > 0 ? l.pts[l.parcial - 1] : null
            return (
              <g key={l.anio} pointerEvents="none">
                {segs.map((sg, k) => (
                  <polyline key={k} points={sg.join(' ')} fill="none" stroke={l.color} strokeWidth={actual ? 2.6 : 1.8} strokeLinejoin="round" opacity={actual ? 1 : 0.85} />
                ))}
                {tp && tAntes && l.parcial != null && dentro(l.parcial) && dentro(l.parcial - 1) && (
                  <line x1={x(l.parcial - 1)} y1={y(valor(tAntes, metrica))} x2={x(l.parcial)} y2={y(valor(tp, metrica))} stroke={l.color} strokeWidth="1.8" strokeDasharray="5 4" />
                )}
                {l.pts.map((t, i) => {
                  if (!t || !dentro(i)) return null
                  const hueco = i === l.parcial
                  const v = valor(t, metrica)
                  return (
                    <g key={i}>
                      {(gran === 'mes' || hueco || sobre === i) && (
                        <circle cx={x(i)} cy={y(v)} r={hueco ? 4.5 : 3.2} fill={hueco ? 'var(--paper, #050508)' : l.color} stroke={l.color} strokeWidth="1.8" />
                      )}
                      {conValores && <text x={x(i)} y={y(v) - 8} fontSize="9.5" textAnchor="middle" fontWeight="700" fill={l.color}>{fmtM(v, metrica)}</text>}
                    </g>
                  )
                })}
              </g>
            )
          })}
        </svg>
        {sobre != null && vis.some((l) => l.pts[sobre]) && (
          <div className="pointer-events-none absolute top-0 min-w-[200px] rounded-lg border border-line bg-[var(--surface-solid)] px-3 py-2 text-xs shadow-xl"
            style={{ left: `min(calc(${(x(sobre) / W) * 100}% + 14px), calc(100% - 230px))` }}>
            <b className="mb-1 block text-ink">{tituloPunto(sobre)}{acum ? ' (acumulado)' : ''}</b>
            {vis.map((l) => {
              const t = l.pts[sobre]
              if (!t) return null
              const parcial = sobre === l.parcial
              return (
                <div key={l.anio} className="flex justify-between gap-4 tabular-nums text-ink">
                  <span className="flex items-center gap-1.5">
                    <i className="inline-block h-2 w-2 rounded-full" style={{ background: l.color }} />{l.anio}
                    {parcial && <span className="text-sub">(al {corteTxt(anios.find((z) => z.anio === l.anio)?.hasta ?? '')})</span>}
                  </span>
                  <span>{fmtM(valor(t, metrica), metrica)} <Var v={comparar(l, sobre)} /></span>
                </div>
              )
            })}
            <div className="mt-1 text-[10.5px] text-sub">Variación contra el año anterior{vis.some((l) => sobre === l.parcial) ? ' (a medias: mismos días)' : ''}</div>
          </div>
        )}
      </div>

      {resumen && (
        <div className="mt-2 grid grid-cols-2 gap-2 lg:grid-cols-4">
          <div className="rounded-xl border border-line px-3 py-2">
            <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-sub">{resumen.cur.anio} al {corteTxt(resumen.corte)}</div>
            <div className="text-lg font-extrabold tabular-nums text-ink">{fmtM(valor(resumen.a, metrica), metrica)}</div>
            {resumen.prev && <div className="text-[11px]"><Var v={pct(valor(resumen.a, metrica), valor(resumen.b, metrica))} /> <span className="text-sub">vs {resumen.prev.anio} mismo día</span></div>}
          </div>
          {resumen.prev && (
            <div className="rounded-xl border border-line px-3 py-2">
              <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-sub">{resumen.prev.anio} completo</div>
              <div className="text-lg font-extrabold tabular-nums text-ink">{fmtM(valor(resumen.totPrev, metrica), metrica)}</div>
              {resumen.totPrev2 && <div className="text-[11px]"><Var v={pct(valor(resumen.totPrev, metrica), valor(resumen.totPrev2, metrica))} /> <span className="text-sub">vs {resumen.prev.anio - 1}</span></div>}
            </div>
          )}
          {resumen.mejor && (
            <div className="rounded-xl border border-line px-3 py-2">
              <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-sub">Mejor mes vs {resumen.prev?.anio}</div>
              <div className="text-lg font-extrabold text-ink">{MESES[resumen.mejor.i]}</div>
              <div className="text-[11px]"><Var v={resumen.mejor.v} /></div>
            </div>
          )}
          {resumen.peor && (
            <div className="rounded-xl border border-line px-3 py-2">
              <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-sub">Peor mes vs {resumen.prev?.anio}</div>
              <div className="text-lg font-extrabold text-ink">{MESES[resumen.peor.i]}</div>
              <div className="text-[11px]"><Var v={resumen.peor.v} /></div>
            </div>
          )}
        </div>
      )}
      <p className="mt-2 text-[11px] text-sub">
        {mismoAnio
          ? <>Cada línea es un año (desde {anios[0]?.anio}), mostrando solo {gran === 'mes' ? (i0 === i1 ? MESES[i0] : `de ${MESES[i0]} a ${MESES[i1]}`) : `las semanas ${i0 + 1} a ${i1 + 1}`} (el período de arriba), con los filtros de arriba. Los cuadros de abajo son del año entero. El año actual llega hasta ayer:</>
          : <>Cada línea es un año entero (desde {anios[0]?.anio}), con los filtros de arriba (el período abarca más de un año). El año actual llega hasta ayer:</>}
        el punto hueco está a medias y se compara con los mismos días del año anterior. Semanas de lunes a domingo (ISO). Tocá un año para prenderlo o apagarlo.
      </p>
    </div>
  )
}
