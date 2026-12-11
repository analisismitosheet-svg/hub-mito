import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, Download, Grid3x3, Lightbulb, Loader2, Package, RefreshCw, Scale, Table2, TriangleAlert } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import FiltroDesplegable from '@/components/reparto/FiltroDesplegable'
import { coloresUnicos } from '@/lib/coloresUnicos'
import { FILTROS } from '@/lib/reparto'
import EvolucionAnios from '@/components/analisisVentas/EvolucionAnios'
import Talles from '@/components/analisisVentas/Talles'
import {
  DIMS_TABLA, NO_MINORISTAS, RAPIDOS, SIGUIENTE, TITULO_DIM, pedirAnalisis, rangoRapido,
  type Analisis, type Comparar, type Dim, type DimFiltro, type FilaTabla, type Gran, type Origen, type PedidoAnalisis, type Rapido,
} from '@/lib/analisisVentas'

/**
 * Compras > Análisis unidades (/compras/analisis-unidades, mismo permiso que Análisis ventas: analisis_ventas.view).
 * La versión «solo unidades» de Análisis ventas: ningún número en pesos. Usa la misma venta guardada en el puente
 * (accion 'analisis_ventas' con unidades: true, que suma vendidas/devueltas, artículos distintos, día de la semana del
 * comparado; local × material viene en la respuesta de siempre) y el cuadro de talles (accion 'analisis_talles': venta y stock por talle en el tiempo).
 * Maqueta: mockups/analisis-unidades.html
 */

