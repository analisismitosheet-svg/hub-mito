import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CalendarDays, ChevronDown, Eraser, FileSpreadsheet, Filter, Loader2, MapPin, Package, Receipt, RefreshCw, Search,
  ShoppingBag, Store, Truck, Users, Wallet,
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { coloresUnicos } from '@/lib/coloresUnicos'
import FiltroDesplegable from '@/components/reparto/FiltroDesplegable'
import { cargarOpciones, esProvMito, type Opciones } from '@/lib/reparto'

/**
 * Ventas web > pestaña Ventas.
 *
 * Todo sale de la RPC tn_ventas_filtrado(desde, hasta, filtros) (sql/tiendanube_filtros.sql), que filtra
 * y agrupa en la base. Filtros como los del Reparto manual:
 *   · del pedido (Tiendanube): estado, provincia, ciudad, tipo / opción / estado de envío, envío gratis
 *     o cobrado, medio y método de pago, cuotas, canal, origen del tráfico (utm) y cupón;
 *   · del artículo (maestro public.articulos): MITO / Marcas, proveedor, material, temporada, año,
 *     línea, familia, grupo y texto.
 * Con un filtro de artículo, el monto de cada pedido es solo lo de esos artículos.
 * Los nombres de proveedor, línea, grupo… salen del Puente (GET /api/sql/reparto); si no contesta, van los códigos.
 * Tocar una fila de un cuadro filtra por ese valor (como en Power BI).
 */

interface Grupo { nombre: string | number; pedidos: number; facturado: number; unidades?: number }
interface Totales {
  pedidos: number; vendidos: number; facturado: number; unidades: number; envios: number; descuentos: number
  pendientes: number; cancelados: number; envio_gratis: number; con_envio: number; retiros: number
  con_cupon: number; clientes: number; provincias: number
}
interface Pedido {
  id: number; numero: number | null; creado_at: string; estado: string | null; estado_pago: string | null
  estado_envio: string | null; total: number | null; monto: number | null; envio: number | null
  medio_pago: string | null; metodo_pago: string | null; cuotas: number | null; envio_tipo: string | null
  envio_opcion: string | null; canal: string | null; utm_source: string | null; cupon: string | null
  cliente: string | null; provincia: string | null; ciudad: string | null; unidades: number | null
}
type ClaveLista =
  | 'provincia' | 'ciudad' | 'envio_tipo' | 'envio_opcion' | 'estado_envio' | 'medio_pago' | 'metodo_pago' | 'cuotas' | 'canal' | 'utm'
  | 'prov' | 'mat' | 'temp' | 'anio' | 'linea' | 'flia' | 'grupo'
interface Resumen {
  filtro_articulo: boolean
  totales: Totales
  por_dia: { dia: string; pedidos: number; facturado: number }[]
  por_hora: Grupo[]; por_dia_semana: Grupo[]
  por_medio: Grupo[]; por_metodo: Grupo[]; por_cuotas: Grupo[]
  por_envio: Grupo[]; por_envio_tipo: Grupo[]; por_estado_envio: Grupo[]
  por_provincia: Grupo[]; por_ciudad: Grupo[]; por_canal: Grupo[]; por_utm: Grupo[]; por_cupon: Grupo[]
  por_prov: Grupo[]; por_linea: Grupo[]; por_grupo: Grupo[]; por_mat: Grupo[]; por_temp: Grupo[]; por_flia: Grupo[]
  top_productos: { nombre: string | null; sku: string | null; unidades: number; facturado: number }[]
  pedidos: Pedido[]
  opciones: Record<ClaveLista, string[]>
}
interface Item { linea: number; sku: string | null; nombre: string | null; variante: string | null; cantidad: number | null; precio: number | null }

type Estado = 'vendidos' | 'pendientes' | 'cancelados' | 'todos'
type TresVias = '' | 'con' | 'sin'
type CostoEnvio = '' | 'gratis' | 'cobrado'
type Origen = '' | 'MITO' | 'MARCAS'

const PESOS = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 })
const N0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const pesos = (v: number | null | undefined) => PESOS.format(Number(v ?? 0))
const iso = (d: Date) => d.toLocaleDateString('sv-SE')
const diaCorto = (f: string) => f.slice(8, 10) + '/' + f.slice(5, 7)

const ESTADO_PAGO: Record<string, string> = {
  paid: 'Pagado', pending: 'Pendiente', authorized: 'Autorizado', refunded: 'Devuelto',
  voided: 'Anulado', abandoned: 'Abandonado', partially_paid: 'Pago parcial', partially_refunded: 'Devuelto parcial',
}
/** Textos de los códigos de Tiendanube */
const TEXTO: Partial<Record<ClaveLista, Record<string, string>>> = {
  envio_tipo: { ship: 'Envío a domicilio', pickup: 'Retiro' },
  estado_envio: { unpacked: 'Sin empaquetar', unshipped: 'Sin enviar / por retirar', shipped: 'Enviado', delivered: 'Entregado', fulfilled: 'Entregado' },
  metodo_pago: { debit_card: 'Débito', credit_card: 'Crédito', custom: 'Transferencia / a convenir', wallet: 'Dinero en cuenta (MP)', ticket: 'Efectivo (ticket)', redirect: 'Otro (redirección)' },
  canal: { mobile: 'Celular', store: 'Computadora', api: 'API', form: 'Formulario', meli: 'Mercado Libre', pos: 'Punto de venta' },
}
const DIA_SEMANA = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
const textoDe = (k: ClaveLista, v: string) => TEXTO[k]?.[v] ?? (k === 'cuotas' && /^\d+$/.test(v) ? (v === '1' ? '1 pago' : `${v} cuotas`) : v)

