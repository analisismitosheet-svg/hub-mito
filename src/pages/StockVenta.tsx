import { useEffect, useMemo, useRef, useState } from 'react'
import { Boxes, Download, Loader2, PackageSearch, RefreshCw, TriangleAlert } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import FiltroDesplegable from '@/components/reparto/FiltroDesplegable'
import { coloresUnicos } from '@/lib/coloresUnicos'
import { FILTROS } from '@/lib/reparto'
import { Seg, millones, num, pct1, fechaCorta } from '@/components/analisisVentas/comun'
import {
  NO_MINORISTAS, ayerISO, ordenTalle, pedirStockVenta, sumarDias,
  type ArtSV, type DimFiltro, type DimSV, type FilaSV, type PedidoAnalisis, type StockVenta as Datos,
} from '@/lib/analisisVentas'

/**
 * Compras > Stock y venta (/compras/stock-venta, permiso analisis_ventas.view).
 * Replica las páginas VENTAS/STOCK, STOCK y VENTA DETALLADO del Power BI INDONESIA:
 * stock de hoy + mercadería en tránsito contra la venta en unidades del período, por local, proveedor, material,
 * color, grupo, talle, género, familia, línea y temporada, y la tabla artículo › color › talle con el % vendido.
 * Todo lo arma el Puente SQL (accion 'stock_venta' en puente-sql/analisis-ventas.js): la venta sale de la que
 * ya guarda por día para Análisis ventas y el stock de la foto de stock de hoy de todas las bases.
 */

type Rapido = '30' | 'mes' | 'mes_pasado' | 'anio' | ''
const rango = (r: Rapido): [string, string] => {
  const a = ayerISO()
  if (r === 'mes') return [`${a.slice(0, 8)}01`, a]
  if (r === 'mes_pasado') {
    const fin = sumarDias(`${a.slice(0, 8)}01`, -1)
    return [`${fin.slice(0, 8)}01`, fin]
  }
  if (r === 'anio') return [`${a.slice(0, 4)}-01-01`, a]
  return [sumarDias(a, -29), a]
}
type Bases = 'sin_nomed' | 'locales' | 'todo'
const DIMS: [DimSV, string, DimFiltro | 'local' | null][] = [
  ['local', 'Locales', 'local'], ['prov', 'Proveedor', 'prov'], ['mat', 'Material', 'mat'], ['col', 'Color', null], ['grupo', 'Grupo', 'grupo'],
  ['tal', 'Talle', null], ['gen', 'Género', 'gen'], ['flia', 'Familia', 'flia'], ['linea', 'Línea', 'linea'], ['temp', 'Temporada', 'temp'],
]
const vendido = (unid: number, stock: number) => (unid > 0 ? (unid / (unid + Math.max(0, stock))) * 100 : null)

const [cStock, cTra, cVenta, cMonto, cPct, cTabla, cPor] = coloresUnicos(['#0ea5e9', '#f59e0b', '#84cc16', '#a855f7', '#ec4899', '#14b8a6', '#6366f1'])

