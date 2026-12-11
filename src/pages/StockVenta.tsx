import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Boxes, Download, Loader2, PackageSearch, RefreshCw, TriangleAlert, Truck } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import FiltroDesplegable from '@/components/reparto/FiltroDesplegable'
import { coloresUnicos } from '@/lib/coloresUnicos'
import { descripcionesMaestro } from '@/lib/descripcionArticulos'
import { FILTROS } from '@/lib/reparto'
import { Seg, millones, num, pct1, fechaCorta } from '@/components/analisisVentas/comun'
import {
  NO_MINORISTAS, ayerISO, ordenTalle, pedirStockVenta, sumarDias,
  type ArtMovSV, type ArtSV, type ComprasSV, type OrdenSV, type MovCompraSV, type DimFiltro, type DimSelSV, type DimSV, type FilaSV, type PedidoAnalisis, type StockVenta as Datos,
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

// como el Power BI: amarillo = stock + tránsito, verde = venta
const [cStock, cTra, cVenta, cMonto, cPct, cTabla, cPor, cCompras, cPed, cRem, cCan, cFal] = coloresUnicos(
  ['#facc15', '#f59e0b', '#22c55e', '#a855f7', '#ec4899', '#14b8a6', '#6366f1', '#fb923c', '#38bdf8', '#a3e635', '#ef4444', '#c084fc'],
)

/** fila tildada: resaltada; las demás de una tarjeta con algo tildado, apagadas */
const tono = (si: boolean, hay: boolean) => (si ? 'bg-sky-500/15 ring-1 ring-sky-500/50' : hay ? 'opacity-45 hover:opacity-80' : '')
function Destildar({ n, onClick }: { n: number; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title="Destildar todo en esta tarjeta"
      className="rounded bg-sky-500/15 px-1.5 text-[10.5px] font-semibold normal-case text-sky-300 hover:bg-sky-500/25">
      {n} tildado{n > 1 ? 's' : ''} ✕
    </button>
  )
}
const VACIO = new Set<string>()

/* ---------- orden y Excel de cada visual (11/12/2026) ---------- */
/** '' = orden de siempre (tarjetas: stock + venta; talles: por talle; tabla: más vendidos) */
type OrdenSel = '' | 'venta_desc' | 'venta_asc' | 'stock_desc' | 'stock_asc'
const aOrden = (o: OrdenSel): OrdenSV | undefined =>
  o ? { campo: o.startsWith('venta') ? 'venta' : 'stock', asc: o.endsWith('asc') } : undefined
function ordenar<T extends { stock: number; tra: number; unid: number }>(filas: T[], o: OrdenSel): T[] {
  const x = aOrden(o)
  if (!x) return filas
  const v = (f: T) => (x.campo === 'venta' ? f.unid : f.stock + f.tra)
  const w = (f: T) => (x.campo === 'venta' ? f.stock + f.tra : f.unid)
  return [...filas].sort((a, b) => (x.asc ? v(a) - v(b) || w(a) - w(b) : v(b) - v(a) || w(b) - w(a)))
}
/** Desplegable chico «Ordenar»: venta o stock, de mayor a menor o al revés. */
function ControlOrden({ valor, onCambio, base = 'Stock + venta' }: { valor: OrdenSel; onCambio: (o: OrdenSel) => void; base?: string }) {
  return (
    <select value={valor} onChange={(e) => onCambio(e.target.value as OrdenSel)} onClick={(e) => e.stopPropagation()}
      title="Ordenar por venta o por stock" aria-label="Ordenar"
      className="h-6 rounded border border-line bg-surface2 px-1 text-[10.5px] font-normal normal-case tracking-normal text-ink">
      <option value="">Orden: {base}</option>
      <option value="venta_desc">Venta ↓ (mayor a menor)</option>
      <option value="venta_asc">Venta ↑ (menor a mayor)</option>
      <option value="stock_desc">Stock ↓ (mayor a menor)</option>
      <option value="stock_asc">Stock ↑ (menor a mayor)</option>
    </select>
  )
}
/** Baja una hoja de Excel con las filas de una visual. */
async function excelVisual(nombre: string, filas: Record<string, unknown>[]) {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas), nombre.slice(0, 31))
  XLSX.writeFile(wb, `stock-y-venta-${nombre.toLowerCase().replace(/[^a-z0-9áéíóúñ]+/gi, '-')}.xlsx`)
}
const filasExcel = (titulo: string, filas: FilaSV[], etiqueta: (f: FilaSV) => string) => filas.map((f) => ({
  [titulo]: etiqueta(f), Stock: f.stock, Tránsito: f.tra, 'Stock + tránsito': f.stock + f.tra, Vendido: f.unid, 'Venta $': f.monto,
  '% vendido': f.unid > 0 ? f.unid / (f.unid + Math.max(0, f.stock + f.tra)) : '',
}))
function BotonExcel({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); onClick() }} title="Bajar esta visual a Excel" aria-label="Bajar a Excel"
      className="inline-flex h-6 shrink-0 items-center gap-1 rounded border border-line bg-surface2 px-1.5 text-[10.5px] font-normal normal-case tracking-normal text-ink hover:bg-line">
      <Download size={11} /> Excel
    </button>
  )
}