const LISTAS_PEDIDO: { k: ClaveLista; titulo: string }[] = [
  { k: 'provincia', titulo: 'Provincia' },
  { k: 'ciudad', titulo: 'Ciudad' },
  { k: 'envio_tipo', titulo: 'Envío o retiro' },
  { k: 'envio_opcion', titulo: 'Opción de envío / local' },
  { k: 'estado_envio', titulo: 'Estado del envío' },
  { k: 'medio_pago', titulo: 'Medio de pago' },
  { k: 'metodo_pago', titulo: 'Forma de pago' },
  { k: 'cuotas', titulo: 'Cuotas' },
  { k: 'canal', titulo: 'Dispositivo' },
  { k: 'utm', titulo: 'Origen del tráfico (utm)' },
]
const LISTAS_ARTICULO: { k: ClaveLista; titulo: string; nombres?: keyof Opciones }[] = [
  { k: 'prov', titulo: 'ID proveedor descripción', nombres: 'prov' },
  { k: 'mat', titulo: 'Material', nombres: 'mat' },
  { k: 'temp', titulo: 'Temporada', nombres: 'temp' },
  { k: 'anio', titulo: 'Año' },
  { k: 'linea', titulo: 'Línea', nombres: 'linea' },
  { k: 'flia', titulo: 'Familia', nombres: 'flia' },
  { k: 'grupo', titulo: 'Grupo', nombres: 'grupo' },
]
const TODAS_LISTAS = [...LISTAS_PEDIDO, ...LISTAS_ARTICULO].map((l) => l.k)
const listasVacias = () => Object.fromEntries(TODAS_LISTAS.map((k) => [k, new Set<string>()])) as Record<ClaveLista, Set<string>>

const PRESETS = [
  { id: 'hoy', texto: 'Hoy' },
  { id: '7', texto: '7 días' },
  { id: 'mes', texto: 'Este mes' },
  { id: 'mesant', texto: 'Mes anterior' },
  { id: '90', texto: '90 días' },
] as const

function rangoDe(p: (typeof PRESETS)[number]['id']): [string, string] {
  const hoy = new Date()
  if (p === 'hoy') return [iso(hoy), iso(hoy)]
  if (p === '7') return [iso(new Date(hoy.getTime() - 6 * 86400000)), iso(hoy)]
  if (p === '90') return [iso(new Date(hoy.getTime() - 89 * 86400000)), iso(hoy)]
  if (p === 'mes') return [iso(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), iso(hoy)]
  return [iso(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1)), iso(new Date(hoy.getFullYear(), hoy.getMonth(), 0))]
}

/**
 * Tiendanube guarda el SKU de la variante como "COLOR-_-TALLE" (ej. "02-_-8"), sin el artículo.
 * El código del artículo va entre paréntesis al final del nombre ("CHANCLAS VANS ... (VS211404)").
 * SKU completo = ARTICULO-COLOR-TALLE (ej. "VS211404-02-8"); si falta algo se arma con lo que haya.
 */
function skuCompleto(sku: string | null, nombre: string | null): string {
  const art = (nombre ?? '').match(/\(([A-Za-z0-9][A-Za-z0-9.\-]*)\)\s*$/)?.[1]?.toUpperCase() ?? ''
  const crudo = (sku ?? '').trim()
  const partes = crudo.split('-').map((x) => x.trim()).filter((x) => x && x !== '_')
  if (!art) return crudo
  if (partes.length === 0) return art
  if (partes[0].toUpperCase() === art) return partes.join('-')
  return [art, ...partes].join('-')
}

/** Botonera de una sola opción (como «Todos / MITO / Marcas» del Reparto) */
function Segmentos<T extends string>({ titulo, valor, opciones, onChange }: { titulo: string; valor: T; opciones: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div>
      <p className="mb-1 h-4 text-[11px] font-medium uppercase tracking-wider text-sub/80">{titulo}</p>
      <div className="inline-flex overflow-hidden rounded-lg border border-line" role="radiogroup" aria-label={titulo}>
        {opciones.map(([v, t], i) => (
          <button key={t} type="button" role="radio" aria-checked={valor === v} onClick={() => onChange(v)}
            className={`h-9 px-3 text-xs ${valor === v ? 'bg-orange-500/15 font-semibold text-orange-300' : 'text-sub hover:text-ink'} ${i ? 'border-l border-line' : ''}`}>
            {t}
          </button>
        ))}
      </div>
    </div>
  )
}

