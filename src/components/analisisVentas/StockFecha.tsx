import { useEffect, useRef, useState } from 'react'
import { Download, Loader2, Package, TriangleAlert } from 'lucide-react'
import {
  finMesPasado, hoyISO, pedirStock, sumarDias,
  type Dim, type DimStock, type PedidoAnalisis, type StockFecha as Datos,
} from '@/lib/analisisVentas'

/**
 * Análisis ventas > «Stock a una fecha»: el stock al cierre de un día pasado (por ejemplo el último día
 * del mes pasado), por local, proveedor, línea, grupo, artículo o artículo + color + talle, con los
 * mismos filtros y apertura que el resto de la pantalla.
 * Dragon no guarda una foto diaria del stock: el Puente SQL lo reconstruye con el stock de hoy menos
 * los movimientos anotados después de esa fecha en la auditoría de cada base (ADT_COMB). Ver
 * puente-sql/sql/stock-fecha.sql. La primera consulta de una fecha tarda ~30 s; después sale al toque.
 * Maqueta: mockups/analisis-ventas-articulos.html
 */

const nf = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const num = (n: number) => nf.format(Math.round(n))
const conSigno = (n: number) => (n > 0 ? `+ ${num(n)}` : n < 0 ? `− ${num(-n)}` : '0')
const millones = (n: number) => (Math.abs(n) >= 1e6 ? `$ ${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M` : `$ ${num(n)}`)
const fechaLarga = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

const DIMS: [DimStock, string][] = [
  ['local', 'Local'], ['prov', 'Proveedor'], ['linea', 'Línea'], ['grupo', 'Grupo'], ['art', 'Artículo'], ['sku', 'Art. + color + talle'],
]
type Rapido = 'mes' | 'anio' | '30' | ''
const rapidoFecha = (r: Rapido) =>
  r === 'mes' ? finMesPasado() : r === 'anio' ? `${Number(hoyISO().slice(0, 4)) - 1}-12-31` : sumarDias(hoyISO(), -30)

