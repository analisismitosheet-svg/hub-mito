import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ChevronDown, ClipboardX, Download, FileCheck2, FileClock, Loader2, RefreshCw, Repeat, Search, Truck } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { coloresUnicos } from '@/lib/coloresUnicos'

/**
 * Ventas web > pestaña "Cruce con Dragon".
 *
 * Pedido de Tiendanube -> operación e-commerce de Dragon -> remito R 0001 -> factura B/A 0039.
 * Los datos de Dragon (réplica de 9 de Julio en la PC central) los copia
 * puente-sql/scripts/sync-tiendanube.js cada 20 minutos (sql/tiendanube_cruce.sql);
 * la RPC tn_cruce_dragon devuelve los pedidos pagados del rango con sus comprobantes
 * y acá se clasifican. No sondea.
 */

interface Comp { tipo: 'factura' | 'nc'; letra: string | null; numero: number; fecha: string; hora: string | null; total: number; anulado: boolean; remito: number | null }
interface PedidoCruce {
  id: number
  numero: number
  pagado_at: string | null
  creado_at: string
  estado: string | null
  estado_pago: string | null
  estado_envio: string | null
  total: number | null
  medio_pago: string | null
  cliente: string | null
  op: { fecha: string; hora: string | null; remito: number | null } | null
  remitos: { numero: number; fecha: string; total: number; anulado: boolean }[]
  comprobantes: Comp[]
}
interface SinPedido { tipo: 'factura' | 'nc'; letra: string | null; numero: number; fecha: string; hora: string | null; total: number; cliente: string | null; remito: number | null }
interface Respuesta { pedidos: PedidoCruce[]; sin_pedido: SinPedido[]; sync: { ultima_at: string | null } | null }
interface Item { linea: number; sku: string | null; nombre: string | null; variante: string | null; cantidad: number | null; precio: number | null }

type Estado = 'sin_remito' | 'remito_sin_factura' | 'facturado' | 'cancelado_facturado' | 'cancelado'
interface Fila extends PedidoCruce {
  est: Estado
  motivo: string
  remito: number | null
  validos: Comp[]
  neto: number
  diferencia: number
  refacturado: boolean
  dias: number
}

