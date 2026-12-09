import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, CalendarRange, Download, Loader2, RefreshCw, TriangleAlert, X } from 'lucide-react'
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import FiltroDesplegable from '@/components/reparto/FiltroDesplegable'
import { Seg, fechaCorta, millones, num, plata } from '@/components/analisisVentas/comun'
import { FILTROS, type OpcionFiltro } from '@/lib/reparto'
import {
  NO_MINORISTAS, RAPIDOS, ayerISO, rangoRapido, sumarDias,
  type Comparar, type DimFiltro, type FilaSup, type Origen, type PedidoSupervisores, type Rapido,
} from '@/lib/analisisVentas'
import { I, bajarExcel, useSupervisores } from './datos'

/**
 * Supervisores > Semanas (09/12/2026): venta por semana (lunes a domingo) o por día y por tienda, con los cuadros del
 * Power BI SUPERVISORES (promos y venta, unidades por material, promos por tipo). Filtros como Análisis ventas.
 * Datos: accion 'supervisores' con por 'dia' (sin vendedor, día por día), nivel 'mat', sin la web ni el pv 1 (como el PBI).
 * La comparación es otro pedido con el período corrido: año pasado = 364 días (mismo día de la semana); período anterior =
 * el largo del período. Filtro cruzado como Stock y venta: tildar tienda, material, promo, semana o día filtra todo lo demás;
 * el cuadro donde se tildó sigue mostrando todos sus valores, con lo tildado resaltado.
 */

type Met = 'monto' | 'unid' | 'prom'
type Gran = 'sem' | 'dia'
interface Tild { loc: Set<string>; mat: Set<string>; pro: Set<string>; t: Set<string> }
type Ign = 'loc' | 'mat' | 'pro' | 't' | null
const SIN_PROMO = '(sin promo)'

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
const fecha = (iso: string) => new Date(`${iso}T12:00:00`)
const lunesDe = (iso: string) => sumarDias(iso, -((fecha(iso).getDay() + 6) % 7))
const diasEntre = (a: string, b: string) => Math.round((fecha(b).getTime() - fecha(a).getTime()) / 864e5)
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
function semISO(iso: string) {
  const d = fecha(iso), t = new Date(d); t.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7))
  const e = new Date(t.getFullYear(), 0, 4)
  return 1 + Math.round(((t.getTime() - e.getTime()) / 864e5 - 3 + ((e.getDay() + 6) % 7)) / 7)
}
// semáforo de los cuadros, como el Power BI: verde lo más alto de la columna, amarillo el medio, rojo lo más bajo
const semaforo = (t: number) => (t >= 0.66 ? '#22c55e' : t >= 0.4 ? '#d4a017' : '#ef4444')
const pct = (v: number | null) => (v == null || !isFinite(v) ? '' : `${v >= 0 ? '+' : ''}${(v * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`)
const TOOLTIP = {
  contentStyle: { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12, fontSize: 12, color: 'var(--ink)', boxShadow: '0 8px 24px rgba(0,0,0,0.45)' },
  labelStyle: { color: 'var(--sub)', fontSize: 11, marginBottom: 2 },
  itemStyle: { color: 'var(--ink)' },
}

