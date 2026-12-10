import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bell, UserCheck, ClipboardList, Truck, CalendarX, FileText, ArrowRightLeft, PackageCheck, X, Pause,
  ChevronRight, Building2, Wrench, Banknote, ClipboardCheck, AlertTriangle, AtSign, UserPlus,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'
import { COLUMNAS_ARMADO, PRIORIDADES, juntarCortes, nroDePedido, ordenArmados, paraLegajo, tituloArmado, type Armado, type PrioridadArmado } from '@/lib/armados'
import { notificarArmado, pedirPermisoNotificaciones, prepararAudio, sonarArmado, vibrarArmado } from '@/lib/alarma'
import { nombreMotivoPausa } from '@/components/MotivoPausa'
import { suscribirCambios } from '@/lib/realtime'
import { useArqueoLocal } from '@/lib/useArqueoLocal'
import { etiquetaHorario } from '@/lib/arqueos'

interface Notificacion {
  id: string
  tipo:
    | 'usuarios'
    | 'guias'
    | 'facturacion'
    | 'facturacion_sin_fact'
    | 'nota_credito'
    | 'transferencias'
    | 'armados'
    | 'pausas'
    | 'franquicias'
    | 'requerimientos'
    | 'arqueo'
    | 'control_fisico'
    | 'sistema'
    | 'mencion'
    | 'alta_proveedor'
  titulo: string
  detalle: string
  ruta: string
  fecha: string
  destinoId: string | null
}

/** Pedido de pausa esperando autorización (RPC pausas_pendientes). */
interface PausaPendiente {
  pausa_id: string
  tipo: string
  motivo: string
  detalle: string | null
  solicitada_at: string
  usuario_id: string
  legajo: string | null
  nombre: string | null
  sesion_id: string | null
  armado_id: string | null
  local: string | null
  cliente: string | null
}

/**
 * Cada tipo de notificación cae en un grupo "Área · Sección" de la campana.
 * Un color por grupo, sin repetir tonos en el panel.
 */
const GRUPOS: Record<string, { area: string; seccion: string; color: string; icono: typeof Bell }> = {
  usuarios: { area: 'Configuración', seccion: 'Usuarios por autorizar', color: 'bg-amber-500/15 text-amber-400', icono: UserCheck },
  facturacion: { area: 'Mayorista', seccion: 'Facturación', color: 'bg-emerald-500/15 text-emerald-400', icono: Truck },
  guias: { area: 'Mayorista', seccion: 'Guías', color: 'bg-sky-500/15 text-sky-400', icono: ClipboardList },
  nota_credito: { area: 'Mayorista', seccion: 'Notas de crédito', color: 'bg-orange-500/15 text-orange-400', icono: FileText },
  pausas: { area: 'Mayorista', seccion: 'Pausas por autorizar', color: 'bg-pink-500/15 text-pink-400', icono: Pause },
  pedidos: { area: 'Mayorista', seccion: 'Pedidos', color: 'bg-red-500/15 text-red-400', icono: PackageCheck },
  franquicias: { area: 'Mayorista', seccion: 'Pedidos de franquicias', color: 'bg-teal-500/15 text-teal-400', icono: Building2 },
  transferencias: { area: 'Locales', seccion: 'Reposiciones / Transferencias', color: 'bg-violet-500/15 text-violet-400', icono: ArrowRightLeft },
  requerimientos: { area: 'Locales', seccion: 'Arreglos (requerimientos)', color: 'bg-lime-500/15 text-lime-400', icono: Wrench },
  arqueo: { area: 'Locales', seccion: 'Arqueo de caja', color: 'bg-indigo-500/15 text-indigo-400', icono: Banknote },
  control_fisico: { area: 'Depósito', seccion: 'Control físico con diferencias', color: 'bg-cyan-500/15 text-cyan-400', icono: ClipboardCheck },
  // Avisos del Puente (sql/avisos_sistema.sql): ej. un local sin venta en la repo automática
  sistema: { area: 'Sistema', seccion: 'Datos que no llegan', color: 'bg-zinc-500/20 text-zinc-300', icono: AlertTriangle },
  // Solicitudes de alta de proveedor en Flexxus (sql/ordenes_compra_altas_proveedor.sql): rol administracion
  altas_proveedor: { area: 'Compras', seccion: 'Alta de proveedor en Flexxus', color: 'bg-blue-500/15 text-blue-400', icono: UserPlus },
  // Menciones con @ (sql/menciones.sql): a cualquier usuario
  menciones: { area: 'General', seccion: 'Te mencionaron', color: 'bg-fuchsia-500/15 text-fuchsia-400', icono: AtSign },
}
const GRUPO_DE_TIPO: Record<Notificacion['tipo'], keyof typeof GRUPOS> = {
  usuarios: 'usuarios',
  guias: 'guias',
  facturacion: 'facturacion',
  facturacion_sin_fact: 'facturacion',
  nota_credito: 'nota_credito',
  transferencias: 'transferencias',
  armados: 'pedidos',
  pausas: 'pausas',
  franquicias: 'franquicias',
  requerimientos: 'requerimientos',
  arqueo: 'arqueo',
  control_fisico: 'control_fisico',
  sistema: 'sistema',
  mencion: 'menciones',
  alta_proveedor: 'altas_proveedor',
}

/** Ícono de cada aviso dentro del grupo (ej. en Facturación: sin fecha vs sin enviar). */
const ICONO_TIPO: Record<Notificacion['tipo'], typeof Bell> = {
  usuarios: UserCheck,
  guias: ClipboardList,
  facturacion: Truck,
  facturacion_sin_fact: CalendarX,
  nota_credito: FileText,
  transferencias: ArrowRightLeft,
  armados: PackageCheck,
  pausas: Pause,
  franquicias: Building2,
  requerimientos: Wrench,
  arqueo: Banknote,
  control_fisico: ClipboardCheck,
  sistema: AlertTriangle,
  mencion: AtSign,
  alta_proveedor: UserPlus,
}

