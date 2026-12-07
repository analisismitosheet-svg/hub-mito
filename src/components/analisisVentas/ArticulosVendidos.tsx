import { Fragment, useEffect, useMemo, useState } from 'react'
import { ChevronDown, Download, Loader2, Shirt } from 'lucide-react'
import type { ArticulosVendidos as Datos, ArtVendido, OpcionesArts, SkuVendido } from '@/lib/analisisVentas'

/**
 * Análisis ventas > «Artículos vendidos»: artículo › color › talle del período, con los filtros y la
 * apertura de arriba. Vista Lista (con nivel de detalle) o Curva de talles (artículo + color × talle).
 * Lo arma el Puente SQL (analisis-ventas.js, articulosVendidos) con la venta guardada por día.
 * Maqueta: mockups/analisis-ventas-articulos.html
 */

const nf = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const num = (n: number) => nf.format(Math.round(n))
const plata = (n: number) => `$ ${nf.format(Math.round(n))}`
const millones = (n: number) => (Math.abs(n) >= 1e6 ? `$ ${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M` : plata(n))
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toLocaleString('es-AR', { maximumFractionDigits: a / b < 0.01 ? 2 : 1 })} %` : '—')

type Vista = 'lista' | 'curva'
type Nivel = 'art' | 'col' | 'tal'

function Var({ a, b }: { a: number; b: number | null }) {
  if (b == null) return <span className="text-sub">—</span>
  if (b === 0) return <span className="text-sky-300">nuevo</span>
  const v = (a / b - 1) * 100
  const cls = v > 0.5 ? 'text-emerald-400' : v < -0.5 ? 'text-red-400' : 'text-sub'
  return <span className={`font-semibold ${cls}`}>{v > 0 ? '▲' : v < 0 ? '▼' : '='} {Math.abs(v).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %</span>
}

/** Colores de un artículo con sus talles sumados. */
function porColor(a: ArtVendido) {
  const m = new Map<string, { col: string; coln: string; unid: number; monto: number; stock: number | null; tal: Map<string, SkuVendido> }>()
  for (const s of a.skus) {
    let c = m.get(s.col)
    if (!c) { c = { col: s.col, coln: s.coln, unid: 0, monto: 0, stock: s.stock == null ? null : 0, tal: new Map() }; m.set(s.col, c) }
    c.unid += s.unid; c.monto += s.monto
    if (s.stock != null) c.stock = (c.stock ?? 0) + s.stock
    c.tal.set(s.tal, s)
  }
  return [...m.values()]
}

const nombreColor = (col: string, coln: string) => (coln ? `${coln}` : col || '(sin color)')

export default function ArticulosVendidos({
  datos, op, setOp, conComp, cargando, puenteViejo, color, periodo, onElegir,
}: {
  datos: Datos | undefined
  op: OpcionesArts
  setOp: (o: OpcionesArts) => void
  conComp: boolean
  cargando: boolean
  puenteViejo: boolean
  color: string
  periodo: string
  onElegir: (cod: string, label: string) => void
}) {
  // plegado por defecto (ocupa mucha pantalla); se recuerda lo último que eligió
  const [abierto, setAbierto] = useState(() => localStorage.getItem('av_arts_abierto') === '1')
  const alternar = () => setAbierto((a) => { localStorage.setItem('av_arts_abierto', a ? '0' : '1'); return !a })
  const [vista, setVista] = useState<Vista>('lista')
  const [nivel, setNivel] = useState<Nivel>('tal')
  const [buscar, setBuscar] = useState(op.buscar)
  useEffect(() => {
    const t = setTimeout(() => { if (buscar.trim().toUpperCase() !== op.buscar) setOp({ ...op, buscar: buscar.trim().toUpperCase() }) }, 500)
    return () => clearTimeout(t)
  }, [buscar, op, setOp])

  const filas = useMemo(() => datos?.filas ?? [], [datos])
  const total = datos?.total.monto ?? 0

  async function bajarExcel() {
    if (!datos) return
    const XLSX = await import('xlsx')
    const t = filas.flatMap((a) =>
      a.skus.map((s) => ({
        Artículo: a.cod, Descripción: a.nom, Color: s.col, 'Nombre color': s.coln, Talle: s.tal,
        Unidades: s.unid, 'Venta $': s.monto, 'Precio prom.': s.unid ? s.monto / s.unid : '', 'Stock hoy': s.stock ?? '',
      })),
    )
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(t), 'Artículos vendidos')
    XLSX.writeFile(wb, `articulos-vendidos-${periodo}.xlsx`)
  }

  const fila = (a: ArtVendido) => (
    <button type="button" className="text-left hover:underline" title="Filtrar toda la pantalla por este artículo"
      onClick={() => onElegir(a.cod, a.nom ? `${a.cod} · ${a.nom}` : a.cod)}>
      <b className="text-ink">{a.cod}</b> <span className="text-[11.5px] text-sub">{a.nom}</span>
    </button>
  )

  return (
    <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
      <div className={`flex flex-wrap items-center gap-2 ${abierto ? 'mb-2' : ''}`}>
        <h2>
          <button type="button" onClick={alternar} aria-expanded={abierto}
            className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sub hover:text-ink">
            <ChevronDown size={15} className={`transition-transform ${abierto ? '' : '-rotate-90'}`} aria-hidden />
            <Shirt size={15} style={{ color }} aria-hidden /> Artículos vendidos
          </button>
        </h2>
        {abierto && cargando && <Loader2 size={14} className="animate-spin text-sub" />}
        {!abierto && <span className="text-[11px] text-sub">Tocá para ver artículo › color › talle</span>}
        {abierto && <div className="ml-auto flex flex-wrap items-center gap-2">
          <Seg valor={vista} onChange={setVista} opciones={[['lista', 'Lista'], ['curva', 'Curva de talles']]} />
          {vista === 'lista' && <Seg valor={nivel} onChange={setNivel} opciones={[['art', 'Artículo'], ['col', '+ Color'], ['tal', '+ Talle']]} />}
        </div>}
      </div>

      {abierto && <>

      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-sub">
        <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar artículo, descripción o color…"
          className="h-8 w-64 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
        Orden
        <select value={op.orden} onChange={(e) => setOp({ ...op, orden: e.target.value as OpcionesArts['orden'] })}
          className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink">
          <option value="unid">Unidades</option><option value="monto">$ Venta</option>
        </select>
        Mostrar
        <select value={op.top} onChange={(e) => setOp({ ...op, top: Number(e.target.value) })}
          className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink">
          <option value={50}>Top 50</option><option value={100}>Top 100</option><option value={500}>Top 500</option>
        </select>
        <button type="button" disabled={!filas.length} onClick={bajarExcel}
          className="btn-press ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line disabled:opacity-40">
          <Download size={14} /> Excel
        </button>
      </div>

      {puenteViejo ? (
        <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
          El Puente SQL todavía no tiene este cuadro: hay que reiniciarlo en la PC central.
        </p>
      ) : !datos ? (
        <div className="flex items-center gap-2 p-4 text-xs text-sub"><Loader2 size={14} className="animate-spin" /> Calculando…</div>
      ) : (
        <>
          {datos.sin_talle > 0 && (
            <p className="mb-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              {num(datos.sin_talle)} {datos.sin_talle === 1 ? 'día' : 'días'} del período todavía no tienen color ni talle (el puente los está
              releyendo por detrás): las unidades de esos días aparecen como «(sin color)». Los totales están bien.
            </p>
          )}
          <div className="overflow-x-auto">
            {vista === 'lista' ? (
              <table className="w-full min-w-[900px] text-[13px] tabular-nums [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                <thead className="text-[10px] uppercase tracking-wider text-sub">
                  <tr className="border-b border-line">
                    <th className="px-2 py-2 text-left">Artículo</th>
                    <th className="px-2 py-2 text-left">Color</th>
                    <th className="px-2 py-2 text-left">Talle</th>
                    <th className={`px-2 py-2 text-right ${op.orden === 'unid' ? 'text-lime-300' : ''}`}>Unidades</th>
                    <th className={`px-2 py-2 text-right ${op.orden === 'monto' ? 'text-lime-300' : ''}`}>$ Venta</th>
                    <th className="px-2 py-2 text-right">% part.</th>
                    <th className="px-2 py-2 text-right">Precio prom.</th>
                    {conComp && <th className="px-2 py-2 text-right">Var. vs comp.</th>}
                    <th className="px-2 py-2 text-right" title={datos.stock_sku ? 'Stock de hoy en los locales elegidos' : 'Stock de hoy del artículo en todas las bases'}>Stock hoy</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((a) => {
                    const colores = nivel === 'art' ? [] : porColor(a)
                    return (
                      <Fragment key={a.cod}>
                        <tr className={`border-b border-line ${nivel === 'art' ? '' : 'bg-lime-500/[.05]'}`}>
                          <td className="max-w-[380px] truncate px-2 py-1.5">{fila(a)}</td>
                          <td className="px-2 py-1.5 text-sub">{nivel === 'art' ? '' : `${colores.length} ${colores.length === 1 ? 'color' : 'colores'}`}</td>
                          <td />
                          <td className="px-2 py-1.5 text-right font-semibold text-ink">{num(a.unid)}</td>
                          <td className="px-2 py-1.5 text-right text-ink">{millones(a.monto)}</td>
                          <td className="px-2 py-1.5 text-right">{pct(a.monto, total)}</td>
                          <td className="px-2 py-1.5 text-right">{a.unid ? plata(a.monto / a.unid) : '—'}</td>
                          {conComp && <td className="px-2 py-1.5 text-right"><Var a={a.monto} b={a.comp} /></td>}
                          <td className="px-2 py-1.5 text-right">{a.stock == null ? '—' : num(a.stock)}</td>
                        </tr>
                        {colores.map((c) =>
                          nivel === 'col' ? (
                            <tr key={c.col} className="border-b border-line text-slate-300">
                              <td />
                              <td className="px-2 py-1">{nombreColor(c.col, c.coln)} <span className="text-[10px] text-sub">{c.col}</span></td>
                              <td />
                              <td className="px-2 py-1 text-right">{num(c.unid)}</td>
                              <td className="px-2 py-1 text-right">{plata(c.monto)}</td>
                              <td className="px-2 py-1 text-right">{pct(c.monto, total)}</td>
                              <td className="px-2 py-1 text-right">{c.unid ? plata(c.monto / c.unid) : '—'}</td>
                              {conComp && <td />}
                              <td className="px-2 py-1 text-right">{c.stock == null ? '—' : num(c.stock)}</td>
                            </tr>
                          ) : (
                            [...c.tal.values()].map((s) => (
                              <tr key={`${c.col}|${s.tal}`} className="border-b border-line text-slate-300">
                                <td />
                                <td className="px-2 py-1">{nombreColor(c.col, c.coln)} <span className="text-[10px] text-sub">{c.col}</span></td>
                                <td className="px-2 py-1">
                                  <span className="inline-block min-w-[30px] rounded-md border border-line2 px-1.5 text-center text-[11.5px] font-bold">{s.tal || '—'}</span>
                                </td>
                                <td className="px-2 py-1 text-right">{num(s.unid)}</td>
                                <td className="px-2 py-1 text-right">{plata(s.monto)}</td>
                                <td className="px-2 py-1 text-right">{pct(s.monto, total)}</td>
                                <td className="px-2 py-1 text-right">{s.unid ? plata(s.monto / s.unid) : '—'}</td>
                                {conComp && <td />}
                                <td className="px-2 py-1 text-right">{s.stock == null ? '—' : num(s.stock)}</td>
                              </tr>
                            ))
                          ),
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="font-bold text-ink">
                    <td className="px-2 py-2" colSpan={3}>
                      Total ({num(datos.total.arts)} artículos{datos.encontrados < datos.total.arts ? ` · ${num(datos.encontrados)} con la búsqueda` : ''}
                      {filas.length < datos.encontrados ? ` · se ven ${num(filas.length)}` : ''})
                    </td>
                    <td className="px-2 py-2 text-right">{num(datos.total.unid)}</td>
                    <td className="px-2 py-2 text-right">{millones(datos.total.monto)}</td>
                    <td className="px-2 py-2 text-right">100 %</td>
                    <td className="px-2 py-2 text-right">{datos.total.unid ? plata(datos.total.monto / datos.total.unid) : '—'}</td>
                    {conComp && <td />}
                    <td />
                  </tr>
                </tfoot>
              </table>
            ) : (
              <table className="w-full min-w-[760px] text-[13px] tabular-nums [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                <thead className="text-[10px] uppercase tracking-wider text-sub">
                  <tr className="border-b border-line">
                    <th className="px-2 py-2 text-left">Artículo</th>
                    <th className="px-2 py-2 text-left">Color</th>
                    <th className="px-2 py-2 text-left">Curva (unidades por talle)</th>
                    <th className="px-2 py-2 text-right text-lime-300">Total u.</th>
                    <th className="px-2 py-2 text-right">$ Venta</th>
                    <th className="px-2 py-2 text-right">Stock hoy</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((a) =>
                    porColor(a).map((c, i) => {
                      const mx = Math.max(1, ...[...c.tal.values()].map((s) => s.unid))
                      return (
                        <tr key={`${a.cod}|${c.col}`} className={`border-b border-line ${i === 0 ? '' : ''}`}>
                          <td className="max-w-[320px] truncate px-2 py-1.5">{i === 0 ? fila(a) : ''}</td>
                          <td className="px-2 py-1.5">{nombreColor(c.col, c.coln)}</td>
                          <td className="px-2 py-1">
                            <div className="flex flex-wrap gap-1">
                              {[...c.tal.values()].filter((s) => s.unid).map((s) => (
                                <span key={s.tal} className="inline-flex overflow-hidden rounded-md border border-line2 text-[11.5px]"
                                  title={s.stock != null ? `Talle ${s.tal}: ${num(s.unid)} vendidas · stock hoy ${num(s.stock)}` : `Talle ${s.tal}: ${num(s.unid)} vendidas`}>
                                  <span className="bg-white/5 px-1.5 font-bold text-sub">{s.tal || '—'}</span>
                                  <span className="px-1.5 font-bold text-ink" style={{ background: `rgba(132,204,22,${(0.08 + (0.5 * s.unid) / mx).toFixed(2)})` }}>{num(s.unid)}</span>
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="px-2 py-1.5 text-right font-semibold text-ink">{num(c.unid)}</td>
                          <td className="px-2 py-1.5 text-right">{millones(c.monto)}</td>
                          <td className="px-2 py-1.5 text-right">{c.stock == null ? '—' : num(c.stock)}</td>
                        </tr>
                      )
                    }),
                  )}
                </tbody>
              </table>
            )}
          </div>
          <p className="mt-2 text-[11px] text-sub">
            Tocá un artículo para filtrar toda la pantalla por él. Unidades = vendidas menos devueltas.
            {vista === 'curva' && ' Cada chip es talle y unidades; el verde más fuerte es el talle que más se vendió en ese color (pasá el mouse para ver el stock).'}
            {datos.stock_sku ? ' Stock hoy = el de los locales elegidos.' : ' Stock hoy = el del artículo en todas las bases (el stock por color y talle aparece en unos minutos).'}
          </p>
        </>
      )}
      </>}
    </section>
  )
}

function Seg<T extends string>({ valor, opciones, onChange }: { valor: T; opciones: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex overflow-hidden rounded-lg border border-line" role="radiogroup">
      {opciones.map(([v, t], i) => (
        <button key={v} type="button" role="radio" aria-checked={valor === v} onClick={() => onChange(v)}
          className={`h-8 px-3 text-xs ${valor === v ? 'bg-lime-500/15 font-semibold text-lime-300' : 'text-sub hover:text-ink'} ${i ? 'border-l border-line' : ''}`}>
          {t}
        </button>
      ))}
    </div>
  )
}
