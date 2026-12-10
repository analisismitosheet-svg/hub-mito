import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ChevronDown, ClipboardX, Download, FileCheck2, FileClock, List, Loader2, Printer, RefreshCw, Repeat, Route, Search, Store, Truck } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { coloresUnicos } from '@/lib/coloresUnicos'
import { EPICK_WEB, esEpick, esMiPack, localRetiro, MIPACK_WEB, ORIGEN_WEB, type LocalRetiro } from '@/lib/localesRetiroWeb'
import type { MembreteImpreso, PedidoMembrete } from './MembretesWeb'

// Plantilla de membretes con QR para Transporte (misma que Facturación fábrica)
const MembretesWeb = lazy(() => import('./MembretesWeb'))

/**
 * Ventas web > pestaña "Cruce con Dragon".
 *
 * Pedido de Tiendanube -> operación e-commerce de Dragon -> remito R 0001 -> factura B/A 0039.
 * Los datos de Dragon (réplica de 9 de Julio en la PC central) los copia
 * puente-sql/scripts/sync-tiendanube.js cada 20 minutos (sql/tiendanube_cruce.sql) y en vivo
 * desde esta pantalla (/api/pedidos-sync?tipo=tiendanube -> puente, cada minuto con la pestaña a la vista);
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
  envio_tipo: string | null
  envio_opcion: string | null
  /** Quién retira, si no es el comprador (y su DNI si lo puso en la nota) */
  retira: string | null
  retira_dni: string | null
  op: { fecha: string; hora: string | null; remito: number | null } | null
  remitos: { numero: number; fecha: string; total: number; anulado: boolean }[]
  comprobantes: Comp[]
  /** Circuito de estados en Tiendanube (puente-sql/scripts/tn-estados.js), solo retiros en otro local */
  tn: {
    nivel: number; evento: string | null; quien: string | null; at: string | null
    /** Desde cuándo está en ese nivel */
    desde: string | null
    /** Movimientos: pago, factura, escaneos de Transporte, recepción (nivel null = informativo) */
    eventos: { at: string; evento: string; nivel: number | null; quien: string | null; detalle: string | null }[]
  } | null
  /** Membrete con QR ya impreso (se imprime una sola vez) */
  membrete: MembreteImpreso | null
}
interface SinPedido { tipo: 'factura' | 'nc'; letra: string | null; numero: number; fecha: string; hora: string | null; total: number; cliente: string | null; remito: number | null }
interface Respuesta { pedidos: PedidoCruce[]; sin_pedido: SinPedido[]; sync: { ultima_at: string | null } | null; estados_at: string | null }
interface Item { linea: number; sku: string | null; nombre: string | null; variante: string | null; cantidad: number | null; precio: number | null }

