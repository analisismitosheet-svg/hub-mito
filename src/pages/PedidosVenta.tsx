import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Loader2, Search, ChevronLeft, ChevronRight, RefreshCw, Download, ClipboardList, Ban, ArrowLeft, Printer,
  PackageCheck, X, RefreshCcw, AlertTriangle,
} from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'
import { descripcionesMaestro } from '@/lib/descripcionArticulos'
import { imprimirPedido } from '@/lib/imprimirPedido'
import { cargarStockSku, stockSkuDe, stockArticuloDe, type StockSku } from '@/lib/stockSku'
import { avisarArmados } from '@/lib/push'
import { suscribirCambios } from '@/lib/realtime'
import {
  PRIORIDADES,
  type Armado, type AvanceArmado, type PrioridadArmado,
} from '@/lib/armados'

/* ------------------------------------------------------------------ */
/*  Pedidos de venta (Mayorista)                                       */
/*  Copia de los comprobantes PEDIDO de Dragonfish MITO                */
/*  (sql/pedidos_venta.sql), actualizada cada 15 minutos por          */
/*  puente-sql/scripts/sync-pedidos-venta.js. Mismo diseño que         */
/*  Pedidos de compra.                                                 */
/* ------------------------------------------------------------------ */

interface Pedido {
  codigo: string
  /** código de motivo de Dragonfish (REP, VTD, D…) y su nombre; null = sin motivo */
  motivo: string | null
  motivo_nombre: string | null
  numero: number | null
  descripcion: string | null
  fecha: string | null
  fecha_alta: string | null
  cliente: string | null
  cliente_nombre: string | null
  vendedor: string | null
  observacion: string | null
  total: number | null
  anulado: boolean
  usuario: string | null
  /** Anulado en Dragon: quién y cuándo (de Dragon) y el motivo que se carga en el hub (sql/pedidos_venta_anulados.sql) */
  anulado_at: string | null
  anulado_por: string | null
  anulado_motivo: string | null
  anulado_motivo_por: string | null
  anulado_motivo_at: string | null
}

/** Filtro "sin motivo" (los demás usan el código de Dragonfish) */
const SIN_MOTIVO = '__sin'

/** "REPOSICION LOCALES" -> "Reposición locales" */
function nombreMotivo(p: Pick<Pedido, 'motivo' | 'motivo_nombre'>): string {
  if (!p.motivo) return 'Sin motivo'
  const n = (p.motivo_nombre || p.motivo).trim().toLowerCase().replace('reposicion', 'reposición')
  return n.charAt(0).toUpperCase() + n.slice(1)
}

/** Un color distinto por motivo (los conocidos fijos, el resto de una paleta) */
const COLOR_MOTIVO: Record<string, string> = { REP: '#38bdf8', VTD: '#22c55e', D: '#a78bfa', [SIN_MOTIVO]: '#94a3b8' }
const PALETA_MOTIVO = ['#f472b6', '#f59e0b', '#2dd4bf', '#f87171']
function colorMotivo(clave: string, orden: number): string {
  return COLOR_MOTIVO[clave] ?? PALETA_MOTIVO[orden % PALETA_MOTIVO.length]
}

interface ItemPedido {
  linea: number
  articulo: string | null
  descripcion: string | null
  color: string | null
  color_nombre: string | null
  talle: string | null
  cantidad: number | null
  precio: number | null
  neto: number | null
  iva: number | null
  bruto: number | null
}

const $ = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 })
const plata = (v: number | null | undefined) => (v == null ? '—' : $.format(v))
const fechaCorta = (f: string | null) => (f ? f.split('-').reverse().join('/') : '—')
/** '2026-11-20T21:08:40+00:00' -> '20/11 18:08' (hora de Argentina) */
const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

/** Renglones de un pedido viejo (fuera de los 120 días que guarda Supabase), en vivo por el Puente SQL. */
async function itemsDesdeDragonfish(codigo: string): Promise<ItemPedido[]> {
  if (!supabase) return []
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return []
  const res = await fetch(`/api/sql/pedido-venta-items?codigo=${encodeURIComponent(codigo)}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const body = (await res.json().catch(() => null)) as ItemPedido[] | { error?: string } | null
  if (!res.ok || !Array.isArray(body)) {
    throw new Error((body as { error?: string } | null)?.error ?? `Error ${res.status} leyendo el pedido de Dragonfish`)
  }
  return body
}
const PAGINA = 1000 // filas por pedido a Supabase (su tope por consulta)
const MAX_PEDIDOS = 20000
/** Tope de pedir_armado (SQL): no se pueden pedir más de 100 armados de una. */
const MAX_ARMADO_BULK = 100

/** Qué pedidos se listan (como los repos de Mayorista). Por defecto la semana vigente, lunes a domingo. */
type Periodo = 'hoy' | 'semana' | 'anterior' | 'cuatro' | 'todas'
/** Un solo filtro de fecha: Hoy es una opción más (no se combina con las semanas) */
const PERIODOS: { id: Periodo; label: string }[] = [
  { id: 'hoy', label: '📅 Hoy' },
  { id: 'semana', label: 'Esta semana' },
  { id: 'anterior', label: 'Semana pasada' },
  { id: 'cuatro', label: 'Últimas 4 semanas' },
  { id: 'todas', label: 'Todas' },
]

/** Lunes (AAAA-MM-DD, hora Argentina) de la semana actual menos `semanasAtras`. */
function lunesAR(semanasAtras = 0): string {
  const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' })
  const d = new Date(`${hoy}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - semanasAtras * 7)
  return d.toISOString().slice(0, 10)
}

/** Hoy (AAAA-MM-DD, hora Argentina) — el período "Hoy". */
function hoyAR(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' })
}

function rangoDe(p: Periodo): { desde: string | null; hasta: string | null } {
  if (p === 'hoy') return { desde: hoyAR(), hasta: null }
  if (p === 'semana') return { desde: lunesAR(0), hasta: null }
  if (p === 'anterior') return { desde: lunesAR(1), hasta: lunesAR(0) }
  if (p === 'cuatro') return { desde: lunesAR(3), hasta: null }
  return { desde: null, hasta: null }
}

/** "PEDIDO X 0001-00009878" -> "X 0001-00009878" */
function numeroComprobante(p: Pedido): string {
  const m = /([A-Z]\s+\d{4,5}-\d{8})\s*$/.exec(p.descripcion ?? '')
  return m ? m[1] : p.numero != null ? String(p.numero) : p.codigo
}

const colorDe = (i: ItemPedido) => [i.color, i.color_nombre].filter(Boolean).join(' ')