export default function StockFecha({
  filtros, camino, color, etiqueta,
}: {
  filtros: PedidoAnalisis['filtros']
  camino: PedidoAnalisis['camino']
  color: string
  etiqueta: (d: Dim, cod: string, nom?: string) => string
}) {
  const [rapido, setRapido] = useState<Rapido>('mes')
  const [fecha, setFecha] = useState(() => rapidoFecha('mes'))
  const [dim, setDim] = useState<DimStock>('local')
  const [buscar, setBuscar] = useState('')
  const [buscarD, setBuscarD] = useState('')
  const [top, setTop] = useState(100)
  const [datos, setDatos] = useState<Datos | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const [vuelta, setVuelta] = useState(0)
  const pedidoActual = useRef(0)

  useEffect(() => {
    const t = setTimeout(() => setBuscarD(buscar.trim().toUpperCase()), 500)
    return () => clearTimeout(t)
  }, [buscar])

  const clave = JSON.stringify({ fecha, dim, buscarD, top, filtros, camino })
  useEffect(() => {
    const id = ++pedidoActual.current
    const ctrl = new AbortController()
    setCargando(true)
    const t = setTimeout(() => {
      pedirStock({ fecha, dim, buscar: buscarD, top, filtros, camino }, ctrl.signal)
        .then((d) => {
          if (id !== pedidoActual.current) return
          setError(null)
          if (d.estado === 'listo') setDatos(d)
          else setTimeout(() => { if (id === pedidoActual.current) setVuelta((v) => v + 1) }, 4000) // el puente sigue calculando
        })
        .catch((e: Error) => { if (id === pedidoActual.current && e.name !== 'AbortError') setError(e.message) })
        .finally(() => { if (id === pedidoActual.current) setCargando(false) })
    }, 300)
    return () => { clearTimeout(t); ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, vuelta])

  const listo = datos?.estado === 'listo' ? datos : null
  const vigente = listo && listo.fecha === fecha && listo.dim === dim
  const k = listo?.kpis
  const titulo = DIMS.find(([d]) => d === dim)?.[1] ?? ''
  const nombreFila = (f: NonNullable<typeof listo>['filas'][number]) => {
    if (!listo) return ''
    if (listo.dim === 'sku') return `${f.cod}${f.nom ? ` · ${f.nom}` : ''}`
    if (listo.dim === 'local' || listo.dim === 'art') return f.nom ? `${f.cod} · ${f.nom}` : f.cod
    return etiqueta(listo.dim, f.cod)
  }

  async function bajarExcel() {
    if (!listo) return
    const XLSX = await import('xlsx')
    const t = listo.filas.map((f) => ({
      [titulo]: listo.dim === 'sku' ? f.cod : nombreFila(f),
      ...(listo.dim === 'sku' ? { Descripción: f.nom, Color: f.col, Talle: f.tal } : {}),
      [`Stock al ${fechaLarga(listo.fecha)}`]: f.stock, 'Valorizado (costo)': f.valor,
      'Entró después': f.ent, 'Vendido después (neto)': -f.ven, 'Otras salidas después': f.sal, 'Stock hoy': f.hoy, Diferencia: f.hoy - f.stock,
    }))
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(t), 'Stock a la fecha')
    XLSX.writeFile(wb, `stock-al-${listo.fecha}-por-${listo.dim}.xlsx`)
  }

  const kpi = (l: string, c: string, v: string, sub?: string, cls = 'text-ink') => (
    <div className="min-w-[150px] flex-1 rounded-2xl border border-line bg-surface p-3">
      <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: c }}>{l}</div>
      <div className={`mt-1 text-2xl font-extrabold tabular-nums tracking-tight ${cls}`}>{v}</div>
      {sub && <div className="text-[11px] text-sub">{sub}</div>}
    </div>
  )

  return (
    <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sub">
          <Package size={15} style={{ color }} aria-hidden /> Stock a una fecha
        </h2>
        {cargando && <Loader2 size={14} className="animate-spin text-sub" />}
        <div className="ml-auto flex flex-wrap items-center gap-2 text-xs text-sub">
          <div className="inline-flex overflow-hidden rounded-lg border border-line" role="radiogroup">
            {([['mes', 'Fin mes pasado'], ['anio', 'Fin de año'], ['30', 'Hace 30 días']] as [Rapido, string][]).map(([r, t], i) => (
              <button key={r} type="button" role="radio" aria-checked={rapido === r} onClick={() => { setRapido(r); setFecha(rapidoFecha(r)) }}
                className={`h-8 px-3 text-xs ${rapido === r ? 'bg-lime-500/15 font-semibold text-lime-300' : 'text-sub hover:text-ink'} ${i ? 'border-l border-line' : ''}`}>
                {t}
              </button>
            ))}
          </div>
          o el día
          <input type="date" value={fecha} max={hoyISO()} min="2020-01-01"
            onChange={(e) => { if (e.target.value) { setFecha(e.target.value); setRapido('') } }}
            className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink [color-scheme:dark]" />
          <span>(al cierre del día)</span>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-sub">
        Abrir por
        <div className="inline-flex flex-wrap overflow-hidden rounded-lg border border-line" role="radiogroup">
          {DIMS.map(([d, t], i) => (
            <button key={d} type="button" role="radio" aria-checked={dim === d} onClick={() => setDim(d)}
              className={`h-8 px-3 text-xs ${dim === d ? 'bg-lime-500/15 font-semibold text-lime-300' : 'text-sub hover:text-ink'} ${i ? 'border-l border-line' : ''}`}>
              {t}
            </button>
          ))}
        </div>
        <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar…"
          className="h-8 w-48 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
        Mostrar
        <select value={top} onChange={(e) => setTop(Number(e.target.value))} className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink">
          <option value={100}>Top 100</option><option value={500}>Top 500</option><option value={5000}>Todos</option>
        </select>
        <button type="button" disabled={!listo} onClick={bajarExcel}
          className="btn-press ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line disabled:opacity-40">
          <Download size={14} /> Excel
        </button>
      </div>

      {error && (
        <div className="mb-3 flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}
      {!vigente && !error && (
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
          <Loader2 size={14} className="animate-spin" />
          Calculando el stock al {fechaLarga(fecha)}: el puente recorre los movimientos de cada local (la primera vez tarda alrededor de medio minuto).
        </div>
      )}

      {listo && k && (
        <div className={vigente ? '' : 'opacity-50'}>
          <div className="mb-3 flex flex-wrap gap-3">
            {kpi(`Stock al ${fechaCorta(listo.fecha)}`, '#2dd4bf', `${num(k.stock)} u.`)}
            {kpi('Stock hoy', '#38bdf8', `${num(k.hoy)} u.`)}
            {kpi('Diferencia', '#f59e0b', conSigno(k.hoy - k.stock), `entró ${num(k.ent)} · vendido ${num(-k.ven)} · otras salidas ${num(-k.sal)}`,
              k.hoy - k.stock < 0 ? 'text-red-400' : 'text-emerald-400')}
            {kpi(`Valorizado al ${fechaCorta(listo.fecha)} (costo)`, '#a78bfa', millones(k.valor),
              k.sin_costo ? `${num(k.sin_costo)} u. sin costo cargado (van a $ 0)` : 'lista Compra de Dragon')}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-[13px] tabular-nums [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
              <thead className="text-[10px] uppercase tracking-wider text-sub">
                <tr className="border-b border-line">
                  <th className="px-2 py-2 text-left">{titulo}</th>
                  {listo.dim === 'sku' && <th className="px-2 py-2 text-left">Talle</th>}
                  <th className="px-2 py-2 text-right text-lime-300">Stock al {fechaCorta(listo.fecha)}</th>
                  <th className="px-2 py-2 text-right">Valorizado</th>
                  <th className="px-2 py-2 text-right" title="Lo que entró después de la fecha (transferencias, movimientos de stock)">Entró</th>
                  <th className="px-2 py-2 text-right" title="Vendido menos devuelto después de la fecha">Vendido</th>
                  <th className="px-2 py-2 text-right" title="Remitos, transferencias que salieron y ajustes negativos después de la fecha">Otras salidas</th>
                  <th className="px-2 py-2 text-right">Stock hoy</th>
                  <th className="px-2 py-2 text-right">Dif.</th>
                </tr>
              </thead>
              <tbody>
                {listo.filas.map((f) => {
                  const dif = f.hoy - f.stock
                  return (
                    <tr key={`${f.cod}|${f.col}|${f.tal}`} className="border-b border-line">
                      <td className="max-w-[420px] truncate px-2 py-1.5 font-semibold text-ink" title={nombreFila(f)}>{nombreFila(f) || '(sin dato)'}</td>
                      {listo.dim === 'sku' && (
                        <td className="px-2 py-1.5">
                          <span className="inline-block min-w-[30px] rounded-md border border-line2 px-1.5 text-center text-[11.5px] font-bold">{f.tal || '—'}</span>
                        </td>
                      )}
                      <td className="px-2 py-1.5 text-right font-bold text-ink">{num(f.stock)}</td>
                      <td className="px-2 py-1.5 text-right">{f.valor ? millones(f.valor) : '—'}</td>
                      <td className="px-2 py-1.5 text-right">{f.ent ? conSigno(f.ent) : '·'}</td>
                      <td className="px-2 py-1.5 text-right">{f.ven ? num(-f.ven) : '·'}</td>
                      <td className="px-2 py-1.5 text-right">{f.sal ? conSigno(f.sal) : '·'}</td>
                      <td className="px-2 py-1.5 text-right">{num(f.hoy)}</td>
                      <td className={`px-2 py-1.5 text-right ${dif < 0 ? 'text-red-400' : dif > 0 ? 'text-emerald-400' : 'text-sub'}`}>{conSigno(dif)}</td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr className="font-bold text-ink">
                  <td className="px-2 py-2" colSpan={listo.dim === 'sku' ? 2 : 1}>
                    Total ({num(listo.cantidad)}{listo.filas.length < listo.cantidad ? ` · se ven ${num(listo.filas.length)}` : ''})
                  </td>
                  <td className="px-2 py-2 text-right">{num(k.stock)}</td>
                  <td className="px-2 py-2 text-right">{millones(k.valor)}</td>
                  <td className="px-2 py-2 text-right">{conSigno(k.ent)}</td>
                  <td className="px-2 py-2 text-right">{num(-k.ven)}</td>
                  <td className="px-2 py-2 text-right">{conSigno(k.sal)}</td>
                  <td className="px-2 py-2 text-right">{num(k.hoy)}</td>
                  <td className="px-2 py-2 text-right">{conSigno(k.hoy - k.stock)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          {(listo.fallidas.length > 0 || listo.sin_historial.length > 0) && (
            <div className="mt-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              {listo.fallidas.length > 0 && <div>No se pudo leer: {listo.fallidas.map((b) => b.base).join(', ')} (no suman en el total).</div>}
              {listo.sin_historial.length > 0 && (
                <div>
                  Sin movimientos anotados antes de esa fecha (el stock de ese día puede no ser real):{' '}
                  {listo.sin_historial.map((b) => `${b.base} desde ${fechaLarga(b.desde)}`).join(', ')}.
                </div>
              )}
            </div>
          )}
          <p className="mt-2 text-[11px] text-sub">
            Stock al cierre del {fechaLarga(listo.fecha)} = stock de hoy − lo que entró + lo vendido + las otras salidas desde ese día, de la auditoría de
            stock de cada base Dragon. Respeta los locales, filtros y la apertura de arriba (no el período). Valorizado a costo con la lista Compra
            de Dragon. Calculado {new Date(listo.calculado).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} (se reusa media hora).
          </p>
        </div>
      )}
    </section>
  )
}