const PESOS = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 })
const N0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const pesos = (v: number | null | undefined) => PESOS.format(Number(v ?? 0))
const iso = (d: Date) => d.toLocaleDateString('sv-SE')
const fechaHora = (f: string | null) => (f ? new Date(f).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—')
const diaCorto = (f: string) => f.slice(8, 10) + '/' + f.slice(5, 7)
const rem = (n: number | null | undefined) => (n == null ? '—' : `R 0001-${String(n).padStart(8, '0')}`)
const comp = (c: { tipo: string; letra: string | null; numero: number }) => `${c.tipo === 'nc' ? 'NC' : 'F'} ${c.letra ?? ''} 0039-${String(c.numero).padStart(8, '0')}`

const RANGOS = [7, 15, 30, 60] as const

function clasificar(p: PedidoCruce): Fila {
  const validos = p.comprobantes.filter((c) => !c.anulado)
  const neto = validos.reduce((a, c) => a + (c.tipo === 'nc' ? -c.total : c.total), 0)
  const facturas = validos.filter((c) => c.tipo === 'factura')
  const remitoOk = p.remitos.find((r) => !r.anulado)
  const total = Number(p.total ?? 0)
  const dias = p.pagado_at ? Math.max(0, Math.floor((Date.now() - new Date(p.pagado_at).getTime()) / 86400000)) : 0
  let est: Estado
  let motivo = ''
  if (p.estado === 'cancelled') est = facturas.length && Math.abs(neto) >= 1 ? 'cancelado_facturado' : 'cancelado'
  else if (facturas.length) est = 'facturado'
  else if (remitoOk) est = 'remito_sin_factura'
  else {
    est = 'sin_remito'
    if (!p.op) motivo = 'No entró a Dragon'
    else if (p.op.remito == null) motivo = 'Dragon no generó el remito'
    else if (p.remitos.some((r) => r.anulado)) motivo = `${rem(p.op.remito)} anulado`
    else motivo = `${rem(p.op.remito)} no está en la réplica`
  }
  return {
    ...p, est, motivo, validos, neto, dias,
    remito: remitoOk?.numero ?? p.op?.remito ?? facturas[0]?.remito ?? null,
    diferencia: facturas.length ? neto - total : 0,
    refacturado: p.comprobantes.length > 1,
  }
}

const PESTANAS = [
  { id: 'sin_remito', texto: 'Sin remito', icono: ClipboardX },
  { id: 'remito_sin_factura', texto: 'Remito sin factura', icono: FileClock },
  { id: 'diferencias', texto: 'Diferencias', icono: AlertTriangle },
  { id: 'refacturados', texto: 'Refacturados', icono: Repeat },
  { id: 'facturados', texto: 'Facturados', icono: FileCheck2 },
  { id: 'sin_pedido', texto: 'Facturas sin pedido', icono: Truck },
] as const
type Pestana = (typeof PESTANAS)[number]['id']

function Espera({ dias }: { dias: number }) {
  const c = dias >= 3 ? 'bg-red-500/15 text-red-500' : dias === 2 ? 'bg-amber-500/15 text-amber-500' : 'bg-emerald-500/15 text-emerald-500'
  return <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${c}`}>{dias === 0 ? 'hoy' : dias === 1 ? '1 día' : `${dias} días`}</span>
}

export default function CruceDragon() {
  const [dias, setDias] = useState<(typeof RANGOS)[number]>(15)
  const [datos, setDatos] = useState<Respuesta | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pestana, setPestana] = useState<Pestana>('sin_remito')
  const [busqueda, setBusqueda] = useState('')
  const [abierto, setAbierto] = useState<number | null>(null)
  const [items, setItems] = useState<Item[]>([])

  const cargar = useCallback(async () => {
    if (!supabase) return
    setCargando(true)
    setError(null)
    try {
      const hoy = new Date()
      const { data, error: e } = await supabase.rpc('tn_cruce_dragon', {
        p_desde: iso(new Date(hoy.getTime() - (dias - 1) * 86400000)),
        p_hasta: iso(hoy),
      })
      if (e) throw new Error(e.message)
      setDatos(data as Respuesta)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar el cruce.')
    } finally {
      setCargando(false)
    }
  }, [dias])
  useEffect(() => { void cargar() }, [cargar])

  useEffect(() => {
    if (abierto == null || !supabase) { setItems([]); return }
    let vivo = true
    void supabase.from('tn_pedidos_items').select('linea,sku,nombre,variante,cantidad,precio').eq('pedido_id', abierto).order('linea')
      .then(({ data }) => { if (vivo) setItems((data as Item[] | null) ?? []) })
    return () => { vivo = false }
  }, [abierto])

  const filas = useMemo(() => (datos?.pedidos ?? []).map(clasificar), [datos])
  const grupos = useMemo(() => {
    const vivos = filas.filter((f) => f.est !== 'cancelado')
    const porEspera = (a: Fila, b: Fila) => (a.pagado_at ?? '').localeCompare(b.pagado_at ?? '')
    return {
      sin_remito: vivos.filter((f) => f.est === 'sin_remito').sort(porEspera),
      remito_sin_factura: vivos.filter((f) => f.est === 'remito_sin_factura').sort(porEspera),
      diferencias: vivos.filter((f) => f.est === 'cancelado_facturado' || (f.est === 'facturado' && Math.abs(f.diferencia) >= 1)),
      refacturados: vivos.filter((f) => f.est === 'facturado' && f.refacturado),
      facturados: vivos.filter((f) => f.est === 'facturado').sort((a, b) => {
        const ua = a.validos[a.validos.length - 1], ub = b.validos[b.validos.length - 1]
        return `${ub?.fecha}${ub?.hora}`.localeCompare(`${ua?.fecha}${ua?.hora}`)
      }),
    }
  }, [filas])
  const sinPedido = datos?.sin_pedido ?? []

  const q = busqueda.trim().toUpperCase()
  const coincide = (f: Fila) => !q || [String(f.numero), f.cliente, rem(f.remito), String(f.remito ?? ''), ...f.comprobantes.flatMap((c) => [comp(c), String(c.numero)])]
    .some((v) => String(v ?? '').toUpperCase().includes(q))
  const lista = pestana === 'sin_pedido' ? [] : grupos[pestana].filter(coincide)
  const listaSinPedido = sinPedido.filter((c) => !q || [comp(c), String(c.numero), c.cliente, rem(c.remito)].some((v) => String(v ?? '').toUpperCase().includes(q)))

  const suma = (xs: Fila[]) => xs.reduce((a, f) => a + Number(f.total ?? 0), 0)
  const vivos = filas.filter((f) => f.est !== 'cancelado')
  // Tarjetas (5) y solapas (6): once colores distintos en la pantalla
  const colores = coloresUnicos(['#8b5cf6', '#10b981', '#f59e0b', '#ef4444', '#0ea5e9', '#f43f5e', '#eab308', '#f97316', '#d946ef', '#22c55e', '#3b82f6'])
  const tarjetas = [
    { titulo: 'Pagados', valor: N0.format(vivos.length), pie: pesos(suma(vivos)), color: colores[0] },
    { titulo: 'Facturados', valor: N0.format(grupos.facturados.length), pie: pesos(suma(grupos.facturados)), color: colores[1] },
    { titulo: 'Remito sin factura', valor: N0.format(grupos.remito_sin_factura.length), pie: pesos(suma(grupos.remito_sin_factura)), color: colores[2] },
    { titulo: 'Sin remito', valor: N0.format(grupos.sin_remito.length), pie: pesos(suma(grupos.sin_remito)), color: colores[3] },
    { titulo: 'A revisar', valor: N0.format(grupos.diferencias.length + sinPedido.length), pie: 'diferencias y facturas sueltas', color: colores[4] },
  ]
  const cuenta: Record<Pestana, number> = {
    sin_remito: grupos.sin_remito.length, remito_sin_factura: grupos.remito_sin_factura.length, diferencias: grupos.diferencias.length,
    refacturados: grupos.refacturados.length, facturados: grupos.facturados.length, sin_pedido: sinPedido.length,
  }

  async function exportar() {
    const XLSX = await import('xlsx')
    const wb = XLSX.utils.book_new()
    const ESTADO: Record<Estado, string> = {
      sin_remito: 'Sin remito', remito_sin_factura: 'Remito sin factura', facturado: 'Facturado',
      cancelado_facturado: 'Cancelado con factura', cancelado: 'Cancelado',
    }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas.map((f) => ({
      Pedido: f.numero, Pagado: f.pagado_at ? new Date(f.pagado_at).toLocaleString('es-AR') : '', Cliente: f.cliente ?? '',
      'Medio de pago': f.medio_pago ?? '', 'Total Tiendanube': Number(f.total ?? 0), Estado: ESTADO[f.est], Motivo: f.motivo,
      Remito: f.remito == null ? '' : rem(f.remito), Comprobantes: f.comprobantes.map((c) => `${comp(c)}${c.anulado ? ' (anulado)' : ''}`).join(', '),
      'Neto Dragon': f.validos.length ? f.neto : '', Diferencia: f.validos.length ? Math.round(f.diferencia * 100) / 100 : '',
      'Días de espera': f.est === 'sin_remito' || f.est === 'remito_sin_factura' ? f.dias : '',
    }))), 'Pedidos')
    if (sinPedido.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sinPedido.map((c) => ({
      Comprobante: comp(c), Fecha: c.fecha, Hora: c.hora ?? '', Cliente: c.cliente ?? '', Total: c.tipo === 'nc' ? -c.total : c.total, Remito: c.remito == null ? '' : rem(c.remito),
    }))), 'Facturas sin pedido')
    XLSX.writeFile(wb, `cruce_tiendanube_dragon_${iso(new Date())}.xlsx`)
  }

  const th = 'px-3 py-2'
  const cabecera: Record<Pestana, string[]> = {
    sin_remito: ['Pedido', 'Pagado', 'Cliente', 'Medio', 'Motivo', 'Total', 'Espera'],
    remito_sin_factura: ['Pedido', 'Pagado', 'Cliente', 'Remito', 'Medio', 'Total', 'Espera'],
    diferencias: ['Pedido', 'Cliente', 'Remito', 'Comprobantes', 'Tiendanube', 'Dragon', 'Diferencia'],
    refacturados: ['Pedido', 'Cliente', 'Remito', 'Comprobantes', 'Tiendanube', 'Dragon', 'Estado'],
    facturados: ['Pedido', 'Cliente', 'Remito', 'Factura', 'Facturado', 'Total', 'Cruce'],
    sin_pedido: ['Comprobante', 'Fecha', 'Cliente', 'Remito', 'Total'],
  }

  function celdas(f: Fila) {
    const mono = 'whitespace-nowrap px-3 py-2 font-mono text-xs text-ink'
    const cli = <td className="max-w-[12rem] truncate px-3 py-2 text-ink">{f.cliente ?? '—'}</td>
    const pagado = <td className="whitespace-nowrap px-3 py-2 text-sub">{fechaHora(f.pagado_at)}</td>
    const total = <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-ink">{pesos(f.total)}</td>
    const comps = <td className="max-w-[16rem] px-3 py-2 font-mono text-xs text-ink">{f.comprobantes.map((c) => (
      <span key={`${c.tipo}${c.numero}`} className={`mr-2 inline-block whitespace-nowrap ${c.anulado ? 'text-sub line-through' : c.tipo === 'nc' ? 'text-red-500' : ''}`}>{comp(c)}</span>))}</td>
    const dif = (v: number) => <span className={`font-semibold tabular-nums ${Math.abs(v) < 1 ? 'text-emerald-500' : 'text-red-500'}`}>{Math.abs(v) < 1 ? 'OK' : `${v > 0 ? '+' : '−'} ${pesos(Math.abs(v))}`}</span>
    switch (pestana) {
      case 'sin_remito':
        return <>{pagado}{cli}<td className="px-3 py-2 text-sub">{f.medio_pago ?? '—'}</td><td className="whitespace-nowrap px-3 py-2 text-red-500">{f.motivo}</td>{total}<td className="px-3 py-2"><Espera dias={f.dias} /></td></>
      case 'remito_sin_factura':
        return <>{pagado}{cli}<td className={mono}>{rem(f.remito)}</td><td className="px-3 py-2 text-sub">{f.medio_pago ?? '—'}</td>{total}<td className="px-3 py-2"><Espera dias={f.dias} /></td></>
      case 'diferencias':
        return <>{cli}<td className={mono}>{rem(f.remito)}</td>{comps}{total}<td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink">{pesos(f.neto)}</td>
          <td className="whitespace-nowrap px-3 py-2 text-right">{f.est === 'cancelado_facturado' ? <span className="font-semibold text-red-500">Cancelado en TN</span> : dif(f.diferencia)}</td></>
      case 'refacturados':
        return <>{cli}<td className={mono}>{rem(f.remito)}</td>{comps}{total}<td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink">{pesos(f.neto)}</td><td className="px-3 py-2 text-right">{dif(f.diferencia)}</td></>
      default: {
        const u = f.validos.filter((c) => c.tipo === 'factura').pop()
        return <>{cli}<td className={mono}>{rem(f.remito)}</td><td className={mono}>{u ? comp(u) : '—'}</td>
          <td className="whitespace-nowrap px-3 py-2 text-sub">{u ? `${diaCorto(u.fecha)} ${u.hora?.slice(0, 5) ?? ''}` : '—'}</td>{total}<td className="px-3 py-2 text-right">{dif(f.diferencia)}</td></>
      }
    }
  }

  return (
    <div className="space-y-4 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-1">
            {RANGOS.map((d) => (
              <button key={d} type="button" onClick={() => setDias(d)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${dias === d ? 'bg-violet-600 text-white' : 'text-sub hover:bg-surface2'}`}>
                {d} días
              </button>
            ))}
          </div>
          <p className="text-xs text-sub">
            Pedidos pagados en el rango · Dragon 9 de Julio (remitos R 0001, facturas PV 39)
            {datos?.sync?.ultima_at && ` · copiado ${new Date(datos.sync.ultima_at).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}`}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => void cargar()} disabled={cargando}
            className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-sm font-semibold text-ink shadow-soft transition hover:bg-surface2 disabled:opacity-60">
            <RefreshCw size={15} aria-hidden className={cargando ? 'animate-spin' : ''} /> Recargar
          </button>
          <button onClick={() => void exportar()} disabled={!datos}
            className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-sm font-semibold text-ink shadow-soft transition hover:bg-surface2 disabled:opacity-60">
            <Download size={15} aria-hidden /> Excel
          </button>
        </div>
      </div>

      {error && <p role="alert" className="rounded-xl border border-brand-600/30 bg-brand-600/10 p-3 text-sm text-brand-400">{error}</p>}
      {cargando && !datos && (
        <p className="flex items-center gap-2 rounded-xl border border-line bg-surface p-4 text-sm text-sub">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Cruzando pedidos con Dragon…
        </p>
      )}

      {datos && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
            {tarjetas.map((x) => (
              <div key={x.titulo} className="rounded-2xl border border-line bg-surface p-3">
                <p className="flex items-center gap-1.5 text-xs text-sub"><span className="h-2 w-2 rounded-full" style={{ background: x.color }} aria-hidden /> {x.titulo}</p>
                <p className="mt-1 font-display text-2xl font-semibold text-ink">{x.valor}</p>
                <p className="text-[11px] text-sub/70">{x.pie}</p>
              </div>
            ))}
          </div>

          <div className="min-w-0 rounded-2xl border border-line bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-3">
              <div className="flex flex-wrap gap-1">
                {PESTANAS.map((p, i) => {
                  const Icono = p.icono
                  const activo = pestana === p.id
                  return (
                    <button key={p.id} type="button" onClick={() => { setPestana(p.id); setAbierto(null) }}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${activo ? 'border-transparent bg-violet-600 text-white' : 'border-line text-sub hover:bg-surface2'}`}>
                      <Icono size={13} aria-hidden style={activo ? undefined : { color: colores[5 + i] }} />
                      {p.texto} · {N0.format(cuenta[p.id])}
                    </button>
                  )
                })}
              </div>
              <div className="relative w-full sm:w-64">
                <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sub" />
                <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Pedido, remito, factura, cliente…" aria-label="Buscar en el cruce"
                  className="h-10 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm text-ink outline-none placeholder:text-sub/70 focus-visible:border-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500/40" />
              </div>
            </div>
            <div className="max-h-[36rem] overflow-auto">
              <table className="w-full min-w-[46rem] text-sm">
                <thead className="sticky top-0 bg-surface text-left text-[11px] uppercase tracking-wide text-sub">
                  <tr>{cabecera[pestana].map((h, i) => <th key={h} className={`${th} ${i >= cabecera[pestana].length - 2 && pestana !== 'sin_pedido' ? 'text-right' : ''}`}>{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {pestana === 'sin_pedido'
                    ? listaSinPedido.map((c) => (
                      <tr key={`${c.tipo}${c.numero}`}>
                        <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-ink">{comp(c)}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-sub">{diaCorto(c.fecha)} {c.hora?.slice(0, 5)}</td>
                        <td className="max-w-[14rem] truncate px-3 py-2 text-ink">{c.cliente || '—'}</td>
                        <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-ink">{rem(c.remito)}</td>
                        <td className="whitespace-nowrap px-3 py-2 tabular-nums text-ink">{pesos(c.tipo === 'nc' ? -c.total : c.total)}</td>
                      </tr>
                    ))
                    : lista.map((f) => (
                      <Fragment key={f.id}>
                        <tr onClick={() => setAbierto(abierto === f.id ? null : f.id)} className="cursor-pointer hover:bg-surface2">
                          <td className="px-3 py-2 font-semibold text-ink">
                            <span className="inline-flex items-center gap-1">
                              <ChevronDown size={13} aria-hidden className={`text-sub transition ${abierto === f.id ? 'rotate-180' : ''}`} />#{f.numero}
                            </span>
                          </td>
                          {celdas(f)}
                        </tr>
                        {abierto === f.id && (
                          <tr>
                            <td colSpan={cabecera[pestana].length} className="bg-surface2 px-6 py-2">
                              {items.length === 0 ? <p className="text-sub">Cargando…</p> : (
                                <ul className="space-y-1">
                                  {items.map((i) => (
                                    <li key={i.linea} className="flex justify-between gap-3">
                                      <span className="min-w-0 truncate text-ink">{i.nombre}{i.variante && <span className="text-sub"> · {i.variante}</span>}{i.sku && <span className="text-sub/70"> · {i.sku}</span>}</span>
                                      <span className="shrink-0 tabular-nums text-sub">{N0.format(Number(i.cantidad ?? 0))} × {pesos(i.precio)}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                              <p className="mt-2 text-xs text-sub">
                                {f.medio_pago ?? '—'} · pagado {fechaHora(f.pagado_at)}
                                {f.op ? ` · entró a Dragon ${diaCorto(f.op.fecha)} ${f.op.hora ?? ''}` : ' · no entró a Dragon'}
                              </p>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                </tbody>
              </table>
              {(pestana === 'sin_pedido' ? listaSinPedido.length : lista.length) === 0 && (
                <p className="px-4 py-8 text-center text-sm text-sub">{q ? 'Nada coincide con la búsqueda.' : 'Nada pendiente en esta solapa.'}</p>
              )}
            </div>
          </div>
          <p className="text-[11px] text-sub/70">
            Espera desde el pago: verde 0-1 día, ámbar 2, rojo 3 o más. La factura se une al pedido por el remito que factura o por el número de operación del pago en sus observaciones.
          </p>
        </>
      )}
    </div>
  )
}