export default function VentasResumen() {
  const [[desde, hasta], setRango] = useState<[string, string]>(() => rangoDe('mes'))
  const [estado, setEstado] = useState<Estado>('vendidos')
  const [listas, setListas] = useState<Record<ClaveLista, Set<string>>>(listasVacias)
  const [cupon, setCupon] = useState<TresVias>('')
  const [costoEnvio, setCostoEnvio] = useState<CostoEnvio>('')
  const [origen, setOrigen] = useState<Origen>('')
  const [art, setArt] = useState('')
  const [artAplicado, setArtAplicado] = useState('')
  const [verFiltros, setVerFiltros] = useState(true)

  const [resumen, setResumen] = useState<Resumen | null>(null)
  const [nombres, setNombres] = useState<Opciones | null>(null)
  const [actualizado, setActualizado] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busqueda, setBusqueda] = useState('')
  const [abierto, setAbierto] = useState<number | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [exportando, setExportando] = useState(false)

  // el texto del artículo se aplica al dejar de escribir
  useEffect(() => {
    const t = setTimeout(() => setArtAplicado(art.trim()), 500)
    return () => clearTimeout(t)
  }, [art])

  // Nombres de proveedor, material, línea… (Puente). Si no contesta quedan los códigos.
  useEffect(() => {
    let vivo = true
    cargarOpciones().then((r) => vivo && setNombres(r.opciones)).catch((e) => console.warn('[ventas web] nombres:', e))
    return () => { vivo = false }
  }, [])
  const mapaNombres = useMemo(() => {
    const m = {} as Record<string, Map<string, string>>
    for (const l of LISTAS_ARTICULO) {
      if (!l.nombres) continue
      m[l.k] = new Map((nombres?.[l.nombres] as { cod: string; nom: string }[] | undefined ?? []).map((o) => [o.cod.trim().toUpperCase(), o.nom]))
    }
    return m
  }, [nombres])
  const etiqueta = useCallback((k: ClaveLista, v: string) => {
    const nom = mapaNombres[k]?.get(v.trim().toUpperCase())
    return nom ? `${v} ${nom}` : textoDe(k, v)
  }, [mapaNombres])

  const filtros = useMemo(() => {
    const f: Record<string, unknown> = { estado }
    for (const k of TODAS_LISTAS) if (listas[k].size) f[k] = [...listas[k]]
    if (cupon) f.cupon = cupon
    if (costoEnvio) f.costo_envio = costoEnvio
    if (origen) f.origen = origen
    if (artAplicado) f.art = artAplicado
    return f
  }, [estado, listas, cupon, costoEnvio, origen, artAplicado])

  const pedidoN = useRef(0)
  const cargar = useCallback(async () => {
    if (!supabase || !desde || !hasta || hasta < desde) return
    const n = ++pedidoN.current
    setCargando(true)
    setError(null)
    try {
      const [r, s] = await Promise.all([
        supabase.rpc('tn_ventas_filtrado', { p_desde: desde, p_hasta: hasta, p_filtros: filtros }),
        supabase.from('tn_sync').select('ultima_at').maybeSingle(),
      ])
      if (n !== pedidoN.current) return // llegó una respuesta vieja
      if (r.error) throw new Error(r.error.message)
      setResumen(r.data as Resumen)
      setActualizado((s.data as { ultima_at: string | null } | null)?.ultima_at ?? null)
    } catch (e) {
      if (n === pedidoN.current) setError(e instanceof Error ? e.message : 'No se pudieron cargar las ventas web.')
    } finally {
      if (n === pedidoN.current) setCargando(false)
    }
  }, [desde, hasta, filtros])
  useEffect(() => { void cargar() }, [cargar])

  useEffect(() => {
    if (abierto == null || !supabase) { setItems([]); return }
    let vivo = true
    void supabase
      .from('tn_pedidos_items')
      .select('linea,sku,nombre,variante,cantidad,precio')
      .eq('pedido_id', abierto)
      .order('linea')
      .then(({ data }) => { if (vivo) setItems((data as Item[] | null) ?? []) })
    return () => { vivo = false }
  }, [abierto])

  const opcionesDe = (k: ClaveLista) => {
    const base = resumen?.opciones?.[k] ?? []
    // con MITO o Marcas elegido, el proveedor muestra solo los de ese lado
    const lista = k === 'prov' && origen ? base.filter((c) => (origen === 'MITO') === esProvMito(c)) : base
    // lo elegido que no está en el rango sigue apareciendo para poder sacarlo
    const extra = [...listas[k]].filter((v) => v !== '\u0000' && !lista.includes(v))
    return [...lista, ...extra].map((v) => ({ id: v, label: etiqueta(k, v) }))
  }
  const setLista = (k: ClaveLista, s: Set<string>) => setListas((p) => ({ ...p, [k]: s }))
  /** Tocar una fila de un cuadro: filtra solo por ese valor (otra vez = lo saca) */
  const alternar = (k: ClaveLista, v: string) => setListas((p) => {
    const ya = p[k].size === 1 && p[k].has(v)
    return { ...p, [k]: ya ? new Set<string>() : new Set([v]) }
  })
  const limpiar = () => { setListas(listasVacias()); setCupon(''); setCostoEnvio(''); setOrigen(''); setArt(''); setArtAplicado(''); setEstado('vendidos') }

  const activos = [
    ...TODAS_LISTAS.filter((k) => listas[k].size).map((k) => {
      const titulo = [...LISTAS_PEDIDO, ...LISTAS_ARTICULO].find((l) => l.k === k)!.titulo
      const vs = [...listas[k]]
      return { id: k, texto: `${titulo}: ${vs.includes('\u0000') ? 'ninguno' : vs.length === 1 ? etiqueta(k, vs[0]) : `${vs.length} elegidos`}`, sacar: () => setLista(k, new Set()) }
    }),
    ...(estado !== 'vendidos' ? [{ id: 'estado', texto: `Estado: ${{ pendientes: 'pendientes', cancelados: 'cancelados', todos: 'todos', vendidos: '' }[estado]}`, sacar: () => setEstado('vendidos') }] : []),
    ...(cupon ? [{ id: 'cupon', texto: cupon === 'con' ? 'Con cupón' : 'Sin cupón', sacar: () => setCupon('') }] : []),
    ...(costoEnvio ? [{ id: 'costo', texto: costoEnvio === 'gratis' ? 'Envío gratis' : 'Envío cobrado', sacar: () => setCostoEnvio('') }] : []),
    ...(origen ? [{ id: 'origen', texto: origen === 'MITO' ? 'Artículos MITO' : 'Marcas', sacar: () => setOrigen('') }] : []),
    ...(artAplicado ? [{ id: 'art', texto: `Artículo: «${artAplicado}»`, sacar: () => { setArt(''); setArtAplicado('') } }] : []),
  ]

  /**
   * Excel de artículos vendidos con los filtros, por SKU completo (artículo+color+talle).
   * Hoja 1 agrupada por SKU (con proveedor, línea, grupo…), hoja 2 con cada renglón de pedido.
   */
  async function bajarExcel() {
    if (!supabase || exportando) return
    setExportando(true)
    setError(null)
    try {
      const { data, error: e } = await supabase.rpc('tn_ventas_lineas', { p_desde: desde, p_hasta: hasta, p_filtros: filtros })
      if (e) throw new Error(e.message)
      type Fila = [number | null, string, string | null, string | null, string | null, string | null, string | null,
        string | null, string | null, string | null, number | null, number | null,
        string | null, string | null, string | null, string | null, string | null, string | null, number | null, string | null, string | null]
      const lineas = (data as Fila[] | null) ?? []
      if (lineas.length === 0) { setError('No hay artículos con esos filtros en el rango elegido.'); return }
      const nom = (k: ClaveLista, v: string | null) => (v ? etiqueta(k, v) : '')

      const porSku = new Map<string, { completo: string; sku: string; nombre: string; variante: string; l: Fila; unidades: number; venta: number; pedidos: Set<number> }>()
      for (const l of lineas) {
        const completo = skuCompleto(l[7], l[8])
        const clave = `${completo}|${l[8] ?? ''}|${l[9] ?? ''}`
        const g = porSku.get(clave) ?? { completo, sku: l[7] ?? '', nombre: l[8] ?? '', variante: l[9] ?? '', l, unidades: 0, venta: 0, pedidos: new Set<number>() }
        const cant = Number(l[10] ?? 0)
        g.unidades += cant
        g.venta += cant * Number(l[11] ?? 0)
        g.pedidos.add(l[0] ?? 0)
        porSku.set(clave, g)
      }
      const dims = (l: Fila) => ({
        Artículo: l[12] ?? '', Proveedor: nom('prov', l[13]), Línea: nom('linea', l[14]), Grupo: nom('grupo', l[15]),
        Material: nom('mat', l[16]), Temporada: nom('temp', l[17]), Año: l[18] ?? '', Familia: nom('flia', l[19]),
      })
      const hoja1 = [...porSku.values()]
        .sort((a, b) => b.unidades - a.unidades || a.completo.localeCompare(b.completo))
        .map((g) => ({
          'SKU completo': g.completo, SKU: g.sku, Producto: g.nombre, Variante: g.variante, ...dims(g.l),
          Unidades: g.unidades, Pedidos: g.pedidos.size, 'Venta $': Math.round(g.venta), 'Precio prom.': g.unidades ? Math.round(g.venta / g.unidades) : '',
        }))
      const hoja2 = lineas.map((l) => ({
        Fecha: new Date(l[1]).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }),
        Pedido: l[0] ?? '', Cliente: l[2] ?? '', Provincia: l[3] ?? '', Ciudad: l[4] ?? '', 'Envío / retiro': l[5] ?? '', 'Medio de pago': l[6] ?? '',
        'SKU completo': skuCompleto(l[7], l[8]), SKU: l[7] ?? '', Producto: l[8] ?? '', Variante: l[9] ?? '', ...dims(l),
        Cantidad: Number(l[10] ?? 0), 'Precio $': Number(l[11] ?? 0), 'Subtotal $': Number(l[10] ?? 0) * Number(l[11] ?? 0),
      }))
      const hoja3 = (resumen?.pedidos ?? []).map((p) => ({
        Fecha: new Date(p.creado_at).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }),
        Pedido: p.numero ?? '', Cliente: p.cliente ?? '', Provincia: p.provincia ?? '', Ciudad: p.ciudad ?? '',
        'Envío o retiro': textoDe('envio_tipo', p.envio_tipo ?? ''), 'Opción de envío': p.envio_opcion ?? '', 'Estado del envío': textoDe('estado_envio', p.estado_envio ?? ''),
        'Costo envío $': Number(p.envio ?? 0), 'Medio de pago': p.medio_pago ?? '', 'Forma de pago': textoDe('metodo_pago', p.metodo_pago ?? ''), Cuotas: p.cuotas ?? '',
        Dispositivo: textoDe('canal', p.canal ?? ''), Origen: p.utm_source ?? '', Cupón: p.cupon ?? '',
        Estado: p.estado === 'cancelled' ? 'Cancelado' : ESTADO_PAGO[p.estado_pago ?? ''] ?? p.estado_pago ?? '',
        Unidades: Number(p.unidades ?? 0), 'Total pedido $': Number(p.total ?? 0), ...(resumen?.filtro_articulo ? { 'Artículos filtrados $': Number(p.monto ?? 0) } : {}),
      }))
      const XLSX = await import('xlsx')
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hoja1), 'Por SKU')
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hoja2), 'Detalle por pedido')
      if (hoja3.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hoja3), 'Pedidos')
      XLSX.writeFile(wb, `ventas-web-${desde}_a_${hasta}${activos.length ? '-filtrado' : ''}.xlsx`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo armar el Excel.')
    } finally {
      setExportando(false)
    }
  }

  const pedidos = resumen?.pedidos ?? []
  const q = busqueda.trim().toUpperCase()
  const visibles = useMemo(() => (!q ? pedidos : pedidos.filter((p) =>
    [String(p.numero ?? ''), p.cliente, p.medio_pago, p.envio_opcion, p.provincia, p.ciudad, p.cupon, ESTADO_PAGO[p.estado_pago ?? ''] ?? p.estado_pago]
      .some((v) => String(v ?? '').toUpperCase().includes(q)))), [pedidos, q])

  const t = resumen?.totales
  const conArt = !!resumen?.filtro_articulo
  const colores = coloresUnicos(['#10b981', '#0ea5e9', '#a855f7', '#f97316', '#eab308', '#ec4899', '#14b8a6', '#6366f1'])
  const tarjetas = t ? [
    { titulo: conArt ? 'Venta de esos artículos' : 'Facturado', valor: pesos(t.facturado), pie: conArt ? 'cantidad × precio de los artículos filtrados' : `envíos ${pesos(t.envios)} · descuentos ${pesos(t.descuentos)}`, icono: Wallet },
    { titulo: estado === 'vendidos' ? 'Pedidos vendidos' : 'Pedidos', valor: N0.format(t.vendidos), pie: `${N0.format(t.pedidos)} en total · ${N0.format(t.pendientes)} pendientes · ${N0.format(t.cancelados)} cancelados`, icono: ShoppingBag },
    { titulo: 'Ticket promedio', valor: pesos(t.vendidos ? t.facturado / t.vendidos : 0), pie: conArt ? 'venta de esos artículos / pedidos' : 'facturado / pedidos', icono: Receipt },
    { titulo: 'Unidades', valor: N0.format(t.unidades), pie: t.vendidos ? `${(t.unidades / t.vendidos).toFixed(1).replace('.', ',')} por pedido` : '—', icono: Package },
    { titulo: 'Envíos a domicilio', valor: N0.format(t.con_envio), pie: `${N0.format(t.envio_gratis)} con envío gratis · cobrado ${pesos(t.envios)}`, icono: Truck },
    { titulo: 'Retiros en local', valor: N0.format(t.retiros), pie: t.vendidos ? `${Math.round((t.retiros / t.vendidos) * 100)} % de los pedidos` : '—', icono: Store },
    { titulo: 'Clientes', valor: N0.format(t.clientes), pie: `${N0.format(t.con_cupon)} pedidos con cupón`, icono: Users },
    { titulo: 'Provincias', valor: N0.format(t.provincias), pie: 'con al menos un pedido', icono: MapPin },
  ].map((x, i) => ({ ...x, color: colores[i] })) : []
  const maxDia = Math.max(1, ...(resumen?.por_dia ?? []).map((d) => d.facturado))

  /** Cuadro de un corte. Con clave, tocar una fila filtra por ese valor. */
  const cuadro = (titulo: string, filas: Grupo[] = [], clave?: ClaveLista, opts: { max?: number; texto?: (v: string) => string; unidades?: boolean } = {}) => {
    const total = filas.reduce((a, g) => a + Number(g.facturado ?? 0), 0) || 1
    const max = Math.max(1, ...filas.map((g) => Number(g.facturado ?? 0)))
    return (
      <div className="min-w-0 rounded-2xl border border-line bg-surface p-3">
        <p className="mb-2 flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wide text-sub">
          <span>{titulo}</span>
          {clave && listas[clave].size > 0 && (
            <button type="button" onClick={() => setLista(clave, new Set())} title="Sacar este filtro" className="inline-flex items-center gap-1 normal-case text-orange-300">
              <Eraser size={12} aria-hidden /> filtrado
            </button>
          )}
        </p>
        {filas.length === 0 ? <p className="text-sm text-sub">Sin ventas.</p> : (
          <ul className={`space-y-1 overflow-y-auto pr-1 text-sm ${opts.max ? '' : 'max-h-72'}`}>
            {filas.slice(0, opts.max ?? 200).map((g) => {
              const v = String(g.nombre)
              const texto = opts.texto ? opts.texto(v) : clave ? etiqueta(clave, v) : v
              const elegido = !!clave && listas[clave].has(v)
              const cont = (
                <>
                  <span className="absolute inset-y-0 left-0 rounded-md bg-violet-500/10" style={{ width: `${(Number(g.facturado ?? 0) / max) * 100}%` }} aria-hidden />
                  <span className="relative truncate text-ink" title={texto}>{texto}</span>
                  <span className="relative shrink-0 tabular-nums text-sub">
                    {opts.unidades && g.unidades != null ? `${N0.format(g.unidades)} u · ` : ''}{N0.format(g.pedidos)} ped · <span className="font-semibold text-ink">{pesos(g.facturado)}</span>
                    <span className="ml-1 text-[11px] text-sub/70">{Math.round((Number(g.facturado ?? 0) / total) * 100)}%</span>
                  </span>
                </>
              )
              return (
                <li key={v}>
                  {clave ? (
                    <button type="button" onClick={() => alternar(clave, v)} title={elegido ? 'Sacar el filtro' : 'Filtrar por esto'}
                      className={`relative flex w-full items-baseline justify-between gap-2 rounded-md px-1.5 py-0.5 text-left hover:bg-surface2 ${elegido ? 'ring-1 ring-orange-500/60' : ''}`}>
                      {cont}
                    </button>
                  ) : <div className="relative flex items-baseline justify-between gap-2 px-1.5 py-0.5">{cont}</div>}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    )
  }

  return (
    <>
      <header className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">Ventas web</h1>
          <p className="text-sm text-sub">
            Tienda Tiendanube
            {actualizado && ` · copiado ${new Date(actualizado).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })} (cada 20 min)`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void bajarExcel()} disabled={exportando || !resumen}
            title="Artículos vendidos con los filtros, por SKU completo, más el detalle y los pedidos"
            className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink shadow-soft transition hover:bg-surface2 disabled:opacity-60">
            {exportando ? <Loader2 size={15} aria-hidden className="animate-spin" /> : <FileSpreadsheet size={15} aria-hidden className="text-emerald-500" />} Excel
          </button>
          <button type="button" onClick={() => void cargar()} disabled={cargando}
            className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink shadow-soft transition hover:bg-surface2 disabled:opacity-60">
            <RefreshCw size={15} aria-hidden className={cargando ? 'animate-spin' : ''} /> Recargar
          </button>
        </div>
      </header>

      {/* Rango */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-1">
          {PRESETS.map((p) => {
            const [d, h] = rangoDe(p.id)
            const activo = d === desde && h === hasta
            return (
              <button key={p.id} type="button" onClick={() => setRango([d, h])}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${activo ? 'bg-violet-600 text-white' : 'text-sub hover:bg-surface2'}`}>
                {p.texto}
              </button>
            )
          })}
        </div>
        <label className="flex items-center gap-1.5 text-sm text-sub">
          <CalendarDays size={15} aria-hidden />
          <input type="date" value={desde} max={hasta} onChange={(e) => e.target.value && setRango([e.target.value, hasta])}
            aria-label="Desde" className="h-9 rounded-lg border border-line bg-surface px-2 text-sm text-ink" />
          a
          <input type="date" value={hasta} min={desde} onChange={(e) => e.target.value && setRango([desde, e.target.value])}
            aria-label="Hasta" className="h-9 rounded-lg border border-line bg-surface px-2 text-sm text-ink" />
        </label>
        {cargando && resumen && <Loader2 size={16} className="animate-spin text-sub" aria-label="Actualizando" />}
      </div>

      {/* Filtros (como los del Reparto manual) */}
      <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={() => setVerFiltros((v) => !v)} aria-expanded={verFiltros}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
            <Filter size={15} aria-hidden className="text-orange-400" /> Filtros
            {activos.length > 0 && <span className="rounded-full bg-orange-500/15 px-2 text-xs text-orange-300">{activos.length}</span>}
            <ChevronDown size={15} aria-hidden className={`text-sub transition ${verFiltros ? 'rotate-180' : ''}`} />
          </button>
          {activos.length > 0 && <button type="button" className="text-xs text-sky-400" onClick={limpiar}>Limpiar todos los filtros</button>}
        </div>
        {activos.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {activos.map((a) => (
              <button key={a.id} type="button" onClick={a.sacar} title="Sacar este filtro"
                className="inline-flex max-w-full items-center gap-1 rounded-full border border-orange-500/40 bg-orange-500/10 px-2.5 py-0.5 text-xs text-orange-300 hover:bg-orange-500/20">
                <span className="truncate">{a.texto}</span> ×
              </button>
            ))}
          </div>
        )}
        {verFiltros && (
          <>
            <p className="mb-1 mt-3 text-[11px] font-medium uppercase tracking-wider text-sub/80">Pedido</p>
            <div className="flex flex-wrap items-end gap-3">
              <Segmentos titulo="Estado" valor={estado} onChange={setEstado}
                opciones={[['vendidos', 'Vendidos'], ['pendientes', 'Pendientes'], ['cancelados', 'Cancelados'], ['todos', 'Todos']]} />
              <Segmentos titulo="Costo de envío" valor={costoEnvio} onChange={setCostoEnvio}
                opciones={[['', 'Todos'], ['gratis', 'Gratis / retiro'], ['cobrado', 'Cobrado']]} />
              <Segmentos titulo="Cupón" valor={cupon} onChange={setCupon} opciones={[['', 'Todos'], ['con', 'Con cupón'], ['sin', 'Sin cupón']]} />
            </div>
            <div className="mt-3 grid gap-x-5 gap-y-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              {LISTAS_PEDIDO.map((l) => (
                <FiltroDesplegable key={l.k} titulo={l.titulo} todos="Todos" opciones={opcionesDe(l.k)} valor={listas[l.k]} onChange={(s) => setLista(l.k, s)} />
              ))}
            </div>

            <p className="mb-1 mt-4 text-[11px] font-medium uppercase tracking-wider text-sub/80">Artículos</p>
            <div className="flex flex-wrap items-end gap-3">
              <Segmentos titulo="Origen" valor={origen} onChange={(o) => {
                setOrigen(o)
                setListas((p) => ({ ...p, prov: new Set([...p.prov].filter((c) => c === '\u0000' || !o || (o === 'MITO') === esProvMito(c))) }))
              }} opciones={[['', 'Todos'], ['MITO', 'MITO'], ['MARCAS', 'Marcas']]} />
              <label className="min-w-[16rem] flex-1">
                <span className="mb-1 block h-4 text-[11px] font-medium uppercase tracking-wider text-sub/80">Artículo (código o nombre)</span>
                <span className="relative block">
                  <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sub" />
                  <input value={art} onChange={(e) => setArt(e.target.value)} placeholder="Ej. VS211404 o remera oversize"
                    className="h-9 w-full rounded-lg border border-line bg-surface2 pl-8 pr-2 text-sm text-ink outline-none placeholder:text-sub/60 focus-visible:border-orange-500/60" />
                </span>
              </label>
            </div>
            <div className="mt-3 grid gap-x-5 gap-y-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {LISTAS_ARTICULO.map((l) => (
                <FiltroDesplegable key={l.k} titulo={l.titulo} opciones={opcionesDe(l.k)} valor={listas[l.k]} onChange={(s) => setLista(l.k, s)} />
              ))}
            </div>
            {conArt && <p className="mt-2 text-[11px] text-sub">Con un filtro de artículo, los montos son solo lo de esos artículos (no el total del pedido ni el envío).</p>}
          </>
        )}
      </section>

      {error && <p role="alert" className="mb-3 rounded-xl border border-brand-600/30 bg-brand-600/10 p-3 text-sm text-brand-400">{error}</p>}
      {cargando && !resumen && (
        <p className="flex items-center gap-2 rounded-xl border border-line bg-surface p-4 text-sm text-sub">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Cargando ventas…
        </p>
      )}

      {resumen && (
        <div className={`space-y-4 pb-6 transition-opacity ${cargando ? 'opacity-60' : ''}`}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {tarjetas.map((x) => (
              <div key={x.titulo} className="rounded-2xl border border-line bg-surface p-3">
                <p className="flex items-center gap-1.5 text-xs text-sub">
                  <x.icono size={14} style={{ color: x.color }} aria-hidden /> {x.titulo}
                </p>
                <p className="mt-1 font-display text-2xl font-semibold text-ink">{x.valor}</p>
                <p className="text-[11px] text-sub/70">{x.pie}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="min-w-0 rounded-2xl border border-line bg-surface p-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-sub">Facturado por día</p>
              {resumen.por_dia.length === 0 ? <p className="text-sm text-sub">Sin ventas en el rango.</p> : (
                <ul className="max-h-80 space-y-1 overflow-y-auto pr-1 text-sm">
                  {resumen.por_dia.map((d) => (
                    <li key={d.dia} className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-2">
                      <span className="tabular-nums text-sub">{diaCorto(d.dia)}</span>
                      <span className="h-3 rounded-full bg-violet-500/70" style={{ width: `${Math.max(2, (d.facturado / maxDia) * 100)}%` }} aria-hidden />
                      <span className="tabular-nums text-ink">{pesos(d.facturado)} <span className="text-sub">· {d.pedidos}</span></span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="min-w-0 rounded-2xl border border-line bg-surface p-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-sub">Productos más vendidos</p>
              {resumen.top_productos.length === 0 ? <p className="text-sm text-sub">Sin ventas en el rango.</p> : (
                <ul className="max-h-80 space-y-1.5 overflow-y-auto pr-1 text-sm">
                  {resumen.top_productos.map((p, i) => (
                    <li key={`${p.nombre}-${i}`} className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-ink" title={p.nombre ?? ''}>{p.nombre ?? p.sku ?? '—'}</span>
                      <span className="shrink-0 tabular-nums text-sub">{N0.format(p.unidades)} u · <span className="font-semibold text-ink">{pesos(p.facturado)}</span></span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <p className="text-xs font-semibold uppercase tracking-wide text-sub/80">Envíos y destino <span className="font-normal normal-case">· tocá una fila para filtrar</span></p>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {cuadro('Envío o retiro', resumen.por_envio_tipo, 'envio_tipo')}
            {cuadro('Opción de envío / local', resumen.por_envio, 'envio_opcion')}
            {cuadro('Estado del envío', resumen.por_estado_envio, 'estado_envio')}
            {cuadro('Provincia', resumen.por_provincia, 'provincia')}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {cuadro('Ciudad', resumen.por_ciudad, undefined)}
            {cuadro('Origen del tráfico (utm)', resumen.por_utm, 'utm')}
          </div>

          <p className="text-xs font-semibold uppercase tracking-wide text-sub/80">Pago</p>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {cuadro('Medio de pago', resumen.por_medio, 'medio_pago')}
            {cuadro('Forma de pago', resumen.por_metodo, 'metodo_pago')}
            {cuadro('Cuotas', resumen.por_cuotas, 'cuotas')}
            {cuadro('Cupones', resumen.por_cupon)}
          </div>

          <p className="text-xs font-semibold uppercase tracking-wide text-sub/80">Cuándo y desde dónde compran</p>
          <div className="grid gap-4 md:grid-cols-3">
            {cuadro('Dispositivo', resumen.por_canal, 'canal')}
            {cuadro('Día de la semana', [...resumen.por_dia_semana].sort((a, b) => Number(a.nombre) - Number(b.nombre)), undefined, { texto: (v) => DIA_SEMANA[Number(v)] ?? v, max: 7 })}
            {cuadro('Hora del día', [...resumen.por_hora].sort((a, b) => Number(a.nombre) - Number(b.nombre)), undefined, { texto: (v) => `${v.padStart(2, '0')} h` })}
          </div>

          <p className="text-xs font-semibold uppercase tracking-wide text-sub/80">Artículos</p>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {cuadro('Proveedor', resumen.por_prov, 'prov', { unidades: true })}
            {cuadro('Línea', resumen.por_linea, 'linea', { unidades: true })}
            {cuadro('Grupo', resumen.por_grupo, 'grupo', { unidades: true })}
            {cuadro('Material', resumen.por_mat, 'mat', { unidades: true })}
            {cuadro('Temporada', resumen.por_temp, 'temp', { unidades: true })}
            {cuadro('Familia', resumen.por_flia, 'flia', { unidades: true })}
          </div>

          {/* Pedidos */}
          <div className="min-w-0 rounded-2xl border border-line bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-sub">
                Pedidos ({N0.format(visibles.length)}{pedidos.length >= 2000 ? ', los últimos 2000' : ''})
              </p>
              <div className="relative w-full sm:w-72">
                <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sub" />
                <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Número, cliente, ciudad, pago, envío…"
                  aria-label="Buscar pedido"
                  className="h-10 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm text-ink outline-none placeholder:text-sub/70 focus-visible:border-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500/40" />
              </div>
            </div>
            <div className="max-h-[32rem] overflow-auto">
              <table className="w-full min-w-[56rem] text-sm">
                <thead className="sticky top-0 bg-surface text-left text-[11px] uppercase tracking-wide text-sub">
                  <tr>
                    <th className="px-3 py-2">#</th><th className="px-3 py-2">Fecha</th><th className="px-3 py-2">Cliente</th>
                    <th className="px-3 py-2">Destino</th><th className="px-3 py-2">Pago</th><th className="px-3 py-2">Envío</th>
                    <th className="px-3 py-2 text-right">{conArt ? 'Artículos' : 'Total'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {visibles.map((p) => {
                    const cancelado = p.estado === 'cancelled'
                    return (
                      <Fragment key={p.id}>
                        <tr onClick={() => setAbierto(abierto === p.id ? null : p.id)} className={`cursor-pointer hover:bg-surface2 ${cancelado ? 'opacity-50' : ''}`}>
                          <td className="px-3 py-2 font-semibold text-ink">
                            <span className="inline-flex items-center gap-1">
                              <ChevronDown size={13} aria-hidden className={`text-sub transition ${abierto === p.id ? 'rotate-180' : ''}`} />{p.numero}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-sub">{new Date(p.creado_at).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}</td>
                          <td className="max-w-[12rem] truncate px-3 py-2 text-ink">{p.cliente ?? '—'}</td>
                          <td className="max-w-[12rem] truncate px-3 py-2 text-sub">{[p.ciudad, p.provincia].filter(Boolean).join(', ') || '—'}</td>
                          <td className="px-3 py-2">
                            <span className={p.estado_pago === 'paid' && !cancelado ? 'text-emerald-500' : 'text-amber-500'}>{cancelado ? 'Cancelado' : ESTADO_PAGO[p.estado_pago ?? ''] ?? p.estado_pago}</span>
                            <span className="text-sub"> · {p.medio_pago ?? '—'}{p.cuotas && p.cuotas > 1 ? ` · ${p.cuotas} cuotas` : ''}</span>
                          </td>
                          <td className="max-w-[14rem] truncate px-3 py-2 text-sub" title={p.envio_opcion ?? ''}>
                            {p.envio_opcion ?? '—'}
                            {p.envio_tipo === 'ship' && <span className="text-sub/70"> · {Number(p.envio ?? 0) > 0 ? pesos(p.envio) : 'gratis'}</span>}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-ink">{pesos(conArt ? p.monto : p.total)}</td>
                        </tr>
                        {abierto === p.id && (
                          <tr>
                            <td colSpan={7} className="bg-surface2 px-6 py-2">
                              <p className="mb-1 text-xs text-sub">
                                {textoDe('envio_tipo', p.envio_tipo ?? '')} · {textoDe('estado_envio', p.estado_envio ?? '') || '—'} · {textoDe('metodo_pago', p.metodo_pago ?? '')}
                                {p.canal && ` · ${textoDe('canal', p.canal)}`}{p.utm_source && ` · vino de ${p.utm_source}`}{p.cupon && ` · cupón ${p.cupon}`}
                                {conArt && ` · total del pedido ${pesos(p.total)}`}
                              </p>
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
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
              {visibles.length === 0 && <p className="px-4 py-8 text-center text-sm text-sub">No hay pedidos con esos filtros.</p>}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