/**
 * Tarjeta «Stock y venta x …»: por fila, barra amarilla (stock + tránsito) y verde (vendido) con su número al final.
 * Tocar una fila la tilda (filtra el resto de la pantalla, como el PBI); tocarla de nuevo la destilda.
 */
function Barras({ titulo, filas, etiqueta, elegidos, onTildar, onLimpiar, limite = 12 }: {
  titulo: string
  filas: FilaSV[]
  etiqueta: (f: FilaSV) => string
  elegidos: Set<string>
  onTildar: (cod: string) => void
  onLimpiar: () => void
  limite?: number
}) {
  const [todas, setTodas] = useState(false)
  const [orden, setOrden] = useState<OrdenSel>('')
  const ord = useMemo(() => ordenar(filas, orden), [filas, orden])
  const max = Math.max(1, ...filas.map((f) => Math.max(f.stock + f.tra, f.unid)))
  // lo tildado siempre se ve, aunque quede fuera de las primeras
  const vis = todas ? ord : [...ord.slice(0, limite), ...ord.slice(limite).filter((f) => elegidos.has(f.cod))]
  const hay = elegidos.size > 0
  return (
    <div className={`rounded-xl border bg-surface2/40 p-2.5 ${hay ? 'border-sky-500/60' : 'border-line'}`}>
      <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-bold uppercase tracking-wider text-sub">
        Stock y venta x {titulo}
        {hay && <Destildar n={elegidos.size} onClick={onLimpiar} />}
        <span className="ml-auto flex items-center gap-1.5">
          {filas.length > limite && (
            <button type="button" className="shrink-0 text-[11px] font-normal normal-case text-sky-400" onClick={() => setTodas(!todas)}>
              {todas ? 'Ver menos' : `Ver ${filas.length}`}
            </button>
          )}
          <ControlOrden valor={orden} onCambio={setOrden} />
          <BotonExcel onClick={() => excelVisual(titulo, filasExcel(titulo, ord, etiqueta))} />
        </span>
      </div>
      {!filas.length && <div className="py-4 text-center text-xs text-sub">Sin datos</div>}
      {vis.map((f) => {
        const st = f.stock + f.tra
        const p = vendido(f.unid, st)
        const si = elegidos.has(f.cod)
        return (
          <button key={f.cod || '(vacío)'} type="button" onClick={() => onTildar(f.cod)} aria-pressed={si}
            className={`grid w-full grid-cols-[minmax(0,38%)_minmax(0,1fr)] items-center gap-2 rounded px-1 py-[3px] text-left text-[11px] transition-opacity hover:bg-white/[.05] ${tono(si, hay)}`}
            title={`${si ? 'Tocá para destildar · ' : 'Tocá para filtrar la pantalla · '}${etiqueta(f)} · stock ${num(f.stock)} + tránsito ${num(f.tra)} = ${num(st)} · vendido ${num(f.unid)} u. (${millones(f.monto)})${p == null ? '' : ` · ${p.toFixed(0)} % vendido`}`}>
            <span className={`truncate text-right ${si ? 'font-semibold text-sky-200' : 'text-ink'}`}>{si && '✓ '}{etiqueta(f)}</span>
            <span className="min-w-0 space-y-[2px] tabular-nums">
              <span className="flex items-center gap-1">
                <i className="block h-[7px] shrink-0 rounded-r" style={{ width: `${(Math.max(0, st) / max) * 82}%`, background: cStock }} />
                <span className="text-[10px] text-ink">{num(st)}</span>
              </span>
              <span className="flex items-center gap-1">
                <i className="block h-[7px] shrink-0 rounded-r" style={{ width: `${(Math.max(0, f.unid) / max) * 82}%`, background: cVenta }} />
                <span className="text-[10px] text-ink">{num(f.unid)}</span>
              </span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** «Stock y venta x talle»: columnas verticales de a pares, en el orden de los talles. */
function Talles({ filas, elegidos, onTildar, onLimpiar }: {
  filas: FilaSV[]
  elegidos: Set<string>
  onTildar: (cod: string) => void
  onLimpiar: () => void
}) {
  const [orden, setOrden] = useState<OrdenSel>('')
  const ord = useMemo(() => ordenar(filas, orden), [filas, orden])
  const max = Math.max(1, ...filas.map((f) => Math.max(f.stock + f.tra, f.unid)))
  const hay = elegidos.size > 0
  return (
    <div className={`rounded-xl border bg-surface2/40 p-2.5 ${hay ? 'border-sky-500/60' : 'border-line'}`}>
      <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-bold uppercase tracking-wider text-sub">
        Stock y venta x talle
        {hay && <Destildar n={elegidos.size} onClick={onLimpiar} />}
        <span className="ml-auto flex items-center gap-1.5">
          <ControlOrden valor={orden} onCambio={setOrden} base="Talle" />
          <BotonExcel onClick={() => excelVisual('Talle', filasExcel('Talle', ord, (f) => f.cod || '(sin dato)'))} />
        </span>
      </div>
      {!filas.length && <div className="py-4 text-center text-xs text-sub">Sin datos</div>}
      <div className="flex items-end gap-2 overflow-x-auto pb-1">
        {ord.map((f) => {
          const st = Math.max(0, f.stock + f.tra)
          return (
            <button type="button" key={f.cod || '(vacío)'} onClick={() => onTildar(f.cod)} aria-pressed={elegidos.has(f.cod)}
              className={`flex min-w-[44px] flex-1 flex-col items-center rounded transition-opacity hover:bg-white/[.05] ${tono(elegidos.has(f.cod), hay)}`}
              title={`${elegidos.has(f.cod) ? 'Tocá para destildar · ' : 'Tocá para filtrar la pantalla · '}Talle ${f.cod || '—'} · stock + tránsito ${num(f.stock + f.tra)} · vendido ${num(f.unid)} u.`}>
              <div className="flex h-40 flex-col items-center justify-end">
                <span className="text-[9px] leading-tight tabular-nums" style={{ color: cStock }}>{num(st)}</span>
                <span className="mb-0.5 text-[9px] leading-tight tabular-nums" style={{ color: cVenta }}>{num(Math.max(0, f.unid))}</span>
                <div className="flex h-28 items-end gap-[2px]">
                  {[[st, cStock], [Math.max(0, f.unid), cVenta]].map(([v, c], i) => (
                    <i key={i} className="block w-3.5 rounded-t" style={{ height: `${((v as number) / max) * 100}%`, background: c as string }} />
                  ))}
                </div>
              </div>
              <span className="mt-1 max-w-[48px] truncate text-[10px] text-sub">{f.cod || '—'}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

const fechaLarga = (iso: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '(sin fecha)')

/** Tarjeta de una de las 4 tablas de compras */
function TablaCompra({ titulo, color, total, children }: { titulo: string; color: string; total: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-white/[.02] p-2.5">
      <h3 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sub">
        <i className="inline-block h-2 w-2 rounded-full" style={{ background: color }} /> {titulo}
        <span className="ml-auto text-[15px] tracking-normal tabular-nums text-ink">{total}</span>
      </h3>
      <div className="max-h-[420px] overflow-auto">{children}</div>
    </div>
  )
}
/** Renglones de los artículos de un ingreso / cancelación / falla (▸ abre color y talle). cols = columnas de la tabla. */
function filasArts(clave: string, lista: ArtMovSV[] | null, cols: number, abiertos: Set<string>, alternar: (k: string) => void, desc: DescArt) {
  if (!lista) {
    return [
      <tr key={`${clave}|sin`} className="bg-white/[.02] text-[11px]">
        <td className={`${tdC} pl-6 text-amber-300/90`} colSpan={cols}>Demasiados artículos para abrir: filtrá por proveedor, artículo o tildá algo arriba.</td>
      </tr>,
    ]
  }
  return lista.flatMap((a) => {
    const k = `${clave}|${a.art}`
    const ab = abiertos.has(k)
    const d = desc(a.art, a.nom)
    return [
      <tr key={k} className="cursor-pointer bg-white/[.02] text-[11.5px] hover:bg-white/[.05]" onClick={() => alternar(k)} aria-expanded={ab} title={`${a.art} · ${d}`}>
        <td className={`${tdC} max-w-[260px] truncate pl-6`} colSpan={cols - 1}>
          <span className="mr-1 text-sub">{ab ? '▾' : '▸'}</span><b className="text-ink">{a.art}</b> <span className="text-sub">{d}</span>
        </td>
        <td className={`${tdC} text-right text-ink`}>{num(a.cant)}</td>
      </tr>,
      ...(ab ? a.skus.map((x) => (
        <tr key={`${k}|${x.col}|${x.tal}`} className="bg-white/[.03] text-[11px]">
          <td className={`${tdC} pl-11 text-sub`} colSpan={cols - 1}>{x.col || '—'} · talle <b className="text-ink">{x.tal || '—'}</b></td>
          <td className={`${tdC} text-right text-sub`}>{num(x.cant)}</td>
        </tr>
      )) : []),
    ]
  })
}
/** Descripción de un artículo: la adicional del maestro (como en todo el hub); si no está, la que mandó el puente. */
type DescArt = (cod: string, nom?: string) => string
const thC = 'sticky top-0 bg-[#0b0b10] px-1.5 py-1 text-[10px] font-bold uppercase tracking-wider text-sub'
const tdC = 'border-b border-line px-1.5 py-1'

/**
 * Bloque «Compras del artículo» (solo Compras › Stock y venta, como la página STOCK y VENTA del PBI):
 * pedidos de compra de INDOD (con el pendiente de Dragon), remitos de compra por base, cancelaciones INDO y fallas.
 * Respeta los filtros y lo tildado arriba, salvo locales (las compras no son por local).
 */
function ComprasArticulo({ c, desc }: { c: ComprasSV | undefined; desc: DescArt }) {
  const [abiertas, setAbiertas] = useState<Set<string>>(new Set())
  const [basesCerradas, setBasesCerradas] = useState<Set<string>>(new Set())
  const [movAbiertos, setMovAbiertos] = useState<Set<string>>(new Set())
  const alternar = (set: (f: (p: Set<string>) => Set<string>) => void, k: string) =>
    set((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const listo = c?.estado === 'listo' ? c : null
  const abrirMov = (k: string) => alternar(setMovAbiertos, k)
  const movs = (tabla: string, m: { total: number; n: number; filas: MovCompraSV[] }, vacio: string) =>
    m.filas.length ? (
      <table className="w-full text-[12px] tabular-nums [&_td]:whitespace-nowrap">
        <thead><tr><th className={`${thC} text-left`}>Fecha</th><th className={`${thC} text-left`}>Nro cancelado</th><th className={`${thC} text-right`}>Cant.</th></tr></thead>
        <tbody>
          {m.filas.flatMap((x) => {
            const k = `${tabla}|${x.nro}|${x.f}`
            const ab = movAbiertos.has(k)
            return [
              <tr key={k} className="cursor-pointer hover:bg-white/[.04]" onClick={() => abrirMov(k)} aria-expanded={ab} title="Ver los artículos">
                <td className={`${tdC} text-sub`}><span className="mr-1">{ab ? '▾' : '▸'}</span>{fechaLarga(x.f)}</td>
                <td className={`${tdC} text-ink`}>{x.nro}</td>
                <td className={`${tdC} text-right text-ink`}>{num(x.cant)}</td>
              </tr>,
              ...(ab ? filasArts(k, x.arts, 3, movAbiertos, abrirMov, desc) : []),
            ]
          })}
          {m.n > m.filas.length && <tr><td colSpan={3} className="px-1.5 py-1 text-[11px] text-sub">Últimos {m.filas.length} de {num(m.n)}</td></tr>}
        </tbody>
      </table>
    ) : <div className="py-5 text-center text-xs text-sub">{vacio}</div>
  return (
    <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sub">
          <Truck size={15} style={{ color: cCompras }} aria-hidden /> Compras del artículo
        </h2>
        <span className="ml-auto text-[11px] text-sub">Respeta los filtros y lo tildado arriba (menos locales). Pedidos, ingresos, cancelaciones y fallas de siempre, no solo del período.</span>
      </div>
      {!c || c.estado === 'calculando' ? (
        <div className="flex items-center gap-2 p-4 text-sm text-sub"><Loader2 size={16} className="animate-spin" /> Leyendo pedidos, remitos y cancelaciones de compra…</div>
      ) : c.estado === 'error' ? (
        <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300"><TriangleAlert size={16} className="mt-0.5 shrink-0" /> {c.error}</div>
      ) : listo && (
        <div className="grid items-start gap-2.5 md:grid-cols-2 xl:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <TablaCompra titulo="Pedidos de compra" color={cPed} total={num(listo.pedidos.total.ped)}>
            {listo.pedidos.filas.length ? (
              <table className="w-full text-[12px] tabular-nums [&_td]:whitespace-nowrap">
                <thead><tr>
                  <th className={`${thC} text-left`}>Fecha</th><th className={`${thC} text-left`}>OC · observación</th>
                  <th className={`${thC} text-right`}>Pedido</th><th className={`${thC} text-right`}>Pendiente</th>
                </tr></thead>
                <tbody>
                  {listo.pedidos.filas.map((o) => {
                    const k = `${o.num}|${o.f}`
                    const ab = abiertas.has(k)
                    return [
                      <tr key={k} className="cursor-pointer hover:bg-white/[.04]" onClick={() => alternar(setAbiertas, k)} title={`OC ${o.num} · ${o.prov} · ${o.obs}`} aria-expanded={ab}>
                        <td className={`${tdC} text-sub`}><span className="mr-1">{ab ? '▾' : '▸'}</span>{fechaLarga(o.f)}</td>
                        <td className={`${tdC} max-w-[240px] truncate text-ink`}><b>{o.num}</b> <span className="text-sub">{o.obs}</span></td>
                        <td className={`${tdC} text-right text-ink`}>{num(o.ped)}</td>
                        <td className={`${tdC} text-right font-semibold ${o.pend > 0 ? 'text-amber-300' : 'text-emerald-400'}`}>{num(o.pend)}</td>
                      </tr>,
                      ...(ab ? o.skus.map((s, i) => (
                        <tr key={`${k}|${i}`} className="bg-white/[.02] text-[11.5px]">
                          <td className={`${tdC} max-w-[300px] truncate pl-5 text-sub`} colSpan={2} title={`${s.art} · ${desc(s.art)}`}>
                            <b className="text-ink">{s.art}</b> {desc(s.art)} · {s.col || '—'} · talle <b className="text-ink">{s.tal || '—'}</b>
                          </td>
                          <td className={`${tdC} text-right text-ink`}>{num(s.ped)}</td>
                          <td className={`${tdC} text-right ${s.pend > 0 ? 'text-amber-300' : 'text-sub'}`}>{num(s.pend)}</td>
                        </tr>
                      )) : []),
                    ]
                  })}
                  <tr className="font-bold">
                    <td className="px-1.5 py-1" colSpan={2}>Total{listo.pedidos.n > listo.pedidos.filas.length ? ` (últimas ${listo.pedidos.filas.length} de ${num(listo.pedidos.n)} OC)` : ''}</td>
                    <td className="px-1.5 py-1 text-right">{num(listo.pedidos.total.ped)}</td>
                    <td className="px-1.5 py-1 text-right text-amber-300">{num(listo.pedidos.total.pend)}</td>
                  </tr>
                </tbody>
              </table>
            ) : <div className="py-5 text-center text-xs text-sub">Sin pedidos de compra para lo filtrado</div>}
          </TablaCompra>
          <TablaCompra titulo="Remitos de compra / ingresos" color={cRem} total={num(listo.remitos.total)}>
            {listo.remitos.bases.length ? (
              <table className="w-full text-[12px] tabular-nums [&_td]:whitespace-nowrap">
                <thead><tr><th className={`${thC} text-left`}>Base › fecha</th><th className={`${thC} text-right`}>Cantidad</th></tr></thead>
                <tbody>
                  {listo.remitos.bases.map((b) => {
                    const ab = !basesCerradas.has(b.base)
                    return [
                      <tr key={b.base} className="cursor-pointer font-semibold hover:bg-white/[.04]" onClick={() => alternar(setBasesCerradas, b.base)} aria-expanded={ab}>
                        <td className={`${tdC} text-ink`}><span className="mr-1 text-sub">{ab ? '▾' : '▸'}</span>{b.base}</td>
                        <td className={`${tdC} text-right text-ink`}>{num(b.cant)}</td>
                      </tr>,
                      ...(ab ? b.fechas.flatMap((x) => {
                        const k = `rem|${b.base}|${x.f}`
                        const abF = movAbiertos.has(k)
                        return [
                          <tr key={k} className="cursor-pointer hover:bg-white/[.04]" onClick={() => abrirMov(k)} aria-expanded={abF} title="Ver los artículos de este ingreso">
                            <td className={`${tdC} pl-4 text-sub`}><span className="mr-1">{abF ? '▾' : '▸'}</span>{fechaLarga(x.f)}</td>
                            <td className={`${tdC} text-right text-ink`}>{num(x.cant)}</td>
                          </tr>,
                          ...(abF ? filasArts(k, x.arts, 2, movAbiertos, abrirMov, desc) : []),
                        ]
                      }) : []),
                    ]
                  })}
                  <tr className="font-bold"><td className="px-1.5 py-1">Total</td><td className="px-1.5 py-1 text-right">{num(listo.remitos.total)}</td></tr>
                </tbody>
              </table>
            ) : <div className="py-5 text-center text-xs text-sub">Sin ingresos para lo filtrado</div>}
          </TablaCompra>
          <TablaCompra titulo="INDO cancelaciones" color={cCan} total={num(listo.cancel.total)}>
            {movs('can', listo.cancel, 'Sin cancelaciones para lo filtrado')}
          </TablaCompra>
          <TablaCompra titulo="Fallas / devoluciones" color={cFal} total={num(listo.fallas.total)}>
            {movs('fal', listo.fallas, 'Sin fallas ni devoluciones para lo filtrado')}
          </TablaCompra>
        </div>
      )}
      {listo && <p className="mt-2 text-[11px] text-sub">▸ abre cada pedido, ingreso, cancelación o falla por artículo, y el artículo por color y talle. Pendiente = lo que Dragon todavía espera recibir de esa OC. Datos de las {new Date(listo.leido).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} (se renuevan cada media hora).</p>}
    </section>
  )
}

/** embebido: dentro de otra pantalla (Locales > Supervisores), sin Layout, botón Volver ni título. */
export default function StockVenta({ embebido = false }: { embebido?: boolean } = {}) {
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
  const [ordenArt, setOrdenArt] = useState<OrdenSel>('')
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set())
  // lo tildado en las tarjetas (filtro cruzado como el PBI: cada tarjeta respeta lo tildado en las otras)
  const [tild, setTild] = useState<Partial<Record<DimSelSV, Set<string>>>>({})
  const tildar = (d: DimSelSV, cod: string) => setTild((p) => {
    const n = new Set(p[d] ?? [])
    if (n.has(cod)) n.delete(cod)
    else n.add(cod)
    return { ...p, [d]: n }
  })
  const destildar = (d?: DimSelSV) => setTild((p) => (d ? { ...p, [d]: new Set<string>() } : {}))
  const selPedido = useMemo(() => {
    const o: Partial<Record<DimSelSV, string[]>> = {}
    for (const [d, v] of Object.entries(tild) as [DimSelSV, Set<string>][]) if (v?.size) o[d] = [...v].sort()
    return o
  }, [tild])
  const nTild = Object.values(selPedido).reduce((a, v) => a + (v?.length ?? 0), 0)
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

  const clave = JSON.stringify({ desde, hasta, filtros, buscarD, top, selPedido, ordenArt })
  useEffect(() => {
    const yo = ++id.current
    const ctrl = new AbortController()
    setCargando(true)
    const t = setTimeout(() => {
      pedirStockVenta({ desde, hasta, filtros, camino: [], buscar: buscarD, top, sel: selPedido, opciones: !opciones, compras: !embebido, orden: aOrden(ordenArt) }, ctrl.signal)
        .then((d) => {
          if (yo !== id.current) return
          if (d.estado !== 'listo' && d.estado !== 'calculando') throw new Error('El Puente SQL no tiene Stock y venta todavía: hay que reiniciarlo.')
          setError(null)
          if (d.estado === 'listo') {
            setDatos(d)
            if (d.opciones) setOpciones(d.opciones)
            if (d.faltan > 0 || d.compras?.estado === 'calculando') setTimeout(() => { if (yo === id.current) setVuelta((v) => v + 1) }, 5000)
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

  // Descripción adicional del maestro (public.articulos) de todos los artículos en pantalla; se guarda la ya leída.
  const [adic, setAdic] = useState<Map<string, string>>(new Map())
  const pedidosAdic = useRef(new Set<string>())
  const codigosEnPantalla = useMemo(() => {
    const s = new Set<string>()
    for (const a of listo?.arts ?? []) s.add(a.cod.toUpperCase())
    const c = listo?.compras?.estado === 'listo' ? listo.compras : null
    if (c) {
      for (const o of c.pedidos.filas) for (const x of o.skus) s.add(x.art.toUpperCase())
      const deMovs = (l: ArtMovSV[] | null) => { for (const a of l ?? []) s.add(a.art.toUpperCase()) }
      for (const b of c.remitos.bases) for (const x of b.fechas) deMovs(x.arts)
      for (const x of c.cancel.filas) deMovs(x.arts)
      for (const x of c.fallas.filas) deMovs(x.arts)
    }
    return [...s]
  }, [listo])
  useEffect(() => {
    const faltan = codigosEnPantalla.filter((c) => !pedidosAdic.current.has(c))
    if (!faltan.length) return
    for (const c of faltan) pedidosAdic.current.add(c)
    descripcionesMaestro(faltan).then((m) => {
      if (m.size) setAdic((p) => { const n = new Map(p); for (const [k, v] of m) n.set(k, v); return n })
    }).catch(() => { for (const c of faltan) pedidosAdic.current.delete(c) })
  }, [codigosEnPantalla])
  const desc: DescArt = (cod, nom = '') => adic.get(cod.toUpperCase()) || nom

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
  const hayFiltros = FILTROS.some((f) => sel[f.k].size) || locSel.size > 0 || !!art || bases !== 'sin_nomed' || nTild > 0
  const limpiar = () => {
    setSel(Object.fromEntries(FILTROS.map((f) => [f.k, new Set<string>()])) as Record<DimFiltro, Set<string>>)
    setLocSel(new Set()); setArt(''); setBases('sin_nomed'); setTild({})
  }

  async function excel() {
    if (!listo) return
    const XLSX = await import('xlsx')
    const wb = XLSX.utils.book_new()
    const filas = listo.arts.flatMap((a) => a.skus.map((s) => ({
      Artículo: a.cod, Descripción: desc(a.cod, a.nom), Proveedor: a.prov, Color: s.col, 'Nombre color': s.coln, Talle: s.tal,
      Stock: s.stock, Tránsito: s.tra, 'Stock + tránsito': s.stock + s.tra, Vendido: s.unid,
      '% vendido': s.unid > 0 ? s.unid / (s.unid + Math.max(0, s.stock + s.tra)) : '',
    })))
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas), 'Artículo color talle')
    for (const [d, t] of DIMS) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(listo.por[d].map((f) => ({
        [t]: etiqueta(d, f), Stock: f.stock, Tránsito: f.tra, 'Stock + tránsito': f.stock + f.tra, Vendido: f.unid, 'Venta $': f.monto,
      }))), t.slice(0, 31))
    }
    const c = listo.compras?.estado === 'listo' ? listo.compras : null
    if (c) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(c.pedidos.filas.flatMap((o) => o.skus.map((s) => ({
        Fecha: o.f, OC: o.num, Proveedor: o.prov, Observación: o.obs, Artículo: s.art, Descripción: desc(s.art), Color: s.col, Talle: s.tal, Pedido: s.ped, Pendiente: s.pend,
      })))), 'Pedidos de compra')
      const detalle = (a: ArtMovSV) => a.skus.map((x) => ({ Artículo: a.art, Descripción: desc(a.art, a.nom), Color: x.col, Talle: x.tal, Cantidad: x.cant }))
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(c.remitos.bases.flatMap((b) => b.fechas.flatMap((x) => (x.arts ?? []).flatMap((a) => detalle(a).map((d) => ({ Base: b.base, Fecha: x.f, ...d })))))), 'Remitos de compra')
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(c.cancel.filas.flatMap((x) => (x.arts ?? []).flatMap((a) => detalle(a).map((d) => ({ Fecha: x.f, 'Nro cancelado': x.nro, ...d }))))), 'INDO cancelaciones')
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(c.fallas.filas.flatMap((x) => (x.arts ?? []).flatMap((a) => detalle(a).map((d) => ({ Fecha: x.f, 'Nro cancelado': x.nro, ...d }))))), 'Fallas devoluciones')
    }
    XLSX.writeFile(wb, `stock-y-venta-${listo.desde}-al-${listo.hasta}.xlsx`)
  }

  const k = listo?.kpis
  const pctTot = k ? vendido(k.unid, k.stock + k.tra) : null
  const alternar = (cod: string) => setAbiertos((p) => { const s = new Set(p); if (s.has(cod)) s.delete(cod); else s.add(cod); return s })

  const Marco = embebido ? Fragment : Layout
  return (
    <Marco>
      {!embebido && <BackButton />}
      <header className={`mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 ${embebido ? '' : 'mt-2'}`}>
        {!embebido && (
          <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
            <Boxes size={22} style={{ color: cStock }} aria-hidden /> Stock y venta
          </h1>
        )}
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

          {/* Grilla: la columna de la derecha (6 tarjetas) es la más alta, así que ocupa las dos filas
              y la tabla de artículos sube debajo de las otras dos, sin dejar hueco. */}
          {(() => {
            const tarjeta = (d: DimSV, limite?: number) => {
              const [, t] = DIMS.find((x) => x[0] === d)!
              return <Barras key={d} titulo={t} filas={listo.por[d]} limite={limite} etiqueta={(x) => etiqueta(d, x)}
                elegidos={tild[d] ?? VACIO} onTildar={(cod) => tildar(d, cod)} onLimpiar={() => destildar(d)} />
            }
            return (
              <div className="mb-4 grid items-start gap-3 lg:grid-cols-3 lg:grid-rows-[auto_1fr]">
                <section className="min-w-0 rounded-2xl border border-line bg-surface p-3 lg:col-span-2">
                  <div className="mb-2 flex flex-wrap items-center gap-3">
                    <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sub">
                      <Boxes size={15} style={{ color: cPor }} aria-hidden /> Stock y venta por…
                    </h2>
                    <span className="text-[11px] text-sub"><i className="mr-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: cStock }} />Stock + tránsito</span>
                    <span className="text-[11px] text-sub"><i className="mr-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: cVenta }} />Cantidad venta</span>
                    {nTild > 0 && (
                      <button type="button" onClick={() => destildar()} className="rounded-lg bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/25">
                        Quitar {nTild} tildado{nTild > 1 ? 's' : ''} ✕
                      </button>
                    )}
                    <span className="ml-auto text-[11px] text-sub">Tocá una barra para filtrar el resto de la pantalla; tocala de nuevo para volver a ver todo (pasá el mouse para ver el % vendido).</span>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="space-y-3">{tarjeta('local', 30)}</div>
                    <div className="space-y-3">
                      {tarjeta('prov', 10)}
                      {tarjeta('col', 10)}
                      <Talles filas={[...listo.por.tal].sort((a, b) => ordenTalle(a.cod, b.cod))}
                        elegidos={tild.tal ?? VACIO} onTildar={(cod) => tildar('tal', cod)} onLimpiar={() => destildar('tal')} />
                    </div>
                  </div>
                </section>
                <section className="min-w-0 space-y-3 rounded-2xl border border-line bg-surface p-3 lg:col-start-3 lg:row-span-2 lg:row-start-1">
                  {tarjeta('mat', 6)}
                  {tarjeta('grupo', 6)}
                  {tarjeta('gen', 6)}
                  {tarjeta('flia', 6)}
                  {tarjeta('linea', 6)}
                  {tarjeta('temp', 6)}
                </section>
                <section className="min-w-0 self-start rounded-2xl border border-line bg-surface p-3 lg:col-span-2">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sub">
                      <PackageSearch size={15} style={{ color: cTabla }} aria-hidden /> Artículo › color › talle
                    </h2>
                    {!!tild.art?.size && <Destildar n={tild.art.size} onClick={() => destildar('art')} />}
                    <div className="ml-auto flex flex-wrap items-center gap-2 text-xs text-sub">
                      <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar artículo o descripción"
                        className="h-8 w-56 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
                      Mostrar
                      <select value={top} onChange={(e) => setTop(Number(e.target.value))} className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink">
                        <option value={50}>50</option><option value={100}>100</option><option value={300}>300</option><option value={1000}>1000</option><option value={100000}>Todos</option>
                      </select>
                      <ControlOrden valor={ordenArt} onCambio={setOrdenArt} base="Más vendidos" />
                      <BotonExcel onClick={() => excelVisual('Articulos', ordenar(listo.arts, ordenArt).flatMap((a) => [
                        { Artículo: a.cod, Descripción: desc(a.cod, a.nom), Proveedor: a.prov, Color: '', 'Nombre color': '', Talle: '',
                          Stock: a.stock, Tránsito: a.tra, 'Stock + tránsito': a.stock + a.tra, Vendido: a.unid, 'Venta $': a.monto,
                          '% vendido': a.unid > 0 ? a.unid / (a.unid + Math.max(0, a.stock + a.tra)) : '' },
                        ...a.skus.map((s) => ({ Artículo: a.cod, Descripción: desc(a.cod, a.nom), Proveedor: a.prov, Color: s.col, 'Nombre color': s.coln, Talle: s.tal,
                          Stock: s.stock, Tránsito: s.tra, 'Stock + tránsito': s.stock + s.tra, Vendido: s.unid, 'Venta $': '',
                          '% vendido': s.unid > 0 ? s.unid / (s.unid + Math.max(0, s.stock + s.tra)) : '' })),
                      ]))} />
                    </div>
                  </div>
                  <div className="max-h-[70vh] overflow-auto">
                    <table className="w-full min-w-[820px] text-[12.5px] tabular-nums [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                      <thead className="sticky top-0 z-10 bg-surface text-[10px] uppercase tracking-wider text-sub">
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
                        {ordenar(listo.arts, ordenArt).map((a: ArtSV) => {
                          const p = vendido(a.unid, a.stock + a.tra)
                          const ab = abiertos.has(a.cod)
                          const si = !!tild.art?.has(a.cod)
                          return [
                            <tr key={a.cod} className={`cursor-pointer border-b border-line transition-opacity hover:bg-white/[.04] ${tono(si, !!tild.art?.size)}`}
                              onClick={() => tildar('art', a.cod)} aria-selected={si}
                              title={`${si ? 'Tocá para destildar' : 'Tocá para filtrar la pantalla por este artículo'} · ${a.cod} · ${desc(a.cod, a.nom)}`}>
                              <td className="max-w-[420px] truncate px-2 py-1.5 text-ink">
                                <button type="button" className="mr-1 rounded px-1 text-sub hover:bg-white/10 hover:text-ink"
                                  onClick={(e) => { e.stopPropagation(); alternar(a.cod) }} title={ab ? 'Cerrar colores y talles' : 'Abrir por color y talle'}
                                  aria-expanded={ab}>{ab ? '▾' : '▸'}</button>
                                <b className={si ? 'text-sky-200' : ''}>{si && '✓ '}{a.cod}</b> <span className="text-sub">{desc(a.cod, a.nom)}</span>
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
                    {num(listo.arts.length)} de {num(listo.encontrados)} artículos, {ordenArt ? `ordenados por ${ordenArt.startsWith('venta') ? 'venta' : 'stock + tránsito'} de ${ordenArt.endsWith('asc') ? 'menor a mayor' : 'mayor a menor'}` : 'de los que más se vendieron'}. Tocá un artículo para filtrar el resto de la pantalla (otra vez para destildarlo); ▸ lo abre por color y talle.
                    Stock = stock de hoy de cada base (COMB); tránsito = lo que viaja hacia esa base; vendido = unidades vendidas menos devueltas en el período.
                    Stock de las {new Date(listo.stock_al).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} (se renueva cada media hora).
                  </p>
                </section>
              </div>
            )
          })()}
          {!embebido && <ComprasArticulo c={listo.compras} desc={desc} />}
        </>
      )}
    </Marco>
  )
}