function Barras({ titulo, filas, etiqueta, onElegir, elegible }: {
  titulo: string
  filas: FilaSV[]
  etiqueta: (f: FilaSV) => string
  onElegir: (f: FilaSV) => void
  elegible: boolean
}) {
  const [todas, setTodas] = useState(false)
  const max = Math.max(1, ...filas.map((f) => Math.max(f.stock + f.tra, f.unid)))
  const vis = todas ? filas : filas.slice(0, 12)
  return (
    <div className="rounded-xl border border-line bg-surface2/40 p-2.5">
      <div className="mb-1.5 flex items-center text-[11px] font-bold uppercase tracking-wider text-sub">
        {titulo}
        {filas.length > 12 && (
          <button type="button" className="ml-auto text-[11px] font-normal normal-case text-sky-400" onClick={() => setTodas(!todas)}>
            {todas ? 'Ver menos' : `Ver ${filas.length}`}
          </button>
        )}
      </div>
      {!filas.length && <div className="py-4 text-center text-xs text-sub">Sin datos</div>}
      {vis.map((f) => {
        const p = vendido(f.unid, f.stock + f.tra)
        return (
          <button key={f.cod || '(vacío)'} type="button" disabled={!elegible} onClick={() => onElegir(f)}
            className={`grid w-full grid-cols-[minmax(0,1fr)_92px_46px] items-center gap-2 rounded px-1 py-[3px] text-left text-[11.5px] ${elegible ? 'hover:bg-white/[.05]' : 'cursor-default'}`}
            title={`${etiqueta(f)} · stock ${num(f.stock)} + tránsito ${num(f.tra)} · venta ${num(f.unid)} u. (${millones(f.monto)})`}>
            <span className="min-w-0">
              <span className="block truncate text-ink">{etiqueta(f)}</span>
              <span className="mt-0.5 block h-1 rounded bg-line"><i className="block h-1 rounded" style={{ width: `${((f.stock + f.tra) / max) * 100}%`, background: cStock }} /></span>
              <span className="mt-0.5 block h-1 rounded bg-line"><i className="block h-1 rounded" style={{ width: `${(f.unid / max) * 100}%`, background: cVenta }} /></span>
            </span>
            <span className="text-right tabular-nums leading-tight"><b className="text-ink">{num(f.stock + f.tra)}</b><br /><span className="text-sub">{num(f.unid)} vend.</span></span>
            <span className="text-right tabular-nums text-sub">{p == null ? '—' : `${p.toFixed(0)}%`}</span>
          </button>
        )
      })}
    </div>
  )
}