/**
 * Reposiciones de Indo ya avisadas en este dispositivo (localStorage), para que
 * suene una sola vez por lote. Devuelve los lotes nuevos de las últimas 12 h;
 * los más viejos se anotan sin sonar (ej. la primera vez que se abre la app).
 */
const CLAVE_INDO_AVISADOS = 'hub-avisos-indo'
function reposicionesNuevas(lotes: { lote_id: string; creado_at: string }[]): string[] {
  let vistos: string[] = []
  try { vistos = JSON.parse(localStorage.getItem(CLAVE_INDO_AVISADOS) ?? '[]') as string[] } catch { vistos = [] }
  const ya = new Set(vistos)
  const limite = Date.now() - 12 * 3600_000
  const nuevas = lotes.filter((l) => !ya.has(l.lote_id))
  if (!nuevas.length) return []
  try {
    localStorage.setItem(CLAVE_INDO_AVISADOS, JSON.stringify([...vistos, ...nuevas.map((l) => l.lote_id)].slice(-200)))
  } catch { /* sin almacenamiento: puede volver a sonar, no rompe */ }
  return nuevas.filter((l) => new Date(l.creado_at).getTime() >= limite).map((l) => l.lote_id)
}

/** Avisos del sistema ya notificados en este dispositivo: la notificación del navegador sale una sola vez. */
const CLAVE_SISTEMA_AVISADOS = 'hub-avisos-sistema'
/** Lo mismo para las solicitudes de alta de proveedor (rol administracion). */
const CLAVE_ALTAS_AVISADAS = 'hub-avisos-altas-proveedor'
function avisosSistemaNuevos(ids: string[], clave = CLAVE_SISTEMA_AVISADOS): string[] {
  let vistos: string[] = []
  try { vistos = JSON.parse(localStorage.getItem(clave) ?? '[]') as string[] } catch { vistos = [] }
  const ya = new Set(vistos)
  const nuevos = ids.filter((id) => !ya.has(id))
  if (!nuevos.length) return []
  try {
    localStorage.setItem(clave, JSON.stringify([...vistos, ...nuevos].slice(-200)))
  } catch { /* sin almacenamiento: puede volver a notificar, no rompe */ }
  return nuevos
}

function fmtFecha(iso: string): string {
  try {
    return new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso))
  } catch {
    return iso
  }
}

/**
 * Minutos entre cada repique de un armado que nadie acepta: el primero cae a
 * los 1 min y de ahí afloja 2, 4, 8… (y sigue cada 8 hasta que alguien lo tome).
 */
const REPIQUES = [1, 2, 4, 8]

/** Cuánto espero para el repique n° `n` (n arranca en 1 = el aviso original). */
function esperaRepique(n: number): number {
  return REPIQUES[Math.min(Math.max(n - 1, 0), REPIQUES.length - 1)] * 60_000
}

/**
 * Campana de notificaciones en el header. Muestra cada evento individual,
 * ordenado de más viejo a más nuevo.
 * - Administradores: usuarios pendientes de autorizar.
 * - Rol mayorista: cada guía sin finalizar y cada registro de facturación sin fecha de envío.
 */