type Estado = 'sin_remito' | 'remito_sin_factura' | 'facturado' | 'cancelado_facturado' | 'cancelado'
interface Fila extends PedidoCruce {
  entrega: Entrega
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

interface Entrega { tipo: 'retiro' | 'punto' | 'envio'; lugar: string; local?: LocalRetiro }
function entregaDe(p: { envio_tipo: string | null; envio_opcion: string | null }): Entrega {
  const op = p.envio_opcion ?? ''
  if (p.envio_tipo === 'pickup') {
    const l = localRetiro(op)
    return l ? { tipo: 'retiro', lugar: l.nombre, local: l } : { tipo: 'punto', lugar: op || 'Punto de retiro' }
  }
  // MiPack: lleva membrete y entra al circuito de estados como E-Pick (factura -> Empaquetado, escaneo en 9 de Julio -> Enviado)
  if (MIPACK_WEB.re.test(op)) return { tipo: 'envio', lugar: 'MiPack', local: MIPACK_WEB }
  // E-Pick: también lleva membrete (10/12/2026), pero sus estados los mueve la app de E-Pick
  if (EPICK_WEB.re.test(op)) return { tipo: 'envio', lugar: 'E-Pick', local: EPICK_WEB }
  const lugar = /\boca\b/i.test(op) ? 'OCA' : op || 'Envío'
  return { tipo: 'envio', lugar }
}
const ESTADO_ENVIO: Record<string, string> = {
  unpacked: 'Sin preparar', unshipped: 'Empaquetado', shipped: 'Enviado', delivered: 'Entregado', fulfilled: 'Entregado',
}
const estadoEnvio = (p: { estado_envio: string | null; envio_tipo: string | null }) =>
  p.envio_tipo === 'pickup' && p.estado_envio === 'unshipped' ? 'Listo para retirar' : ESTADO_ENVIO[p.estado_envio ?? ''] ?? p.estado_envio ?? '—'

// Circuito: factura Dragon -> En preparación · escaneo transportista -> En traslado ·
// recibe el local -> Listo para retirar (el escaneo en 9 de Julio no mueve el estado)
const PASOS_TN = ['Sin factura', 'En preparación', 'En traslado', 'Listo para retirar', 'Entregado']
// Envíos MiPack (como E-Pick): factura -> Empaquetado · escaneo en 9 de Julio al entregarlo a MiPack -> Enviado (nivel 3)
const PASOS_ENVIO = ['Sin factura', 'Empaquetado', 'Empaquetado', 'Enviado', 'Entregado']
const paso = (nivel: number, envio = false) => (envio ? PASOS_ENVIO : PASOS_TN)[Math.max(0, Math.min(4, nivel))]
const COLOR_TN = ['bg-slate-400', 'bg-amber-500', 'bg-violet-500', 'bg-emerald-500', 'bg-emerald-600']
const TEXTO_TN = ['text-sub', 'text-amber-500', 'text-violet-400', 'text-emerald-500', 'text-emerald-600']
function EstadoTn({ tn, envio = false }: { tn: PedidoCruce['tn']; envio?: boolean }) {
  if (!tn) return <span className="text-sub">—</span>
  const n = Math.max(0, Math.min(4, tn.nivel))
  const hora = tn.at ? new Date(tn.at).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null
  return (
    <div className="min-w-[9rem]" title={tn.evento ? `${tn.evento}${tn.quien ? ` · ${tn.quien}` : ''}${hora ? ` · ${hora}` : ''}` : undefined}>
      <div className="flex gap-0.5" aria-hidden>
        {[1, 2, 3].map((i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= n ? COLOR_TN[n] : 'bg-line'}`} />)}
      </div>
      <span className={`mt-0.5 block text-[11px] font-semibold ${TEXTO_TN[n]}`}>{paso(n, envio)}</span>
      {tn.evento && <span className="block max-w-[11rem] truncate text-[10px] text-sub">{hora ? `${hora} · ` : ''}{tn.quien ?? tn.evento}</span>}
    </div>
  )
}

// Demorado: facturado hace más de 2 días sin que lo escanee el transportista,
// o más de 1 día en traslado sin llegar al local
const horasEn = (tn: PedidoCruce['tn']) => (tn?.desde ? (Date.now() - new Date(tn.desde).getTime()) / 3600000 : null)
function demorado(tn: PedidoCruce['tn']) {
  const h = horasEn(tn)
  return h != null && ((tn!.nivel === 1 && h > 48) || (tn!.nivel === 2 && h > 24))
}
const duracion = (h: number) => (h < 1 ? 'menos de 1 h' : h < 24 ? `${Math.floor(h)} h` : `${Math.floor(h / 24)} d ${Math.floor(h % 24)} h`)
function EnEsteEstado({ tn }: { tn: PedidoCruce['tn'] }) {
  const h = horasEn(tn)
  if (h == null) return <span className="text-sub">—</span>
  const dem = demorado(tn)
  const c = dem ? 'bg-red-500/15 text-red-500' : h > 24 && tn!.nivel < 3 ? 'bg-amber-500/15 text-amber-500' : 'bg-emerald-500/15 text-emerald-500'
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${c}`}>{duracion(h)}{dem ? ' · demorado' : ''}</span>
}

/** Movimientos del pedido en el circuito (detalle de la fila) */
function Movimientos({ tn, envio = false }: { tn: NonNullable<PedidoCruce['tn']>; envio?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-sub">Movimientos</p>
      <ul className="space-y-1">
        {tn.eventos.map((e) => {
          const n = e.nivel == null ? null : Math.max(0, Math.min(4, e.nivel))
          return (
            <li key={`${e.at}${e.evento}`} className="flex items-start gap-2 text-xs">
              <span aria-hidden className={`mt-1 h-2 w-2 shrink-0 rounded-full ${n == null ? 'border-2 border-slate-400' : COLOR_TN[n]}`} />
              <span className="min-w-0 flex-1">
                <span className={n == null ? 'text-sub' : 'text-ink'}>{e.evento}{e.detalle ? ` · ${e.detalle}` : ''}</span>
                <span className="block text-[11px] text-sub">
                  {n != null ? `→ ${paso(n, envio)}` : e.evento.startsWith('Escaneo') ? 'no mueve el estado' : ''}{e.quien ? ` · ${e.quien}` : ''}
                </span>
              </span>
              <span className="shrink-0 tabular-nums text-sub">{fechaHora(e.at)}</span>
            </li>
          )
        })}
      </ul>
      {tn.desde && <p className="mt-1 text-[11px] text-sub">{paso(tn.nivel, envio)} desde {fechaHora(tn.desde)}</p>}
    </div>
  )
}

const ESTADO_TXT: Record<Estado, string> = {
  sin_remito: 'Sin remito', remito_sin_factura: 'Remito sin factura', facturado: 'Facturado',
  cancelado_facturado: 'Cancelado con factura', cancelado: 'Cancelado',
}
const ESTADO_CLS: Record<Estado, string> = {
  sin_remito: 'bg-red-500/15 text-red-500', remito_sin_factura: 'bg-amber-500/15 text-amber-500', facturado: 'bg-emerald-500/15 text-emerald-500',
  cancelado_facturado: 'bg-rose-500/15 text-rose-400', cancelado: 'bg-surface2 text-sub',
}

function clasificar(p: PedidoCruce): Fila {
  const validos = p.comprobantes.filter((c) => !c.anulado)
  const neto = validos.reduce((a, c) => a + (c.tipo === 'nc' ? -c.total : c.total), 0)
  const facturas = validos.filter((c) => c.tipo === 'factura')
  const remitoOk = p.remitos.find((r) => !r.anulado)
  const total = Number(p.total ?? 0)
  // Días de calendario (28/11 a la noche -> 30/11 = 2 días), no bloques de 24 horas
  const dias = p.pagado_at ? Math.max(0, Math.round((new Date(iso(new Date())).getTime() - new Date(iso(new Date(p.pagado_at))).getTime()) / 86400000)) : 0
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
    ...p, entrega: entregaDe(p), est, motivo, validos, neto, dias,
    remito: remitoOk?.numero ?? p.op?.remito ?? facturas[0]?.remito ?? null,
    diferencia: facturas.length ? neto - total : 0,
    refacturado: p.comprobantes.length > 1,
  }
}

const PESTANAS = [
  { id: 'todos', texto: 'Todos', icono: List },
  { id: 'sin_remito', texto: 'Sin remito', icono: ClipboardX },
  { id: 'remito_sin_factura', texto: 'Remito sin factura', icono: FileClock },
  { id: 'diferencias', texto: 'Diferencias', icono: AlertTriangle },
  { id: 'refacturados', texto: 'Refacturados', icono: Repeat },
  { id: 'facturados', texto: 'Facturados', icono: FileCheck2 },
  { id: 'sin_pedido', texto: 'Facturas sin pedido', icono: Truck },
  { id: 'seguimiento', texto: 'Seguimiento', icono: Route },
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
  const [pestana, setPestana] = useState<Pestana>('todos')
  const [busqueda, setBusqueda] = useState('')
  const [entrega, setEntrega] = useState<'todas' | 'envio' | 'retiro'>('todas')
  const [local, setLocal] = useState('')
  const [membretes, setMembretes] = useState<PedidoMembrete[] | null>(null)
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

  // En vivo: pide al puente la copia de Tiendanube (+ Dragon de 3 días) en el momento, al abrir,
  // cada minuto con la pestaña a la vista y con «Actualizar ahora». Tarda 1-2 s.
  const [trayendo, setTrayendo] = useState(false)
  const [vivo, setVivo] = useState<{ ok: boolean; at: Date; error?: string } | null>(null)
  const enCurso = useRef(false)
  const traer = useCallback(async () => {
    if (!supabase || enCurso.current) return
    enCurso.current = true
    setTrayendo(true)
    try {
      const { data } = await supabase.auth.getSession()
      const r = await fetch('/api/pedidos-sync?tipo=tiendanube', {
        method: 'POST',
        headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` },
      })
      const cuerpo = (await r.json().catch(() => null)) as { ok?: boolean; error?: string } | null
      if (!r.ok || !cuerpo?.ok) throw new Error(cuerpo?.error ?? `Error ${r.status}`)
      setVivo({ ok: true, at: new Date() })
    } catch (e) {
      setVivo({ ok: false, at: new Date(), error: e instanceof Error ? e.message : 'No se pudo actualizar' })
    } finally {
      await cargar()
      enCurso.current = false
      setTrayendo(false)
    }
  }, [cargar])
  useEffect(() => {
    void traer()
    const t = setInterval(() => { if (document.visibilityState === 'visible') void traer() }, 60_000)
    const alVolver = () => { if (document.visibilityState === 'visible') void traer() }
    document.addEventListener('visibilitychange', alVolver)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', alVolver) }
  }, [traer])

  useEffect(() => {
    if (abierto == null || !supabase) { setItems([]); return }
    let vivo = true
    void supabase.from('tn_pedidos_items').select('linea,sku,nombre,variante,cantidad,precio').eq('pedido_id', abierto).order('linea')
      .then(({ data }) => { if (vivo) setItems((data as Item[] | null) ?? []) })
    return () => { vivo = false }
  }, [abierto])

  const todas = useMemo(() => (datos?.pedidos ?? []).map(clasificar), [datos])
  // Filtro de entrega: envío a domicilio (incluye puntos de retiro del correo) o retiro en un local
  const filas = useMemo(() => todas.filter((f) =>
    entrega === 'todas' ? true
      : entrega === 'envio' ? f.entrega.tipo !== 'retiro'
        : f.entrega.tipo === 'retiro' && (!local || f.entrega.lugar === local)), [todas, entrega, local])
  // Retiros por local (sin cancelados): cuántos hay, cuántos faltan facturar y cómo están en Tiendanube
  const retiros = useMemo(() => {
    const m = new Map<string, { local: string; pedidos: number; sinFactura: number; sinRemito: number; enPreparacion: number; enTraslado: number; listos: number; demorados: number }>()
    for (const f of todas) {
      if (f.entrega.tipo !== 'retiro' || f.est === 'cancelado') continue
      const r = m.get(f.entrega.lugar) ?? { local: f.entrega.lugar, pedidos: 0, sinFactura: 0, sinRemito: 0, enPreparacion: 0, enTraslado: 0, listos: 0, demorados: 0 }
      r.pedidos++
      if (f.est === 'remito_sin_factura') r.sinFactura++
      if (f.est === 'sin_remito') r.sinRemito++
      // Pasos del circuito de estados; los de 9 de Julio no viajan y no tienen circuito: listos según Tiendanube
      if (f.tn?.nivel === 1) r.enPreparacion++
      if (f.tn?.nivel === 2) r.enTraslado++
      if (f.tn ? f.tn.nivel === 3 : f.estado === 'open' && f.estado_envio === 'unshipped') r.listos++
      if (demorado(f.tn)) r.demorados++
      m.set(f.entrega.lugar, r)
    }
    return [...m.values()].sort((a, b) => b.pedidos - a.pedidos)
  }, [todas])
  const grupos = useMemo(() => {
    const vivos = filas.filter((f) => f.est !== 'cancelado')
    const porEspera = (a: Fila, b: Fila) => (a.pagado_at ?? '').localeCompare(b.pagado_at ?? '')
    return {
      // Todos los pedidos del rango (también los cancelados), los más nuevos arriba
      todos: [...filas].sort((a, b) => (b.pagado_at ?? b.creado_at).localeCompare(a.pagado_at ?? a.creado_at)),
      sin_remito: vivos.filter((f) => f.est === 'sin_remito').sort(porEspera),
      remito_sin_factura: vivos.filter((f) => f.est === 'remito_sin_factura').sort(porEspera),
      diferencias: vivos.filter((f) => f.est === 'cancelado_facturado' || (f.est === 'facturado' && Math.abs(f.diferencia) >= 1)),
      refacturados: vivos.filter((f) => f.est === 'facturado' && f.refacturado),
      facturados: vivos.filter((f) => f.est === 'facturado').sort((a, b) => {
        const ua = a.validos[a.validos.length - 1], ub = b.validos[b.validos.length - 1]
        return `${ub?.fecha}${ub?.hora}`.localeCompare(`${ua?.fecha}${ua?.hora}`)
      }),
      // Retiros en otro local todavía sin entregar, facturados o no (demorados arriba, listos al final),
      // y envíos MiPack que todavía no se entregaron a MiPack
      seguimiento: vivos.filter((f) => f.tn && f.tn.nivel <= (esMiPack(f.entrega.local) ? 1 : 3)).sort((a, b) =>
        Number(demorado(b.tn)) - Number(demorado(a.tn)) || Number(a.tn!.nivel === 3) - Number(b.tn!.nivel === 3) ||
        (a.tn!.desde ?? '').localeCompare(b.tn!.desde ?? '')),
    }
  }, [filas])
  const sinPedido = datos?.sin_pedido ?? []

  const q = busqueda.trim().toUpperCase()
  const coincide = (f: Fila) => !q || [String(f.numero), f.cliente, f.entrega.lugar, rem(f.remito), String(f.remito ?? ''), ...f.comprobantes.flatMap((c) => [comp(c), String(c.numero)])]
    .some((v) => String(v ?? '').toUpperCase().includes(q))
  const lista = pestana === 'sin_pedido' ? [] : grupos[pestana].filter(coincide)
  // Con búsqueda: en qué otras solapas está lo que se busca (la búsqueda es por solapa)
  const enOtras = q ? PESTANAS.filter((t) => t.id !== pestana && t.id !== 'sin_pedido' && t.id !== 'todos')
    .map((t) => ({ ...t, n: grupos[t.id as Exclude<Pestana, 'sin_pedido'>].filter(coincide).length })).filter((t) => t.n > 0) : []
  // Pedidos con retiro en un local que no es 9 de Julio (de ahí sale el stock web: esos no viajan)
  const aMembrete = (f: Fila): PedidoMembrete | null => f.entrega.local ? {
    numero: f.numero, cliente: f.cliente, local: f.entrega.local, remito: f.remito, impreso: f.membrete,
    retira: f.retira ? { nombre: f.retira, dni: f.retira_dni } : null,
    factura: (() => { const u = f.validos.filter((c) => c.tipo === 'factura').pop(); return u ? comp(u) : null })(),
  } : null
  // Membretes: todos los retiros en un local (9 de Julio incluido: no viaja, pero el local lo marca retirado en Transporte)
  const paraMembrete = lista.map(aMembrete).filter((m): m is PedidoMembrete => !!m)
  const listaSinPedido = sinPedido.filter((c) => !q || [comp(c), String(c.numero), c.cliente, rem(c.remito)].some((v) => String(v ?? '').toUpperCase().includes(q)))

  const suma = (xs: Fila[]) => xs.reduce((a, f) => a + Number(f.total ?? 0), 0)
  const vivos = filas.filter((f) => f.est !== 'cancelado')
  // Tarjetas (5), solapas (8) y retiros (1): catorce colores distintos en la pantalla («Todos» en gris)
  const colores = coloresUnicos(['#8b5cf6', '#10b981', '#f59e0b', '#ef4444', '#0ea5e9', '#64748b', '#f43f5e', '#eab308', '#f97316', '#d946ef', '#22c55e', '#3b82f6', '#84cc16', '#14b8a6'])
  const tarjetas = [
    { titulo: 'Pagados', valor: N0.format(vivos.length), pie: pesos(suma(vivos)), color: colores[0] },
    { titulo: 'Facturados', valor: N0.format(grupos.facturados.length), pie: pesos(suma(grupos.facturados)), color: colores[1] },
    { titulo: 'Remito sin factura', valor: N0.format(grupos.remito_sin_factura.length), pie: pesos(suma(grupos.remito_sin_factura)), color: colores[2] },
    { titulo: 'Sin remito', valor: N0.format(grupos.sin_remito.length), pie: pesos(suma(grupos.sin_remito)), color: colores[3] },
    { titulo: 'A revisar', valor: N0.format(grupos.diferencias.length + sinPedido.length), pie: 'diferencias y facturas sueltas', color: colores[4] },
  ]
  const cuenta: Record<Pestana, number> = {
    todos: grupos.todos.length,
    sin_remito: grupos.sin_remito.length, remito_sin_factura: grupos.remito_sin_factura.length, diferencias: grupos.diferencias.length,
    refacturados: grupos.refacturados.length, facturados: grupos.facturados.length, sin_pedido: sinPedido.length,
    seguimiento: grupos.seguimiento.length,
  }

  async function exportar() {
    const XLSX = await import('xlsx')
    const wb = XLSX.utils.book_new()
    const ESTADO = ESTADO_TXT
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas.map((f) => ({
      Pedido: f.numero, Pagado: f.pagado_at ? new Date(f.pagado_at).toLocaleString('es-AR') : '', Cliente: f.cliente ?? '',
      'Medio de pago': f.medio_pago ?? '', Entrega: f.entrega.tipo === 'retiro' ? 'Retiro en local' : f.entrega.tipo === 'punto' ? 'Punto de retiro' : 'Envío', 'Estado en Tiendanube': f.tn ? paso(f.tn.nivel, esMiPack(f.entrega.local)) : '',
      'En ese estado desde': f.tn?.desde ? new Date(f.tn.desde).toLocaleString('es-AR') : '', Demorado: demorado(f.tn) ? 'Sí' : '',
      'Local / transporte': f.entrega.lugar, 'Estado del envío': estadoEnvio(f), 'Total Tiendanube': Number(f.total ?? 0), Estado: ESTADO[f.est], Motivo: f.motivo,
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
  const cabeceraBase: Record<Pestana, string[]> = {
    todos: ['Pedido', 'Pagado', 'Cliente', 'Entrega', 'Remito', 'Cruce', 'Total'],
    sin_remito: ['Pedido', 'Pagado', 'Cliente', 'Entrega', 'Medio', 'Motivo', 'Total', 'Espera'],
    remito_sin_factura: ['Pedido', 'Pagado', 'Cliente', 'Entrega', 'Remito', 'Medio', 'Total', 'Espera'],
    diferencias: ['Pedido', 'Cliente', 'Entrega', 'Remito', 'Comprobantes', 'Tiendanube', 'Dragon', 'Diferencia'],
    refacturados: ['Pedido', 'Cliente', 'Entrega', 'Remito', 'Comprobantes', 'Tiendanube', 'Dragon', 'Estado'],
    facturados: ['Pedido', 'Cliente', 'Entrega', 'Remito', 'Factura', 'Facturado', 'Total', 'Cruce'],
    sin_pedido: ['Comprobante', 'Fecha', 'Cliente', 'Remito', 'Total'],
    seguimiento: ['Pedido', 'Cliente', 'Entrega', 'Último movimiento', 'En este estado'],
  }
  // «Estado en Tiendanube» al lado de Entrega en las solapas de pedidos
  const cabecera = Object.fromEntries(Object.entries(cabeceraBase).map(([k, hs]) =>
    [k, k === 'sin_pedido' ? hs : hs.flatMap((h) => (h === 'Entrega' ? [h, 'Estado en Tiendanube'] : [h]))])) as Record<Pestana, string[]>

  function celdas(f: Fila) {
    const mono = 'whitespace-nowrap px-3 py-2 font-mono text-xs text-ink'
    const cli = <><td className="max-w-[12rem] truncate px-3 py-2 text-ink">{f.cliente ?? '—'}</td>
      <td className="whitespace-nowrap px-3 py-2">
        <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${f.entrega.tipo === 'retiro' ? 'bg-violet-500/15 text-violet-400' : f.entrega.tipo === 'punto' ? 'bg-sky-500/15 text-sky-400' : 'bg-surface2 text-sub'}`}>
          {f.entrega.tipo === 'retiro' ? 'Retira en ' : f.entrega.tipo === 'envio' ? 'Envío ' : ''}{f.entrega.lugar}
        </span>
        <span className="block text-[11px] text-sub">{estadoEnvio(f)}</span>
      </td>
      <td className="px-3 py-2"><EstadoTn tn={f.tn} envio={esMiPack(f.entrega.local)} /></td></>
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
      case 'todos':
        return <>{pagado}{cli}<td className={mono}>{rem(f.remito)}</td>
          <td className="whitespace-nowrap px-3 py-2 text-right"><span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${ESTADO_CLS[f.est]}`}>{ESTADO_TXT[f.est]}</span></td>{total}</>
      case 'seguimiento':
        return <>{cli}<td className="px-3 py-2 text-xs text-ink">{f.tn?.evento ?? '—'}
          <span className="block text-[11px] text-sub">{fechaHora(f.tn?.at ?? null)}{f.tn?.quien ? ` · ${f.tn.quien}` : ''}</span></td>
          <td className="px-3 py-2 text-right"><EnEsteEstado tn={f.tn} /></td></>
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
            {vivo && (vivo.ok
              ? <span className="ml-1 font-semibold text-emerald-500">· ● En vivo, actualizado {vivo.at.toLocaleTimeString('es-AR')}</span>
              : <span className="ml-1 font-semibold text-amber-500">· No se pudo traer en vivo ({vivo.error}); se ve la última copia</span>)}
            {datos?.estados_at && <span className="ml-1 text-sub">· estados automáticos de Tiendanube, última pasada {new Date(datos.estados_at).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</span>}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => void traer()} disabled={trayendo}
            className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-sm font-semibold text-ink shadow-soft transition hover:bg-surface2 disabled:opacity-60">
            <RefreshCw size={15} aria-hidden className={trayendo || cargando ? 'animate-spin' : ''} /> Actualizar ahora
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

          {/* Entrega: todas / envíos / retiro en local (y cuál) */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-1" role="group" aria-label="Tipo de entrega">
              {([['todas', 'Todas las entregas'], ['envio', 'Envíos'], ['retiro', 'Retiro en local']] as const).map(([id, texto]) => (
                <button key={id} type="button" onClick={() => { setEntrega(id); if (id !== 'retiro') setLocal('') }}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${entrega === id ? 'bg-violet-600 text-white' : 'text-sub hover:bg-surface2'}`}>
                  {texto}
                </button>
              ))}
            </div>
            {entrega === 'retiro' && (
              <select value={local} onChange={(e) => setLocal(e.target.value)} aria-label="Local de retiro"
                className="h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink">
                <option value="">Todos los locales</option>
                {retiros.map((r) => <option key={r.local} value={r.local}>{r.local}</option>)}
              </select>
            )}
          </div>

          {entrega !== 'envio' && retiros.length > 0 && (
            <div className="min-w-0 rounded-2xl border border-line bg-surface p-3">
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-sub">
                <Store size={14} aria-hidden style={{ color: colores[13] }} /> Retiros en locales
              </p>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[34rem] text-sm">
                  <thead className="text-left text-[11px] uppercase tracking-wide text-sub">
                    <tr><th className="px-2 py-1">Local</th><th className="px-2 py-1 text-right">Pedidos</th><th className="px-2 py-1 text-right">Sin remito</th>
                      <th className="px-2 py-1 text-right">Sin factura</th><th className="px-2 py-1 text-right">En preparación</th><th className="px-2 py-1 text-right">En traslado</th>
                      <th className="px-2 py-1 text-right">Listos para retirar</th><th className="px-2 py-1 text-right">Demorados</th></tr>
                  </thead>
                  <tbody className="divide-y divide-line/60">
                    {retiros.map((r) => (
                      <tr key={r.local} onClick={() => { setEntrega('retiro'); setLocal(local === r.local ? '' : r.local) }}
                        className={`cursor-pointer hover:bg-surface2 ${local === r.local ? 'bg-violet-500/10' : ''}`}>
                        <td className="px-2 py-1.5 font-semibold text-ink">{r.local}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-ink">{r.pedidos}</td>
                        <td className={`px-2 py-1.5 text-right tabular-nums ${r.sinRemito ? 'font-semibold text-red-500' : 'text-sub'}`}>{r.sinRemito}</td>
                        <td className={`px-2 py-1.5 text-right tabular-nums ${r.sinFactura ? 'font-semibold text-amber-500' : 'text-sub'}`}>{r.sinFactura}</td>
                        <td className={`px-2 py-1.5 text-right tabular-nums ${r.enPreparacion ? 'text-amber-500' : 'text-sub'}`}>{r.enPreparacion}</td>
                        <td className={`px-2 py-1.5 text-right tabular-nums ${r.enTraslado ? 'text-violet-400' : 'text-sub'}`}>{r.enTraslado}</td>
                        <td className={`px-2 py-1.5 text-right tabular-nums ${r.listos ? 'text-emerald-500' : 'text-sub'}`}>{r.listos}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {r.demorados
                            ? <button type="button" onClick={(e) => { e.stopPropagation(); setEntrega('retiro'); setLocal(r.local); setPestana('seguimiento'); setAbierto(null) }}
                                className="rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] font-semibold text-red-500 hover:bg-red-500/25">{r.demorados}</button>
                            : <span className="text-sub">0</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-1 text-[11px] text-sub/70">Pedidos pagados del rango con retiro en cada local. Tocá un local para filtrar todo por ese local. «En preparación», «En traslado» y «Listos» son los pasos del circuito (factura Dragon → escaneo del transportista → lo recibe el local → lo marca retirado en Transporte); 9 de Julio no viaja: con la factura ya queda listo para retirar. Demorados: facturado hace más de 2 días sin salir o más de 1 día en traslado (tocalo para verlos en Seguimiento).</p>
            </div>
          )}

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
              {pestana !== 'sin_pedido' && paraMembrete.length > 0 && (
                <button type="button" onClick={() => setMembretes(paraMembrete)}
                  className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-sm font-semibold text-ink shadow-soft transition hover:bg-surface2">
                  <Printer size={15} aria-hidden /> Membretes ({paraMembrete.filter((m) => !m.impreso).length} sin imprimir{paraMembrete.some((m) => m.impreso) ? ` · ${paraMembrete.filter((m) => m.impreso).length} ya impresos` : ''})
                </button>
              )}
              <div className="relative w-full sm:w-64">
                <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sub" />
                <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Pedido, remito, factura, cliente…" aria-label="Buscar en el cruce"
                  className="h-10 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm text-ink outline-none placeholder:text-sub/70 focus-visible:border-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500/40" />
              </div>
            </div>
            {enOtras.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-3 py-2 text-xs text-sub">
                {lista.length === 0 && pestana !== 'sin_pedido' ? 'No está en esta solapa; está en:' : 'También está en:'}
                {enOtras.map((t) => (
                  <button key={t.id} type="button" onClick={() => { setPestana(t.id); setAbierto(null) }}
                    className="rounded-full border border-violet-500/40 bg-violet-500/10 px-2.5 py-0.5 font-semibold text-violet-400 hover:bg-violet-500/20">
                    {t.texto} · {t.n}
                  </button>
                ))}
              </div>
            )}
            <div className="max-h-[36rem] overflow-auto">
              <table className="w-full min-w-[46rem] text-sm">
                <thead className="sticky top-0 bg-surface text-left text-[11px] uppercase tracking-wide text-sub">
                  <tr>{cabecera[pestana].map((h, i) => <th key={h} className={`${th} ${(pestana === 'seguimiento' ? i === cabecera[pestana].length - 1 : i >= cabecera[pestana].length - 2 && pestana !== 'sin_pedido') ? 'text-right' : ''}`}>{h}</th>)}</tr>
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
                              {/* Membrete a la vista en la fila (todos los retiros en un local) */}
                              {(() => { const m = aMembrete(f); return m && (
                                <button type="button" onClick={(e) => { e.stopPropagation(); setMembretes([m]) }}
                                  title={m.impreso ? `Membrete ya impreso ${fechaHora(m.impreso.ultima_at)}${m.impreso.ultima_por ? ` por ${m.impreso.ultima_por}` : ''}` : 'Imprimir membrete para Transporte'}
                                  aria-label={`Imprimir membrete del pedido ${f.numero}`}
                                  className={`ml-1 inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 text-[11px] font-semibold ${m.impreso ? 'border-amber-500/40 text-amber-500 hover:bg-amber-500/10' : 'border-line text-ink hover:bg-surface2'}`}>
                                  <Printer size={12} aria-hidden /> {m.impreso ? 'Impreso' : 'Membrete'}
                                </button>
                              ) })()}
                            </span>
                          </td>
                          {celdas(f)}
                        </tr>
                        {abierto === f.id && (
                          <tr>
                            <td colSpan={cabecera[pestana].length} className="bg-surface2 px-6 py-2">
                              <div className={f.tn?.eventos?.length ? 'grid gap-4 md:grid-cols-2' : ''}>
                              <div className="min-w-0">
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
                                {f.entrega.local && !esMiPack(f.entrega.local) && !esEpick(f.entrega.local) && ` · retira en ${f.entrega.local.nombre}: ${f.entrega.local.direccion} (base ${f.entrega.local.base})`}
                                {esMiPack(f.entrega.local) && ' · envío por MiPack: lo retira MiPack en 9 de Julio'}
                                {esEpick(f.entrega.local) && ' · envío por E-Pick: lo retira E-Pick en 9 de Julio'}
                                {f.retira && <span className="font-semibold text-ink"> · retira {f.retira}{f.retira_dni ? ` (DNI ${f.retira_dni})` : ''}</span>}
                              </p>
                              {f.entrega.local && (() => { const m = aMembrete(f); return m && (
                                <button type="button" onClick={(e) => { e.stopPropagation(); setMembretes([m]) }}
                                  className="btn-press mt-2 inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface2">
                                  <Printer size={13} aria-hidden /> Membrete para Transporte{esMiPack(m.local) ? ' (MiPack: escanearlo en 9 de Julio al entregárselo a MiPack → Enviado)' : esEpick(m.local) ? ' (E-Pick: no viaja; el estado lo mueve E-Pick)' : m.local.base === ORIGEN_WEB ? ' (retira en 9 de Julio: no viaja, se marca retirado en Transporte)' : ''}
                                  {m.impreso && <span className="font-semibold text-amber-500">· ya impreso {fechaHora(m.impreso.ultima_at)}{m.impreso.ultima_por ? ` por ${m.impreso.ultima_por}` : ''}</span>}
                                </button>
                              ) })()}
                              </div>
                              {!!f.tn?.eventos?.length && <Movimientos tn={f.tn} envio={esMiPack(f.entrega.local)} />}
                              </div>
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
          {membretes && (
            <Suspense fallback={null}>
              <MembretesWeb pedidos={membretes} onClose={() => setMembretes(null)} onImpresos={() => void cargar()} />
            </Suspense>
          )}
          <p className="text-[11px] text-sub/70">
            Espera desde el pago: verde 0-1 día, ámbar 2, rojo 3 o más. La factura se une al pedido por el remito que factura o por el número de operación del pago en sus observaciones.
          </p>
        </>
      )}
    </div>
  )
}