export default function PedidosVenta() {
  const [pedidos, setPedidos] = useState<Pedido[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actualizado, setActualizado] = useState<string | null>(null)
  const [busqueda, setBusqueda] = useState('')
  // Motivo elegido ('' = todos); queda guardado en este navegador
  const [fMotivo, setFMotivoState] = useState<string>(() => {
    try { return localStorage.getItem('pedidosVenta.motivo') ?? '' } catch { return '' }
  })
  function setFMotivo(m: string) {
    setFMotivoState(m)
    try { localStorage.setItem('pedidosVenta.motivo', m) } catch { /* sin almacenamiento */ }
  }
  // Tildes Armados / Sin armar: qué pedidos se listan según si ya están armados (queda guardado)
  const [verArmados, setVerArmadosState] = useState<boolean>(() => {
    try { return localStorage.getItem('pedidosVenta.verArmados') !== '0' } catch { return true }
  })
  const [verSinArmar, setVerSinArmarState] = useState<boolean>(() => {
    try { return localStorage.getItem('pedidosVenta.verSinArmar') !== '0' } catch { return true }
  })
  function setVerArmados(v: boolean) {
    setVerArmadosState(v)
    try { localStorage.setItem('pedidosVenta.verArmados', v ? '1' : '0') } catch { /* sin almacenamiento */ }
  }
  function setVerSinArmar(v: boolean) {
    setVerSinArmarState(v)
    try { localStorage.setItem('pedidosVenta.verSinArmar', v ? '1' : '0') } catch { /* sin almacenamiento */ }
  }
  const [sel, setSel] = useState<string | null>(null)
  const [periodo, setPeriodoState] = useState<Periodo>(() => {
    try {
      const g = localStorage.getItem('pedidosVenta.periodo') as Periodo | null
      return g && PERIODOS.some((x) => x.id === g) ? g : 'semana'
    } catch {
      return 'semana'
    }
  })
  function setPeriodo(p: Periodo) {
    setPeriodoState(p)
    setSel(null)
    try { localStorage.setItem('pedidosVenta.periodo', p) } catch { /* sin almacenamiento: no pasa nada */ }
  }

  // Botón "Actualizar datos": fuerza la copia desde el SQL (api/pedidos-sync.ts?tipo=venta)
  const [forzando, setForzando] = useState(false)
  const [avisoSync, setAvisoSync] = useState<{ ok: boolean; texto: string } | null>(null)
  // Sube al actualizar: vuelve a traer los artículos del pedido abierto
  const [version, setVersion] = useState(0)

  const [items, setItems] = useState<ItemPedido[]>([])
  const [cargandoItems, setCargandoItems] = useState(false)

  const [stock, setStock] = useState<StockSku | null>(null)
  const [cargandoStock, setCargandoStock] = useState(true)
  const [stockNota, setStockNota] = useState<string | null>(null)

  // Deep-link: ?abrir=CODIGO abre ese pedido directo (viene de la campana, por
  // ejemplo un aviso de faltantes de stock).
  const [params, setParams] = useSearchParams()
  useEffect(() => {
    const abrir = params.get('abrir')
    if (!abrir) return
    setSel(abrir)
    const limpiar = new URLSearchParams(params)
    limpiar.delete('abrir')
    setParams(limpiar, { replace: true })
  }, [params, setParams])

  const cargar = useCallback(async () => {
    if (!supabase) return
    setCargando(true)
    setError(null)
    try {
      // Solo el período elegido; "Todas" son miles: se traen de a PAGINA (tope de Supabase por consulta)
      const { desde: fDesde, hasta: fHasta } = rangoDe(periodo)
      const lista: Pedido[] = []
      for (let desde = 0; desde < MAX_PEDIDOS; desde += PAGINA) {
        let consulta = supabase
          .from('pedidos_venta')
          .select('codigo,motivo,motivo_nombre,numero,descripcion,fecha,fecha_alta,cliente,cliente_nombre,vendedor,observacion,total,anulado,usuario,anulado_at,anulado_por,anulado_motivo,anulado_motivo_por,anulado_motivo_at')
        if (fDesde) consulta = consulta.gte('fecha', fDesde)
        if (fHasta) consulta = consulta.lt('fecha', fHasta)
        const { data, error: e } = await consulta
          .order('fecha', { ascending: false })
          .order('numero', { ascending: false })
          .order('codigo', { ascending: true })
          .range(desde, desde + PAGINA - 1)
        if (e) throw new Error(e.message)
        const pagina = (data as Pedido[] | null) ?? []
        lista.push(...pagina)
        if (pagina.length < PAGINA) break
      }
      const { data: sync } = await supabase.from('pedidos_venta_sync').select('ultima_at').maybeSingle()
      setPedidos(lista)
      setActualizado((sync as { ultima_at: string | null } | null)?.ultima_at ?? null)
      setSel((prev) => prev ?? (window.matchMedia('(min-width: 1024px)').matches ? lista[0]?.codigo ?? null : null))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar los pedidos.')
    } finally {
      setCargando(false)
    }
  }, [periodo])

  useEffect(() => {
    void cargar()
  }, [cargar])

  /* ------------------------------------------------------------------ */
  /*  Pedir armado (sql/mayorista_armados.sql)                           */
  /*  Se pide desde el pedido abierto o en bloque con la selección.      */
  /*  El estado se refresca en vivo (Supabase Realtime): el pedido se    */
  /*  pone en verde a medida que el legajo escanea.                      */
  /* ------------------------------------------------------------------ */
  const { isAdmin, can } = useAuth()
  /** Admin y quien tenga pedidos_venta.separar (Nahuel) tildan las líneas que ya separaron */
  const puedeSeparar = isAdmin || can('pedidos_venta.separar')
  const [armados, setArmados] = useState<Record<string, Armado>>({}) // por código de pedido
  const [avanceArmados, setAvanceArmados] = useState<Record<string, AvanceArmado>>({})
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set())
  const [pedirA, setPedirA] = useState<string[] | null>(null)
  const [prioridadElegida, setPrioridadElegida] = useState<PrioridadArmado>('normal')
  const [obsArmado, setObsArmado] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [avisoArmado, setAvisoArmado] = useState<{ ok: boolean; texto: string } | null>(null)

  // Quién tiene / hizo cada pedido y su avance: sale ya armado de pedidos_venta_estado
  // (sql/pedidos_venta_estado.sql, la mantienen triggers en la base), solo del período elegido.
  const cargarArmados = useCallback(async () => {
    if (!supabase) return
    const { desde: fDesde, hasta: fHasta } = rangoDe(periodo)
    type FilaEstado = {
      codigo: string; fecha: string | null; origen: 'armado' | 'repo' | 'cerrado'; estado: Armado['estado']
      armado_id: string | null; lote_id: string | null; local: string | null; prioridad: string | null; obs: string | null
      legajo: string | null; nombre: string | null; lineas: number; lineas_ok: number; unidades: number
      unidades_ok: number; faltantes: number; actualizado_at: string
      liberado_motivo: string | null; liberado_nombre: string | null; liberado_at: string | null
    }
    const filas: FilaEstado[] = []
    for (let d = 0; d < 50000; d += 1000) {
      let q = supabase.from('pedidos_venta_estado').select('codigo,fecha,origen,estado,armado_id,lote_id,local,prioridad,obs,legajo,nombre,lineas,lineas_ok,unidades,unidades_ok,faltantes,actualizado_at,liberado_motivo,liberado_nombre,liberado_at')
      if (fDesde) q = q.gte('fecha', fDesde)
      if (fHasta) q = q.lt('fecha', fHasta)
      const { data, error } = await q.order('codigo').range(d, d + 999)
      if (error || !data) return
      filas.push(...(data as FilaEstado[]))
      if (data.length < 1000) break
    }
    const porCodigo: Record<string, Armado> = {}
    const avances: Record<string, AvanceArmado> = {}
    for (const f of filas) {
      const id = f.armado_id ?? (f.lote_id ? `repo:${f.lote_id}:${f.local}` : `repo:cerrado:${f.codigo}`)
      const esRepo = f.origen !== 'armado'
      // pendiente = a quién le toca; aceptado/hecho = quién lo tomó
      const empezado = f.estado !== 'pendiente'
      porCodigo[f.codigo] = {
        id, pedido_codigo: f.codigo, pedido_numero: null, cliente: f.local, cliente_nombre: null,
        prioridad: (f.prioridad as Armado['prioridad']) ?? 'normal', estado: f.estado, obs: f.obs,
        creado_at: f.actualizado_at, creado_por: null, aceptado_at: null, aceptado_por: null,
        aceptado_legajo: empezado ? f.legajo : null, aceptado_nombre: empezado ? f.nombre : null,
        hecho_at: f.estado === 'hecho' ? f.actualizado_at : null, faltantes: f.faltantes,
        asignado_legajo: f.legajo, asignado_nombre: f.nombre, asignado_local: f.local, repo: esRepo,
        liberado_motivo: f.liberado_motivo, liberado_nombre: f.liberado_nombre,
        liberado_at: f.liberado_at, liberado_veces: f.liberado_motivo ? 1 : 0,
      }
      if (f.lineas > 0) avances[id] = { lineas: f.lineas, lineasOk: f.lineas_ok, unidades: f.unidades, unidadesOk: f.unidades_ok }
    }
    setArmados(porCodigo)
    setAvanceArmados(avances)
  }, [periodo])

  useEffect(() => {
    void cargarArmados()
    // En vivo: pedidos_venta_estado lo actualizan los triggers apenas el piso escanea
    // (sql/pedidos_realtime.sql publica la tabla en Supabase Realtime).
    const desuscribir = suscribirCambios(['pedidos_venta_estado'], () => void cargarArmados())
    // Respaldo por si Realtime no está disponible: refresco lento, solo con la pestaña visible.
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void cargarArmados()
    }, 60000)
    return () => {
      desuscribir()
      window.clearInterval(id)
    }
  }, [cargarArmados])

  /** Admin: borra el armado pedido (sql/armado_sin_asignar_y_quitar.sql). */
  async function sacarArmado(id: string, numero: number | null) {
    if (!supabase) return
    if (!window.confirm(`¿Sacar el armado del pedido N° ${numero ?? ''}? Se borra lo escaneado de ese armado.`)) return
    const { error: e } = await supabase.rpc('armado_quitar', { p_id: id })
    setAvisoArmado(e ? { ok: false, texto: e.message } : { ok: true, texto: `Se sacó el armado del pedido N° ${numero ?? ''}.` })
    await cargarArmados()
  }

  /** Abre el selector de prioridad para esos pedidos (sin los que ya están pedidos). */
  /** Completo = todo en verde (hecho y sin faltantes): solo el admin lo puede volver a pedir (sql/pedidos_completos.sql) */
  const esCompleto = (c: string) => armados[c]?.estado === 'hecho' && (armados[c]?.faltantes ?? 0) === 0

  function pedirArmadoDe(codigos: string[]) {
    const nuevos = codigos.filter((c) => (!armados[c] || armados[c].estado === 'hecho') && (isAdmin || !esCompleto(c)))
    if (nuevos.length === 0) {
      setAvisoArmado({
        ok: false,
        texto: codigos.some((c) => esCompleto(c))
          ? 'Esos pedidos ya están completos (todo en verde): solo el administrador los puede volver a pedir.'
          : 'Esos pedidos ya tienen un armado activo.',
      })
      return
    }
    setAvisoArmado(null)
    setPrioridadElegida('normal')
    setObsArmado('')
    // pedir_armado rechaza más de 100: se recorta y se avisa, en vez de fallar con error seco.
    if (nuevos.length > MAX_ARMADO_BULK) {
      setAvisoArmado({
        ok: false,
        texto: `Se puede pedir el armado de hasta ${MAX_ARMADO_BULK} pedidos por vez. Quedan afuera ${nuevos.length - MAX_ARMADO_BULK} de esta selección.`,
      })
      setPedirA(nuevos.slice(0, MAX_ARMADO_BULK))
    } else {
      setPedirA(nuevos)
    }
  }

  async function enviarArmado() {
    if (!supabase || !pedirA || enviando) return
    setEnviando(true)
    try {
      const { data, error } = await supabase.rpc('pedir_armado', {
        p_codigos: pedirA,
        p_prioridad: prioridadElegida,
        p_obs: obsArmado.trim() ? obsArmado.trim() : null,
      })
      if (error) throw new Error(error.message)
      const n = typeof data === 'number' ? data : 0
      // Aviso push a los celulares de los legajos (suena aunque estén bloqueados)
      if (n > 0) void avisarArmados()
      const descartados = pedirA.length - n
      setAvisoArmado(
        n > 0
          ? {
              ok: true,
              texto:
                `Se pidió el armado de ${n} pedido${n === 1 ? '' : 's'} · prioridad ${PRIORIDADES[prioridadElegida].label}. ` +
                'Le llega a todos los legajos con el celular sonando.' +
                (descartados ? ` ${descartados} no se pidieron (anulados o ya pedidos).` : ''),
            }
          : { ok: false, texto: 'Ningún pedido se pudo pedir: ya tienen un armado activo.' },
      )
      setSeleccion(new Set())
      setPedirA(null)
      await cargarArmados()
    } catch (e) {
      setAvisoArmado({ ok: false, texto: e instanceof Error ? e.message : 'No se pudo pedir el armado.' })
    } finally {
      setEnviando(false)
    }
  }

  // Ítems del pedido elegido. La descripción es la ADICIONAL del maestro de artículos
  // (public.articulos, igual que en todo el hub); si no está, la del renglón de Dragonfish.
  useEffect(() => {
    if (!sel || !supabase) {
      setItems([])
      return
    }
    let vivo = true
    setCargandoItems(true)
    void supabase
      .from('pedidos_venta_items')
      .select('linea,articulo,descripcion,color,color_nombre,talle,cantidad,precio,neto,iva,bruto')
      .eq('codigo', sel)
      .order('linea', { ascending: true })
      .range(0, 4999)
      .then(async ({ data, error: e }) => {
        if (!vivo) return
        if (e) setError(e.message)
        let its = (data as ItemPedido[] | null) ?? []
        // En Supabase solo quedan los renglones de los últimos 120 días
        // (sql/pedidos_venta_items_ventana.sql): los de un pedido viejo se leen en vivo de Dragonfish.
        if (!e && its.length === 0) {
          try {
            its = await itemsDesdeDragonfish(sel)
          } catch (err) {
            if (vivo) setError(err instanceof Error ? err.message : 'No se pudo leer el pedido de Dragonfish')
          }
          if (!vivo) return
        }
        setItems(its)
        setCargandoItems(false)
        const desc = await descripcionesMaestro(its.map((i) => i.articulo ?? '')).catch(() => new Map<string, string>())
        if (vivo && desc.size) {
          setItems(its.map((i) => ({ ...i, descripcion: desc.get(String(i.articulo ?? '').toUpperCase()) || i.descripcion })))
        }
      })
    return () => { vivo = false }
  }, [sel, version])

  // Estado de cada renglón (armado o repo diaria, sql/estado_lineas_pedido.sql): se pinta en verde
  // lo que ya salió. Se vuelve a pedir cuando cambia el avance del armado/repo (refresco de 12 s).
  const [estadoLineas, setEstadoLineas] = useState<Record<number, { enviadas: number; estado: string; corregida: boolean; corregidaNombre: string | null }>>({})
  // Sube cuando el admin marca o desmarca una línea, para volver a pedir el estado
  const [correccion, setCorreccion] = useState(0)
  const [marcando, setMarcando] = useState<number | null>(null)
  const huellaAvance = sel ? `${armados[sel]?.estado ?? ''}|${armados[sel] ? (avanceArmados[armados[sel].id]?.unidadesOk ?? '') : ''}` : ''
  useEffect(() => {
    if (!sel || !supabase) { setEstadoLineas({}); return }
    let vivo = true
    void supabase.rpc('estado_lineas_pedido', { p_codigo: sel }).then(({ data }) => {
      if (!vivo) return
      const m: Record<number, { enviadas: number; estado: string; corregida: boolean; corregidaNombre: string | null }> = {}
      for (const f of (data as { linea: number; enviadas: number; estado: string; corregida: boolean; corregida_nombre: string | null }[] | null) ?? []) {
        m[f.linea] = { enviadas: f.enviadas, estado: f.estado, corregida: Boolean(f.corregida), corregidaNombre: f.corregida_nombre }
      }
      setEstadoLineas(m)
    })
    return () => { vivo = false }
  }, [sel, version, huellaAvance, correccion])

  // Stock por SKU (color y talle) de las líneas: la lib lo baja una vez por
  // sesión y lo guarda; mientras no llegue, la columna muestra "—".
  useEffect(() => {
    let vivo = true
    setCargandoStock(true)
    cargarStockSku()
      .then((st) => {
        if (vivo) {
          setStock(st)
          setStockNota(null)
        }
      })
      .catch((e) => {
        if (!vivo) return
        const m = e instanceof Error ? e.message : 'No se pudo cargar el stock.'
        setStockNota(
          /vista no habilitada/i.test(m)
            ? 'No se pudo cargar el stock: habilitá DESKTOP-OA4GU6I:VISTAS_CONSOLIDADAS.dbo.vw_STOCK_SKU_MITO en Configuraciones > Conexión SQL.'
            : m,
        )
      })
      .finally(() => {
        if (vivo) setCargandoStock(false)
      })
    return () => {
      vivo = false
    }
  }, [])

  async function actualizarDatos() {
    if (!supabase || forzando) return
    setForzando(true)
    setAvisoSync(null)
    try {
      const { data } = await supabase.auth.getSession()
      const r = await fetch('/api/pedidos-sync?tipo=venta', {
        method: 'POST',
        headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` },
      })
      const cuerpo = (await r.json().catch(() => null)) as { ok?: boolean; error?: string } | null
      if (!r.ok || !cuerpo?.ok) throw new Error(cuerpo?.error ?? `Error ${r.status}`)
      await cargar()
      setAvisoSync({ ok: true, texto: 'Datos actualizados desde el SQL.' })
      setVersion((v) => v + 1)
    } catch (e) {
      setAvisoSync({ ok: false, texto: e instanceof Error ? e.message : 'No se pudieron actualizar los datos.' })
    } finally {
      setForzando(false)
    }
  }

  // Motivos del período con su cantidad (para los chips): los conocidos primero
  const motivos = useMemo(() => {
    const m = new Map<string, { clave: string; nombre: string; n: number }>()
    for (const p of pedidos) {
      const clave = p.motivo || SIN_MOTIVO
      const actual = m.get(clave) ?? { clave, nombre: nombreMotivo(p), n: 0 }
      actual.n++
      m.set(clave, actual)
    }
    const orden = ['REP', 'VTD', 'D']
    return [...m.values()].sort((a, b) => {
      const ia = a.clave === SIN_MOTIVO ? 99 : orden.indexOf(a.clave) === -1 ? 50 : orden.indexOf(a.clave)
      const ib = b.clave === SIN_MOTIVO ? 99 : orden.indexOf(b.clave) === -1 ? 50 : orden.indexOf(b.clave)
      return ia - ib || a.nombre.localeCompare(b.nombre, 'es')
    })
  }, [pedidos])
  // Si el motivo guardado no tiene pedidos en este período (ej. Hoy sin reposiciones), se ven todos
  const motivoActivo = fMotivo && motivos.some((m) => m.clave === fMotivo) ? fMotivo : ''
  const colorDeMotivo = (clave: string) => colorMotivo(clave, Math.max(0, motivos.findIndex((m) => m.clave === clave)))

  const q = busqueda.trim().toUpperCase()

  // Búsqueda por artículo (código o descripción): la hace la base sobre los
  // renglones de todos los pedidos; desde 3 letras y después de una pausa
  const [porArticulo, setPorArticulo] = useState<Set<string> | null>(null)
  const [buscandoArticulo, setBuscandoArticulo] = useState(false)
  useEffect(() => {
    setPorArticulo(null)
    if (!supabase || q.length < 3) {
      setBuscandoArticulo(false)
      return
    }
    let activo = true
    setBuscandoArticulo(true)
    const t = setTimeout(() => {
      void supabase!.rpc('pedidos_venta_por_articulo', { q }).then(({ data, error }) => {
        if (!activo) return
        setBuscandoArticulo(false)
        if (!error && Array.isArray(data)) setPorArticulo(new Set(data as string[]))
      })
    }, 400)
    return () => {
      activo = false
      clearTimeout(t)
    }
  }, [q])

  // Armado = terminado (armado 🏁, repo ✓ o cerrado). En curso o sin pedir cuenta como sin armar.
  const estaArmado = useCallback((c: string) => armados[c]?.estado === 'hecho', [armados])
  const porMotivo = useMemo(
    () => (motivoActivo ? pedidos.filter((p) => (p.motivo || SIN_MOTIVO) === motivoActivo) : pedidos),
    [pedidos, motivoActivo],
  )
  const nArmados = useMemo(() => porMotivo.filter((p) => estaArmado(p.codigo)).length, [porMotivo, estaArmado])

  const visibles = useMemo(() => {
    const porArmado = verArmados && verSinArmar
      ? porMotivo
      : porMotivo.filter((p) => (estaArmado(p.codigo) ? verArmados : verSinArmar))
    if (!q) return porArmado
    return porArmado.filter(
      (p) =>
        [String(p.numero ?? ''), p.descripcion, p.cliente, p.cliente_nombre, p.observacion, fechaCorta(p.fecha)]
          .some((v) => String(v ?? '').toUpperCase().includes(q)) || !!porArticulo?.has(p.codigo),
    )
  }, [porMotivo, q, porArticulo, verArmados, verSinArmar, estaArmado])

  // Selección múltiple para pedir el armado de varios pedidos de una
  const alternarSeleccion = (codigo: string) =>
    setSeleccion((prev) => {
      const s = new Set(prev)
      if (s.has(codigo)) s.delete(codigo)
      else s.add(codigo)
      return s
    })
  const tildarTodo = () => setSeleccion(new Set(visibles.map((p) => p.codigo)))
  const limpiarSeleccion = () => setSeleccion(new Set())

  const idx = visibles.findIndex((p) => p.codigo === sel)
  const pedido = pedidos.find((p) => p.codigo === sel) ?? null

  // Motivo de anulación (lo pide el cartel del pedido anulado)
  const [textoMotivo, setTextoMotivo] = useState('')
  const [editMotivo, setEditMotivo] = useState(false)
  const [guardandoMotivo, setGuardandoMotivo] = useState(false)
  useEffect(() => {
    setTextoMotivo('')
    setEditMotivo(false)
  }, [sel])

  async function guardarMotivoAnulacion(codigo: string) {
    if (!supabase || !textoMotivo.trim()) return
    setGuardandoMotivo(true)
    const { error: e } = await supabase.rpc('pedido_venta_motivo_anulacion', { p_codigo: codigo, p_motivo: textoMotivo.trim() })
    if (!e) {
      const { data } = await supabase
        .from('pedidos_venta')
        .select('anulado_motivo,anulado_motivo_por,anulado_motivo_at')
        .eq('codigo', codigo)
        .maybeSingle()
      if (data) setPedidos((l) => l.map((p) => (p.codigo === codigo ? { ...p, ...(data as Partial<Pedido>) } : p)))
      setEditMotivo(false)
    }
    setGuardandoMotivo(false)
    if (e) window.alert(`No se pudo guardar el motivo: ${e.message}`)
  }
  /** Estado del armado de este pedido (si está pedido a armar). */
  /**
   * El admin pasa a verde una línea que quedó en rojo (o deshace la marca). Queda en una
   * tabla aparte: no toca lo que escaneó el piso ni las estadísticas de Eficiencia mayorista.
   */
  async function marcarLinea(codigo: string, linea: number, ok: boolean) {
    if (!supabase || !isAdmin) return
    if (ok && !window.confirm(`Marcar esta línea como ENCONTRADA.\n\nQueda en verde para todos y en las estadísticas figura como revisada por un administrador, pero no cambia el rendimiento del piso.`)) return
    setMarcando(linea)
    const { error } = await supabase.rpc('marcar_linea_pedido', { p_codigo: codigo, p_linea: linea, p_ok: ok })
    setMarcando(null)
    if (error) { window.alert(`No se pudo marcar: ${error.message}`); return }
    setCorreccion((v) => v + 1)
  }

  /* ------------------------------------------------------------------ */
  /*  Separado por línea (sql/pedidos_venta_separado.sql)                */
  /*  Marca informativa por SKU: no toca armados, repos ni Eficiencia.   */
  /* ------------------------------------------------------------------ */
  const claveSku = (art: string | null, col: string | null, tal: string | null) =>
    [art, col, tal].map((v) => String(v ?? '').trim().toUpperCase()).join('|')
  const [separados, setSeparados] = useState<Map<string, { cantidad: number | null; nombre: string | null; at: string }>>(new Map())
  const [separando, setSeparando] = useState<string | null>(null)
  const cargarSeparados = useCallback(async (codigo: string | null) => {
    if (!supabase || !codigo) { setSeparados(new Map()); return }
    const { data } = await supabase
      .from('pedidos_venta_separado')
      .select('articulo,color,talle,cantidad,marcado_nombre,marcado_at')
      .eq('codigo', codigo)
    const m = new Map<string, { cantidad: number | null; nombre: string | null; at: string }>()
    for (const f of (data as { articulo: string; color: string; talle: string; cantidad: number | null; marcado_nombre: string | null; marcado_at: string }[] | null) ?? []) {
      m.set(claveSku(f.articulo, f.color, f.talle), { cantidad: f.cantidad, nombre: f.marcado_nombre, at: f.marcado_at })
    }
    setSeparados(m)
  }, [])
  useEffect(() => {
    setSeparados(new Map())
    void cargarSeparados(sel)
  }, [sel, version, cargarSeparados])

  /** Unidades separadas de la línea (null en la base = la línea entera, marcas viejas) */
  const separadasDe = (i: ItemPedido) => {
    const s = separados.get(claveSku(i.articulo, i.color, i.talle))
    return s ? (s.cantidad ?? Math.round(i.cantidad ?? 0)) : 0
  }
  /** Guarda cuántas se separaron de la línea (0 = sin separar) */
  async function marcarSeparado(codigo: string, i: ItemPedido, cantidad: number) {
    if (!supabase || !puedeSeparar) return
    const k = claveSku(i.articulo, i.color, i.talle)
    const tope = Math.round(i.cantidad ?? 0)
    const cant = Math.max(0, Math.min(Math.round(cantidad) || 0, tope))
    if (cant === separadasDe(i)) return
    setSeparando(k)
    const { error } = await supabase.rpc('marcar_separado_pedido', {
      p_codigo: codigo, p_articulo: i.articulo ?? '', p_color: i.color ?? '', p_talle: i.talle ?? '', p_cantidad: cant,
    })
    if (error) window.alert(`No se pudo marcar: ${error.message}`)
    await cargarSeparados(codigo)
    setSeparando(null)
  }

  const armPedido = pedido ? (armados[pedido.codigo] ?? null) : null
  const avancePedido = armPedido ? avanceArmados[armPedido.id] : undefined

  /* Armados de cortes nuevos del pedido (sql/cortes_pedir_armado.sql): son de un solo
     artículo y no cambian el estado del pedido; se muestran aparte. */
  const [cortesPedido, setCortesPedido] = useState<{ id: string; estado: string; corte_articulo: string; aceptado_nombre: string | null; faltantes: number; hecho_at: string | null }[]>([])
  const codigoAbierto = pedido?.codigo ?? null
  useEffect(() => {
    if (!supabase || !codigoAbierto) { setCortesPedido([]); return }
    const sb = supabase
    let vivo = true
    const cargar = async () => {
      const { data } = await sb
        .from('mayorista_armados')
        .select('id,estado,corte_articulo,aceptado_nombre,faltantes,hecho_at')
        .eq('pedido_codigo', codigoAbierto)
        .not('corte_articulo', 'is', null)
        .order('creado_at', { ascending: false })
        .limit(10)
      if (!vivo) return
      const hace3d = Date.now() - 3 * 864e5
      setCortesPedido(((data ?? []) as typeof cortesPedido).filter((c) => c.estado !== 'hecho' || (c.hecho_at && new Date(c.hecho_at).getTime() > hace3d)))
    }
    void cargar()
    const desuscribir = suscribirCambios(['mayorista_armados'], () => void cargar(), { espera: 1500 })
    return () => { vivo = false; desuscribir() }
  }, [codigoAbierto]) // eslint-disable-line react-hooks/exhaustive-deps
  const ir = (d: number) => {
    const p = visibles[idx + d]
    if (p) setSel(p.codigo)
  }

  /** Unidades que el admin pasó a verde a mano: se descuentan del aviso de faltantes */
  const faltantesCorregidos = useMemo(
    () => items.reduce((a, i) => {
      const el = estadoLineas[i.linea]
      return el?.corregida ? a + Math.max((i.cantidad ?? 0) - (el.enviadas ?? 0), 0) : a
    }, 0),
    [items, estadoLineas],
  )
  const faltantesVisibles = Math.max((armPedido?.faltantes ?? 0) - faltantesCorregidos, 0)

  const tot = useMemo(
    () =>
      items.reduce(
        (a, i) => ({
          cant: a.cant + (i.cantidad ?? 0),
          neto: a.neto + (i.neto ?? 0),
          iva: a.iva + (i.iva ?? 0),
          bruto: a.bruto + (i.bruto ?? 0),
        }),
        { cant: 0, neto: 0, iva: 0, bruto: 0 },
      ),
    [items],
  )

  async function exportar() {
    if (!pedido) return
    const XLSX = await import('xlsx')
    const wb = XLSX.utils.book_new()
    const filas = items.map((i) => ({
      Artículo: i.articulo ?? '',
      Descripción: i.descripcion ?? '',
      Color: colorDe(i),
      Talle: i.talle ?? '',
      Cantidad: i.cantidad ?? 0,
      Stock: stockSkuDe(stock, i.articulo, i.color, i.talle) ?? '',
      Precio: i.precio ?? 0,
      Neto: i.neto ?? 0,
      IVA: i.iva ?? 0,
      Total: i.bruto ?? 0,
    }))
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas), 'Pedido')
    XLSX.writeFile(wb, `pedido_venta_${pedido.numero ?? pedido.codigo}.xlsx`)
  }

  function imprimir() {
    if (!pedido) return
    // Solo los artículos con stock de ese color y talle. Si de una línea no hay dato de stock
    // (la vista no cargó o vino cortada) se imprime igual: no se esconde lo que no se puede confirmar.
    const conStock = items.filter((i) => {
      const s = stockSkuDe(stock, i.articulo, i.color, i.talle)
      return s === null || s > 0
    })
    const omitidas = items.length - conStock.length
    const sinDato = conStock.filter((i) => stockSkuDe(stock, i.articulo, i.color, i.talle) === null).length
    if (!conStock.length) {
      window.alert('Ningún artículo de este pedido tiene stock: no hay nada para imprimir.')
      return
    }
    void imprimirPedido(
      {
        titulo: 'Pedido de venta',
        comprobante: numeroComprobante(pedido),
        fecha: pedido.fecha,
        persona: { etiqueta: 'Cliente', codigo: pedido.cliente, nombre: pedido.cliente_nombre },
        datos: [
          { etiqueta: 'Vendedor', valor: pedido.vendedor },
          { etiqueta: 'Usuario', valor: pedido.usuario },
          { etiqueta: 'Observación', valor: pedido.observacion },
        ],
        total: pedido.total,
        anulado: pedido.anulado,
        aviso: [
          omitidas ? `Solo con stock: se omitieron ${omitidas} sin stock` : '',
          sinDato ? `${sinDato} sin dato de stock` : '',
        ].filter(Boolean).join(' · ') || undefined,
      },
      conStock.map((i) => ({ ...i, color: colorDe(i) })),
    )
  }

  const campo = (etiqueta: string, valor: React.ReactNode, ancho = '') => (
    <div className={`min-w-0 ${ancho}`}>
      <p className="text-[11px] font-medium uppercase tracking-wide text-sub">{etiqueta}</p>
      <p className="truncate text-sm font-semibold text-ink">{valor || '—'}</p>
    </div>
  )

  /**
   * Celda de Stock: el del color y talle EXACTOS de la línea, no el del
   * artículo entero. Rojo si está en 0, ámbar si no alcanza para la
   * cantidad pedida. El total del artículo va en el título.
   */
  const celdaStock = (i: ItemPedido) => {
    const s = stockSkuDe(stock, i.articulo, i.color, i.talle)
    if (s === null) {
      return (
        <span className="text-sub" title="Sin dato de ese color y talle: la vista no lo trae o no se pudo verificar">
          —
        </span>
      )
    }
    const falta = (i.cantidad ?? 0) - s
    const total = stockArticuloDe(stock, i.articulo)
    const detalle = [
      `Color y talle: ${n0.format(s)}`,
      total != null ? `Artículo completo: ${n0.format(total)}` : null,
      falta > 0 ? `Faltan ${n0.format(falta)} para la cantidad pedida` : 'Alcanza para la cantidad pedida',
    ]
      .filter(Boolean)
      .join(' · ')
    const clase =
      s === 0 ? 'font-semibold text-brand-400' : falta > 0 ? 'font-semibold text-amber-500' : 'text-emerald-500'
    return (
      <span className={clase} title={detalle}>
        {n0.format(s)}
      </span>
    )
  }

  return (
    <Layout>
      <BackButton />
      <header className="mb-3 mt-2 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">Pedidos de venta</h1>
          <p className="text-sm text-sub">
            {pedidos.length} pedidos
            {actualizado && ` · actualizado ${new Date(actualizado).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}`}
          </p>
        </div>
        <button
          onClick={() => void actualizarDatos()}
          disabled={forzando}
          className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl bg-amber-600 px-4 text-sm font-semibold text-white shadow-soft transition hover:bg-amber-700 disabled:opacity-60"
          title="Trae los pedidos de los últimos 7 días del SQL ahora (tarda unos segundos)"
        >
          <RefreshCw size={15} aria-hidden className={forzando ? 'animate-spin' : ''} />
          {forzando ? 'Actualizando…' : 'Actualizar datos'}
        </button>
      </header>

      {avisoSync && (
        <p
          role="status"
          className={`mb-3 rounded-xl border p-3 text-sm ${
            avisoSync.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400' : 'border-brand-600/30 bg-brand-600/10 text-brand-400'
          }`}
        >
          {avisoSync.texto}
        </p>
      )}

      {avisoArmado && (
        <p
          role="status"
          className={`mb-3 rounded-xl border p-3 text-sm ${
            avisoArmado.ok
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
              : 'border-brand-600/30 bg-brand-600/10 text-brand-400'
          }`}
        >
          {avisoArmado.texto}
        </p>
      )}

      {error && (
        <p role="alert" className="mb-3 rounded-xl border border-brand-600/30 bg-brand-600/10 p-3 text-sm text-brand-400">{error}</p>
      )}

      {/* Si no se pudo cargar el stock, la columna queda en "—" y se avisa acá */}
      {stockNota && (
        <p role="status" className="mb-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-500">
          {stockNota}
        </p>
      )}

      {/* Período: por defecto la semana vigente (la elección queda guardada en este navegador) */}
      <div role="tablist" aria-label="Período" className="mb-3 flex gap-1.5 overflow-x-auto pb-1">
        {PERIODOS.map((p) => (
          <button
            key={p.id}
            role="tab"
            aria-selected={periodo === p.id}
            onClick={() => setPeriodo(p.id)}
            className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
              periodo === p.id
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-500'
                : 'border-line text-sub hover:border-line2 hover:text-ink'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Motivo: separa los pedidos por el motivo de Dragonfish */}
      {motivos.length > 0 && (
        <div role="tablist" aria-label="Motivo" className="mb-3 flex items-center gap-1.5 overflow-x-auto pb-1">
          <span className="shrink-0 text-xs font-medium text-sub">Motivo:</span>
          {[{ clave: '', nombre: 'Todos', n: pedidos.length }, ...motivos].map((m) => {
            const activo = motivoActivo === m.clave
            const color = m.clave ? colorDeMotivo(m.clave) : '#f59e0b'
            return (
              <button
                key={m.clave || 'todos'}
                role="tab"
                aria-selected={activo}
                onClick={() => setFMotivo(m.clave)}
                className="shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition"
                style={
                  activo
                    ? { borderColor: `${color}80`, backgroundColor: `${color}26`, color }
                    : undefined
                }
              >
                <span className={activo ? '' : 'text-sub'}>{m.nombre}</span>
                <span className="ml-1.5 tabular-nums opacity-70">{m.n.toLocaleString('es-AR')}</span>
              </button>
            )
          })}
        </div>
      )}

      {/* Armados / sin armar: armado = terminado (🏁 / REPO ✓); en curso cuenta como sin armar */}
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
        <span className="font-medium text-sub">Mostrar:</span>
        <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-ink">
          <input
            type="checkbox"
            checked={verSinArmar}
            onChange={(e) => setVerSinArmar(e.target.checked)}
            className="h-4 w-4 cursor-pointer accent-amber-500"
          />
          Sin armar
          <span className="tabular-nums text-sub">{(porMotivo.length - nArmados).toLocaleString('es-AR')}</span>
        </label>
        <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-ink">
          <input
            type="checkbox"
            checked={verArmados}
            onChange={(e) => setVerArmados(e.target.checked)}
            className="h-4 w-4 cursor-pointer accent-emerald-500"
          />
          Armados
          <span className="tabular-nums text-sub">{nArmados.toLocaleString('es-AR')}</span>
        </label>
      </div>

      <div className="grid gap-4 pb-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
        {/* ---------- Lista de pedidos ---------- */}
        <aside className={`${sel ? 'hidden lg:block' : ''} min-w-0`}>
          <div className="relative mb-2">
            <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sub" />
            {buscandoArticulo && (
              <Loader2 size={15} aria-label="Buscando en los artículos" className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-sub" />
            )}
            <input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Número, cliente, fecha, artículo…"
              aria-label="Buscar pedido"
              className="h-11 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm text-ink outline-none transition placeholder:text-sub/70 focus-visible:border-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500/40"
            />
          </div>

          {/* Selección múltiple: para pedir el armado de varios pedidos de una */}
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={tildarTodo}
              disabled={visibles.length === 0}
              className="btn-press rounded-lg border border-line px-2.5 py-1.5 font-medium text-sub transition hover:border-line2 hover:text-ink disabled:opacity-40"
            >
              Tildar todo ({visibles.length.toLocaleString('es-AR')})
            </button>
            {seleccion.size > 0 && (
              <>
                <span className="font-semibold tabular-nums text-amber-500">
                  {seleccion.size} seleccionado{seleccion.size === 1 ? '' : 's'}
                </span>
                <button
                  type="button"
                  onClick={limpiarSeleccion}
                  className="rounded-lg px-1.5 py-1 font-medium text-sub transition hover:text-ink"
                >
                  Limpiar
                </button>
              </>
            )}
          </div>

          <div className="overflow-hidden rounded-2xl border border-line bg-surface lg:max-h-[calc(100vh-15rem)] lg:overflow-y-auto">
            {cargando ? (
              <div className="flex items-center justify-center gap-2 py-10 text-sub">
                <Loader2 size={16} className="animate-spin" aria-hidden /> Cargando…
              </div>
            ) : visibles.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-sub">
                {!verArmados && !verSinArmar ? 'Tildá Sin armar o Armados para ver pedidos.' : q ? 'No hay pedidos que coincidan.' : motivoActivo ?'No hay pedidos con ese motivo en este período.' : 'No hay pedidos en este período.'}
                {periodo !== 'todas' && (
                  <button onClick={() => setPeriodo('todas')} className="mt-2 block w-full text-amber-500 hover:underline">
                    Buscar en todos los pedidos
                  </button>
                )}
              </p>
            ) : (
              <ul className="divide-y divide-line/60">
                {visibles.map((p) => {
                  const activo = p.codigo === sel
                  const arm = armados[p.codigo]
                  const av = arm ? avanceArmados[arm.id] : undefined
                  const enCurso = arm?.estado === 'aceptado'
                  const terminado = arm?.estado === 'hecho'
                  const estaSel = seleccion.has(p.codigo)
                  // El pedido se pone en verde a medida que el legajo lo va armando
                  const fondo = terminado
                    ? 'bg-emerald-500/20'
                    : enCurso
                      ? 'bg-emerald-500/10'
                      : activo
                        ? 'bg-amber-500/15'
                        : 'hover:bg-surface2'
                  return (
                    <li key={p.codigo} className="flex items-stretch">
                      <label
                        className="flex shrink-0 cursor-pointer items-center pl-3"
                        title="Seleccionar para pedir el armado"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={estaSel}
                          onChange={() => alternarSeleccion(p.codigo)}
                          aria-label={`Seleccionar pedido N° ${p.numero ?? p.codigo}`}
                          className="h-4 w-4 cursor-pointer accent-amber-500"
                        />
                      </label>
                      <button
                        onClick={() => setSel(p.codigo)}
                        className={`flex min-w-0 flex-1 items-start gap-3 px-3 py-2.5 text-left transition ${fondo}`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            {/* Arriba y grande el cliente; el N° de pedido va abajo. En REP y VTD lo
                                principal es el ID del cliente (ej. WALTD), con el nombre al lado. */}
                            <span className={`min-w-0 max-w-full truncate font-display text-[15px] font-bold leading-tight ${activo ? 'text-amber-500' : 'text-ink'}`}>
                              {p.motivo === 'REP' || p.motivo === 'VTD' ? p.cliente || '—' : p.cliente_nombre || p.cliente}
                            </span>
                            {(p.motivo === 'REP' || p.motivo === 'VTD') && p.cliente_nombre && p.cliente !== p.cliente_nombre && (
                              <span className="min-w-0 max-w-full truncate text-[11px] font-medium leading-tight text-sub" title={p.cliente_nombre}>
                                {p.cliente_nombre}
                              </span>
                            )}
                            {p.anulado && (
                              <span className="rounded-md bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-400">
                                ANULADO{p.anulado_motivo ? '' : ' · falta el motivo'}
                              </span>
                            )}
                            {terminado && (
                              <span className="rounded-md bg-emerald-500/25 px-1.5 py-0.5 text-[10px] font-bold text-emerald-400">
                                {arm?.repo ? 'REPO ✓' : 'ARMADO 🏁'}{av ? ` ${arm?.repo ? `${av.unidadesOk}/${av.unidades}` : `${av.lineasOk}/${av.lineas}`}` : ''}
                              </span>
                            )}
                            {!terminado && enCurso && (
                              <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-400">
                                {arm?.repo ? 'REPO EN CURSO' : 'EN CURSO ✓'}{av ? ` ${av.unidadesOk}/${av.unidades}` : ''}
                              </span>
                            )}
                          </span>
                          <span className="block text-xs font-semibold tabular-nums text-sub">N° {p.numero ?? '—'}</span>
                          {/* Quién lo aceptó / lo hizo (armado o repo diaria) */}
                          {(enCurso || terminado) && arm?.aceptado_nombre && (
                            <span className="block truncate text-[11px] font-semibold text-emerald-400">
                              👤 {arm.aceptado_nombre}{arm.aceptado_legajo ? ` (#${arm.aceptado_legajo})` : ''}
                            </span>
                          )}
                          {/* Todavía sin empezar: a quién le toca (responsable del local) */}
                          {arm?.estado === 'pendiente' && (arm.asignado_nombre || arm.aceptado_nombre) && (
                            <span className="block truncate text-[11px] font-semibold text-amber-500">
                              👤 {arm.asignado_nombre || arm.aceptado_nombre}
                              {(arm.asignado_legajo || arm.aceptado_legajo) ? ` (#${arm.asignado_legajo || arm.aceptado_legajo})` : ''} · sin empezar
                            </span>
                          )}
                          <span className="flex items-center gap-1.5 text-[11px] text-sub">
                            {fechaCorta(p.fecha)}
                            <span
                              className="truncate rounded-md px-1.5 py-px text-[10px] font-semibold"
                              style={{ color: colorDeMotivo(p.motivo || SIN_MOTIVO), backgroundColor: `${colorDeMotivo(p.motivo || SIN_MOTIVO)}1f` }}
                            >
                              {nombreMotivo(p)}
                            </span>
                          </span>
                        </span>
                        <span className={`shrink-0 text-right text-xs font-semibold tabular-nums ${p.anulado ? 'text-sub line-through' : 'text-ink'}`}>$ {plata(p.total)}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* ---------- Pedido (formato remito) ---------- */}
        <section className={`${sel ? '' : 'hidden lg:block'} min-w-0`}>
          {!pedido ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line bg-surface/50 px-4 py-16 text-center text-sub">
              <ClipboardList size={28} aria-hidden />
              Elegí un pedido de la lista.
            </div>
          ) : (
            <div className="space-y-3">
              {/* Barra: volver (celular) · anterior/siguiente · Excel */}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setSel(null)}
                  className="inline-flex h-10 items-center gap-1 rounded-xl px-2 text-sm font-medium text-sub hover:text-ink lg:hidden"
                >
                  <ArrowLeft size={16} aria-hidden /> Pedidos
                </button>
                <div className="ml-auto flex items-center gap-1.5">
                  <button
                    onClick={() => ir(-1)}
                    disabled={idx <= 0}
                    className="btn-press flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-surface text-ink transition hover:bg-surface2 disabled:opacity-40"
                    title="Pedido anterior (más nuevo)"
                    aria-label="Pedido anterior"
                  >
                    <ChevronLeft size={18} aria-hidden />
                  </button>
                  <button
                    onClick={() => ir(1)}
                    disabled={idx === -1 || idx >= visibles.length - 1}
                    className="btn-press flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-surface text-ink transition hover:bg-surface2 disabled:opacity-40"
                    title="Pedido siguiente (más viejo)"
                    aria-label="Pedido siguiente"
                  >
                    <ChevronRight size={18} aria-hidden />
                  </button>
                  <button
                    onClick={() => void exportar()}
                    disabled={items.length === 0}
                    className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-sm font-medium text-ink transition hover:bg-surface2 disabled:opacity-50"
                  >
                    <Download size={15} aria-hidden /> Excel
                  </button>
                  <button
                    onClick={imprimir}
                    disabled={items.length === 0 || cargandoItems || cargandoStock}
                    className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-sm font-medium text-ink transition hover:bg-surface2 disabled:opacity-50"
                  >
                    <Printer size={15} aria-hidden /> Imprimir
                  </button>
                  <button
                    onClick={() => pedirArmadoDe([pedido.codigo])}
                    disabled={pedido.anulado || (!!armPedido && armPedido.estado !== 'hecho') || (!isAdmin && esCompleto(pedido.codigo))}
                    className={`btn-press inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold transition disabled:opacity-50 ${
                      armPedido && armPedido.estado !== 'hecho'
                        ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
                        : 'bg-brand-600 text-white shadow-soft hover:bg-brand-700'
                    }`}
                    title={
                      armPedido && armPedido.estado !== 'hecho'
                        ? 'Este pedido ya está pedido a armar'
                        : 'Pedir el armado de este pedido a los legajos'
                    }
                  >
                    <PackageCheck size={15} aria-hidden />
                    {!isAdmin && esCompleto(pedido.codigo)
                      ? 'Completo ✓'
                      : armPedido && armPedido.estado === 'aceptado'
                      ? 'En curso ✓'
                      : armPedido && armPedido.estado === 'pendiente'
                        ? 'Pedido a armar'
                        : 'Pedir armado'}
                  </button>
                  {/* Solo admin: saca el armado pedido (el pedido vuelve a como estaba) */}
                  {isAdmin && armPedido && !armPedido.repo && (
                    <button
                      onClick={() => void sacarArmado(armPedido.id, pedido.numero)}
                      className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-brand-600/40 bg-brand-600/10 px-3 text-sm font-semibold text-brand-400 transition hover:bg-brand-600/20"
                      title="Borra el armado pedido de este pedido (solo administrador)"
                    >
                      <X size={15} aria-hidden /> Sacar armado
                    </button>
                  )}
                </div>
              </div>

              {/* Cabecera */}
              <div className="rounded-2xl border border-line bg-surface p-4 shadow-soft">
                <div className="flex flex-wrap items-start gap-4">
                  <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
                    {campo(
                      'Cliente',
                      <>
                        <span className="text-amber-500">{pedido.cliente}</span>
                        {pedido.cliente_nombre && <span className="ml-1.5 font-medium">{pedido.cliente_nombre}</span>}
                      </>,
                      'col-span-2',
                    )}
                    {campo('Motivo', nombreMotivo(pedido))}
                    {campo('Vendedor', pedido.vendedor)}
                    {campo('Observación', pedido.observacion, 'col-span-2')}
                    {campo('Usuario', pedido.usuario)}
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl border-2 border-ink/80 font-display text-2xl font-bold text-ink">
                      {numeroComprobante(pedido).charAt(0)}
                    </div>
                    <div className="space-y-2 text-right">
                      <div>
                        <p className="text-[11px] font-medium uppercase tracking-wide text-sub">Número</p>
                        <p className="font-mono text-sm font-semibold text-ink">{numeroComprobante(pedido)}</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-medium uppercase tracking-wide text-sub">Fecha</p>
                        <p className="text-sm font-semibold tabular-nums text-ink">{fechaCorta(pedido.fecha)}</p>
                      </div>
                    </div>
                  </div>
                </div>
                {pedido.anulado && (
                  <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm">
                    <p className="inline-flex flex-wrap items-center gap-1.5 font-semibold text-rose-400">
                      <Ban size={14} aria-hidden /> Pedido anulado en Dragon
                      {(pedido.anulado_por || pedido.anulado_at) && (
                        <span className="font-normal text-sub">
                          {pedido.anulado_por ? `por ${pedido.anulado_por}` : ''}
                          {pedido.anulado_at ? ` · ${fechaHora(pedido.anulado_at)}` : ''}
                        </span>
                      )}
                    </p>
                    {pedido.anulado_motivo && !editMotivo ? (
                      <div className="mt-2 flex flex-wrap items-start gap-2">
                        <p className="min-w-0 flex-1 text-ink">
                          <span className="text-sub">Por qué: </span>
                          {pedido.anulado_motivo}
                          <span className="ml-1.5 text-xs text-sub">
                            ({pedido.anulado_motivo_por ?? '—'}{pedido.anulado_motivo_at ? ` · ${fechaHora(pedido.anulado_motivo_at)}` : ''})
                          </span>
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setTextoMotivo(pedido.anulado_motivo ?? '')
                            setEditMotivo(true)
                          }}
                          className="text-xs font-semibold text-sub underline hover:text-ink"
                        >
                          Cambiar
                        </button>
                      </div>
                    ) : (
                      <form
                        className="mt-2 flex flex-wrap items-center gap-2"
                        onSubmit={(e) => {
                          e.preventDefault()
                          void guardarMotivoAnulacion(pedido.codigo)
                        }}
                      >
                        <label className="sr-only" htmlFor="motivo-anulacion">¿Por qué se anuló?</label>
                        <input
                          id="motivo-anulacion"
                          value={textoMotivo}
                          onChange={(e) => setTextoMotivo(e.target.value)}
                          maxLength={500}
                          placeholder="¿Por qué se anuló? (obligatorio)"
                          className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 text-sm text-ink placeholder:text-sub focus:border-rose-500/60 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={guardandoMotivo || !textoMotivo.trim()}
                          className="btn-press inline-flex h-9 items-center rounded-lg bg-rose-600 px-3 text-sm font-semibold text-white disabled:opacity-50"
                        >
                          {guardandoMotivo ? 'Guardando…' : 'Guardar motivo'}
                        </button>
                        {editMotivo && (
                          <button type="button" onClick={() => setEditMotivo(false)} className="text-xs font-semibold text-sub hover:text-ink">
                            Cancelar
                          </button>
                        )}
                      </form>
                    )}
                  </div>
                )}

                {/* Armado: lo pide el mayorista y lo va marcando el legajo */}
                {armPedido && (
                  <p
                    className={`mt-3 inline-flex flex-wrap items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                      armPedido.estado === 'hecho'
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : armPedido.estado === 'aceptado'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-amber-500/15 text-amber-500'
                    }`}
                  >
                    <PackageCheck size={13} aria-hidden />
                    {armPedido.estado === 'pendiente' && (
                      <>
                        {armPedido.repo ? 'Repo diaria ·' : <>{PRIORIDADES[armPedido.prioridad]?.icono} Armado {PRIORIDADES[armPedido.prioridad]?.label} ·</>}
                        {armPedido.asignado_legajo
                          ? `para ${armPedido.asignado_nombre ?? `#${armPedido.asignado_legajo}`} (responsable de ${armPedido.asignado_local})`
                          : 'esperando que alguien lo acepte'}
                      </>
                    )}
                    {armPedido.estado === 'aceptado' && (
                      <>
                        ✓ {armPedido.repo ? 'Repo en curso' : 'En curso'} con {armPedido.aceptado_nombre || 'un legajo'}
                        {armPedido.aceptado_legajo ? ` (#${armPedido.aceptado_legajo})` : ''}
                        {avancePedido ? ` · ${avancePedido.unidadesOk}/${avancePedido.unidades} unidades` : ''}
                      </>
                    )}
                    {armPedido.estado === 'hecho' && (
                      <>
                        {armPedido.repo
                          ? armPedido.aceptado_nombre
                            ? `🏁 Repo terminada por ${armPedido.aceptado_nombre}${armPedido.aceptado_legajo ? ` (#${armPedido.aceptado_legajo})` : ''}`
                            : '🏁 Repo terminada'
                          : '🏁 Armado terminado'}
                        {armPedido.faltantes > 0 ? ` con ${armPedido.faltantes} faltante${armPedido.faltantes === 1 ? '' : 's'}` : ''}
                        {avancePedido ? ` · ${avancePedido.unidadesOk}/${avancePedido.unidades} unidades` : ''}
                      </>
                    )}
                  </p>
                )}
                {cortesPedido.map((c) => (
                  <p key={c.id} className={`mt-1.5 inline-flex flex-wrap items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                    c.estado === 'hecho' ? 'bg-emerald-500/15 text-emerald-400' : c.estado === 'aceptado' ? 'bg-sky-500/15 text-sky-300' : 'bg-amber-500/15 text-amber-500'
                  }`}>
                    ✂️ Corte {c.corte_articulo} ·{' '}
                    {c.estado === 'pendiente' ? 'esperando que alguien lo acepte'
                      : c.estado === 'aceptado' ? `en armado con ${c.aceptado_nombre || 'un legajo'}`
                      : `armado${c.faltantes > 0 ? ` con ${c.faltantes} faltante${c.faltantes === 1 ? '' : 's'}` : ''} · ya figura en Separado`}
                  </p>
                ))}
                {armPedido && armPedido.estado === 'pendiente' && armPedido.liberado_motivo && (
                  <p className="mt-1.5 flex items-start gap-1.5 rounded-lg bg-brand-600/10 px-2.5 py-1.5 text-xs text-brand-400" role="note">
                    <RefreshCcw size={12} className="mt-px shrink-0" aria-hidden />
                    <span>
                      Lo soltó {armPedido.liberado_nombre ? `el legajo ${armPedido.liberado_nombre}` : 'el piso'}: “{armPedido.liberado_motivo}”.
                      Vuelve a quedar {armPedido.asignado_legajo ? `para ${armPedido.asignado_nombre ?? `#${armPedido.asignado_legajo}`}` : 'pendiente para todo el piso'}.
                    </span>
                  </p>
                )}
                {armPedido && armPedido.estado === 'hecho' && faltantesVisibles > 0 && (
                  <p className="mt-1.5 flex items-start gap-1.5 rounded-lg bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-400" role="note">
                    <AlertTriangle size={13} className="mt-px shrink-0" aria-hidden />
                    <span>
                      Faltantes de stock: {faltantesVisibles} u. — las líneas se cerraron solas como faltantes (✕).
                      {faltantesCorregidos > 0 && ` Otras ${faltantesCorregidos} u. las encontró un administrador.`}
                    </span>
                  </p>
                )}
                {armPedido && faltantesVisibles === 0 && faltantesCorregidos > 0 && (
                  <p className="mt-1.5 flex items-start gap-1.5 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-400" role="note">
                    <AlertTriangle size={13} className="mt-px shrink-0" aria-hidden />
                    <span>
                      {faltantesCorregidos} u. que figuraban como faltantes las encontró un administrador. En Eficiencia salen aparte, como revisadas por administrador: el rendimiento del piso no cambia.
                    </span>
                  </p>
                )}
              </div>

              {/* Artículos */}
              <div className="overflow-hidden rounded-2xl border border-line bg-surface">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[58rem] text-sm">
                    <thead>
                      <tr className="border-b border-line bg-surface2 text-left text-[11px] font-semibold uppercase tracking-wide text-sub">
                        <th className="px-3 py-2">Artículo</th>
                        <th className="px-3 py-2">Descripción</th>
                        <th className="px-3 py-2">Color</th>
                        <th className="px-3 py-2">Talle</th>
                        <th className="px-3 py-2 text-right">Cantidad</th>
                        <th className="px-2 py-2 text-center" title="Unidades que ya se separaron de cada línea (las carga el admin o Nahuel)">
                          Separado
                          {items.length > 0 && (
                            <span className="ml-1 tabular-nums normal-case text-emerald-400">
                              {n0.format(items.reduce((a, i) => a + separadasDe(i), 0))}/{n0.format(tot.cant)}
                            </span>
                          )}
                        </th>
                        <th className="px-3 py-2 text-right">
                          Stock
                          {cargandoStock && <Loader2 size={12} className="ml-1 inline animate-spin" aria-hidden />}
                        </th>
                        <th className="px-3 py-2 text-right">Precio</th>
                        <th className="px-3 py-2 text-right">Monto</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line/50">
                      {cargandoItems ? (
                        <tr>
                          <td colSpan={9} className="px-3 py-8 text-center text-sub">
                            <Loader2 size={16} className="mr-1.5 inline animate-spin" aria-hidden /> Cargando artículos…
                          </td>
                        </tr>
                      ) : (
                        items.map((i) => {
                          const el = estadoLineas[i.linea]
                          const fondo = el?.estado === 'hecho'
                            ? 'bg-emerald-500/15 hover:bg-emerald-500/20'
                            : el?.estado === 'faltante'
                              ? 'bg-red-500/10 hover:bg-red-500/15'
                              : el && el.enviadas > 0
                                ? 'bg-emerald-500/5 hover:bg-emerald-500/10'
                                : 'hover:bg-surface2/60'
                          return (
                          <tr key={i.linea} className={fondo}>
                            <td className="whitespace-nowrap px-3 py-1.5 font-semibold text-ink">{i.articulo}</td>
                            <td className="max-w-[18rem] truncate px-3 py-1.5 text-ink/90" title={i.descripcion ?? ''}>{i.descripcion || '—'}</td>
                            <td className="whitespace-nowrap px-3 py-1.5 tabular-nums text-sub">{colorDe(i)}</td>
                            <td className="px-3 py-1.5 text-sub">{i.talle}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums text-ink">
                              {el?.estado === 'hecho' && !el.corregida && <span className="mr-1 text-emerald-400">✓</span>}
                              {el?.corregida && (
                                <span
                                  className="mr-1 text-amber-400"
                                  title={`Encontrado por un administrador${el.corregidaNombre ? `: ${el.corregidaNombre}` : ''}`}
                                >
                                  ✓
                                </span>
                              )}
                              {el && el.estado !== 'hecho' && el.enviadas > 0 && <span className="mr-1 text-[11px] text-emerald-400">{el.enviadas}/</span>}
                              {n0.format(i.cantidad ?? 0)}
                              {el?.estado === 'faltante' && (
                                <span className="ml-1.5 inline-flex items-center gap-1 rounded-md bg-red-500/15 px-1.5 py-0.5 text-[10px] font-bold text-red-400">
                                  ✕ Faltan {n0.format(Math.max((i.cantidad ?? 0) - (el.enviadas ?? 0), 0))}
                                </span>
                              )}
                              {isAdmin && el?.estado === 'faltante' && (
                                <button
                                  type="button"
                                  onClick={() => void marcarLinea(pedido.codigo, i.linea, true)}
                                  disabled={marcando === i.linea}
                                  title="Marcar como encontrado (queda como revisado por administrador)"
                                  className="btn-press ml-1.5 inline-flex items-center whitespace-nowrap rounded-md border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-bold text-emerald-400 hover:bg-emerald-500/20 disabled:opacity-50"
                                >
                                  {marcando === i.linea ? <Loader2 size={10} className="animate-spin" aria-hidden /> : 'Encontrado'}
                                </button>
                              )}
                              {isAdmin && el?.corregida && (
                                <button
                                  type="button"
                                  onClick={() => void marcarLinea(pedido.codigo, i.linea, false)}
                                  disabled={marcando === i.linea}
                                  title="Volver a dejarla como faltante"
                                  className="btn-press ml-1.5 inline-flex items-center whitespace-nowrap rounded-md border border-line2 px-1.5 py-0.5 text-[10px] font-semibold text-sub hover:text-ink disabled:opacity-50"
                                >
                                  {marcando === i.linea ? <Loader2 size={10} className="animate-spin" aria-hidden /> : 'Deshacer'}
                                </button>
                              )}
                            </td>
                            <td className="px-2 py-1.5 text-center">
                              {(() => {
                                const k = claveSku(i.articulo, i.color, i.talle)
                                const s = separados.get(k)
                                const sep = separadasDe(i)
                                const total = Math.round(i.cantidad ?? 0)
                                const quien = s ? `Separadas ${sep} de ${total} · ${s.nombre ?? '—'} · ${fechaHora(s.at)}` : 'Sin separar'
                                if (puedeSeparar) {
                                  return (
                                    <CantidadSeparada
                                      key={`${k}|${sep}`}
                                      valor={sep}
                                      total={total}
                                      guardando={separando === k}
                                      titulo={quien}
                                      etiqueta={`Separadas ${i.articulo ?? ''} ${colorDe(i)} ${i.talle ?? ''}`}
                                      onGuardar={(c) => void marcarSeparado(pedido.codigo, i, c)}
                                    />
                                  )
                                }
                                if (!s) return <span className="text-sub/50">—</span>
                                return (
                                  <span className={`font-semibold tabular-nums ${sep >= total ? 'text-emerald-400' : 'text-amber-400'}`} title={quien}>
                                    {sep >= total ? `✓ ${sep}` : `${sep}/${total}`}
                                  </span>
                                )
                              })()}
                            </td>
                            <td className="px-3 py-1.5 text-right tabular-nums">{celdaStock(i)}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums text-ink">{plata(i.precio)}</td>
                            <td className="px-3 py-1.5 text-right font-semibold tabular-nums text-ink">{plata(i.neto)}</td>
                          </tr>
                          )
                        })
                      )}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-line bg-surface2 text-sm font-semibold">
                        <td colSpan={4} className="px-3 py-2 text-sub">Items: {items.length}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-ink">{n0.format(tot.cant)}</td>
                        <td />
                        <td />
                        <td />
                        <td className="px-3 py-2 text-right tabular-nums text-ink">{plata(tot.neto)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Totales */}
              <div className="flex justify-end">
                <div className="w-full max-w-sm space-y-1.5 rounded-2xl border border-line bg-surface p-4">
                  <div className="flex justify-between text-sm">
                    <span className="text-sub">Subtotal neto</span>
                    <span className="font-semibold tabular-nums text-ink">$ {plata(tot.neto)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-sub">I.V.A.</span>
                    <span className="font-semibold tabular-nums text-ink">$ {plata(tot.iva)}</span>
                  </div>
                  {/* El total de Dragonfish ya trae el descuento del pedido: la diferencia se muestra aparte */}
                  {pedido.total != null && tot.neto + tot.iva - pedido.total > 1 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-sub">Descuento / ajustes</span>
                      <span className="font-semibold tabular-nums text-emerald-500">− $ {plata(tot.neto + tot.iva - pedido.total)}</span>
                    </div>
                  )}
                  <div className="mt-2 flex items-baseline justify-between border-t border-line pt-2">
                    <span className="font-display text-lg font-bold text-ink">Total</span>
                    <span className="font-display text-2xl font-bold tabular-nums text-amber-500">$ {plata(pedido.total ?? tot.bruto)}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* ---------- Barra de selección: pedir el armado de varios de una ---------- */}
      {seleccion.size > 0 && !pedirA && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-3">
            <span className="text-sm font-semibold text-ink">
              {seleccion.size} pedido{seleccion.size === 1 ? '' : 's'} seleccionado{seleccion.size === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              onClick={() => pedirArmadoDe([...seleccion])}
              className="btn-press ml-auto inline-flex h-10 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white shadow-soft transition hover:bg-brand-700"
            >
              <PackageCheck size={16} aria-hidden /> Pedir armado
            </button>
            <button
              type="button"
              onClick={limpiarSeleccion}
              className="btn-press inline-flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-surface text-sub transition hover:text-ink"
              aria-label="Quitar la selección"
            >
              <X size={16} aria-hidden />
            </button>
          </div>
        </div>
      )}

      {/* ---------- Elegir la prioridad del armado ---------- */}
      {pedirA && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Pedir armado"
        >
          <div className="w-full max-w-md animate-enter rounded-2xl border border-line bg-surface p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-ink">Pedir armado</h3>
                <p className="text-xs text-sub">
                  {pedirA.length} pedido{pedirA.length === 1 ? '' : 's'} · le llega a todos los legajos con el celular
                  sonando hasta que alguien lo acepte
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPedirA(null)}
                className="rounded-lg p-1 text-sub transition hover:bg-line hover:text-ink"
                aria-label="Cerrar"
              >
                <X size={16} aria-hidden />
              </button>
            </div>

            <p className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-sub">Prioridad</p>
            <div className="grid gap-2">
              {(['urgente', 'normal', 'baja'] as PrioridadArmado[]).map((p) => {
                const P = PRIORIDADES[p]
                const on = prioridadElegida === p
                const detalle =
                  p === 'urgente'
                    ? 'Suena 3 veces y aparece arriba de todo'
                    : p === 'normal'
                      ? 'Suena 2 veces'
                      : 'Un pitido, después de las otras prioridades'
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPrioridadElegida(p)}
                    aria-pressed={on}
                    className="flex items-center gap-3 rounded-xl border px-3 py-3 text-left transition"
                    style={
                      on
                        ? { borderColor: `${P.color}99`, backgroundColor: `${P.color}1f` }
                        : { borderColor: 'var(--line)' }
                    }
                  >
                    <span className="text-xl" aria-hidden>
                      {P.icono}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-ink">{P.label}</span>
                      <span className="block text-xs text-sub">{detalle}</span>
                    </span>
                    <span
                      className="h-4 w-4 shrink-0 rounded-full border-2"
                      style={on ? { borderColor: P.color, backgroundColor: P.color } : { borderColor: 'var(--line2)' }}
                      aria-hidden
                    />
                  </button>
                )
              })}
            </div>

            <label className="mt-4 block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-sub">
                Observación (opcional)
              </span>
              <textarea
                value={obsArmado}
                onChange={(e) => setObsArmado(e.target.value)}
                rows={2}
                placeholder="Ej: armar y dejar en puerta 1"
                className="w-full resize-none rounded-xl border border-line bg-surface2 px-3 py-2 text-sm text-ink outline-none transition placeholder:text-sub/70 focus-visible:border-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500/40"
              />
            </label>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPedirA(null)}
                disabled={enviando}
                className="btn-press rounded-xl border border-line bg-surface2 px-4 py-2 text-sm font-medium text-ink transition hover:bg-line disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void enviarArmado()}
                disabled={enviando}
                className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
              >
                <PackageCheck size={15} aria-hidden />
                {enviando ? 'Enviando…' : `Pedir armado (${pedirA.length})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  )
}

/**
 * Campo de unidades separadas de una línea (admin y pedidos_venta.separar).
 * Se guarda al salir del campo o con Enter; «Todo» completa la cantidad de la línea.
 */
function CantidadSeparada(props: {
  valor: number
  total: number
  guardando: boolean
  titulo: string
  etiqueta: string
  onGuardar: (cantidad: number) => void
}) {
  const { valor, total, guardando, titulo, etiqueta, onGuardar } = props
  const [texto, setTexto] = useState(valor ? String(valor) : '')
  const guardar = () => {
    const n = texto.trim() === '' ? 0 : Number(texto)
    if (!Number.isFinite(n) || n < 0) { setTexto(valor ? String(valor) : ''); return }
    const c = Math.min(Math.round(n), total)
    setTexto(c ? String(c) : '')
    if (c !== valor) onGuardar(c)
  }
  const completo = valor > 0 && valor >= total
  const parcial = valor > 0 && valor < total
  return (
    <span className="inline-flex items-center gap-1" title={titulo}>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={total}
        value={texto}
        disabled={guardando}
        placeholder="0"
        onChange={(e) => setTexto(e.target.value)}
        onBlur={guardar}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
        aria-label={etiqueta}
        className={`h-7 w-12 rounded-md border bg-surface px-1 text-center text-xs font-semibold tabular-nums outline-none transition [appearance:textfield] focus-visible:ring-2 focus-visible:ring-emerald-500/40 disabled:opacity-50 [&::-webkit-inner-spin-button]:appearance-none ${
          completo ? 'border-emerald-500/60 text-emerald-400' : parcial ? 'border-amber-500/60 text-amber-400' : 'border-line text-ink'
        }`}
      />
      {guardando ? (
        <Loader2 size={12} className="animate-spin text-sub" aria-hidden />
      ) : completo ? (
        <span className="w-8 text-[11px] font-bold text-emerald-400">✓</span>
      ) : (
        <button
          type="button"
          onClick={() => { setTexto(String(total)); onGuardar(total) }}
          className="w-8 rounded px-0.5 text-[10px] font-semibold text-sub hover:text-emerald-400"
          title={`Separar las ${total}`}
        >
          Todo
        </button>
      )}
    </span>
  )
}