const nf = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const num = (n: number) => nf.format(Math.round(n))
const varPct = (a: number, b: number | null | undefined) => (b ? (a / b - 1) * 100 : null)
const dec = (n: number, signo = false) => n.toLocaleString('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1, ...(signo ? { signDisplay: 'always' as const } : {}) })
const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`
const DIAS_SEM = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
const diasEntre = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86_400_000) + 1

const [cNetas, cVend, cDev, cDia, cUpt, cArts, cEvo, cTalles, cDow, cMarcas, cTabla, cLocLin] = coloresUnicos([
  '#a78bfa', '#38bdf8', '#f87171', '#2dd4bf', '#f472b6', '#f59e0b', '#c084fc', '#22c55e', '#0ea5e9', '#eab308', '#6366f1', '#d946ef',
])

function Variacion({ v, invertida = false }: { v: number | null; invertida?: boolean }) {
  if (v == null || !isFinite(v)) return <span className="text-sub">—</span>
  const bien = invertida ? v < -0.5 : v > 0.5
  const mal = invertida ? v > 0.5 : v < -0.5
  return (
    <span className={`font-semibold ${bien ? 'text-emerald-400' : mal ? 'text-red-400' : 'text-sub'}`}>
      {v > 0 ? '▲' : v < 0 ? '▼' : '='} {Math.abs(v).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %
    </span>
  )
}

function Seg<T extends string>({ valor, opciones, onChange }: { valor: T; opciones: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex overflow-hidden rounded-lg border border-line" role="radiogroup">
      {opciones.map(([v, t], i) => (
        <button key={v} type="button" role="radio" aria-checked={valor === v} onClick={() => onChange(v)}
          className={`h-8 px-3 text-xs ${valor === v ? 'bg-violet-500/15 font-semibold text-violet-300' : 'text-sub hover:text-ink'} ${i ? 'border-l border-line' : ''}`}>
          {t}
        </button>
      ))}
    </div>
  )
}

function Sparkline({ valores, color }: { valores: number[]; color: string }) {
  if (valores.length < 2) return null
  const mx = Math.max(...valores), mn = Math.min(...valores)
  const pts = valores.map((v, i) => `${(i / (valores.length - 1)) * 70},${22 - ((v - mn) / (mx - mn || 1)) * 20}`).join(' ')
  return (
    <svg width="70" height="24" className="absolute bottom-2 right-2 opacity-80" aria-hidden>
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.6" />
    </svg>
  )
}

type Orden = 'unid' | 'var' | 'dev' | 'sem'

export default function AnalisisUnidades() {
  /* ---------------- filtros (los mismos que Análisis ventas) ---------------- */
  const [rapido, setRapido] = useState<Rapido | null>('mes')
  const [desde, setDesde] = useState(() => rangoRapido('mes')[0])
  const [hasta, setHasta] = useState(() => rangoRapido('mes')[1])
  const [comparar, setComparar] = useState<Comparar>('anio')
  const [origen, setOrigen] = useState<Origen>('')
  const [soloMinoristas, setSoloMinoristas] = useState(true)
  const [locSel, setLocSel] = useState<Set<string>>(new Set())
  const [sel, setSel] = useState<Record<DimFiltro, Set<string>>>(
    () => Object.fromEntries(FILTROS.map((f) => [f.k, new Set<string>()])) as Record<DimFiltro, Set<string>>,
  )
  const [art, setArt] = useState('')
  const [artDebounced, setArtDebounced] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setArtDebounced(art), 600)
    return () => clearTimeout(t)
  }, [art])

  /* ---------------- vista ---------------- */
  const gran: Gran = 'dia' // la serie del período va por día (sparklines)
  const [dim, setDim] = useState<Dim>('mat')
  const [camino, setCamino] = useState<{ dim: Dim; cod: string; label: string }[]>([])
  const [orden, setOrden] = useState<Orden>('unid')
  const [top, setTop] = useState(20)
  const [corte, setCorte] = useState<'dia' | 'anio'>('dia')
  const [locPct, setLocPct] = useState(false)

  /* ---------------- datos ---------------- */
  const [datos, setDatos] = useState<Analisis | null>(null)
  const [opciones, setOpciones] = useState<Analisis['opciones']>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [vuelta, setVuelta] = useState(0)
  const pedidoActual = useRef(0)

  const pedido = useMemo<PedidoAnalisis>(() => {
    const filtros: PedidoAnalisis['filtros'] = {}
    for (const f of FILTROS) if (sel[f.k].size) filtros[f.k] = [...sel[f.k]]
    if (locSel.size) filtros.locales = [...locSel]
    if (soloMinoristas) filtros.excluir = NO_MINORISTAS
    if (origen) filtros.origen = origen
    if (artDebounced.trim()) filtros.art = artDebounced.trim().toUpperCase()
    // la fila tocada en «Abrir por» filtra toda la pantalla (igual que Análisis ventas)
    for (const c of camino) {
      if (!/^[A-Z0-9Ñ ._/-]{1,40}$/i.test(c.cod)) continue
      if (c.dim === 'local') filtros.locales = [c.cod]
      else if (c.dim !== 'art') filtros[c.dim] = [c.cod]
    }
    return { desde, hasta, comparar, gran, dim, camino: camino.map(({ dim: d, cod }) => ({ dim: d, cod })), corte, filtros, unidades: true }
  }, [desde, hasta, comparar, gran, dim, camino, corte, sel, locSel, soloMinoristas, origen, artDebounced])

  const pedidoTalles = useMemo(
    () => ({ desde: pedido.desde, hasta: pedido.hasta, comparar: pedido.comparar, filtros: pedido.filtros, camino: pedido.camino }),
    [pedido.desde, pedido.hasta, pedido.comparar, pedido.filtros, pedido.camino],
  )

  useEffect(() => {
    const id = ++pedidoActual.current
    const ctrl = new AbortController()
    setCargando(true)
    const t = setTimeout(() => {
      pedirAnalisis({ ...pedido, opciones: !opciones }, ctrl.signal)
        .then((d) => {
          if (id !== pedidoActual.current) return
          setDatos(d)
          if (d.opciones) setOpciones(d.opciones)
          setError(null)
        })
        .catch((e: Error) => { if (id === pedidoActual.current && e.name !== 'AbortError') setError(e.message) })
        .finally(() => { if (id === pedidoActual.current) setCargando(false) })
    }, 250)
    return () => { clearTimeout(t); ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedido, vuelta])

  const incompleto = !!datos && (datos.faltan.periodo > 0 || datos.faltan.comparado > 0)
  useEffect(() => {
    if (!incompleto) return
    const t = setTimeout(() => setVuelta((v) => v + 1), 5000)
    return () => clearTimeout(t)
  }, [incompleto, datos])

  const elegirRapido = (r: Rapido) => { const [a, b] = rangoRapido(r); setRapido(r); setDesde(a); setHasta(b) }
  const elegirDim = (d: Dim) => { setDim(d); setCamino([]) }
  const limpiar = () => {
    setSel(Object.fromEntries(FILTROS.map((f) => [f.k, new Set<string>()])) as Record<DimFiltro, Set<string>>)
    setLocSel(new Set()); setOrigen(''); setArt(''); setSoloMinoristas(true); setCamino([])
  }

  /* ---------------- nombres ---------------- */
  const nombres = useMemo(() => {
    const m = new Map<string, string>()
    if (opciones) for (const k of Object.keys(opciones) as DimFiltro[]) for (const o of opciones[k] ?? []) m.set(`${k}|${o.cod}`, o.nom)
    for (const l of datos?.locales ?? []) if (l.nom) m.set(`local|${l.cod}`, l.nom)
    return m
  }, [opciones, datos?.locales])
  const etiqueta = useCallback(
    (d: Dim, cod: string, nom?: string) => {
      if (!cod) return '(sin dato)'
      const n = nom || nombres.get(`${d}|${cod}`) || ''
      return n ? `${cod} · ${n}` : cod
    },
    [nombres],
  )
  const opcionesDe = (k: DimFiltro) =>
    (opciones?.[k] ?? [])
      .filter((o) => k !== 'prov' || !origen || (origen === 'MITO') === o.cod.startsWith('MO'))
      .map((o) => ({ id: o.cod, label: o.nom ? `${o.cod} ${o.nom}` : o.cod }))
  const opcionesLocales = (datos?.locales ?? [])
    .filter((l) => !soloMinoristas || !NO_MINORISTAS.includes(l.cod))
    .map((l) => ({ id: l.cod, label: l.nom ? `${l.cod} · ${l.nom}` : l.cod }))
  const hayFiltros = FILTROS.some((f) => sel[f.k].size) || locSel.size > 0 || !!origen || !!art || !soloMinoristas

  /* ---------------- derivados ---------------- */
  const act = datos?.kpis.actual
  const cmp = datos?.kpis.comp ?? null
  const uni = datos?.uni
  const textoComp = datos?.comparado ? `vs ${fechaCorta(datos.comparado.desde)} al ${fechaCorta(datos.comparado.hasta)}` : ''
  const serie = datos?.serie ?? []
  const diasPeriodo = datos ? diasEntre(datos.desde, datos.hasta) : 1
  const diasComp = datos?.comparado ? diasEntre(datos.comparado.desde, datos.comparado.hasta) : 1
  const semanasPeriodo = Math.max(1, diasPeriodo) / 7

  const filasTabla = useMemo(() => {
    const fs = [...(datos?.tabla.filas ?? [])]
    const total = fs.reduce((a, f) => a + Math.max(0, f.unid), 0)
    // ABC por unidades
    let acu = 0
    const abc = new Map<string, string>()
    for (const f of [...fs].sort((a, b) => b.unid - a.unid)) {
      acu += Math.max(0, f.unid)
      abc.set(f.cod, total > 0 && acu / total <= 0.8 ? 'A' : total > 0 && acu / total <= 0.95 ? 'B' : 'C')
    }
    const sem = (f: FilaTabla) => (f.stock != null && f.unid > 0 ? f.stock / (f.unid / semanasPeriodo) : Infinity)
    const v = (f: FilaTabla) => varPct(f.unid, f.comp_unid) ?? -Infinity
    const dv = (f: FilaTabla) => ((f.dev ?? 0) + f.unid > 0 ? (f.dev ?? 0) / ((f.dev ?? 0) + f.unid) : 0)
    fs.sort((a, b) => (orden === 'var' ? v(b) - v(a) : orden === 'dev' ? dv(b) - dv(a) : orden === 'sem' ? sem(a) - sem(b) : b.unid - a.unid))
    return { filas: fs, total, abc }
  }, [datos?.tabla.filas, orden, semanasPeriodo])

  const insights = useMemo(() => {
    if (!datos || !act) return []
    const out: { icono: string; color: string; texto: string }[] = []
    const vU = varPct(act.unid, cmp?.unid)
    const vM = varPct(act.monto, cmp?.monto)
    if (vU != null) out.push({ icono: vU >= 0 ? '▲' : '▼', color: vU >= 0 ? 'text-emerald-400' : 'text-red-400',
      texto: `Unidades ${dec(vU, true)} % contra el período comparado${vM != null && vM > 0 && vU < 0 ? ': se venden menos prendas aunque la plata suba.' : '.'}` })
    if (uni?.kpis.actual && uni.kpis.comp) {
      const a = uni.kpis.actual, b = uni.kpis.comp
      const pa = a.vend ? (a.dev / a.vend) * 100 : 0, pb = b.vend ? (b.dev / b.vend) * 100 : 0
      out.push({ icono: '↺', color: pa <= pb ? 'text-emerald-400' : 'text-red-400',
        texto: `Devoluciones: ${dec(pa)} % de lo vendido (comparado ${dec(pb)} %).` })
    }
    const tot = datos.dow.reduce((a, w) => a + w.unid * w.dias, 0)
    if (tot > 0 && datos.dow[0].dias + datos.dow[6].dias > 0) {
      const finde = ((datos.dow[0].unid * datos.dow[0].dias + datos.dow[6].unid * datos.dow[6].dias) / tot) * 100
      const mejor = datos.dow.reduce((b, w, i) => (w.unid > datos.dow[b].unid ? i : b), 0)
      out.push({ icono: '★', color: 'text-amber-400', texto: `Sábado y domingo mueven el ${finde.toFixed(0)} % de las unidades; el mejor día es el ${DIAS_SEM[mejor].toLowerCase()}.` })
    }
    const nA = [...filasTabla.abc.values()].filter((x) => x === 'A').length
    if (filasTabla.filas.length > 3) out.push({ icono: '◆', color: 'text-violet-400',
      texto: `${nA} de ${filasTabla.filas.length} (${TITULO_DIM[datos.tabla.dim].toLowerCase()}) son el 80 % de las unidades (clase A).` })
    if (datos.tabla.stock) {
      const cortos = filasTabla.filas.filter((f) => f.stock != null && f.unid > filasTabla.total * 0.02 && f.stock / (f.unid / semanasPeriodo) < 2)
      if (cortos.length) out.push({ icono: '!', color: 'text-red-400',
        texto: `Con menos de 2 semanas de stock: ${cortos.slice(0, 3).map((f) => etiqueta(datos.tabla.dim, f.cod, f.nom)).join(', ')}${cortos.length > 3 ? ` y ${cortos.length - 3} más` : ''}.` })
    }
    return out
  }, [datos, act, cmp, uni, filasTabla, etiqueta, semanasPeriodo])

  /* ---------------- local × material ---------------- */
  const loclin = useMemo(() => {
    const lm = datos?.locmat
    if (!lm) return null
    const lins = lm.mats.slice(0, 12)
    const celda = new Map<string, number>()
    for (const [l, m, u] of lm.celdas) celda.set(`${l}|${m}`, u)
    const totLoc = new Map<string, number>()
    for (const [l, , u] of lm.celdas) totLoc.set(l, (totLoc.get(l) ?? 0) + u)
    const val = (l: string, m: string) => {
      const u = celda.get(`${l}|${m}`) ?? 0
      return locPct ? (totLoc.get(l) ? (u / (totLoc.get(l) as number)) * 100 : 0) : u
    }
    let max = 0
    for (const l of lm.locales) for (const m of lins) max = Math.max(max, val(l.cod, m))
    return { lins, val, max, locales: lm.locales, totLoc, todas: lm.mats.length }
  }, [datos?.locmat, locPct])

  /* ---------------- Excel ---------------- */
  async function bajarExcel() {
    if (!datos) return
    const XLSX = await import('xlsx')
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filasTabla.filas.map((f) => ({
      [TITULO_DIM[datos.tabla.dim]]: etiqueta(datos.tabla.dim, f.cod, f.nom),
      Unidades: f.unid, '% part.': filasTabla.total ? f.unid / filasTabla.total : 0, 'Unidades comparado': f.comp_unid ?? '',
      'Var. %': f.comp_unid ? f.unid / f.comp_unid - 1 : '', 'Prom. por día': f.unid / diasPeriodo, Devueltas: f.dev ?? '',
      'Stock hoy': f.stock ?? '', 'Semanas stock': f.stock != null && f.unid > 0 ? f.stock / (f.unid / semanasPeriodo) : '',
      'Sell-through': f.stock != null && f.unid + f.stock > 0 ? f.unid / (f.unid + Math.max(0, f.stock)) : '', ABC: filasTabla.abc.get(f.cod) ?? '',
    }))), 'Abrir por')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(datos.serie.map((p) => ({
      Día: p.lab, Desde: p.desde, Unidades: p.unid, 'Unidades comparado': p.comp?.unid ?? '',
    }))), 'Por día')
    if (datos.anios?.length) {
      const MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(MES.map((m, i) => Object.fromEntries([
        ['Mes', m], ...datos.anios!.map((a) => [`Unidades ${a.anio}`, a.mes[i]?.[1] ?? '']),
      ]))), 'Año contra año')
    }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(datos.marcas.map((m) => ({
      Año: m.anio, Hasta: m.hasta, Marcas: m.MARCAS.unid, 'Zimith/Captain Fin': m.MITO.unid,
    }))), 'Marcas por año')
    XLSX.writeFile(wb, `analisis-unidades-${datos.desde}-al-${datos.hasta}.xlsx`)
  }

  /* ---------------- render ---------------- */
  const ua = uni?.kpis.actual, uc = uni?.kpis.comp ?? null
  const kpis = act
    ? [
        { l: 'Unidades netas', c: cNetas, v: num(act.unid), a: act.unid, b: cmp?.unid, s: serie.map((p) => p.unid) },
        ...(ua
          ? [
              { l: 'Vendidas', c: cVend, v: num(ua.vend), a: ua.vend, b: uc?.vend, s: [] as number[] },
              { l: 'Devueltas', c: cDev, v: num(ua.dev), a: ua.dev, b: uc?.dev, s: [] as number[], inv: true,
                sub: `${ua.vend ? dec((ua.dev / ua.vend) * 100) : '0,0'} % de lo vendido${uc?.vend ? ` (comparado ${dec((uc.dev / uc.vend) * 100)} %)` : ''}` },
            ]
          : []),
        { l: 'Prom. por día', c: cDia, v: num(act.unid / diasPeriodo), a: act.unid / diasPeriodo, b: cmp ? cmp.unid / diasComp : null, s: [] as number[] },
        { l: 'Unid. por ticket', c: cUpt, v: act.tickets ? (act.unid / act.tickets).toLocaleString('es-AR', { maximumFractionDigits: 2 }) : '—',
          a: act.tickets ? act.unid / act.tickets : 0, b: cmp?.tickets ? cmp.unid / cmp.tickets : null, s: serie.map((p) => (p.tickets ? p.unid / p.tickets : 0)) },
        ...(ua ? [{ l: 'Artículos distintos', c: cArts, v: num(ua.arts), a: ua.arts, b: uc?.arts, s: [] as number[], sub: 'códigos con venta en el período' }] : []),
      ]
    : []

  const dowMax = Math.max(1, ...(datos?.dow ?? []).map((w) => w.unid))
  const anios = datos?.marcas ?? []
  const totAnio = (m: (typeof anios)[number]) => m.MITO.unid + m.MARCAS.unid
  const ult = anios[anios.length - 1], ante = anios[anios.length - 2]
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)

  return (
    <Layout>
      <BackButton />
      <header className="mb-4 mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
          <Package size={22} style={{ color: cNetas }} aria-hidden /> Análisis unidades
        </h1>
        <span className="rounded-full border border-violet-500/40 bg-violet-500/10 px-2 py-0.5 text-[11px] font-semibold text-violet-300">Solo admin</span>
        <span className="text-xs text-sub/80">Prendas vendidas (Dragon) · sin montos · devoluciones restadas · días cerrados hasta ayer</span>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={() => setVuelta((v) => v + 1)} className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line">
            {cargando ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Actualizar
          </button>
          <button type="button" disabled={!datos} onClick={bajarExcel} className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line disabled:opacity-40">
            <Download size={14} /> Excel
          </button>
        </div>
      </header>

      {/* ---------- filtros ---------- */}
      <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap overflow-hidden rounded-lg border border-line">
            {RAPIDOS.map(([r, t], i) => (
              <button key={r} type="button" onClick={() => elegirRapido(r)}
                className={`h-8 px-3 text-xs ${rapido === r ? 'bg-violet-500/15 font-semibold text-violet-300' : 'text-sub hover:text-ink'} ${i ? 'border-l border-line' : ''}`}>
                {t}
              </button>
            ))}
          </div>
          <input type="date" value={desde} min={datos?.desde_min} max={datos?.ayer} onChange={(e) => { setRapido(null); setDesde(e.target.value) }}
            className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
          <span className="text-xs text-sub">a</span>
          <input type="date" value={hasta} min={datos?.desde_min} max={datos?.ayer} onChange={(e) => { setRapido(null); setHasta(e.target.value) }}
            className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
          <span className="ml-2 text-xs text-sub">Comparar con</span>
          <Seg valor={comparar} onChange={setComparar} opciones={[['anio', 'Mismo período año pasado'], ['anterior', 'Período anterior'], ['nada', 'Nada']]} />
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <Seg valor={origen} onChange={setOrigen} opciones={[['', 'Todos'], ['MITO', 'Zimith / Captain Fin'], ['MARCAS', 'Marcas']]} />
          <Seg valor={soloMinoristas ? 'si' : 'no'} onChange={(v) => { setSoloMinoristas(v === 'si'); setLocSel(new Set()) }}
            opciones={[['si', 'Solo locales'], ['no', 'Con mayorista y depósitos']]} />
          <label className="flex flex-col text-[11px] text-sub">
            Artículo
            <input value={art} onChange={(e) => setArt(e.target.value)} placeholder="Código o comienzo (A|B)"
              className="mt-1 h-9 w-48 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
          </label>
          {hayFiltros && <button type="button" className="h-9 text-xs text-sky-400" onClick={limpiar}>Limpiar filtros</button>}
        </div>
        <div className="mt-3 grid gap-x-5 gap-y-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <FiltroDesplegable titulo="Locales" todos="Todos" opciones={opcionesLocales} valor={locSel} onChange={setLocSel} />
          {FILTROS.map((f) => (
            <FiltroDesplegable key={f.k} titulo={f.k === 'prov' ? 'Proveedor' : f.titulo} opciones={opcionesDe(f.k)} valor={sel[f.k]}
              onChange={(s) => setSel((p) => ({ ...p, [f.k]: s }))} todos={f.k === 'prov' ? 'Todos' : 'Todas'} />
          ))}
        </div>
      </section>

      {camino.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs text-sky-100">
          Todo filtrado por
          {camino.map((c, i) => <b key={i} className="rounded-lg border border-sky-500/40 px-2 py-0.5">{TITULO_DIM[c.dim]}: {c.label}</b>)}
          <button type="button" className="ml-auto text-sky-300 underline" onClick={() => { setDim(camino[0].dim); setCamino([]) }}>Ver todo</button>
        </div>
      )}

      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-2xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
          <TriangleAlert size={16} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}
      {datos && !uni && (
        <div className="mb-4 flex items-start gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
          <TriangleAlert size={16} className="mt-0.5 shrink-0" /> El Puente SQL todavía no manda vendidas y devueltas por separado: hay que reiniciarlo.
        </div>
      )}
      {datos && incompleto && (
        <div className="mb-4 flex items-center gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
          <Loader2 size={16} className="animate-spin" />
          Bajando del SQL la venta que falta ({datos.faltan.periodo + datos.faltan.comparado} días). Los números se completan solos.
        </div>
      )}
      {!datos && !error && <div className="flex items-center gap-2 p-6 text-sm text-sub"><Loader2 size={16} className="animate-spin" /> Calculando…</div>}

      {datos && act && (
        <>
          {/* ---------- KPIs ---------- */}
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {kpis.map((k) => (
              <div key={k.l} className="relative overflow-hidden rounded-2xl border border-line bg-surface p-3">
                <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: k.c }}>{k.l}</div>
                <div className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight text-ink">{k.v}</div>
                <div className="text-xs"><Variacion v={varPct(k.a, k.b)} invertida={'inv' in k && !!k.inv} /> <span className="text-sub">{textoComp}</span></div>
                {'sub' in k && <div className="text-[11px] text-sub">{k.sub}</div>}
                <Sparkline valores={k.s} color={k.c} />
              </div>
            ))}
          </div>

          {/* ---------- Año contra año ---------- */}
          <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
            <EvolucionAnios anios={datos.anios} color={cEvo} soloUnidades rango={{ desde: pedido.desde, hasta: pedido.hasta }} />
          </section>

          {/* ---------- Talles ---------- */}
          <Talles pedido={pedidoTalles} color={cTalles} etiqueta={etiqueta} />

          {/* ---------- Día de la semana + lectura rápida ---------- */}
          <div className="mb-4 grid gap-4 xl:grid-cols-2">
            <section className="rounded-2xl border border-line bg-surface p-3">
              <h2 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sub">
                <CalendarDays size={15} style={{ color: cDow }} aria-hidden /> Día de la semana · unidades prom.
              </h2>
              {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                const w = datos.dow[d]
                const c = uni?.dow_comp?.[d]
                return (
                  <div key={d} className="my-1.5 grid grid-cols-[78px_1fr_70px_70px] items-center gap-2 text-xs">
                    <span className="text-ink">{DIAS_SEM[d]}</span>
                    <div className="relative h-1.5 rounded bg-line">
                      <i className={`absolute inset-y-0 left-0 rounded ${d === 0 || d === 6 ? 'bg-sky-400' : 'bg-violet-500'}`} style={{ width: `${(w.unid / dowMax) * 100}%` }} />
                    </div>
                    <b className="text-right tabular-nums text-ink">{num(w.unid)}</b>
                    <span className="text-right tabular-nums">{c ? <Variacion v={varPct(w.unid, c)} /> : <span className="text-sub">{w.dias} días</span>}</span>
                  </div>
                )
              })}
            </section>
            <section className="rounded-2xl border border-line bg-surface p-3">
              <h3 className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sub">
                <Lightbulb size={15} className="text-amber-300" aria-hidden /> Lectura rápida
              </h3>
              {insights.map((x, i) => (
                <div key={i} className="flex gap-2 border-b border-line py-1.5 text-xs text-ink last:border-0">
                  <b className={`w-4 shrink-0 text-center ${x.color}`}>{x.icono}</b><span>{x.texto}</span>
                </div>
              ))}
            </section>
          </div>

          {/* ---------- Marcas vs Zimith / Captain Fin (unidades) ---------- */}
          <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sub">
                <Scale size={15} style={{ color: cMarcas }} aria-hidden /> Marcas vs Zimith / Captain Fin · unidades por año
              </h2>
              <div className="ml-auto">
                <Seg valor={corte} onChange={setCorte} opciones={[['dia', `Hasta el mismo día (${fechaCorta(datos.hasta).slice(0, 5)})`], ['anio', 'Año entero']]} />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm tabular-nums [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                <thead className="text-[10px] uppercase tracking-wider text-sub">
                  <tr className="border-b border-line">
                    <th className="px-2 py-1 text-left">Marca</th>
                    {anios.map((m) => <th key={m.anio} className="px-2 py-1 text-right">{m.anio}{m.faltan ? ' *' : ''}</th>)}
                    {ante && <th className="px-2 py-1 text-right text-amber-400">Var. {ult.anio} vs {ante.anio}</th>}
                    {anios.map((m) => <th key={`p${m.anio}`} className="px-2 py-1 text-right">% {m.anio}</th>)}
                    {ante && <th className="px-2 py-1 text-right">Dif. pp</th>}
                  </tr>
                </thead>
                <tbody>
                  {(['MARCAS', 'MITO'] as const).map((k) => (
                    <tr key={k} className="border-b border-line">
                      <td className="px-2 py-1.5 font-semibold text-ink">{k === 'MITO' ? 'ZIMITH / CAPTAIN FIN' : 'MARCAS'}</td>
                      {anios.map((m) => <td key={m.anio} className="px-2 py-1.5 text-right">{num(m[k].unid)}</td>)}
                      {ante && <td className="px-2 py-1.5 text-right"><Variacion v={varPct(ult[k].unid, ante[k].unid)} /></td>}
                      {anios.map((m) => <td key={`p${m.anio}`} className="px-2 py-1.5 text-right text-sub">{pct(m[k].unid, totAnio(m))} %</td>)}
                      {ante && <td className="px-2 py-1.5 text-right text-sub">{(pct(ult[k].unid, totAnio(ult)) - pct(ante[k].unid, totAnio(ante))).toLocaleString('es-AR', { signDisplay: 'always' })} pp</td>}
                    </tr>
                  ))}
                  <tr className="bg-sky-500/5 font-bold text-ink">
                    <td className="px-2 py-1.5">Total general</td>
                    {anios.map((m) => <td key={m.anio} className="px-2 py-1.5 text-right">{num(totAnio(m))}</td>)}
                    {ante && <td className="px-2 py-1.5 text-right"><Variacion v={varPct(totAnio(ult), totAnio(ante))} /></td>}
                    {anios.map((m) => <td key={`p${m.anio}`} className="px-2 py-1.5 text-right">100 %</td>)}
                    {ante && <td />}
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[11px] text-sub">
              Zimith / Captain Fin = proveedores que empiezan con MO; Marcas = el resto. Respeta locales, tipificaciones y artículo, no el período:
              {corte === 'dia' ? ` cada año va del 1/1 al ${fechaCorta(datos.hasta).slice(0, 5)}.` : ' años completos (el actual hasta ayer).'}
              {anios.some((m) => m.faltan) && ' * todavía faltan días de ese año en el puente.'}
            </p>
          </section>

          {/* ---------- Abrir por ---------- */}
          <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sub">
                <Table2 size={15} style={{ color: cTabla }} aria-hidden /> Abrir por
              </h2>
              <div className="flex flex-wrap gap-1">
                {DIMS_TABLA.map((d) => (
                  <button key={d} type="button" onClick={() => elegirDim(d)}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold ${d === dim && !camino.length ? 'border-violet-500/60 bg-violet-500/10 text-violet-200' : d === dim ? 'border-sky-500/50 bg-sky-500/10 text-sky-200' : 'border-line text-sub hover:text-ink'}`}>
                    {TITULO_DIM[d]}
                  </button>
                ))}
              </div>
              <div className="ml-auto flex items-center gap-2 text-xs text-sub">
                Orden
                <select value={orden} onChange={(e) => setOrden(e.target.value as Orden)} className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink">
                  <option value="unid">Unidades</option><option value="var">Variación %</option><option value="dev">% devolución</option>
                  {datos.tabla.stock && <option value="sem">Semanas de stock</option>}
                </select>
                Mostrar
                <select value={top} onChange={(e) => setTop(Number(e.target.value))} className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink">
                  <option value={20}>Top 20</option><option value={50}>Top 50</option><option value={100000}>Todos</option>
                </select>
              </div>
            </div>
            <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
              {camino.length ? (
                <>
                  <button type="button" className="text-sky-400 underline" onClick={() => { setDim(camino[0].dim); setCamino([]) }}>Todo</button>
                  {camino.map((c, i) => (
                    <span key={i} className="flex items-center gap-1.5">
                      ›
                      <button type="button" onClick={() => { setDim(SIGUIENTE[c.dim] ?? c.dim); setCamino(camino.slice(0, i + 1)) }}
                        className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 font-semibold text-sky-200">
                        {TITULO_DIM[c.dim]}: {c.label}
                      </button>
                    </span>
                  ))}
                  <span className="text-sub">› abierto por <b className="text-ink">{TITULO_DIM[dim]}</b></span>
                </>
              ) : (
                <span className="text-sub">Sin apertura: total de los filtros. Tocá una fila para abrirla por la siguiente tipificación; toda la pantalla queda filtrada por esa fila.</span>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1020px] text-[13px] tabular-nums [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                <thead className="text-[10px] uppercase tracking-wider text-sub">
                  <tr className="border-b border-line">
                    <th className="px-2 py-2 text-left">{TITULO_DIM[dim]}</th>
                    <th className={`px-2 py-2 text-right ${orden === 'unid' ? 'text-violet-300' : ''}`}>Unidades</th>
                    <th className="px-2 py-2 text-right">% part.</th>
                    <th className="px-2 py-2" />
                    {datos.comparado && <th className="px-2 py-2 text-right">Comparado</th>}
                    {datos.comparado && <th className={`px-2 py-2 text-right ${orden === 'var' ? 'text-violet-300' : ''}`}>Var. %</th>}
                    <th className="px-2 py-2 text-right">Prom. día</th>
                    <th className="px-2 py-2 text-right">Devueltas</th>
                    <th className={`px-2 py-2 text-right ${orden === 'dev' ? 'text-violet-300' : ''}`} title="Devueltas / vendidas">% dev.</th>
                    {datos.tabla.stock && <th className="px-2 py-2 text-right" title="Stock de hoy en todas las bases de los artículos que se vendieron">Stock hoy</th>}
                    {datos.tabla.stock && <th className={`px-2 py-2 text-right ${orden === 'sem' ? 'text-violet-300' : ''}`} title="Stock hoy / unidades vendidas por semana en el período">Semanas stock</th>}
                    {datos.tabla.stock && <th className="px-2 py-2 text-right" title="Vendidas / (vendidas + stock hoy)">Sell-through</th>}
                    <th className="px-2 py-2 text-right">ABC</th>
                  </tr>
                </thead>
                <tbody>
                  {filasTabla.filas.slice(0, top).map((f) => {
                    const max = filasTabla.filas.reduce((m, x) => Math.max(m, x.unid), 1)
                    const sem = f.stock != null && f.unid > 0 ? f.stock / (f.unid / semanasPeriodo) : null
                    const dev = f.dev ?? 0
                    const vendidas = f.unid + dev
                    const pDev = vendidas > 0 ? (dev / vendidas) * 100 : 0
                    const st = f.stock != null && f.unid > 0 ? (f.unid / (f.unid + Math.max(0, f.stock))) * 100 : null
                    const sig = SIGUIENTE[dim]
                    const cl = filasTabla.abc.get(f.cod)
                    return (
                      <tr key={f.cod || '(vacío)'} className={`border-b border-line ${sig ? 'cursor-pointer hover:bg-white/[.04]' : ''}`}
                        onClick={() => { if (!sig) return; setCamino([...camino, { dim, cod: f.cod, label: etiqueta(dim, f.cod, f.nom) }]); setDim(sig) }}>
                        <td className="max-w-[340px] truncate px-2 py-1.5 font-semibold text-ink" title={etiqueta(dim, f.cod, f.nom)}>{etiqueta(dim, f.cod, f.nom)}</td>
                        <td className="px-2 py-1.5 text-right font-semibold text-ink">{num(f.unid)}</td>
                        <td className="px-2 py-1.5 text-right">{filasTabla.total ? ((f.unid / filasTabla.total) * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 }) : 0} %</td>
                        <td className="w-28 px-2 py-1.5">
                          <div className="relative h-1.5 rounded bg-line"><i className="absolute inset-y-0 left-0 rounded bg-gradient-to-r from-violet-700 to-violet-300" style={{ width: `${Math.max(0, (f.unid / max) * 100)}%` }} /></div>
                        </td>
                        {datos.comparado && <td className="px-2 py-1.5 text-right text-sub">{f.comp_unid == null ? '—' : num(f.comp_unid)}</td>}
                        {datos.comparado && <td className="px-2 py-1.5 text-right">{f.comp_unid == null ? <span className="text-sub">—</span> : f.comp_unid === 0 ? <span className="text-sky-300">nuevo</span> : <Variacion v={varPct(f.unid, f.comp_unid)} />}</td>}
                        <td className="px-2 py-1.5 text-right">{num(f.unid / diasPeriodo)}</td>
                        <td className="px-2 py-1.5 text-right">{f.dev == null ? '—' : num(dev)}</td>
                        <td className={`px-2 py-1.5 text-right ${pDev > 6 ? 'text-red-400' : ''}`}>{f.dev == null ? '—' : `${dec(pDev)} %`}</td>
                        {datos.tabla.stock && <td className="px-2 py-1.5 text-right">{f.stock == null ? '—' : num(f.stock)}</td>}
                        {datos.tabla.stock && (
                          <td className={`px-2 py-1.5 text-right ${sem == null ? '' : sem < 2 ? 'font-bold text-red-400' : sem > 12 ? 'text-amber-400' : ''}`}>
                            {sem == null ? '—' : sem.toLocaleString('es-AR', { maximumFractionDigits: 1 })}
                          </td>
                        )}
                        {datos.tabla.stock && <td className="px-2 py-1.5 text-right">{st == null ? '—' : `${st.toFixed(0)} %`}</td>}
                        <td className="px-2 py-1.5 text-right">
                          <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${cl === 'A' ? 'bg-emerald-500/15 text-emerald-300' : cl === 'B' ? 'bg-amber-500/15 text-amber-300' : 'bg-slate-500/15 text-slate-300'}`}>{cl}</span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="font-bold text-ink">
                    <td className="px-2 py-2">Total ({num(filasTabla.filas.length)})</td>
                    <td className="px-2 py-2 text-right">{num(act.unid)}</td>
                    <td className="px-2 py-2 text-right">100 %</td>
                    <td />
                    {datos.comparado && <td className="px-2 py-2 text-right text-sub">{cmp ? num(cmp.unid) : '—'}</td>}
                    {datos.comparado && <td className="px-2 py-2 text-right"><Variacion v={varPct(act.unid, cmp?.unid)} /></td>}
                    <td className="px-2 py-2 text-right">{num(act.unid / diasPeriodo)}</td>
                    <td className="px-2 py-2 text-right">{ua ? num(ua.dev) : '—'}</td>
                    <td className="px-2 py-2 text-right">{ua?.vend ? `${dec((ua.dev / ua.vend) * 100)} %` : '—'}</td>
                    {datos.tabla.stock && <td />}
                    {datos.tabla.stock && <td />}
                    {datos.tabla.stock && <td />}
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="mt-2 text-[11px] text-sub">
              ABC por unidades: A = 80 %, B = 15 %, C = 5 %. % dev. = devueltas / vendidas (en rojo más de 6 %).
              {datos.tabla.stock && ' Semanas de stock: en rojo menos de 2, en ámbar más de 12. Sell-through = vendidas / (vendidas + stock hoy).'}
            </p>
          </section>

          {/* ---------- Local × material ---------- */}
          {loclin && loclin.locales.length > 0 && (
            <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sub">
                  <Grid3x3 size={15} style={{ color: cLocLin }} aria-hidden /> Local × material · unidades del período
                </h2>
                <div className="ml-auto"><Seg valor={locPct ? 'p' : 'u'} onChange={(v) => setLocPct(v === 'p')} opciones={[['u', 'Unidades'], ['p', '% del local']]} /></div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[12px] tabular-nums [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                  <thead className="text-[10px] uppercase tracking-wider text-sub">
                    <tr className="border-b border-line">
                      <th className="sticky left-0 bg-surface px-2 py-1 text-left">Local</th>
                      {loclin.lins.map((m) => <th key={m} className="max-w-[110px] truncate px-2 py-1 text-right" title={etiqueta('mat', m)}>{etiqueta('mat', m)}</th>)}
                      <th className="px-2 py-1 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loclin.locales.map((l) => (
                      <tr key={l.cod} className="border-b border-line/50">
                        <td className="sticky left-0 bg-surface px-2 py-1 font-semibold text-ink" title={etiqueta('local', l.cod, l.nom)}>{l.cod}</td>
                        {loclin.lins.map((m) => {
                          const v = loclin.val(l.cod, m)
                          const a = loclin.max ? v / loclin.max : 0
                          return (
                            <td key={m} className="px-2 py-1 text-right" style={{ background: v ? `rgba(167,139,250,${(0.06 + a * 0.7).toFixed(2)})` : undefined, color: a > 0.55 ? '#fff' : undefined }}>
                              {v ? (locPct ? `${v.toFixed(0)} %` : num(v)) : ''}
                            </td>
                          )
                        })}
                        <td className="px-2 py-1 text-right font-bold text-ink">{num(loclin.totLoc.get(l.cod) ?? 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {loclin.todas > loclin.lins.length && <p className="mt-2 text-[11px] text-sub">Se ven los {loclin.lins.length} materiales que más venden; el total de cada local los incluye a todos.</p>}
            </section>
          )}

          <section className="rounded-2xl border border-dashed border-amber-500/40 bg-amber-500/5 p-3 text-xs leading-relaxed text-amber-100/90">
            <b>Cómo se cuenta.</b> Unidades netas = prendas de facturas y tickets (TFC, FEN, FCV) menos las de notas de crédito (TNC, CEN, NCV), de las
            bases Dragon de cada local. Vendidas = solo los renglones en positivo; Devueltas = los renglones en negativo (en positivo). Prom. por día =
            netas / días del período. Unid. por ticket = netas / tickets de venta distintos. Artículos distintos = códigos con al menos una unidad neta.
            Stock hoy y semanas de stock como en Análisis ventas. Es la misma venta guardada en el puente que Análisis ventas (D:\memoria ia\analisis).
          </section>
        </>
      )}
    </Layout>
  )
}
