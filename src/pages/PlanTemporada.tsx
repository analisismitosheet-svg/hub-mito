import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CalendarRange, Download, Loader2, Play, TriangleAlert, X } from 'lucide-react'
import { coloresUnicos } from '@/lib/coloresUnicos'
import {
  DIMS_TEMP, PARAMS_TEMP, TEMPORADAS, agrupar, mesInicio, pedirTemporada, ventaPerdida, ventanaBase,
  type DatosTemporada, type DimTemp, type GrupoTemp, type ParamsTemp,
} from '@/lib/planTemporada'

/**
 * Compras > Planificación de compras > Por temporada (/compras/planificacion?modo=temporada).
 * Cuánto comprar para una temporada (ej. Invierno 2027) con la venta real de la misma temporada del año
 * anterior (Invierno 2026: 01/03 a 30/09), más la venta perdida por quiebre, el crecimiento y el colchón,
 * menos el stock de esa temporada que hay hoy. Por proveedor / línea / grupo / género / material, con la
 * curva de talles y en qué meses se vendió. Cálculos en src/lib/planTemporada.ts.
 */

const nf = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const num = (n: number) => nf.format(Math.round(n))
const plata = (n: number) => (Math.abs(n) >= 1e6 ? `$ ${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M` : `$ ${num(n)}`)
const pct = (n: number | null) => (n == null ? '—' : `${num(n * 100)} %`)
const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`
const MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
const mesTxt = (m: string) => `${MES[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`

const [cVenta, cPerdida, cStock, cComprar, cInv, cSt] = coloresUnicos(['#38bdf8', '#f43f5e', '#f59e0b', '#a78bfa', '#2dd4bf', '#10b981'])

const anioHoy = new Date().getFullYear()
type Tipo = 'invierno' | 'verano' | 'otra'

function Caja({ titulo, children, className = '' }: { titulo?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-line bg-surface p-4 ${className}`}>
      {titulo && <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-sub">{titulo}</h2>}
      {children}
    </section>
  )
}

/** Barras chicas (meses o talles) con el % de cada una. */
function Barras({ valores, etiquetas, color, alto = 64, marca = -1 }: { valores: number[]; etiquetas: string[]; color: string; alto?: number; marca?: number }) {
  const total = valores.reduce((t, v) => t + Math.max(0, v), 0)
  const max = Math.max(1, ...valores)
  const idx = valores.map((_, i) => i).filter((i) => valores[i] > 0 || etiquetas.length <= 12)
  if (!total) return <p className="text-xs text-sub">Sin venta.</p>
  return (
    <div className="flex items-end gap-1 overflow-x-auto pb-1">
      {idx.map((i) => (
        <div key={i} className="flex min-w-[30px] flex-col items-center gap-0.5">
          <span className="text-[9.5px] tabular-nums text-sub">{num((Math.max(0, valores[i]) / total) * 100)}%</span>
          <div className="flex w-5 items-end rounded-sm bg-surface2" style={{ height: alto }}>
            <i className="block w-full rounded-sm" style={{ height: `${(Math.max(0, valores[i]) / max) * 100}%`, background: color, opacity: i === marca ? 1 : 0.75 }} />
          </div>
          <span className={`whitespace-nowrap text-[10px] ${i === marca ? 'font-bold text-ink' : 'text-sub'}`}>{etiquetas[i]}</span>
        </div>
      ))}
    </div>
  )
}

function Kpi({ l, c, v, sub }: { l: string; c: string; v: string; sub: string }) {
  return (
    <div className="min-w-[150px] flex-1 rounded-2xl border border-line bg-surface p-3">
      <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: c }}>{l}</div>
      <div className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight text-ink">{v}</div>
      <div className="text-[11px] text-sub">{sub}</div>
    </div>
  )
}