export default function Semanas() {
  /* ---------------- filtros (como Análisis ventas) ---------------- */
  const [rapido, setRapido] = useState<Rapido | null>('mes')
  const [desde, setDesde] = useState(() => rangoRapido('mes')[0])
  const [hasta, setHasta] = useState(() => rangoRapido('mes')[1])
  const [comparar, setComparar] = useState<Comparar>('anio')
  const [origen, setOrigen] = useState<Origen>('')
  const [locSel, setLocSel] = useState<Set<string>>(new Set())
  // promociones: se filtra en la pantalla (el puente manda todas); SIN_PROMO = renglones sin promo
  const [promoSel, setPromoSel] = useState<Set<string>>(new Set())
  const [sel, setSel] = useState<Record<DimFiltro, Set<string>>>(() => Object.fromEntries(FILTROS.map((f) => [f.k, new Set<string>()])) as Record<DimFiltro, Set<string>>)
  const [art, setArt] = useState('')
  const [artD, setArtD] = useState('')
  useEffect(() => { const t = setTimeout(() => setArtD(art.trim().toUpperCase()), 600); return () => clearTimeout(t) }, [art])
  const [opciones, setOpciones] = useState<Record<string, OpcionFiltro[]> | null>(null)

  /* ---------------- vista ---------------- */
  const [gran, setGran] = useState<Gran>('sem')
  const [met, setMet] = useState<Met>('monto')
  const [tild, setTild] = useState<Tild>({ loc: new Set(), mat: new Set(), pro: new Set(), t: new Set() })
  const [orden, setOrden] = useState({ t1: 'monto', t2: 'total', t3: 'total' })
  const alternar = (k: keyof Tild, v: string) => setTild((p) => { const s = new Set(p[k]); if (s.has(v)) s.delete(v); else s.add(v); return { ...p, [k]: s } })
  const quitarTild = () => setTild({ loc: new Set(), mat: new Set(), pro: new Set(), t: new Set() })
  // al cambiar el período, los días/semanas tildados ya no corresponden
  useEffect(() => { setTild((p) => ({ ...p, t: new Set() })) }, [desde, hasta, gran])

  /* ---------------- datos ---------------- */
  const filtros = useMemo(() => {
    const f: PedidoSupervisores['filtros'] = { excluir: NO_MINORISTAS }
    for (const x of FILTROS) if (sel[x.k].size) f[x.k] = [...sel[x.k]]
    if (locSel.size) f.locales = [...locSel]
    if (origen) f.origen = origen
    if (artD) f.art = artD
    return f
  }, [sel, locSel, origen, artD])
  const corrido = comparar === 'anio' ? -364 : -(diasEntre(desde, hasta) + 1)
  const pedido = useMemo<PedidoSupervisores>(() => ({ desde, hasta, nivel: 'mat', web: 'fuera', por: 'dia', filtros, opciones: !opciones }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [desde, hasta, filtros])
  const pedidoCmp = useMemo<PedidoSupervisores | null>(() => comparar === 'nada' ? null
    : { desde: sumarDias(desde, corrido), hasta: sumarDias(hasta, corrido), nivel: 'mat', web: 'fuera', por: 'dia', filtros }, [comparar, desde, hasta, corrido, filtros])
  const act = useSupervisores(pedido)
  const cmp = useSupervisores(pedidoCmp)
  // un puente sin reiniciar ignora por: 'dia' y agrupa por semana: no se muestra (los días quedarían mal)
  const viejo = !!act.datos && act.datos.por !== 'dia'
  const datos = viejo ? null : act.datos
  useEffect(() => { if (datos?.opciones && !opciones) setOpciones(datos.opciones as Record<string, OpcionFiltro[]>) }, [datos, opciones])
  const cmpDatos = comparar === 'nada' || cmp.datos?.por !== 'dia' ? null : cmp.datos

  const nomMat = (cod: string) => { const n = opciones?.mat?.find((o) => o.cod === cod)?.nom; return n ? `${cod} ${n}` : cod || '(sin material)' }
  const nomPromo = (p: string) => (datos?.promos[p] || p).toUpperCase()

  /* ---------------- filtro cruzado ---------------- */
  // fecha real de cada fila y la clave de tiempo (lunes de la semana o el día)
  const conFecha = (d: { desde: string; filas: FilaSup[] } | null, mover = 0) =>
    (d?.filas ?? []).filter((f) => !promoSel.size || promoSel.has(f[I.promo] || SIN_PROMO))
      .map((f) => ({ f, dia: sumarDias(d!.desde, f[I.sem] - mover) }))
  const filas = useMemo(() => conFecha(datos), [datos, promoSel]) // eslint-disable-line react-hooks/exhaustive-deps
  const filasCmp = useMemo(() => conFecha(cmpDatos, corrido), [cmpDatos, corrido, promoSel]) // eslint-disable-line react-hooks/exhaustive-deps
  const claveT = (dia: string) => (gran === 'sem' ? lunesDe(dia) : dia)
  const pasa = (x: { f: FilaSup; dia: string }, ign: Ign) =>
    (ign === 'loc' || !tild.loc.size || tild.loc.has(x.f[I.loc])) &&
    (ign === 'mat' || !tild.mat.size || tild.mat.has(x.f[I.k])) &&
    (ign === 'pro' || !tild.pro.size || tild.pro.has(x.f[I.promo])) &&
    (ign === 't' || !tild.t.size || tild.t.has(claveT(x.dia)))
  const tot = (lista: typeof filas, ign: Ign) => {
    const t = { monto: 0, unid: 0, prom: 0 }
    for (const x of lista) if (pasa(x, ign)) { t.monto += x.f[I.monto]; t.unid += x.f[I.unid]; t.prom += x.f[I.prom] }
    return t
  }

  /* ---------------- KPIs ---------------- */
  const kAct = useMemo(() => tot(filas, null), [filas, tild, gran]) // eslint-disable-line react-hooks/exhaustive-deps
  const kCmp = useMemo(() => (cmpDatos ? tot(filasCmp, null) : null), [filasCmp, cmpDatos, tild, gran]) // eslint-disable-line react-hooks/exhaustive-deps
  const nomCmp = comparar === 'anio' ? 'mismo período año pasado' : 'período anterior'
  const variacion = (a: number, b: number | undefined | null) => (b ? a / b - 1 : null)
  const diasPeriodo = datos ? diasEntre(datos.desde, datos.hasta) + 1 : 1
  const diasT = tild.t.size ? (gran === 'dia' ? tild.t.size : [...new Set(filas.filter((x) => pasa(x, null)).map((x) => x.dia))].length || 1) : diasPeriodo

  /* ---------------- gráfico ---------------- */
  const puntos = useMemo(() => {
    if (!datos) return []
    const keys: string[] = []
    if (gran === 'dia') for (let d = datos.desde; d <= datos.hasta; d = sumarDias(d, 1)) keys.push(d)
    else for (let l = lunesDe(datos.desde); l <= datos.hasta; l = sumarDias(l, 7)) keys.push(l)
    const v = new Map(keys.map((k) => [k, { act: 0, cmp: 0 }]))
    for (const x of filas) if (pasa(x, 't')) v.get(claveT(x.dia))!.act += x.f[met === 'monto' ? I.monto : met === 'unid' ? I.unid : I.prom]
    for (const x of filasCmp) { const p = v.get(claveT(x.dia)); if (p && pasa(x, 't')) p.cmp += x.f[met === 'monto' ? I.monto : met === 'unid' ? I.unid : I.prom] }
    return keys.map((k) => {
      const parcial = gran === 'sem' && (k < datos.desde || sumarDias(k, 6) > datos.hasta)
      return {
        k, on: tild.t.has(k), act: v.get(k)!.act, cmp: cmpDatos ? v.get(k)!.cmp : null,
        eje: gran === 'sem' ? `Sem ${semISO(k)}${parcial ? '*' : ''}` : dm(k),
        tit: gran === 'sem' ? `Semana ${semISO(k)} · ${dm(k)} al ${dm(sumarDias(k, 6))}${parcial ? ' (parcial)' : ''}` : `${DIAS[fecha(k).getDay()]} ${dm(k)} · Sem ${semISO(k)}`,
      }
    })
  }, [datos, filas, filasCmp, cmpDatos, tild, gran, met]) // eslint-disable-line react-hooks/exhaustive-deps
  const verMet = (v: number) => (met === 'monto' ? millones(v) : num(v))
  const nomMet = met === 'monto' ? 'Venta' : met === 'unid' ? 'Unidades' : 'Promos'

  /* ---------------- cuadros por tienda ---------------- */
  const cuadros = useMemo(() => {
    const t1 = new Map<string, { monto: number; prom: number }>()
    const t2 = new Map<string, Map<string, number>>(), t3 = new Map<string, Map<string, number>>()
    const mats = new Set<string>(), pros = new Set<string>()
    const suma = (m: Map<string, Map<string, number>>, l: string, k: string, v: number) => {
      let x = m.get(l); if (!x) { x = new Map(); m.set(l, x) }
      x.set(k, (x.get(k) ?? 0) + v)
    }
    for (const x of filas) {
      const [l, , mat, pro] = x.f
      if (pasa(x, 'loc')) { const y = t1.get(l) ?? { monto: 0, prom: 0 }; y.monto += x.f[I.monto]; y.prom += x.f[I.prom]; t1.set(l, y) }
      if (pasa(x, 'mat')) { suma(t2, l, mat, x.f[I.unid]); mats.add(mat) }
      if (pro && pasa(x, 'pro') && x.f[I.prom]) { suma(t3, l, pro, x.f[I.prom]); pros.add(pro) }
    }
    return { t1, t2, t3, mats: [...mats].sort(), pros: [...pros].sort((a, b) => nomPromo(a).localeCompare(nomPromo(b))) }
  }, [filas, tild, gran]) // eslint-disable-line react-hooks/exhaustive-deps

  const excel = () => {
    const f1 = [...cuadros.t1].map(([l, v]) => ({ TIENDA: l, PROMOS: Math.round(v.prom), VENTA: Math.round(v.monto) }))
    const cruz = (m: Map<string, Map<string, number>>, cols: string[], nom: (c: string) => string) =>
      [...m].map(([l, x]) => ({ TIENDA: l, ...Object.fromEntries(cols.map((c) => [nom(c), Math.round(x.get(c) ?? 0)])), Total: Math.round([...x.values()].reduce((a, b) => a + b, 0)) }))
    const f0 = puntos.map((p) => ({ [gran === 'sem' ? 'Semana' : 'Día']: p.tit, [nomMet]: Math.round(p.act), ...(p.cmp != null ? { [nomCmp]: Math.round(p.cmp) } : {}) }))
    bajarExcel(`supervisores-semanas-${desde}-a-${hasta}.xlsx`, [[gran === 'sem' ? 'Por semana' : 'Por día', f0], ['Promos y venta', f1], ['Unidades por material', cruz(cuadros.t2, cuadros.mats, nomMat)], ['Promos por tipo', cruz(cuadros.t3, cuadros.pros, nomPromo)]])
  }

  const elegirRapido = (r: Rapido) => { const [a, b] = rangoRapido(r); setRapido(r); setDesde(a); setHasta(b) }
  const opcionesDe = (k: DimFiltro) => (opciones?.[k] ?? [])
    .filter((o) => k !== 'prov' || !origen || (origen === 'MITO') === o.cod.startsWith('MO'))
    .map((o) => ({ id: o.cod, label: o.nom ? `${o.cod} ${o.nom}` : o.cod }))
  const localesOpc = useMemo(() => [...new Set((datos?.filas ?? []).map((f) => f[I.loc]).concat([...locSel]))].sort().map((l) => ({ id: l, label: l })), [datos, locSel])
  const promosOpc = useMemo(() => {
    const cods = [...new Set((datos?.filas ?? []).map((f) => f[I.promo]).concat([...promoSel].filter((p) => p !== SIN_PROMO)))].filter(Boolean)
    return [{ id: SIN_PROMO, label: '(sin promo)' }, ...cods.map((c) => ({ id: c, label: `${nomPromo(c)} · ${c}` })).sort((a, b) => a.label.localeCompare(b.label))]
  }, [datos, promoSel]) // eslint-disable-line react-hooks/exhaustive-deps
  const hayFiltros = FILTROS.some((f) => sel[f.k].size) || locSel.size > 0 || promoSel.size > 0 || !!origen || !!art
  const chips: [string, () => void][] = [
    ...[...tild.t].sort().map((k): [string, () => void] => [gran === 'sem' ? `Sem ${semISO(k)}` : `${DIAS[fecha(k).getDay()].slice(0, 3)} ${dm(k)}`, () => alternar('t', k)]),
    ...[...tild.loc].map((k): [string, () => void] => [k, () => alternar('loc', k)]),
    ...[...tild.mat].map((k): [string, () => void] => [nomMat(k), () => alternar('mat', k)]),
    ...[...tild.pro].map((k): [string, () => void] => [nomPromo(k), () => alternar('pro', k)]),
  ]
  const cargando = act.cargando || act.calculando || (comparar !== 'nada' && (cmp.cargando || cmp.calculando))
  const error = viejo ? 'El Puente SQL todavía no tiene la venta por día de Supervisores: hay que reiniciarlo.' : act.error || (comparar !== 'nada' ? cmp.error : null)

  return (
    <div>
      {/* ---------- filtros ---------- */}
      <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap overflow-hidden rounded-lg border border-line">
            {RAPIDOS.map(([r, t], i) => (
              <button key={r} type="button" onClick={() => elegirRapido(r)}
                className={`h-8 px-3 text-xs ${rapido === r ? 'bg-lime-500/15 font-semibold text-lime-300' : 'text-sub hover:text-ink'} ${i ? 'border-l border-line' : ''}`}>{t}</button>
            ))}
          </div>
          <input type="date" value={desde} max={hasta} onChange={(e) => { setRapido(null); setDesde(e.target.value) }} className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
          <span className="text-xs text-sub">a</span>
          <input type="date" value={hasta} max={ayerISO()} onChange={(e) => { setRapido(null); setHasta(e.target.value) }} className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
          <span className="ml-2 text-xs text-sub">Comparar con</span>
          <Seg valor={comparar} onChange={setComparar} opciones={[['anio', 'Mismo período año pasado'], ['anterior', 'Período anterior'], ['nada', 'Nada']]} />
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={() => { act.recargar(); cmp.recargar() }} className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line">
              {cargando ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Actualizar
            </button>
            <button type="button" disabled={!datos} onClick={excel} className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line disabled:opacity-40">
              <Download size={14} /> Excel
            </button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <Seg valor={origen} onChange={setOrigen} opciones={[['', 'Todos'], ['MITO', 'Zimith / Captain Fin'], ['MARCAS', 'Marcas']]} />
          <label className="flex flex-col text-[11px] text-sub">
            Artículo
            <input value={art} onChange={(e) => setArt(e.target.value)} placeholder="Código o comienzo (A|B)" className="mt-1 h-9 w-48 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
          </label>
          {hayFiltros && (
            <button type="button" className="h-9 text-xs text-sky-400" onClick={() => {
              setLocSel(new Set()); setPromoSel(new Set()); setOrigen(''); setArt('')
              setSel(Object.fromEntries(FILTROS.map((f) => [f.k, new Set<string>()])) as Record<DimFiltro, Set<string>>)
            }}>Limpiar filtros</button>
          )}
        </div>
        <div className="mt-3 grid gap-x-5 gap-y-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <FiltroDesplegable titulo="Locales" todos="Todos" opciones={localesOpc} valor={locSel} onChange={setLocSel} />
          {FILTROS.map((f) => (
            <FiltroDesplegable key={f.k} titulo={f.k === 'prov' ? 'Proveedor' : f.titulo} opciones={opcionesDe(f.k)} valor={sel[f.k]}
              onChange={(s) => setSel((p) => ({ ...p, [f.k]: s }))} todos={f.k === 'prov' ? 'Todos' : 'Todas'} />
          ))}
          <FiltroDesplegable titulo="Promociones" todos="Todas" opciones={promosOpc} valor={promoSel} onChange={setPromoSel} />
        </div>
      </section>

      {error && <div className="mb-4 flex items-start gap-2 rounded-2xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300"><TriangleAlert size={16} className="mt-0.5 shrink-0" /> {error}</div>}
      {!datos && !error && (
        <div className="flex items-center gap-2 p-6 text-sm text-sub"><Loader2 size={16} className="animate-spin" />
          {act.calculando ? 'Leyendo las ventas de todos los locales con promo (la primera vez tarda alrededor de un minuto)…' : 'Calculando…'}
        </div>
      )}
      {datos && (
        <>
          {(datos.recortado || datos.fallidas.length > 0 || (comparar !== 'nada' && !cmpDatos)) && (
            <div className="mb-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
              {datos.recortado && <>Se muestran hasta 93 días: del {fechaCorta(datos.desde)} al {fechaCorta(datos.hasta)}. </>}
              {datos.fallidas.length > 0 && <>No se pudo leer: {datos.fallidas.map((f) => f.base).join(', ')}. </>}
              {comparar !== 'nada' && !cmpDatos && <>Leyendo el {nomCmp} para comparar…</>}
            </div>
          )}

          {chips.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs text-sky-100">
              Todo filtrado por
              {chips.map(([t, f]) => (
                <button key={t} type="button" onClick={f} className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 px-2 py-0.5 font-semibold">{t} <X size={12} /></button>
              ))}
              <button type="button" className="ml-auto inline-flex items-center gap-1 text-sky-300 underline" onClick={quitarTild}>Quitar {chips.length} tildado{chips.length > 1 ? 's' : ''} <X size={12} /></button>
            </div>
          )}

          {/* ---------- KPIs ---------- */}
          <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {([
              ['Venta', plata(kAct.monto), variacion(kAct.monto, kCmp?.monto), 'text-teal-400'],
              ['Unidades', num(kAct.unid), variacion(kAct.unid, kCmp?.unid), 'text-sky-400'],
              ['Promos', num(kAct.prom), variacion(kAct.prom, kCmp?.prom), 'text-violet-400'],
              ['Venta promedio por día', plata(kAct.monto / diasT), null, 'text-amber-400'],
            ] as [string, string, number | null, string][]).map(([t, v, va, c]) => (
              <div key={t} className="rounded-2xl border border-line bg-surface p-3">
                <p className="text-[11px] text-sub">{t}</p>
                <p className={`mt-1 font-display text-2xl font-bold tabular-nums ${c}`}>{v}</p>
                <p className="text-[11px] text-sub">{va != null ? <><span className={va >= 0 ? 'text-emerald-400' : 'text-rose-400'}>{pct(va)}</span> vs {nomCmp}</> : ' '}</p>
              </div>
            ))}
          </div>

          {/* ---------- evolución ---------- */}
          <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-ink"><CalendarRange size={16} className="text-teal-400" /> Evolución por {gran === 'sem' ? 'semana' : 'día'}</h2>
              <span className="text-[11px] text-sub">{nomMet.toLowerCase()} · {fechaCorta(datos.desde)} al {fechaCorta(datos.hasta)}</span>
              <div className="ml-auto flex flex-wrap gap-2">
                <Seg valor={gran} onChange={setGran} opciones={[['sem', 'Por semana'], ['dia', 'Por día']]} />
                <Seg valor={met} onChange={setMet} opciones={[['monto', '$ Venta'], ['unid', 'Unidades'], ['prom', 'Promos']]} />
              </div>
            </div>
            <div className="mt-2 h-64">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={puntos} margin={{ top: 10, right: 12, left: 4, bottom: 0 }} style={{ cursor: 'pointer' }}
                  onClick={(e) => { const i = Number((e as { activeTooltipIndex?: number | string } | null)?.activeTooltipIndex); if (Number.isInteger(i) && puntos[i]) alternar('t', puntos[i].k) }}>
                  <defs>
                    <linearGradient id="semArea" x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0" stopColor="#34d399" stopOpacity={0.45} />
                      <stop offset="1" stopColor="#34d399" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 4" stroke="rgba(148,163,184,0.15)" />
                  <XAxis dataKey="eje" tick={{ fontSize: 10, fill: 'var(--sub)' }} interval="preserveStartEnd" minTickGap={14} />
                  <YAxis tick={{ fontSize: 10, fill: 'var(--sub)' }} width={64} tickFormatter={(v: number) => (met === 'monto' ? millones(v) : num(v))} />
                  <Tooltip {...TOOLTIP}
                    labelFormatter={(_, p) => { const x = p?.[0]?.payload as (typeof puntos)[number] | undefined; return x ? `${x.tit}${x.on ? ' · tildado' : ''}` : '' }}
                    formatter={(v, n, p) => {
                      const x = p.payload as (typeof puntos)[number]
                      return [`${verMet(Number(v))}${n === nomMet && x.cmp ? `  (${pct(x.act / x.cmp - 1)})` : ''}`, n]
                    }} />
                  <Area type="monotone" dataKey="act" name={nomMet} stroke="#34d399" strokeWidth={2.5} fill="url(#semArea)"
                    dot={(p: { cx?: number; cy?: number; index?: number; payload?: { on: boolean } }) => (
                      <circle key={p.index} cx={p.cx} cy={p.cy} r={p.payload?.on ? 6 : puntos.length > 40 ? 0 : 3} fill={p.payload?.on ? '#5eead4' : '#34d399'}
                        stroke="var(--surface)" strokeWidth={1.5} opacity={tild.t.size && !p.payload?.on ? 0.4 : 1} />
                    )} activeDot={{ r: 6 }} />
                  {cmpDatos && <Line type="monotone" dataKey="cmp" name={comparar === 'anio' ? 'Año pasado' : 'Período anterior'} stroke="#fbbf24" strokeWidth={2} dot={false} />}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-1 text-[11px] text-sub">
              <span className="text-emerald-400">━</span> período{cmpDatos && <> · <span className="text-amber-400">━</span> {nomCmp}</>} ·{' '}
              {gran === 'sem' ? 'semanas de lunes a domingo (* = parcial); tocá una semana para tildarla' : 'tocá un día para tildarlo'}; tocala de nuevo para destildarla.
            </p>
          </section>

          {/* ---------- cuadros por tienda ---------- */}
          <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-ink">Por tienda</h2>
              <p className="text-[11px] text-sub">Tocá una tienda, un material o una promo (o una celda) para tildarla · <ArrowDown size={11} className="inline" /> ordena por esa columna</p>
            </div>
            <div className="mt-3 grid items-start gap-4 xl:grid-cols-[minmax(280px,330px)_1fr]">
              <Tabla1 datos={cuadros.t1} orden={orden.t1} setOrden={(o) => setOrden((p) => ({ ...p, t1: o }))} tild={tild.loc} onLoc={(l) => alternar('loc', l)} />
              <Cruzada titulo="Unidades por material" filas={cuadros.t2} cols={cuadros.mats} nom={nomMat} orden={orden.t2}
                setOrden={(o) => setOrden((p) => ({ ...p, t2: o }))} tildCol={tild.mat} tildLoc={tild.loc}
                onCol={(c) => alternar('mat', c)} onLoc={(l) => alternar('loc', l)}
                onCelda={(l, c) => setTild((p) => { const on = p.loc.has(l) && p.mat.has(c); const loc = new Set(p.loc), mat = new Set(p.mat); if (on) { loc.delete(l); mat.delete(c) } else { loc.add(l); mat.add(c) } return { ...p, loc, mat } })} />
            </div>
            <div className="mt-4">
              <Cruzada titulo="Promos por tipo" filas={cuadros.t3} cols={cuadros.pros} nom={nomPromo} orden={orden.t3}
                setOrden={(o) => setOrden((p) => ({ ...p, t3: o }))} tildCol={tild.pro} tildLoc={tild.loc}
                onCol={(c) => alternar('pro', c)} onLoc={(l) => alternar('loc', l)}
                onCelda={(l, c) => setTild((p) => { const on = p.loc.has(l) && p.pro.has(c); const loc = new Set(p.loc), pro = new Set(p.pro); if (on) { loc.delete(l); pro.delete(c) } else { loc.add(l); pro.add(c) } return { ...p, loc, pro } })} />
            </div>
          </section>
          <p className="mb-6 text-[11px] text-sub">
            Venta con IVA, devoluciones restando, sin la web (punto de venta 39) ni el punto de venta 1, como el Power BI · promos = cantidad de promos de los renglones ·
            la comparación es el mismo día de la semana ({comparar === 'anio' ? '364 días antes' : 'período del mismo largo justo antes'}) · se renueva cada 10 minutos.
          </p>
        </>
      )}
    </div>
  )
}

/* ---------------- cuadros ---------------- */

const th = 'border-b-2 border-red-700/70 px-2 py-1.5 font-semibold'
function Flecha({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button type="button" title="Ordenar por esta columna" onClick={(e) => { e.stopPropagation(); onClick() }}
      className={`ml-0.5 inline-flex rounded px-0.5 align-middle ${on ? 'text-teal-400' : 'text-sub/60 hover:text-ink'}`}><ArrowDown size={11} /></button>
  )
}
const estilo = (on: boolean, hay: boolean) => ({ opacity: hay && !on ? 0.35 : 1, background: on ? 'rgba(45,212,191,0.16)' : undefined })

function Tabla1({ datos, orden, setOrden, tild, onLoc }: {
  datos: Map<string, { monto: number; prom: number }>
  orden: string
  setOrden: (o: string) => void
  tild: Set<string>
  onLoc: (l: string) => void
}) {
  const filas = [...datos].sort((a, b) => (orden === 'prom' ? b[1].prom - a[1].prom : b[1].monto - a[1].monto))
  const mx = Math.max(1, ...filas.map(([, v]) => v.monto))
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-surface2/40">
      <p className="px-2 pt-2 text-[11px] font-semibold uppercase tracking-wider text-sub">Promos y venta</p>
      <table className="w-full text-xs tabular-nums">
        <thead className="text-ink"><tr>
          <th className={`${th} text-left`}>TIENDA</th>
          <th className={`${th} text-right`}>PROMOS<Flecha on={orden === 'prom'} onClick={() => setOrden('prom')} /></th>
          <th className={`${th} text-right`}>VENTA<Flecha on={orden === 'monto'} onClick={() => setOrden('monto')} /></th>
        </tr></thead>
        <tbody>
          {filas.map(([l, v], i) => (
            <tr key={l} onClick={() => onLoc(l)} className={`cursor-pointer hover:bg-line/40 ${i % 2 ? 'bg-surface2/50' : ''}`} style={estilo(tild.has(l), tild.size > 0)}>
              <td className="px-2 py-1 font-semibold text-ink">{tild.has(l) ? '✓ ' : ''}{l}</td>
              <td className="px-2 py-1 text-right text-ink">{num(v.prom)}</td>
              <td className="px-2 py-1 text-right" style={{ color: semaforo(v.monto / mx) }}>{plata(v.monto)}</td>
            </tr>
          ))}
          {!filas.length && <tr><td colSpan={3} className="px-2 py-4 text-center text-sub">Sin ventas con estos filtros.</td></tr>}
        </tbody>
        <tfoot className="font-bold text-ink"><tr className="border-t border-line">
          <td className="px-2 py-1">Total</td>
          <td className="px-2 py-1 text-right">{num(filas.reduce((a, [, v]) => a + v.prom, 0))}</td>
          <td className="px-2 py-1 text-right">{plata(filas.reduce((a, [, v]) => a + v.monto, 0))}</td>
        </tr></tfoot>
      </table>
    </div>
  )
}