export default function StockVenta() {
  const [rapido, setRapido] = useState<Rapido>('30')
  const [desde, setDesde] = useState(() => rango('30')[0])
  const [hasta, setHasta] = useState(() => rango('30')[1])
  const [bases, setBases] = useState<Bases>('sin_nomed')
  const [locSel, setLocSel] = useState<Set<string>>(new Set())
  const [sel, setSel] = useState<Record<DimFiltro, Set<string>>>(
    () => Object.fromEntries(FILTROS.map((f) => [f.k, new Set<string>()])) as Record<DimFiltro, Set<string>>,
  )
  const [art, setArt] = useState('')
  const [artD, setArtD] = useState('')
  const [buscar, setBuscar] = useState('')
  const [buscarD, setBuscarD] = useState('')
  const [top, setTop] = useState(100)
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set())
  const [datos, setDatos] = useState<Datos | null>(null)
  const [opciones, setOpciones] = useState<NonNullable<Extract<Datos, { estado: 'listo' }>['opciones']> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const [vuelta, setVuelta] = useState(0)
  const id = useRef(0)

  useEffect(() => { const t = setTimeout(() => setArtD(art.trim().toUpperCase()), 600); return () => clearTimeout(t) }, [art])
  useEffect(() => { const t = setTimeout(() => setBuscarD(buscar.trim().toUpperCase()), 500); return () => clearTimeout(t) }, [buscar])

  const filtros = useMemo<PedidoAnalisis['filtros']>(() => {
    const f: PedidoAnalisis['filtros'] = {}
    for (const x of FILTROS) if (sel[x.k].size) f[x.k] = [...sel[x.k]]
    if (locSel.size) f.locales = [...locSel]
    if (bases === 'locales') f.excluir = NO_MINORISTAS
    else if (bases === 'sin_nomed') f.excluir = ['NOMED']
    if (artD) f.art = artD
    return f
  }, [sel, locSel, bases, artD])

  const clave = JSON.stringify({ desde, hasta, filtros, buscarD, top })
  useEffect(() => {
    const yo = ++id.current
    const ctrl = new AbortController()
    setCargando(true)
    const t = setTimeout(() => {
      pedirStockVenta({ desde, hasta, filtros, camino: [], buscar: buscarD, top, opciones: !opciones }, ctrl.signal)
        .then((d) => {
          if (yo !== id.current) return
          if (d.estado !== 'listo' && d.estado !== 'calculando') throw new Error('El Puente SQL no tiene Stock y venta todavía: hay que reiniciarlo.')
          setError(null)
          if (d.estado === 'listo') {
            setDatos(d)
            if (d.opciones) setOpciones(d.opciones)
            if (d.faltan > 0) setTimeout(() => { if (yo === id.current) setVuelta((v) => v + 1) }, 5000)
          } else {
            setDatos((p) => p ?? d)
            setTimeout(() => { if (yo === id.current) setVuelta((v) => v + 1) }, 4000)
          }
        })
        .catch((e: Error) => { if (yo === id.current && e.name !== 'AbortError') setError(e.message) })
        .finally(() => { if (yo === id.current) setCargando(false) })
    }, 300)
    return () => { clearTimeout(t); ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, vuelta])

  const listo = datos?.estado === 'listo' ? datos : null
  const nombres = useMemo(() => {
    const m = new Map<string, string>()
    if (opciones) for (const k of Object.keys(opciones) as DimFiltro[]) for (const o of opciones[k] ?? []) m.set(`${k}|${o.cod}`, o.nom)
    return m
  }, [opciones])
  const etiqueta = (d: DimSV, f: { cod: string; nom: string }) => {
    if (!f.cod) return '(sin dato)'
    const n = f.nom || nombres.get(`${d}|${f.cod}`) || ''
    return n ? `${f.cod} · ${n}` : f.cod
  }
  const opcionesDe = (k: DimFiltro) => (opciones?.[k] ?? []).map((o) => ({ id: o.cod, label: o.nom ? `${o.cod} ${o.nom}` : o.cod }))
  const opcionesLocales = (listo?.locales ?? [])
    .filter((l) => bases === 'todo' || (bases === 'sin_nomed' ? l.cod !== 'NOMED' : !NO_MINORISTAS.includes(l.cod)))
    .map((l) => ({ id: l.cod, label: l.nom ? `${l.cod} · ${l.nom}` : l.cod }))
  const hayFiltros = FILTROS.some((f) => sel[f.k].size) || locSel.size > 0 || !!art || bases !== 'sin_nomed'
  const limpiar = () => {
    setSel(Object.fromEntries(FILTROS.map((f) => [f.k, new Set<string>()])) as Record<DimFiltro, Set<string>>)
    setLocSel(new Set()); setArt(''); setBases('sin_nomed')
  }
  const elegir = (d: DimFiltro | 'local', cod: string) => {
    if (d === 'local') setLocSel(new Set([cod]))
    else setSel((p) => ({ ...p, [d]: new Set([cod]) }))
  }

  async function excel() {
    if (!listo) return
    const XLSX = await import('xlsx')
    const wb = XLSX.utils.book_new()
    const filas = listo.arts.flatMap((a) => a.skus.map((s) => ({
      Artículo: a.cod, Descripción: a.nom, Proveedor: a.prov, Color: s.col, 'Nombre color': s.coln, Talle: s.tal,
      Stock: s.stock, Tránsito: s.tra, 'Stock + tránsito': s.stock + s.tra, Vendido: s.unid,
      '% vendido': s.unid > 0 ? s.unid / (s.unid + Math.max(0, s.stock + s.tra)) : '',
    })))
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas), 'Artículo color talle')
    for (const [d, t] of DIMS) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(listo.por[d].map((f) => ({
        [t]: etiqueta(d, f), Stock: f.stock, Tránsito: f.tra, 'Stock + tránsito': f.stock + f.tra, Vendido: f.unid, 'Venta $': f.monto,
      }))), t.slice(0, 31))
    }
    XLSX.writeFile(wb, `stock-y-venta-${listo.desde}-al-${listo.hasta}.xlsx`)
  }

  const k = listo?.kpis
  const pctTot = k ? vendido(k.unid, k.stock + k.tra) : null
  const alternar = (cod: string) => setAbiertos((p) => { const s = new Set(p); if (s.has(cod)) s.delete(cod); else s.add(cod); return s })

  return (
    <Layout>
      <BackButton />
      <header className="mb-4 mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
          <Boxes size={22} style={{ color: cStock }} aria-hidden /> Stock y venta
        </h1>
        <span className="text-xs text-sub/80">Stock de hoy + tránsito contra la venta en unidades del período · Dragon, todas las bases</span>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={() => setVuelta((v) => v + 1)} className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line">
            {cargando ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Actualizar
          </button>
          <button type="button" disabled={!listo} onClick={excel} className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line disabled:opacity-40">
            <Download size={14} /> Excel
          </button>
        </div>
      </header>

      <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-sub">Venta</span>
          <Seg valor={rapido} onChange={(r) => { if (!r) return; const [a, b] = rango(r); setRapido(r); setDesde(a); setHasta(b) }}
            opciones={[['30', 'Últimos 30 días'], ['mes', 'Este mes'], ['mes_pasado', 'Mes pasado'], ['anio', 'Este año']]} />
          <input type="date" value={desde} max={hasta} onChange={(e) => { setRapido(''); setDesde(e.target.value) }} className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
          <span className="text-xs text-sub">a</span>
          <input type="date" value={hasta} max={ayerISO()} onChange={(e) => { setRapido(''); setHasta(e.target.value) }} className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <Seg valor={bases} onChange={(v) => { setBases(v); setLocSel(new Set()) }}
            opciones={[['sin_nomed', 'Todas menos NOMED'], ['locales', 'Solo locales'], ['todo', 'Todas las bases']]} />
          <label className="flex flex-col text-[11px] text-sub">
            Artículo
            <input value={art} onChange={(e) => setArt(e.target.value)} placeholder="Código o comienzo (A|B)" className="mt-1 h-9 w-48 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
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

      {error && <div className="mb-4 flex items-start gap-2 rounded-2xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300"><TriangleAlert size={16} className="mt-0.5 shrink-0" /> {error}</div>}
      {!listo && !error && (
        <div className="flex items-center gap-2 p-6 text-sm text-sub"><Loader2 size={16} className="animate-spin" /> {datos?.estado === 'calculando' ? 'Leyendo el stock de hoy de todas las bases (tarda unos segundos)…' : 'Calculando…'}</div>
      )}
      {listo && listo.faltan > 0 && (
        <div className="mb-4 flex items-center gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
          <Loader2 size={16} className="animate-spin" /> Bajando del SQL la venta de {listo.faltan} días que faltan. Los números se completan solos.
        </div>
      )}
      {listo && listo.fallidas.length > 0 && (
        <div className="mb-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
          No se pudo leer el stock de: {listo.fallidas.map((f) => f.base).join(', ')}.
        </div>
      )}

      {listo && k && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {[
              { l: 'Stock hoy', c: cStock, v: num(k.stock) },
              { l: 'En tránsito', c: cTra, v: num(k.tra), s: listo.con_transito ? '' : 'el puente todavía no lo manda' },
              { l: 'Stock + tránsito', c: cStock, v: num(k.stock + k.tra) },
              { l: 'Vendido (u.)', c: cVenta, v: num(k.unid), s: `${fechaCorta(listo.desde)} al ${fechaCorta(listo.hasta)}` },
              { l: 'Venta $', c: cMonto, v: millones(k.monto) },
              { l: '% vendido', c: cPct, v: pctTot == null ? '—' : pct1(pctTot), s: 'vendido / (vendido + stock + tránsito)' },
            ].map((x) => (
              <div key={x.l} className="rounded-2xl border border-line bg-surface p-3">
                <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: x.c }}>{x.l}</div>
                <div className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight text-ink">{x.v}</div>
                {x.s && <div className="text-[11px] text-sub">{x.s}</div>}
              </div>
            ))}
          </div>

          <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
            <div className="mb-2 flex flex-wrap items-center gap-3">
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sub">
                <Boxes size={15} style={{ color: cPor }} aria-hidden /> Stock y venta por…
              </h2>
              <span className="text-[11px] text-sub"><i className="mr-1 inline-block h-1 w-3 rounded align-middle" style={{ background: cStock }} />Stock + tránsito</span>
              <span className="text-[11px] text-sub"><i className="mr-1 inline-block h-1 w-3 rounded align-middle" style={{ background: cVenta }} />Vendido</span>
              <span className="ml-auto text-[11px] text-sub">Tocá una fila para filtrar toda la pantalla por ese valor. La última columna es el % vendido.</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {DIMS.map(([d, t, f]) => (
                <Barras key={d} titulo={t} filas={d === 'tal' ? [...listo.por[d]].sort((a, b) => ordenTalle(a.cod, b.cod)) : listo.por[d]}
                  etiqueta={(x) => etiqueta(d, x)} elegible={!!f && d !== 'tal'} onElegir={(x) => f && x.cod && elegir(f, x.cod)} />
              ))}
            </div>
          </section>

          <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sub">
                <PackageSearch size={15} style={{ color: cTabla }} aria-hidden /> Artículo › color › talle
              </h2>
              <div className="ml-auto flex flex-wrap items-center gap-2 text-xs text-sub">
                <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar artículo o descripción"
                  className="h-8 w-56 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
                Mostrar
                <select value={top} onChange={(e) => setTop(Number(e.target.value))} className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink">
                  <option value={50}>50</option><option value={100}>100</option><option value={300}>300</option><option value={1000}>1000</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-[12.5px] tabular-nums [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                <thead className="text-[10px] uppercase tracking-wider text-sub">
                  <tr className="border-b border-line">
                    <th className="px-2 py-1.5 text-left">Artículo</th>
                    <th className="px-2 py-1.5 text-right">Stock</th>
                    <th className="px-2 py-1.5 text-right">Tránsito</th>
                    <th className="px-2 py-1.5 text-right">Stock + tráns.</th>
                    <th className="px-2 py-1.5 text-right">Vendido</th>
                    <th className="px-2 py-1.5 text-right">Venta $</th>
                    <th className="px-2 py-1.5 text-right">% vendido</th>
                  </tr>
                </thead>
                <tbody>
                  {listo.arts.map((a: ArtSV) => {
                    const p = vendido(a.unid, a.stock + a.tra)
                    const ab = abiertos.has(a.cod)
                    return [
                      <tr key={a.cod} className="cursor-pointer border-b border-line hover:bg-white/[.04]" onClick={() => alternar(a.cod)}>
                        <td className="max-w-[420px] truncate px-2 py-1.5 text-ink" title={`${a.cod} · ${a.nom}`}>
                          <span className="text-sub">{ab ? '▾' : '▸'}</span> <b>{a.cod}</b> <span className="text-sub">{a.nom}</span>
                        </td>
                        <td className="px-2 py-1.5 text-right text-ink">{num(a.stock)}</td>
                        <td className="px-2 py-1.5 text-right text-amber-300">{a.tra ? num(a.tra) : ''}</td>
                        <td className="px-2 py-1.5 text-right font-semibold text-ink">{num(a.stock + a.tra)}</td>
                        <td className="px-2 py-1.5 text-right text-lime-300">{num(a.unid)}</td>
                        <td className="px-2 py-1.5 text-right text-ink">{millones(a.monto)}</td>
                        <td className="px-2 py-1.5 text-right text-ink">{p == null ? '—' : pct1(p)}</td>
                      </tr>,
                      ...(ab ? a.skus.map((s) => {
                        const ps = vendido(s.unid, s.stock + s.tra)
                        return (
                          <tr key={`${a.cod}|${s.col}|${s.tal}`} className="border-b border-line bg-white/[.02] text-[12px]">
                            <td className="py-1 pl-8 pr-2 text-sub">{s.col || '—'}{s.coln ? ` ${s.coln}` : ''} · talle <b className="text-ink">{s.tal || '—'}</b></td>
                            <td className="px-2 py-1 text-right text-ink">{num(s.stock)}</td>
                            <td className="px-2 py-1 text-right text-amber-300">{s.tra ? num(s.tra) : ''}</td>
                            <td className="px-2 py-1 text-right text-ink">{num(s.stock + s.tra)}</td>
                            <td className="px-2 py-1 text-right text-lime-300">{num(s.unid)}</td>
                            <td />
                            <td className="px-2 py-1 text-right text-sub">{ps == null ? '—' : pct1(ps)}</td>
                          </tr>
                        )
                      }) : []),
                    ]
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[11px] text-sub">
              {num(listo.arts.length)} de {num(listo.encontrados)} artículos, de los que más se vendieron. Tocá un artículo para abrirlo por color y talle.
              Stock = stock de hoy de cada base (COMB); tránsito = lo que viaja hacia esa base; vendido = unidades vendidas menos devueltas en el período.
              Stock de las {new Date(listo.stock_al).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} (se renueva cada media hora).
            </p>
          </section>
        </>
      )}
    </Layout>
  )
}