function Detalle({ g, d, p, dimTxt, onCerrar }: { g: GrupoTemp; d: DatosTemporada; p: ParamsTemp; dimTxt: string; onCerrar: () => void }) {
  const arts = [...g.arts].sort((a, b) => b.unid - a.unid || b.stock - a.stock)
  const ini = mesInicio(g.meses)
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" onClick={onCerrar}>
      <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-t-2xl border border-line bg-surface p-4 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start gap-2">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-sub">{dimTxt}</p>
            <h3 className="text-lg font-semibold text-ink">{g.nombre || g.cod} <span className="font-mono text-xs text-sub">{g.nombre ? g.cod : ''}</span></h3>
          </div>
          <button type="button" onClick={onCerrar} className="btn-press ml-auto rounded-lg p-1.5 text-sub hover:bg-surface2 hover:text-ink" aria-label="Cerrar"><X size={18} /></button>
        </div>
        <div className="mb-3 grid gap-2 text-xs sm:grid-cols-4">
          {[
            ['Vendido en la base', `${num(g.venta)} u.`, plata(g.ventaNeta) + ' sin IVA'],
            ['Venta perdida (quiebre)', `${num(g.perdida)} u.`, 'estimada'],
            ['Stock hoy', `${num(g.stock)} u.`, `${num(g.usable)} u. aprovechables`],
            ['A comprar', `${num(g.comprar)} u.`, g.inversion != null ? plata(g.inversion) + ' a costo' : 'sin costo'],
          ].map(([a, b, c]) => (
            <div key={a} className="rounded-xl bg-surface2 p-2">
              <p className="text-sub">{a}</p>
              <p className="text-base font-bold tabular-nums text-ink">{b}</p>
              <p className="text-[11px] text-sub">{c}</p>
            </div>
          ))}
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          <Caja titulo="Cuándo se vendió">
            <Barras valores={g.meses} etiquetas={d.meses.map(mesTxt)} color={cVenta} marca={ini} />
            {ini >= 0 && <p className="mt-1 text-[11px] text-sub">Arrancó a venderse en <b className="text-ink">{mesTxt(d.meses[ini])}</b>: la mercadería tiene que estar en los locales antes de ese mes del año que viene.</p>}
          </Caja>
          <Caja titulo="Curva de talles (de lo vendido)">
            <Barras valores={g.talles} etiquetas={d.talles} color={cComprar} />
            {g.comprar > 0 && g.talles.some((t) => t > 0) && (
              <p className="mt-1 text-[11px] text-sub">
                Las {num(g.comprar)} u. repartidas: {(() => {
                  const tot = g.talles.reduce((t, v) => t + Math.max(0, v), 0)
                  return g.talles.map((v, i) => [d.talles[i], Math.round((Math.max(0, v) / tot) * g.comprar)] as const).filter(([, u]) => u > 0).map(([t, u]) => `${t} ${num(u)}`).join(' · ')
                })()}
              </p>
            )}
          </Caja>
        </div>
        <Caja titulo={`Artículos (${arts.length})`} className="mt-3">
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-surface text-left text-[10.5px] uppercase tracking-wider text-sub">
                <tr><th className="py-1 pr-2">Artículo</th><th className="px-2">Colección</th><th className="px-2 text-right">Vendido</th><th className="px-2 text-right">Perdida</th><th className="px-2 text-right">Stock hoy</th><th className="px-2">Vendió</th><th className="px-2 text-right">Costo</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {arts.slice(0, 300).map((a) => {
                  const perd = ventaPerdida(a, d.hasta, p)
                  return (
                    <tr key={a.art} className="text-ink">
                      <td className="py-1 pr-2"><b>{a.nombre}</b> <span className="font-mono text-[10px] text-sub">{a.art}</span></td>
                      <td className="px-2 text-sub">{TEMPORADAS[a.temp] ?? a.temp} {a.anio}</td>
                      <td className="px-2 text-right tabular-nums">{num(a.unid)}</td>
                      <td className="px-2 text-right tabular-nums" style={{ color: perd ? cPerdida : undefined }}>{perd ? num(perd) : '—'}</td>
                      <td className="px-2 text-right tabular-nums">{num(a.stock)}</td>
                      <td className="whitespace-nowrap px-2 text-sub">{a.pri && a.ult ? `${fechaCorta(a.pri)} → ${fechaCorta(a.ult)}` : '—'}</td>
                      <td className="px-2 text-right tabular-nums text-sub">{a.costo != null ? plata(a.costo) : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {arts.length > 300 && <p className="mt-1 text-[11px] text-sub">Se muestran los 300 que más vendieron (el Excel trae todos).</p>}
          </div>
        </Caja>
      </div>
    </div>
  )
}

export default function PlanTemporada() {
  const [tipo, setTipo] = useState<Tipo>('invierno')
  const [anio, setAnio] = useState(anioHoy + 1)
  const preset = tipo === 'otra' ? null : ventanaBase(tipo, anio)
  const [desde, setDesde] = useState(ventanaBase('invierno', anioHoy + 1).desde)
  const [hasta, setHasta] = useState(ventanaBase('invierno', anioHoy + 1).hasta)
  const [temps, setTemps] = useState<string[]>(['3'])
  const [datos, setDatos] = useState<DatosTemporada | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const [p, setP] = useState<ParamsTemp>(PARAMS_TEMP)
  const [dim, setDim] = useState<DimTemp>('prov')
  const [anios, setAnios] = useState<Set<string> | null>(null)
  const [buscar, setBuscar] = useState('')
  const [abierto, setAbierto] = useState<GrupoTemp | null>(null)
  const pedido = useRef(0)

  // Al elegir temporada y año se completan las fechas y la temporada base
  useEffect(() => {
    if (!preset) return
    setDesde(preset.desde)
    setHasta(preset.hasta)
    setTemps(preset.temps)
  }, [tipo, anio]) // eslint-disable-line react-hooks/exhaustive-deps

  function calcular() {
    const id = ++pedido.current
    setCargando(true)
    setError(null)
    const intentar = () =>
      pedirTemporada(desde, hasta, temps)
        .then((r) => {
          if (id !== pedido.current) return
          if ('estado' in r) { setTimeout(() => { if (id === pedido.current) intentar() }, 5000); return }
          setDatos(r)
          setAnios(null)
          setAbierto(null)
          setCargando(false)
        })
        .catch((e: Error) => { if (id === pedido.current) { setError(e.message); setCargando(false) } })
    intentar()
  }
  useEffect(() => { calcular() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const aniosDisp = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of datos?.articulos ?? []) m.set(a.anio, (m.get(a.anio) ?? 0) + a.unid)
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]))
  }, [datos])

  const grupos = useMemo(() => (datos ? agrupar(datos, p, dim, anios) : []), [datos, p, dim, anios])
  const visibles = useMemo(() => {
    const q = buscar.trim().toUpperCase()
    return q ? grupos.filter((g) => `${g.cod} ${g.nombre}`.toUpperCase().includes(q)) : grupos
  }, [grupos, buscar])

  const tot = useMemo(() => {
    const t = { venta: 0, neta: 0, perdida: 0, stock: 0, stockCosto: 0, comprar: 0, inv: 0, sinCosto: 0, meses: [] as number[] }
    t.meses = new Array(datos?.meses.length ?? 0).fill(0)
    for (const g of grupos) {
      t.venta += g.venta; t.neta += g.ventaNeta; t.perdida += g.perdida; t.stock += g.stock; t.stockCosto += g.stockCosto
      t.comprar += g.comprar; t.inv += g.inversion ?? 0; t.sinCosto += g.sinCosto
      g.meses.forEach((u, i) => { t.meses[i] += u })
    }
    return t
  }, [grupos, datos])

  const titulo = preset ? preset.titulo : 'Temporada elegida'
  const baseTxt = preset ? preset.base : `${fechaCorta(desde)} al ${fechaCorta(hasta)}`
  const dimTxt = DIMS_TEMP.find(([k]) => k === dim)?.[1] ?? ''
  const ini = mesInicio(tot.meses)
  const maxInv = Math.max(1, ...visibles.map((g) => g.inversion ?? 0))

  async function bajarExcel() {
    if (!datos) return
    const XLSX = await import('xlsx')
    const hoja1 = visibles.map((g) => {
      const totT = g.talles.reduce((t, v) => t + Math.max(0, v), 0)
      const fila: Record<string, string | number | null> = {
        [dimTxt]: g.cod, Nombre: g.nombre, 'Vendido base (u.)': g.venta, 'Vendido base ($ sin IVA)': Math.round(g.ventaNeta),
        'Venta perdida (u.)': g.perdida, 'Stock hoy (u.)': g.stock, 'Sell-through base': g.st == null ? null : Math.round(g.st * 100) / 100,
        'Demanda (u.)': Math.round(g.demanda), 'Objetivo con colchón (u.)': Math.round(g.objetivo), 'Stock aprovechable (u.)': Math.round(g.usable),
        'A comprar (u.)': g.comprar, 'Costo promedio': g.costoProm == null ? null : Math.round(g.costoProm), 'Inversión ($ costo)': g.inversion == null ? null : Math.round(g.inversion),
        'Precio real s/IVA': g.precioProm == null ? null : Math.round(g.precioProm), 'Margen %': g.margen == null ? null : Math.round(g.margen * 100),
      }
      datos.meses.forEach((m, i) => { fila[`Venta ${mesTxt(m)}`] = g.meses[i] })
      if (totT) datos.talles.forEach((t, i) => { if (g.talles[i] > 0) fila[`Comprar talle ${t}`] = Math.round((g.talles[i] / totT) * g.comprar) })
      return fila
    })
    const hoja2 = visibles.flatMap((g) => g.arts.map((a) => ({
      [dimTxt]: g.cod, Artículo: a.art, Descripción: a.nombre, Proveedor: a.prov, Línea: a.linea, Grupo: a.grupo, Género: a.gen,
      Temporada: TEMPORADAS[a.temp] ?? a.temp, Colección: a.anio, 'Vendido base (u.)': a.unid, 'Vendido base ($ c/IVA)': a.monto,
      'Venta perdida (u.)': ventaPerdida(a, datos.hasta, p), 'Stock hoy (u.)': a.stock, Tránsito: a.transito, Costo: a.costo,
      'Primera venta': a.pri, 'Última venta': a.ult,
    })))
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hoja1), `Por ${dimTxt.toLowerCase()}`)
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hoja2), 'Artículos')
    XLSX.writeFile(wb, `compra-${titulo.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.xlsx`)
  }

  const campo = (k: 'crec' | 'colchon' | 'aprov', t: string, min: number, max: number) => (
    <label className="flex flex-col gap-1">
      <span className="text-sub">{t}</span>
      <input type="number" min={min} max={max} value={p[k]} onChange={(e) => { const v = Number(e.target.value); if (v >= min && v <= max) setP((x) => ({ ...x, [k]: v })) }}
        className="h-8 w-24 rounded-lg border border-line bg-surface2 px-2 text-ink" />
    </label>
  )
  const inp = 'h-8 rounded-lg border border-line bg-surface2 px-2 text-ink [color-scheme:dark]'

  return (
    <>
      <section className="mb-3 rounded-2xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-end gap-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-sub">Planificar</span>
            <select value={tipo} onChange={(e) => setTipo(e.target.value as Tipo)} className={inp}>
              <option value="invierno">Invierno</option><option value="verano">Verano</option><option value="otra">Otras fechas</option>
            </select>
          </label>
          {tipo !== 'otra' && (
            <label className="flex flex-col gap-1">
              <span className="text-sub">Año</span>
              <select value={anio} onChange={(e) => setAnio(Number(e.target.value))} className={inp}>
                {[anioHoy - 1, anioHoy, anioHoy + 1, anioHoy + 2].map((y) => <option key={y} value={y}>{tipo === 'verano' ? `${y}/${String(y + 1).slice(2)}` : y}</option>)}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1">
            <span className="text-sub">Base: venta desde</span>
            <input type="date" value={desde} onChange={(e) => { setDesde(e.target.value); setTipo('otra') }} className={inp} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sub">hasta</span>
            <input type="date" value={hasta} onChange={(e) => { setHasta(e.target.value); setTipo('otra') }} className={inp} />
          </label>
          <div className="flex flex-col gap-1">
            <span className="text-sub">Artículos de temporada</span>
            <div className="flex gap-1">
              {Object.entries(TEMPORADAS).map(([c, n]) => {
                const on = temps.includes(c)
                return (
                  <button key={c} type="button" aria-pressed={on}
                    onClick={() => { setTemps((t) => (on ? t.filter((x) => x !== c) : [...t, c])); setTipo('otra') }}
                    className={`btn-press h-8 rounded-lg border px-2 font-semibold ${on ? 'border-violet-400/60 bg-violet-500/15 text-violet-200' : 'border-line bg-surface2 text-sub hover:text-ink'}`}>
                    {n}
                  </button>
                )
              })}
            </div>
          </div>
          <button type="button" disabled={cargando || !temps.length || !desde || !hasta} onClick={calcular}
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-violet-600 px-3 font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
            {cargando ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />} Calcular
          </button>
          <button type="button" disabled={!datos} onClick={bajarExcel}
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 font-semibold text-ink hover:bg-line disabled:opacity-40">
            <Download size={14} /> Excel
          </button>
        </div>
        {preset && (
          <p className="mt-2 text-[11px] text-sub">
            <CalendarRange size={12} className="mr-1 inline" aria-hidden />
            <b className="text-ink">{preset.titulo}</b> se calcula con la venta real del <b className="text-ink">{preset.base}</b> ({fechaCorta(preset.desde)} al {fechaCorta(preset.hasta)}),
            artículos de temporada {preset.temps.map((t) => TEMPORADAS[t]).join(' y ')} de cualquier colección.
          </p>
        )}
      </section>

      <section className="mb-3 rounded-2xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-end gap-3 text-xs">
          {campo('crec', 'Crecimiento esperado %', -90, 300)}
          {campo('colchon', 'Colchón %', 0, 200)}
          {campo('aprov', 'Stock de hoy que se vende %', 0, 100)}
          <label className="flex h-8 items-center gap-2 self-end">
            <input type="checkbox" checked={p.perdida} onChange={(e) => setP((x) => ({ ...x, perdida: e.target.checked }))} />
            <span className="text-ink">Sumar venta perdida por quiebre</span>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sub">Agrupar por</span>
            <select value={dim} onChange={(e) => setDim(e.target.value as DimTemp)} className={inp}>
              {DIMS_TEMP.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
            </select>
          </label>
          <p className="max-w-md text-[11px] text-sub lg:ml-auto">
            A comprar = (vendido + venta perdida) × (1 + crecimiento) × (1 + colchón) − stock de hoy × % que se vende. Todo se recalcula al instante.
          </p>
        </div>
        {aniosDisp.length > 1 && (
          <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px]">
            <span className="mr-1 text-sub">Colecciones:</span>
            {aniosDisp.map(([a, u]) => {
              const on = !anios || anios.has(a)
              return (
                <button key={a || '-'} type="button" aria-pressed={on}
                  onClick={() => setAnios((s) => {
                    const base = new Set(s ?? aniosDisp.map(([x]) => x))
                    if (on) base.delete(a)
                    else base.add(a)
                    return base.size === aniosDisp.length ? null : base
                  })}
                  className={`btn-press rounded-full border px-2 py-0.5 ${on ? 'border-violet-400/60 bg-violet-500/15 text-violet-200' : 'border-line text-sub line-through'}`}>
                  {a ? `’${a}` : 'sin año'} <span className="opacity-70">{num(u)} u.</span>
                </button>
              )
            })}
          </div>
        )}
      </section>

      {error && <p className="mb-3 flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300"><TriangleAlert size={16} /> {error}</p>}
      {!datos && !error && (
        <p className="mb-3 flex items-center gap-2 rounded-xl border border-line bg-surface p-4 text-sm text-sub">
          <Loader2 size={16} className="animate-spin" /> Leyendo la venta de la temporada base y el stock de hoy…
        </p>
      )}

      {datos && (
        <>
          {datos.faltan_dias.length > 0 && (
            <p className="mb-3 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-200">
              <TriangleAlert size={14} /> Faltan {datos.faltan_dias.length} días de venta de la base en la memoria del puente: lo vendido puede quedar bajo.
            </p>
          )}
          {datos.hasta < hasta && (
            <p className="mb-3 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-200">
              <TriangleAlert size={14} /> La temporada base no terminó: hay venta hasta el {fechaCorta(datos.hasta)}. Lo que falta vender no está en el cálculo.
            </p>
          )}
          <div className="mb-3 flex flex-wrap gap-3">
            <Kpi l={`Vendido · ${baseTxt}`} c={cVenta} v={`${num(tot.venta)} u.`} sub={`${plata(tot.neta)} sin IVA`} />
            <Kpi l="Venta perdida por quiebre" c={cPerdida} v={`${num(tot.perdida)} u.`} sub={p.perdida ? 'se suma a la demanda' : 'no se suma'} />
            <Kpi l="Stock de temporada hoy" c={cStock} v={`${num(tot.stock)} u.`} sub={`${plata(tot.stockCosto)} a costo`} />
            <Kpi l={`A comprar · ${titulo}`} c={cComprar} v={`${num(tot.comprar)} u.`} sub={tot.sinCosto ? `${num(tot.sinCosto)} u. sin costo` : `${num(grupos.filter((g) => g.comprar > 0).length)} ${dimTxt.toLowerCase()}s`} />
            <Kpi l="Inversión a costo" c={cInv} v={plata(tot.inv)} sub="costo promedio de lo vendido" />
            <Kpi l="Sell-through base" c={cSt} v={pct(tot.venta + tot.stock > 0 ? tot.venta / (tot.venta + Math.max(0, tot.stock)) : null)} sub="vendido ÷ (vendido + stock de hoy)" />
          </div>

          <Caja titulo={`Cuándo se vendió el ${baseTxt}`} className="mb-3">
            <Barras valores={tot.meses} etiquetas={datos.meses.map(mesTxt)} color={cVenta} alto={80} marca={ini} />
            {ini >= 0 && (
              <p className="mt-1 text-[11px] text-sub">
                La venta arrancó en <b className="text-ink">{mesTxt(datos.meses[ini])}</b> (pasó el 5 % de la temporada): para {titulo} la mercadería tiene que estar en los locales antes de ese mes, contando el lead time de cada proveedor.
              </p>
            )}
          </Caja>

          <Caja titulo={
            <span className="flex flex-wrap items-center gap-2">
              <span>Compra por {dimTxt.toLowerCase()} ({num(visibles.length)})</span>
              <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar…"
                className="ml-auto h-7 w-44 rounded-lg border border-line bg-surface2 px-2 text-xs font-normal normal-case tracking-normal text-ink" />
            </span>
          }>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-left text-[10.5px] uppercase tracking-wider text-sub">
                  <tr>
                    <th className="py-2 pr-2">{dimTxt}</th>
                    <th className="px-2 text-right">Vendido</th>
                    <th className="px-2 text-right">Perdida</th>
                    <th className="px-2 text-right">Stock hoy</th>
                    <th className="px-2 text-right">Sell-through</th>
                    <th className="px-2 text-right">A comprar</th>
                    <th className="px-2">Inversión</th>
                    <th className="px-2 text-right">Margen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {visibles.slice(0, 400).map((g) => (
                    <tr key={g.cod} className="cursor-pointer text-ink hover:bg-surface2" onClick={() => setAbierto(g)}>
                      <td className="py-1.5 pr-2"><b>{g.nombre || g.cod}</b> {g.nombre && <span className="font-mono text-[10px] text-sub">{g.cod}</span>}</td>
                      <td className="px-2 text-right tabular-nums">{num(g.venta)}</td>
                      <td className="px-2 text-right tabular-nums" style={{ color: g.perdida ? cPerdida : undefined }}>{g.perdida ? num(g.perdida) : '—'}</td>
                      <td className="px-2 text-right tabular-nums">{num(g.stock)}</td>
                      <td className="px-2 text-right tabular-nums text-sub">{pct(g.st)}</td>
                      <td className="px-2 text-right font-bold tabular-nums">{g.comprar ? num(g.comprar) : '—'}</td>
                      <td className="px-2">
                        <div className="flex items-center gap-2">
                          <span className="w-16 text-right tabular-nums">{g.inversion ? plata(g.inversion) : g.comprar ? 'sin costo' : '—'}</span>
                          <span className="h-1.5 w-20 overflow-hidden rounded-full bg-surface2"><i className="block h-full rounded-full" style={{ width: `${((g.inversion ?? 0) / maxInv) * 100}%`, background: cInv }} /></span>
                        </div>
                      </td>
                      <td className="px-2 text-right tabular-nums text-sub">{pct(g.margen)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {visibles.length > 400 && <p className="mt-1 text-[11px] text-sub">Se muestran 400; el Excel trae todo.</p>}
              {!visibles.length && <p className="py-4 text-center text-sm text-sub">Nada para mostrar.</p>}
            </div>
            <p className="mt-2 text-[11px] text-sub">Tocá una fila para ver la curva de talles, los meses y los artículos.</p>
          </Caja>

          <Caja titulo="Cómo se calcula" className="mt-3">
            <ul className="space-y-1 text-[11.5px] text-sub">
              <li>• <b className="text-ink">Vendido</b>: venta real de la base en locales + MITO mayorista (sin depósitos), de los artículos marcados con esa temporada en Dragon, de cualquier colección. Devoluciones restan.</li>
              <li>• <b className="text-ink">Venta perdida</b>: artículos sin stock hoy que dejaron de venderse más de {p.minPerdida} días antes del fin de la base; se estima con el ritmo que traían (como mucho, lo mismo que vendieron).</li>
              <li>• <b className="text-ink">Stock de hoy</b>: stock + tránsito de los artículos de esa temporada (Stock valorizado del {fechaCorta(datos.stock_en.slice(0, 10))}). Se toma el {p.aprov} % porque lo que quedó de la temporada pasada vende menos.</li>
              <li>• <b className="text-ink">Inversión</b>: unidades a comprar × costo promedio de lo vendido (lista Compra de INDO). En marcas donde esa lista tiene el precio de venta sin IVA la inversión queda alta.</li>
              <li>• La colección nueva trae códigos nuevos: por eso se planifica por {dimTxt.toLowerCase()} y no por artículo. La curva de talles sale de lo vendido en la base.</li>
            </ul>
          </Caja>
        </>
      )}

      {abierto && datos && <Detalle g={abierto} d={datos} p={p} dimTxt={dimTxt} onCerrar={() => setAbierto(null)} />}
    </>
  )
}