export default function CampanaNotificaciones() {
  const { isAdmin, perfil, soloPiso, esLegajo, can, avisosIndo: avisosDeIndo, avisosPolo52 } = useAuth()
  // Reposiciones de depósito: Indo y/o Polo 52 (sql/avisos_polo52.sql), misma RPC y mismo sonido
  const avisosIndo = avisosDeIndo || avisosPolo52
  const navigate = useNavigate()
  const [abierto, setAbierto] = useState(false)
  const [items, setItems] = useState<Notificacion[]>([])
  const [cargando, setCargando] = useState(true)
  // Grupos desplegados en la campana (Área · Sección)
  const [desplegados, setDesplegados] = useState<Set<string>>(new Set())

  const esMayorista = String(perfil?.rol) === 'mayorista' || (perfil?.roles ?? []).includes('mayorista')
  const esLocal = (perfil?.roles ?? []).includes('locales') || String(perfil?.rol) === 'locales'
  // Rol administracion: le llegan las solicitudes de alta de proveedor en Flexxus (Órdenes de compras)
  const esAdministracion = (perfil?.roles ?? []).includes('administracion') || String(perfil?.rol) === 'administracion'
  // Los del piso (Mi repo) también miran la campana: es por donde les llega el armado
  const esPiso = soloPiso || esLegajo
  const verArmados = isAdmin || esMayorista || esPiso
  // Quien autoriza las pausas del piso (sql/pausas_autorizacion.sql): le llegan acá
  const puedeAutorizarPausas = can('mayorista.pausas.autorizar')

  /**
   * Menciones con @ (sql/menciones.sql): le llegan a cualquiera, así que la
   * campana aparece también para quien solo tiene menciones. Sondeo cada 60 s
   * con la pestaña a la vista y al volver a ella.
   */
  const hayPerfil = !!perfil
  const [menciones, setMenciones] = useState<{ id: string; de_nombre: string | null; titulo: string; extracto: string | null; creado_at: string }[]>([])
  useEffect(() => {
    if (!supabase || !hayPerfil) return
    const sb = supabase
    let activo = true
    async function cargar() {
      const { data, error } = await sb.rpc('menciones_pendientes')
      if (activo && !error) setMenciones((data as typeof menciones | null) ?? [])
    }
    void cargar()
    const intervalo = setInterval(() => { if (document.visibilityState === 'visible') void cargar() }, 60000)
    const alVolver = () => { if (document.visibilityState === 'visible') void cargar() }
    document.addEventListener('visibilitychange', alVolver)
    window.addEventListener('hub-menciones', cargar)
    return () => {
      activo = false
      clearInterval(intervalo)
      document.removeEventListener('visibilitychange', alVolver)
      window.removeEventListener('hub-menciones', cargar)
    }
  }, [hayPerfil])
  const notisMenciones = useMemo<Notificacion[]>(() => menciones.map((m) => ({
    id: `men-${m.id}`,
    tipo: 'mencion' as const,
    titulo: `${m.de_nombre ?? 'Alguien'} te mencionó · ${m.titulo}`,
    detalle: m.extracto ?? '',
    ruta: `/menciones?abrir=${m.id}`,
    fecha: m.creado_at,
    destinoId: m.id,
  })), [menciones])

  const visible = isAdmin || esAdministracion || esMayorista || esLocal || verArmados || puedeAutorizarPausas || avisosIndo || notisMenciones.length > 0

  /**
   * Armados de pedidos (sql/mayorista_armados.sql): se miran en vivo con
   * Supabase Realtime para que el celular suene apenas el mayorista pide uno.
   * El sonido va acá y no en Mi repo, así suena aunque estés en otra pantalla.
   * Si nadie lo toma, el pedido REPICA con backoff (1, 2, 4, 8 y después cada
   * 8 minutos) hasta que alguien lo acepte o el mayorista lo cierre.
   */
  // El audio del celular arranca trabado hasta el primer toque: se destraba ahí
  useEffect(() => { if (verArmados || avisosIndo || esLocal) prepararAudio() }, [verArmados, avisosIndo, esLocal])

  /**
   * Lotes de Transferencias / Cascada que el local tiene que mandar y todavía no
   * empezó (ningún renglón suyo marcado). Suenan al llegar y repican con el mismo
   * backoff que los armados (1, 2, 4, 8 y cada 8 min) hasta que marque el primero.
   * Lo llena el sondeo de abajo; el repique corre con su propio reloj, sin ir a la base.
   */
  const lotesSinEmpezarRef = useRef<Map<string, { nombre: string; articulos: number; n: number; proxima: number }> | null>(null)

  // El permiso de notificaciones del sistema pide un toque: se pide en el primero
  useEffect(() => {
    if (!esLocal) return
    const pedir = () => pedirPermisoNotificaciones()
    window.addEventListener('pointerdown', pedir, { once: true })
    return () => window.removeEventListener('pointerdown', pedir)
  }, [esLocal])

  useEffect(() => {
    if (!esLocal) return
    const revisar = () => {
      const mapa = lotesSinEmpezarRef.current
      if (!mapa) return
      const t = Date.now()
      const toca = Array.from(mapa.entries()).filter(([, l]) => t >= l.proxima)
      if (!toca.length) return
      for (const [, l] of toca) {
        l.n += 1
        l.proxima = t + esperaRepique(l.n)
      }
      const [loteId, primero] = toca[0]
      const repique = primero.n > 1
      sonarArmado('urgente')
      notificarArmado(
        repique
          ? `⏳ Transferencia sin empezar: ${primero.nombre}`
          : toca.length === 1 ? `📦 Transferencia nueva: ${primero.nombre}` : `📦 ${toca.length} transferencias nuevas para mandar`,
        `${primero.articulos} artículo${primero.articulos === 1 ? '' : 's'} para mandar · deja de sonar cuando marques el primero`,
        `/transferencias?abrir=${loteId}`,
      )
    }
    // Corre aunque la pestaña esté oculta: no consulta la base, solo suena
    const reloj = setInterval(revisar, 15000)
    return () => clearInterval(reloj)
  }, [esLocal])

  const [armados, setArmados] = useState<Armado[]>([])
  const [avisoArmados, setAvisoArmados] = useState(false)
  /** id → { n: cuántas veces sonó, próxima: cuándo toca el repique } */
  const vistosRef = useRef<Map<string, { n: number; proxima: number }> | null>(null)

  useEffect(() => {
    if (!supabase || !verArmados) {
      setArmados([])
      setAvisoArmados(false)
      return
    }
    let activo = true
    const sb = supabase
    async function cargar() {
      let q = sb
        .from('mayorista_armados')
        .select(COLUMNAS_ARMADO)
        .order('creado_at', { ascending: false })
        .limit(100)
      // El piso sólo necesita las tareas que están esperando a alguien;
      // el mayorista además mira las que están en curso.
      if (esPiso) q = q.eq('estado', 'pendiente')
      const { data, error } = await q
      if (!activo) return
      if (error || !data) {
        setAvisoArmados(true) // sin conexión: no dejamos la campana cargando para siempre
        return
      }
      // Un corte «todo junto» suena y figura como una sola tarea (sql/cortes_pedir_armado.sql)
      const lista = juntarCortes(data as unknown as Armado[])
      setArmados(lista.sort(ordenArmados))
      setAvisoArmados(true)

      // Nueva tarea → suena el celular; si nadie la toma, repica con backoff
      // Al piso solo le suenan los suyos (asignados a su legajo) o los sin asignar
      const pendientes = lista.filter((a) => a.estado === 'pendiente' && (isAdmin || esMayorista || paraLegajo(a, perfil?.legajo)))
      const t = Date.now()
      if (vistosRef.current === null) {
        // Primera carga: no suena por arrancar la app, pero queda programado el
        // primer repique (1 min): si la tarea sigue sin nadie, empieza a sonar.
        vistosRef.current = new Map<string, { n: number; proxima: number }>(
          pendientes.map((a) => [a.id, { n: 1, proxima: t + esperaRepique(1) }]),
        )
      } else {
        const mapa = vistosRef.current
        for (const a of pendientes) {
          const visto = mapa.get(a.id)
          if (visto && t < visto.proxima) continue // todavía no le toca repicar
          const n = (visto?.n ?? 0) + 1
          mapa.set(a.id, { n, proxima: t + esperaRepique(n) })
          const repique = !!visto
          const P = PRIORIDADES[a.prioridad as PrioridadArmado] ?? PRIORIDADES.normal
          const cliente = a.cliente_nombre || a.cliente || 'Cliente'
          const que = a.corte_articulo ? tituloArmado(a) : `pedido N° ${nroDePedido(a)}`
          sonarArmado(a.prioridad as PrioridadArmado)
          if (typeof document !== 'undefined' && document.hidden) {
            notificarArmado(
              repique
                ? `⏳ Sigue sin aceptarse: ${que}`
                : `🔔 ${P.icono} ${a.corte_articulo ? `✂️ ${que}` : `Pedido N° ${nroDePedido(a)}`} a armar`,
              repique ? `${P.label} · ${cliente} · todavía esperando a alguien` : `${P.label} · ${cliente}`,
              '/mayorista/mi-repo',
            )
          }
        }
        // Los que ya no están pendientes (alguien los tomó o cerró) empiezan de
        // cero: si vuelven a quedar libres, vuelven a sonar como nuevos.
        const siguen = new Set(pendientes.map((a) => a.id))
        for (const id of Array.from(mapa.keys())) if (!siguen.has(id)) mapa.delete(id)
      }
    }
    void cargar()
    // En vivo: apenas el mayorista pide un armado (o alguien lo acepta) la base avisa,
    // así el celular suena al toque. El temporizador queda de respaldo (revisa el repique).
    const desuscribir = suscribirCambios(['mayorista_armados'], () => void cargar())
    const intervalo = setInterval(() => {
      if (document.visibilityState === 'visible') void cargar()
    }, 60000)
    return () => {
      activo = false
      desuscribir()
      clearInterval(intervalo)
    }
  }, [isAdmin, esMayorista, verArmados, esPiso, perfil?.legajo])

  // Notificaciones que salen de los armados
  const notisArmados = useMemo<Notificacion[]>(() => {
    if (!verArmados || !avisoArmados) return []
    const out: Notificacion[] = []
    for (const a of armados) {
      const P = PRIORIDADES[a.prioridad as PrioridadArmado] ?? PRIORIDADES.normal
      const mio = !!perfil?.id && a.aceptado_por === perfil.id
      if (a.estado === 'pendiente') {
        out.push({
          id: `arm-${a.id}`,
          tipo: 'armados',
          titulo: `Armado ${P.label}: ${a.corte_articulo ? `✂️ ${tituloArmado(a)}` : `pedido N° ${nroDePedido(a)}`}`,
          detalle: `${P.icono} ${a.cliente_nombre || a.cliente || 'Cliente'} · esperando a alguien`,
          ruta: '/mayorista/mi-repo',
          fecha: a.creado_at,
          destinoId: a.id,
        })
      } else if (mio) {
        out.push({
          id: `arm-${a.id}`,
          tipo: 'armados',
          titulo: `En curso: ${a.corte_articulo ? tituloArmado(a) : `pedido N° ${nroDePedido(a)}`}`,
          detalle: `${P.icono} Tuyo · para cerrarlo entrá a Mi repo`,
          ruta: '/mayorista/mi-repo',
          fecha: a.aceptado_at ?? a.creado_at,
          destinoId: a.id,
        })
      }
    }
    return out
  }, [armados, avisoArmados, perfil?.id, verArmados])

  // Pausas del piso esperando autorización (sql/pausas_autorizacion.sql)
  const [pausas, setPausas] = useState<PausaPendiente[]>([])
  const [avisoPausas, setAvisoPausas] = useState(false)
  useEffect(() => {
    if (!supabase || !puedeAutorizarPausas) { setPausas([]); setAvisoPausas(false); return }
    let activo = true
    const sb = supabase
    async function cargar() {
      const { data, error } = await sb.rpc('pausas_pendientes')
      if (!activo) return
      if (error) { setAvisoPausas(true); return }
      setPausas((data as PausaPendiente[] | null) ?? [])
      setAvisoPausas(true)
    }
    void cargar()
    const desuscribir = suscribirCambios(['piso_pausas'], () => void cargar())
    const intervalo = setInterval(() => {
      if (document.visibilityState === 'visible') void cargar()
    }, 30000)
    return () => { activo = false; desuscribir(); clearInterval(intervalo) }
  }, [puedeAutorizarPausas])

  const notisPausas = useMemo<Notificacion[]>(() => {
    if (!puedeAutorizarPausas || !avisoPausas) return []
    return pausas.map((p) => ({
      id: `pa-${p.pausa_id}`,
      tipo: 'pausas' as const,
      titulo: 'Pausa por autorizar',
      detalle: `${p.nombre ?? p.legajo ?? 'Legajo'} · ${nombreMotivoPausa(p.motivo)} · ${
        p.tipo === 'armado' ? `Armado ${p.cliente ?? ''}` : `Repo ${p.local ?? ''}`
      }`,
      ruta: '/mayorista/pausas',
      fecha: p.solicitada_at,
      destinoId: p.pausa_id,
    }))
  }, [pausas, avisoPausas, puedeAutorizarPausas])

  // Arqueo de caja que falta (cuentas de local, sql/arqueos_locales.sql); el cartel rojo va en el Layout
  const arqueo = useArqueoLocal(esLocal ? perfil?.local : null)
  const notisArqueo = useMemo<Notificacion[]>(() => {
    const f = arqueo?.falta
    if (!f) return []
    return [{
      id: `arq-${f.horario}`,
      tipo: 'arqueo' as const,
      titulo: `Falta el arqueo de las ${etiquetaHorario(f.horario)}`,
      detalle: 'Hacé el arqueo de caja en Dragon: el aviso se va solo',
      ruta: '/',
      fecha: new Date().toISOString(),
      destinoId: null,
    }]
  }, [arqueo?.falta])

  // Variantes del local del usuario (misma lógica que Transferencias)
  const origenesUsuario = useMemo(() => {
    const base = (perfil?.local ?? '').toUpperCase()
    if (!base) return []
    const out: string[] = [base]
    if (base.endsWith('2')) { const alt = base.slice(0, -1); if (!out.includes(alt)) out.push(alt) }
    if (base.endsWith('D') && base.length > 1) { const alt = base.slice(0, -1); if (!out.includes(alt)) out.push(alt) }
    else { const alt = base + 'D'; if (!out.includes(alt)) out.push(alt) }
    return out
  }, [perfil?.local])

  useEffect(() => {
    if (!supabase || !visible) { setItems([]); setCargando(false); return }
    let activo = true
    const sb = supabase
    async function cargar() {
      const notis: Notificacion[] = []
      // 1) Usuarios pendientes (admin) — una por usuario
      if (isAdmin) {
        const { data } = await sb.from('usuarios').select('id,nombre,email,created_at').eq('estado', 'pendiente')
        if (activo && data) {
          for (const u of data as { id: string; nombre: string | null; email: string | null; created_at: string }[]) {
            notis.push({ id: `u-${u.id}`, tipo: 'usuarios', titulo: 'Usuarios por autorizar', detalle: `${u.nombre || u.email || 'Solicitud'}`, ruta: '/configuraciones', fecha: u.created_at, destinoId: u.id })
          }
        }
      }
      // 2) Guías y facturación (mayorista)
      if (esMayorista) {
        // Mapa guia_id -> finalizado
        const { data: guias } = await sb.from('guias').select('id,finalizado')
        const estadoGuia = new Map<string, boolean>()
        if (guias) {
          for (const g of guias as { id: string; finalizado: boolean }[]) estadoGuia.set(g.id, g.finalizado)
        }
        // Cada guía no finalizada
        const { data: gNoFin } = await sb.from('guias').select('id,nro_pedido,razon_social,fecha,created_at').eq('finalizado', false)
        if (activo && gNoFin) {
          for (const g of gNoFin as { id: string; nro_pedido: string | null; razon_social: string | null; fecha: string | null; created_at: string }[]) {
            notis.push({ id: `g-${g.id}`, tipo: 'guias', titulo: 'Guía sin finalizar', detalle: `N° ${g.nro_pedido || '-'} · ${g.razon_social || ''}`, ruta: `/mayorista/guias?abrir=${g.id}`, fecha: g.fecha || g.created_at, destinoId: g.id })
          }
        }
        // Facturación por etapas — solo si la guía está finalizada o no tiene guía
        const { data: facturas } = await sb.from('facturacion_fabrica').select('id,guia_id,razon_social,n_remito,fecha_fact,fecha_envio,created_at')
        if (activo && facturas) {
          for (const f of facturas as { id: string; guia_id: string | null; razon_social: string | null; n_remito: string | null; fecha_fact: string | null; fecha_envio: string | null; created_at: string }[]) {
            const guiaFinalizada = f.guia_id ? estadoGuia.get(f.guia_id) === true : true
            if (!guiaFinalizada) continue
            // Etapa 2: sin fecha de facturación
            if (!f.fecha_fact) {
              notis.push({ id: `ff-${f.id}`, tipo: 'facturacion_sin_fact', titulo: 'Facturación sin fecha de facturación', detalle: `${f.razon_social || ''}${f.n_remito ? ` · R. ${f.n_remito}` : ''}`, ruta: `/mayorista/facturacion-fabrica?abrir=${f.id}`, fecha: f.created_at, destinoId: f.id })
              continue
            }
            // Etapa 3: sin fecha de envío
            if (!f.fecha_envio) {
              notis.push({ id: `f-${f.id}`, tipo: 'facturacion', titulo: 'Facturación sin enviar', detalle: `${f.razon_social || ''}${f.n_remito ? ` · R. ${f.n_remito}` : ''}`, ruta: `/mayorista/facturacion-fabrica?abrir=${f.id}`, fecha: f.fecha_fact || f.created_at, destinoId: f.id })
            }
          }
        }
      }
      // 5) Notas de crédito pendientes (mayorista)
      if (esMayorista) {
        const { data } = await sb.from('notas_credito').select('id,nro_pedido,razon_social,fecha,created_at').eq('estado', 'PENDIENTE')
        if (activo && data) {
          for (const n of data as { id: string; nro_pedido: string | null; razon_social: string | null; fecha: string | null; created_at: string }[]) {
            notis.push({ id: `nc-${n.id}`, tipo: 'nota_credito', titulo: 'Nota de crédito pendiente', detalle: `N° ${n.nro_pedido || '-'} · ${n.razon_social || ''}`, ruta: `/mayorista/notas-credito?abrir=${n.id}`, fecha: n.fecha || n.created_at, destinoId: n.id })
          }
        }
      }
      // 5b) Franquicias que confirmaron su propuesta y nadie la miró todavía (si no tiene permiso, RLS no devuelve nada)
      if (esMayorista || isAdmin) {
        let qf = sb.from('franquicias_propuestas').select('id,numero,franquicia_nombre,unidades_confirmadas,confirmada_at,dragon_pedido').in('estado', ['confirmada', 'en_dragon']).is('revisada_at', null)
        // Admin: pasado un día de confirmado, el aviso se va solo
        if (isAdmin) qf = qf.gte('confirmada_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
        const { data } = await qf
        if (activo && data) {
          for (const p of data as { id: string; numero: string; franquicia_nombre: string; unidades_confirmadas: number | null; confirmada_at: string; dragon_pedido: string | null }[]) {
            notis.push({ id: `fq-${p.id}`, tipo: 'franquicias', titulo: `${p.franquicia_nombre} confirmó su pedido`, detalle: `${p.numero} · ${p.unidades_confirmadas ?? 0} u.${p.dragon_pedido ? ` · pedido Dragon ${p.dragon_pedido}` : ''}`, ruta: `/mayorista/franquicias/auto?abrir=${p.id}`, fecha: p.confirmada_at, destinoId: p.id })
          }
        }
      }
      // 6) Reposiciones / Transferencias sin marcar (rol local) — agrupado por archivo/lote
      if (esLocal && origenesUsuario.length > 0) {
        const { data } = await sb.from('transfer_items').select('id,lote_id,origen,cantidad,created_at').eq('estado', 'pendiente').in('origen', origenesUsuario)
        if (activo && data) {
          const pendientes = data as { id: string; lote_id: string; origen: string; cantidad: number; created_at: string }[]
          // Nombres de los lotes (archivos)
          const loteIds = Array.from(new Set(pendientes.map((i) => i.lote_id)))
          const { data: lotes } = loteIds.length ? await sb.from('transfer_lotes').select('id,nombre').in('id', loteIds) : { data: [] }
          const nombreLote = new Map<string, string>()
          if (lotes) { for (const l of lotes as { id: string; nombre: string }[]) nombreLote.set(l.id, l.nombre) }
          // Agrupar por lote
          const porLote = new Map<string, { count: number; fecha: string }>()
          for (const i of pendientes) {
            const g = porLote.get(i.lote_id)
            if (g) { g.count += 1; if (i.created_at < g.fecha) g.fecha = i.created_at }
            else porLote.set(i.lote_id, { count: 1, fecha: i.created_at })
          }
          for (const [loteId, g] of porLote) {
            const nombre = nombreLote.get(loteId) ?? 'Archivo cargado'
            notis.push({ id: `tf-${loteId}`, tipo: 'transferencias', titulo: nombre, detalle: `${g.count} artículo${g.count > 1 ? 's' : ''} sin marcar`, ruta: `/transferencias?abrir=${loteId}`, fecha: g.fecha, destinoId: loteId })
          }
          // Aviso con sonido: lotes de las últimas 24 h en los que el local todavía no
          // marcó ningún renglón. Apenas marca uno (hecho, señado o faltante) deja de sonar.
          const limite = Date.now() - 24 * 3600_000
          const recientes = Array.from(porLote.entries())
            .filter(([, g]) => new Date(g.fecha).getTime() >= limite)
            .map(([id]) => id)
          const empezados = new Set<string>()
          if (recientes.length) {
            const { data: marcados, error: errMarcados } = await sb.from('transfer_items').select('lote_id')
              .in('lote_id', recientes).in('origen', origenesUsuario).neq('estado', 'pendiente').limit(5000)
            if (errMarcados) recientes.length = 0 // sin dato: mejor no sonar de más
            for (const m of (marcados ?? []) as { lote_id: string }[]) empezados.add(m.lote_id)
          }
          if (activo) {
            const primeraVez = lotesSinEmpezarRef.current === null
            const mapa = lotesSinEmpezarRef.current ?? new Map()
            lotesSinEmpezarRef.current = mapa
            const sinEmpezar = new Set(recientes.filter((id) => !empezados.has(id)))
            for (const id of sinEmpezar) {
              const g = porLote.get(id)!
              const l = mapa.get(id)
              if (l) { l.articulos = g.count; continue }
              // Al abrir el hub el audio arranca trabado hasta el primer toque: el
              // primer aviso de lo que ya estaba cae al minuto; lo nuevo, en el acto.
              mapa.set(id, { nombre: nombreLote.get(id) ?? 'Archivo cargado', articulos: g.count, n: 0, proxima: primeraVez ? Date.now() + 60_000 : 0 })
            }
            for (const id of Array.from(mapa.keys())) if (!sinEmpezar.has(id)) mapa.delete(id)
          }
        }
      }
      // 6b) Requerimientos del local (sql/requerimientos.sql): los arreglos programados con día y
      // horario, y los que mantenimiento terminó y esperan que el local confirme
      if (esLocal && perfil?.local) {
        const { data } = await sb.from('requerimientos')
          .select('id,rubro,descripcion,estado,programado_para,asignados_nombres,terminado_at')
          .eq('local', perfil.local).in('estado', ['programado', 'en_curso', 'a_confirmar'])
        if (activo && data) {
          const hora = (iso: string) => new Date(iso).toLocaleString('es-AR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
          for (const r of data as { id: number; rubro: string; descripcion: string; estado: string; programado_para: string | null; asignados_nombres: string[]; terminado_at: string | null }[]) {
            const tarea = r.descripcion.length > 60 ? `${r.descripcion.slice(0, 57)}…` : r.descripcion
            if (r.estado === 'a_confirmar') {
              notis.push({ id: `rq-${r.id}`, tipo: 'requerimientos', titulo: `Confirmá el arreglo: ${r.rubro}`, detalle: `N° ${r.id} · ${tarea}`, ruta: '/arquitectura/requerimientos/nuevo', fecha: r.terminado_at ?? r.programado_para ?? new Date().toISOString(), destinoId: String(r.id) })
            } else if (r.programado_para) {
              const quien = r.asignados_nombres?.length ? ` · va ${r.asignados_nombres.join(' y ')}` : ''
              notis.push({ id: `rq-${r.id}`, tipo: 'requerimientos', titulo: `${r.rubro}: ${hora(r.programado_para)}`, detalle: `N° ${r.id} · ${tarea}${quien}`, ruta: '/arquitectura/requerimientos/nuevo', fecha: r.programado_para, destinoId: String(r.id) })
            }
          }
        }
      }
      // 7) Reposiciones de Indo (sql/legajos_ubicacion.sql, sql/avisos_deposito_indo.sql): rol deposito y
      // legajos de Depósito Indo. Lotes con renglones pendientes; el primero que aparece suena y avisa.
      if (avisosIndo) {
        const { data } = await sb.rpc('transferencias_de_mi_ubicacion')
        if (activo && data) {
          const lotesIndo = data as { lote_id: string; nombre: string; creado_at: string; ubicacion: string; articulos: number; salen: number; entran: number }[]
          const esPolo = (l: { ubicacion: string }) => l.ubicacion === 'POLO 52'
          // Polo 52 se anota aparte: un lote puede salir de Indo y de Polo a la vez
          const clave = (l: { lote_id: string; ubicacion: string }) => (esPolo(l) ? `${l.lote_id}|POLO52` : l.lote_id)
          const ruta = (l: { lote_id: string; ubicacion: string }) =>
            esPolo(l) ? '/polo52/mi-repo'
              : can('deposito.view') ? '/deposito' : can('transferencias.view') ? `/transferencias?abrir=${l.lote_id}` : '/deposito/mi-repo'
          for (const l of lotesIndo) {
            const partes = [l.salen ? `salen ${l.salen} u.` : '', l.entran ? `entran ${l.entran} u.` : ''].filter(Boolean).join(' · ')
            notis.push({ id: `tu-${clave(l)}`, tipo: 'transferencias', titulo: esPolo(l) ? `Polo 52 · ${l.nombre}` : l.nombre, detalle: `${l.articulos} artículo${l.articulos === 1 ? '' : 's'} pendiente${l.articulos === 1 ? '' : 's'}${partes ? ` · ${partes}` : ''}`, ruta: ruta(l), fecha: l.creado_at, destinoId: l.lote_id })
          }
          const nuevas = new Set(reposicionesNuevas(lotesIndo.map((l) => ({ lote_id: clave(l), creado_at: l.creado_at }))))
          const primera = lotesIndo.find((l) => nuevas.has(clave(l)))
          if (primera) {
            const donde = [...new Set(lotesIndo.filter((l) => nuevas.has(clave(l))).map((l) => (esPolo(l) ? 'Polo 52' : 'Depósito Indo')))].join(' y ')
            sonarArmado('urgente')
            vibrarArmado('urgente')
            notificarArmado(
              nuevas.size === 1 ? `📦 Reposición nueva para ${donde}` : `📦 ${nuevas.size} reposiciones nuevas para ${donde}`,
              `${primera.nombre} · ${primera.articulos} artículo${primera.articulos === 1 ? '' : 's'}`,
              ruta(primera),
            )
          }
        }
      }
      // 8) Control físico terminado con diferencias (sql/control_fisico.sql): rol deposito, legajos de Indo y admin.
      // Sale hasta que se abre el control (control_fisico_visto) o pasan 3 días.
      if (avisosIndo || isAdmin) {
        const { data } = await sb.rpc('control_fisico_avisos')
        if (activo && data) {
          for (const c of data as { control_id: string; factura_clave: string; proveedor: string | null; n_factura: string | null; terminado_nombre: string | null; terminado_at: string; con_diferencias: boolean | null; faltan: number | null; sobran: number | null }[]) {
            // Los que cerraron OK no piden nada: solo avisan los que tienen diferencias
            if (!c.con_diferencias) continue
            const dif = `con diferencias${Number(c.faltan) ? ` −${Number(c.faltan)}` : ''}${Number(c.sobran) ? ` +${Number(c.sobran)}` : ''}`
            notis.push({ id: `cf-${c.control_id}`, tipo: 'control_fisico', titulo: `Control físico con diferencias · ${c.proveedor ?? ''}`, detalle: `Fact. ${c.n_factura ?? ''} · ${c.terminado_nombre ?? ''} · ${dif}`, ruta: `/deposito/controles-fisicos?abrir=${encodeURIComponent(c.factura_clave)}`, fecha: c.terminado_at, destinoId: c.factura_clave })
          }
        }
      }
      // 9) Avisos del sistema (sql/avisos_sistema.sql, los deja el Puente): solo admin.
      // Salen hasta que se abren o pasan 15 días; el primero que llega avisa con notificación del navegador.
      if (isAdmin) {
        const { data } = await sb.rpc('avisos_sistema_pendientes')
        if (activo && data) {
          const avisos = data as { id: string; tipo: string; titulo: string; detalle: string | null; ruta: string | null; creado_at: string }[]
          for (const a of avisos) {
            notis.push({ id: `sis-${a.id}`, tipo: 'sistema', titulo: a.titulo, detalle: a.detalle ?? '', ruta: a.ruta || '/', fecha: a.creado_at, destinoId: a.id })
          }
          const nuevos = avisosSistemaNuevos(avisos.map((a) => a.id))
          const primero = avisos.find((a) => nuevos.includes(a.id))
          if (primero) notificarArmado(`⚠️ ${primero.titulo}`, primero.detalle ?? '', primero.ruta || '/')
        }
      }
      // 10) Solicitudes de alta de proveedor en Flexxus pendientes: rol administracion (y admin).
      // Quedan en la campana hasta que se marcan dadas de alta o rechazadas; la primera vez avisa con notificación del navegador.
      if (esAdministracion || isAdmin) {
        const { data } = await sb.from('ordenes_compra_altas_proveedor').select('id,razon_social,cuit,pedida_por_nombre,pedida_at')
          .eq('estado', 'pendiente').order('pedida_at', { ascending: false }).limit(50)
        if (activo && data) {
          const altas = data as { id: number; razon_social: string; cuit: string; pedida_por_nombre: string | null; pedida_at: string }[]
          for (const a of altas) {
            notis.push({ id: `alta-${a.id}`, tipo: 'alta_proveedor', titulo: `Alta de proveedor: ${a.razon_social}`, detalle: `N° ${a.id} · CUIT ${a.cuit} · pidió ${a.pedida_por_nombre ?? '-'}`, ruta: '/compras/ordenes?altas=1', fecha: a.pedida_at, destinoId: String(a.id) })
          }
          const nuevas = avisosSistemaNuevos(altas.map((a) => String(a.id)), CLAVE_ALTAS_AVISADAS)
          const primera = altas.find((a) => nuevas.includes(String(a.id)))
          if (primera) notificarArmado(`Alta de proveedor en Flexxus`, `${primera.razon_social} · pidió ${primera.pedida_por_nombre ?? '-'}`, '/compras/ordenes?altas=1')
        }
      }
      // Ordenar de más viejo a más nuevo
      if (activo) {
        notis.sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime())
        setItems(notis)
        setCargando(false)
      }
    }
    void cargar()
    // Solo con la pestaña a la vista: las PC de los locales dejan el hub abierto todo el día y
    // este sondeo (transfer_items cada 30 s en segundo plano) llegó a saturar la base (26/10/2026)
    const intervalo = setInterval(() => {
      if (document.visibilityState === 'visible') void cargar()
    }, 60000)
    const alVolver = () => { if (document.visibilityState === 'visible') void cargar() }
    document.addEventListener('visibilitychange', alVolver)
    // Lote nuevo (sql/transfer_lotes_realtime.sql): la base avisa aunque la pestaña esté
    // oculta. Se espera 20 s para que terminen de grabarse sus renglones.
    const desuscribir = esLocal ? suscribirCambios(['transfer_lotes'], () => void cargar(), { espera: 20000 }) : () => {}
    // El local marcó un renglón en Transferencias: se relee ya para cortar el repique
    const alMarcar = () => void cargar()
    window.addEventListener('hub-transferencia-marcada', alMarcar)
    return () => {
      activo = false
      clearInterval(intervalo)
      desuscribir()
      window.removeEventListener('hub-transferencia-marcada', alMarcar)
      document.removeEventListener('visibilitychange', alVolver)
    }
  }, [isAdmin, esAdministracion, esMayorista, esLocal, avisosIndo, can, origenesUsuario, visible, perfil?.local])

  if (!visible || !supabase) return null

  // Todo junto: las notificaciones de siempre + los armados de pedidos + las pausas
  const lista = [...items, ...notisArmados, ...notisPausas, ...notisArqueo, ...notisMenciones].sort(
    (a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime(),
  )
  const total = lista.length


  // Agrupado por Área · Sección (orden alfabético), cada grupo con su detalle desplegable
  const grupos = Array.from(
    lista.reduce((m, n) => {
      const g = GRUPO_DE_TIPO[n.tipo]
      const arr = m.get(g) ?? []
      arr.push(n)
      m.set(g, arr)
      return m
    }, new Map<string, Notificacion[]>()),
  ).sort(([a], [b]) => {
    const ga = GRUPOS[a], gb = GRUPOS[b]
    return `${ga.area} ${ga.seccion}`.localeCompare(`${gb.area} ${gb.seccion}`, 'es', { sensitivity: 'base' })
  })

  function alternar(g: string) {
    setDesplegados((s) => { const n = new Set(s); if (n.has(g)) n.delete(g); else n.add(g); return n })
  }

  return (
    <div className="relative">
      <button
        onClick={() => setAbierto((o) => !o)}
        className="btn-press relative flex cursor-pointer items-center justify-center rounded-xl border border-line bg-surface p-2 text-ink outline-none hover:border-line2 hover:bg-surface2 focus-visible:ring-2 focus-visible:ring-brand-500/50"
        title="Notificaciones"
        aria-label="Notificaciones"
      >
        <Bell size={16} aria-hidden />
        {total > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
            {total > 99 ? '99+' : total}
          </span>
        )}
      </button>

      {abierto && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setAbierto(false)} />
          {/* En celular ocupa el ancho de la pantalla (se abre desde el menú del ícono M) */}
          <div className="fixed inset-x-4 top-16 z-50 overflow-hidden rounded-2xl border border-line bg-surface shadow-soft-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-ink"><Bell size={15} aria-hidden /> Notificaciones</h3>
              <button onClick={() => setAbierto(false)} className="rounded-lg p-1 text-sub hover:bg-line hover:text-ink" aria-label="Cerrar"><X size={15} aria-hidden /></button>
            </div>
            <div className="max-h-[70vh] overflow-y-auto">
              {cargando || (verArmados && !avisoArmados) || (puedeAutorizarPausas && !avisoPausas) ? (
                <p className="px-4 py-8 text-center text-sm text-sub">Cargando...</p>
              ) : lista.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-sub">Sin notificaciones.</p>
              ) : (
                <ul className="divide-y divide-line/50">
                  {grupos.map(([g, notis]) => {
                    const G = GRUPOS[g]
                    const Icono = G.icono
                    const abiertoG = desplegados.has(g)
                    return (
                      <li key={g}>
                        <button
                          onClick={() => alternar(g)}
                          aria-expanded={abiertoG}
                          className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-line/30"
                        >
                          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${G.color}`}>
                            <Icono size={15} aria-hidden />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
                            <span className="text-sub">{G.area} · </span>{G.seccion}
                          </span>
                          <span className="shrink-0 rounded-full bg-red-500/15 px-2 py-0.5 text-xs font-bold tabular-nums text-red-400">
                            {notis.length}
                          </span>
                          <ChevronRight size={15} aria-hidden className={`shrink-0 text-sub transition-transform duration-200 ${abiertoG ? 'rotate-90' : ''}`} />
                        </button>
                        {abiertoG && (
                          <ul className="border-t border-line/50 bg-surface2/40">
                            {notis.map((n) => {
                              const IconoN = ICONO_TIPO[n.tipo]
                              return (
                              <li key={n.id}>
                                <button
                                  onClick={() => {
                                    setAbierto(false)
                                    if (n.tipo === 'sistema' && n.destinoId && supabase) {
                                      const id = n.destinoId
                                      setItems((xs) => xs.filter((x) => x.id !== n.id))
                                      // El rpc de supabase-js no sale hasta que alguien lo espera: sin el .then
                                      // nunca se marcaba visto y el aviso volvía en el siguiente sondeo
                                      void supabase.rpc('aviso_sistema_visto', { p_id: id }).then(({ error }) => {
                                        if (error) console.warn('aviso_sistema_visto', error.message)
                                      })
                                    }
                                    if (n.tipo === 'mencion' && n.destinoId && supabase) {
                                      const id = n.destinoId
                                      setMenciones((xs) => xs.filter((x) => x.id !== id))
                                      void supabase.rpc('mencion_vista', { p_id: id }).then(({ error }) => {
                                        if (error) console.warn('mencion_vista', error.message)
                                      })
                                    }
                                    // Control físico: se marca visto al tocarlo, sin esperar a que cargue la pantalla
                                    if (n.tipo === 'control_fisico' && n.destinoId && supabase) {
                                      setItems((xs) => xs.filter((x) => x.id !== n.id))
                                      void supabase.rpc('control_fisico_visto', { p_factura: n.destinoId }).then(({ error }) => {
                                        if (error) console.warn('control_fisico_visto', error.message)
                                      })
                                    }
                                    navigate(n.ruta)
                                  }}
                                  className="flex w-full items-start gap-2.5 py-2.5 pl-9 pr-4 text-left transition hover:bg-line/30"
                                >
                                  <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${G.color}`}>
                                    <IconoN size={12} aria-hidden />
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-[13px] font-medium text-ink">{n.titulo}</span>
                                    <span className="block truncate text-xs text-sub">{n.detalle}</span>
                                  </span>
                                  <span className="shrink-0 text-[10px] text-sub/70">{fmtFecha(n.fecha)}</span>
                                </button>
                              </li>
                              )
                            })}
                          </ul>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}