function Cruzada({ titulo, filas: datos, cols, nom, orden, setOrden, tildCol, tildLoc, onCol, onLoc, onCelda }: {
  titulo: string
  filas: Map<string, Map<string, number>>
  cols: string[]
  nom: (c: string) => string
  orden: string
  setOrden: (o: string) => void
  tildCol: Set<string>
  tildLoc: Set<string>
  onCol: (c: string) => void
  onLoc: (l: string) => void
  onCelda: (l: string, c: string) => void
}) {
  const total = (x: Map<string, number>) => [...x.values()].reduce((a, b) => a + b, 0)
  const filas = [...datos].sort((a, b) => (orden === 'total' ? total(b[1]) - total(a[1]) : (b[1].get(orden) ?? 0) - (a[1].get(orden) ?? 0)))
  const mxCol = new Map(cols.map((c) => [c, Math.max(1, ...filas.map(([, x]) => x.get(c) ?? 0))]))
  const mxT = Math.max(1, ...filas.map(([, x]) => total(x)))
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-surface2/40">
      <p className="px-2 pt-2 text-[11px] font-semibold uppercase tracking-wider text-sub">{titulo}</p>
      <table className="w-full text-xs tabular-nums">
        <thead className="text-ink"><tr>
          <th className={`${th} text-left`}>TIENDA</th>
          {cols.map((c) => (
            <th key={c} title={nom(c)} onClick={() => onCol(c)} className={`${th} min-w-[64px] max-w-[120px] cursor-pointer whitespace-normal text-center align-bottom leading-tight hover:bg-line/40`} style={estilo(tildCol.has(c), tildCol.size > 0)}>
              <span className="line-clamp-3">{tildCol.has(c) ? '✓ ' : ''}{nom(c)}</span><Flecha on={orden === c} onClick={() => setOrden(c)} />
            </th>
          ))}
          <th className={`${th} text-center align-bottom`}>Total<Flecha on={orden === 'total'} onClick={() => setOrden('total')} /></th>
        </tr></thead>
        <tbody>
          {filas.map(([l, x], i) => (
            <tr key={l} className={i % 2 ? 'bg-surface2/50' : ''}>
              <td onClick={() => onLoc(l)} className="cursor-pointer whitespace-nowrap px-2 py-1 font-semibold text-ink hover:bg-line/40">{tildLoc.has(l) ? '✓ ' : ''}{l}</td>
              {cols.map((c) => {
                const v = Math.round(x.get(c) ?? 0)
                return (
                  <td key={c} onClick={() => onCelda(l, c)} className="cursor-pointer border-l border-red-900/30 px-2 py-1 text-center hover:bg-line/40"
                    style={{ ...estilo(tildCol.has(c) && tildLoc.has(l), tildCol.size > 0 && !tildCol.has(c)), color: v ? semaforo(v / mxCol.get(c)!) : undefined }}>
                    {v ? num(v) : ''}
                  </td>
                )
              })}
              <td className="border-l border-red-900/30 px-2 py-1 text-center font-bold" style={{ color: semaforo(total(x) / mxT) }}>{num(total(x))}</td>
            </tr>
          ))}
          {!filas.length && <tr><td colSpan={cols.length + 2} className="px-2 py-4 text-center text-sub">Sin datos con estos filtros.</td></tr>}
        </tbody>
        <tfoot className="font-bold text-ink"><tr className="border-t border-line">
          <td className="px-2 py-1">Total</td>
          {cols.map((c) => <td key={c} className="px-2 py-1 text-center" style={{ opacity: tildCol.size && !tildCol.has(c) ? 0.35 : 1 }}>{num(filas.reduce((a, [, x]) => a + (x.get(c) ?? 0), 0))}</td>)}
          <td className="px-2 py-1 text-center">{num(filas.reduce((a, [, x]) => a + total(x), 0))}</td>
        </tr></tfoot>
      </table>
    </div>
  )
}

