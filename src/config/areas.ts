import {
  HeartPulse,
  Ban,
  UserCheck,
  Repeat,
  Fingerprint,
  CalendarClock,
  PackageOpen,
  Scale,
  Briefcase,
  Wallet,
  Banknote,
  Users,
  Boxes,
  History,
  TableProperties,
  Megaphone,
  ShoppingCart,
  Server,
  Store,
  Palette,
  Warehouse,
  Building2,
  Grid3x3,
  PencilRuler,
  Bell,
  Truck,
  ClipboardList,
  Copy,
  Contact,
  BookOpen,
  Wrench,
  Factory,
  CreditCard,
  Eye,
  ArrowRightLeft,
  Star,
  Database,
  FileText,
  TrendingUp,
  FolderOpen,
  RotateCcw,
  Cake,
  ScanLine,
  PackageCheck,
  Footprints,
  ScanEye,
  Percent,
  Target,
  Map as MapIcon,
  ListOrdered,
  PackageSearch,
  Package,
  QrCode,
  Pause,
  Tag,
  FilePlus,
  CircleDollarSign,
  Clock,
  CircleCheck,
  CircleX,
  Home,
  ShieldCheck,
  Navigation,
  ShoppingBag,
  Globe,
  type LucideIcon,
  CalendarOff,
  Network,
  Inbox,
  Tags,
  ReceiptText,
  Bot,
  KanbanSquare,
  MapPin,
  BarChart3,
  Shirt,
  ClipboardCheck,
  ListChecks,
  Scissors,
} from 'lucide-react'
import { supabase } from '@/lib/supabase'

/**
 * ===== ESTRUCTURA DEL HUB =====
 *
 * Nivel 1: AREAS de la empresa (lo que se ve en el menú principal).
 * Nivel 2: APPS dentro de cada área (herramientas/módulos).
 *
 * Para sumar un área -> agregar a AREAS.
 * Para sumar una app -> agregar a APPS con su areaId.
 *   - kind 'external': abre otra PWA/URL (ej. transporte, control locales).
 *   - kind 'internal': ruta dentro de este hub (se construye acá adentro).
 */

export interface AreaDef {
  id: string
  name: string
  icon: LucideIcon
  accent: string
  /** color propio del área (hex) para tintar ícono y barra de acento */
  color: string
}

export type AppKind = 'external' | 'internal'

export interface AppDef {
  id: string
  areaId: string
  title: string
  description: string
  icon: LucideIcon
  kind: AppKind
  /** external: URL destino · internal: ruta interna (ej. /repo-diaria) */
  target: string
  comingSoon?: boolean
  /** color propio de la app (hex) para tintar ícono y barra de acento */
  color: string
  /** permiso requerido para ver/entrar (ej. 'cuentas_amigos.view'); si falta, la app es pública dentro del área */
  permiso?: string
  /** áreas adicionales donde también aparece la app (además de areaId) */
  areaIds?: string[]
  /** grupo/encabezado opcional dentro del área (ej. 'Novedades') para agrupar apps visualmente */
  grupo?: string
  /** solo la ven las cuentas de legajo (empleados de piso) y los administradores */
  soloLegajo?: boolean
  /** solo rol deposito, legajos con ubicación Depósito Indo y administradores (AuthContext.veMiRepoDeposito) */
  soloDeposito?: boolean
  /**
   * Acceso directo en el MENÚ PRINCIPAL (no se lista dentro de las áreas).
   * Sus áreas (areaId/areaIds o las tildadas en Roles → Ubicación de menús)
   * ya no dicen dónde aparece sino QUIÉN lo ve: el que pueda ver alguna.
   */
  enMenu?: boolean
  /** oculta la tarjeta para todos (incluso admin); la ruta sigue andando */
  oculto?: boolean
}

// accent: color de nivel 600 para contraste AA sobre superficies claras (Soft UI)
// color: hex propio del área para tintar ícono/barra (identidad visual por área)
export const AREAS: AreaDef[] = [
  { id: 'administracion', name: 'Administración', icon: Briefcase, accent: 'text-sky-600', color: '#0284c7' },
  { id: 'tesoreria', name: 'Tesorería', icon: Wallet, accent: 'text-emerald-600', color: '#059669' },
  { id: 'rrhh', name: 'RR. HH.', icon: Users, accent: 'text-violet-600', color: '#7c3aed' },
  { id: 'mayorista', name: 'Mayorista', icon: Boxes, accent: 'text-amber-600', color: '#d97706' },
  { id: 'marketing', name: 'Marketing', icon: Megaphone, accent: 'text-pink-600', color: '#db2777' },
  { id: 'compras', name: 'Compras', icon: ShoppingCart, accent: 'text-lime-600', color: '#65a30d' },
  { id: 'sistemas', name: 'Sistemas', icon: Server, accent: 'text-cyan-600', color: '#0891b2' },
  { id: 'locales', name: 'Locales', icon: Store, accent: 'text-green-600', color: '#16a34a' },
  { id: 'diseno', name: 'Diseño', icon: Palette, accent: 'text-fuchsia-600', color: '#c026d3' },
  { id: 'deposito', name: 'Depósito', icon: Warehouse, accent: 'text-orange-600', color: '#ea580c' },
  { id: 'polo52', name: 'Polo 52', icon: Building2, accent: 'text-indigo-600', color: '#4f46e5' },
  { id: 'arquitectura', name: 'Arquitectura', icon: PencilRuler, accent: 'text-teal-600', color: '#0d9488' },
  { id: 'recepcion', name: 'Recepción', icon: Bell, accent: 'text-rose-600', color: '#e11d48' },
  { id: 'produccion', name: 'Producción', icon: Factory, accent: 'text-yellow-600', color: '#ca8a04' },
  { id: 'administradores', name: 'Administradores', icon: ShieldCheck, accent: 'text-red-600', color: '#dc2626' },
  { id: 'web', name: 'WEB', icon: Globe, accent: 'text-blue-600', color: '#2563eb' },
  { id: 'stock', name: 'Stock', icon: PackageCheck, accent: 'text-cyan-700', color: '#0e7490' },
]

const URL_TRANSPORTE =
  import.meta.env.VITE_URL_TRANSPORTE?.trim() || 'https://project-r4hl5.vercel.app'
const URL_CONTROL_LOCALES =
  import.meta.env.VITE_URL_CONTROL_LOCALES?.trim() || 'https://control-locales-pwa.vercel.app'

/**
 * Apps conocidas. La ubicación por área es una propuesta inicial:
 * mover un app a otra área = cambiar su `areaId`.
 */
export const APPS: AppDef[] = [
  {
    id: 'cuenta-amigos',
    areaId: 'tesoreria',
    areaIds: ['tesoreria', 'locales'],
    title: 'Cuentas Amigos',
    description: 'Clientes habilitados para retirar mercadería.',
    icon: Contact,
    kind: 'internal',
    target: '/cuenta-amigos',
    color: '#0d9488',
    permiso: 'cuentas_amigos.view',
  },
  {
    id: 'arqueos-locales',
    areaId: 'tesoreria',
    title: 'Arqueos de locales',
    description: 'Efectivo por billete de cada local y quién arqueó a las 10, 14, 19 y 22.',
    icon: Banknote,
    kind: 'internal',
    target: '/tesoreria/arqueos',
    color: '#eab308',
    permiso: 'arqueos.view',
  },
  {
    id: 'mis-arqueos',
    areaId: 'locales',
    title: 'Arqueos de mi local',
    description: 'Horarios del día y lo que contaste en cada arqueo, por billete.',
    icon: Banknote,
    kind: 'internal',
    target: '/locales/arqueos',
    color: '#eab308',
  },
  {
    // Factura electrónica desde el celular por la API REST de Dragon del local (hoy solo 9 de Julio)
    id: 'facturacion-local',
    areaId: 'locales',
    title: 'Facturación electrónica',
    description: 'Facturá desde el celular: escaneás, cobrás y sale con CAE. El PDF se manda por WhatsApp o mail.',
    icon: ReceiptText,
    kind: 'internal',
    target: '/locales/facturacion',
    color: '#14b8a6',
    permiso: 'locales.facturacion.view',
  },
  {
    // Remito R a otro local por la API REST de Dragon del local (hoy solo 9 de Julio)
    id: 'remitos-local',
    areaId: 'locales',
    title: 'Remitir mercadería',
    description: 'Mandá prendas a otro local desde el celular: escaneás, elegís el destino y sale el remito en Dragon.',
    icon: Truck,
    kind: 'internal',
    target: '/locales/remitos',
    color: '#c2410c',
    permiso: 'locales.remitos.view',
  },
  {
    id: 'manuales',
    areaId: 'locales',
    title: 'Manuales',
    description: 'Instructivos y documentos: Excel, Word, PDF y más.',
    icon: BookOpen,
    kind: 'internal',
    target: '/manuales',
    color: '#16a34a',
    permiso: 'manuales.view',
  },
  {
    // La misma consulta pública de los clientes (/precios): precio y stock por color y talle de cada local
    id: 'consulta-stock-locales',
    areaId: 'locales',
    title: 'Consulta stock entre locales',
    description: 'Precio y stock por color y talle de cada local. Escaneá la etiqueta o buscá el artículo.',
    icon: PackageSearch,
    kind: 'internal',
    target: '/precios?desde=hub',
    color: '#0ea5e9',
  },
  {
    id: 'errores-tarjetas',
    areaId: 'locales',
    title: 'Errores tarjetas',
    description: 'Formulario para reportar errores de tarjetas.',
    icon: CreditCard,
    kind: 'external',
    target: 'https://docs.google.com/forms/d/e/1FAIpQLSdD1eOXY9DVK0TZLqSrCnX6n4M8QUpgBbFUfwGSpe3brj-kDg/viewform',
    color: '#f97316',
  },
  {
    // Antes era el Google Form «CARGA DE REQUERIMIENTO»; ahora es Arquitectura → Requerimientos.
    id: 'carga-requerimientos',
    areaId: 'locales',
    areaIds: ['arquitectura-requerimientos'],
    title: 'Nuevo requerimiento',
    description: 'Pedí un arreglo para el local (electricidad, plomería, cerrajería…).',
    icon: ClipboardList,
    kind: 'internal',
    target: '/arquitectura/requerimientos/nuevo',
    color: '#0d9488',
    permiso: 'requerimientos.cargar',
  },
  {
    id: 'control-vidrieras',
    areaId: 'locales',
    title: 'Control vidrieras',
    description: 'Formulario de control de vidrieras.',
    icon: Eye,
    kind: 'external',
    target: 'https://docs.google.com/forms/d/e/1FAIpQLScDiCgnqRrmdx705tjFVUfdYXw4EdFETAfuAAEZiBGDiNmgAA/viewform',
    color: '#a855f7',
  },
  {
    id: 'control-locales',
    areaId: 'locales',
    areaIds: ['locales', 'deposito', 'rrhh', 'stock'],
    title: 'Control de Locales',
    description: 'Auditorías, inspectores, sectores y reportes.',
    icon: Store,
    kind: 'external',
    target: URL_CONTROL_LOCALES,
    comingSoon: !URL_CONTROL_LOCALES,
    color: '#16a34a',
    enMenu: true,
  },
  {
    id: 'transporte',
    areaId: 'locales',
    areaIds: ['locales', 'deposito', 'polo52', 'mayorista'],
    title: 'Transporte',
    description: 'Bultos, sesiones, remitos y stock entre bases.',
    icon: Truck,
    kind: 'external',
    target: URL_TRANSPORTE,
    comingSoon: !URL_TRANSPORTE,
    color: '#0891b2',
    enMenu: true,
  },
  {
    id: 'tracking-transporte',
    areaId: 'administradores',
    title: 'Tracking de transporte',
    description: 'Dónde está cada vehículo, qué lleva, qué entregó y por qué puntos de control pasó.',
    icon: Navigation,
    kind: 'internal',
    target: '/administradores/tracking',
    color: '#2563eb',
    permiso: 'tracking.view',
  },
  {
    id: 'stock-remitos',
    areaId: 'stock',
    title: 'Remitos entre locales',
    description: 'Remitos que salieron de un local y no llegaron bien al destino.',
    icon: Truck,
    kind: 'internal',
    target: '/stock/remitos',
    color: '#f97316',
    permiso: 'stock.remitos.view',
  },
  {
    id: 'stock-valorizado',
    areaId: 'administradores',
    title: 'Stock valorizado',
    description: 'Cuántas unidades hay y cuánta plata es, a costo, sucursal por sucursal.',
    icon: Wallet,
    kind: 'internal',
    target: '/administradores/stock-valorizado',
    color: '#10b981',
    permiso: 'stock_valorizado.view',
  },
  {
    id: 'flexxus',
    areaId: 'administracion',
    title: 'Flexxus',
    description: 'Ventas, saldos de clientes y asientos contables, en vivo desde Flexxus.',
    icon: Database,
    kind: 'internal',
    target: '/administracion/flexxus',
    color: '#6366f1',
    permiso: 'flexxus.view',
  },
  {
    id: 'tablero-locales',
    areaId: 'administracion',
    title: 'Tablero locales',
    description: 'Caja y errores de caja de uno o varios locales, en vivo desde Dragon.',
    icon: Banknote,
    kind: 'internal',
    target: '/administracion/tablero-locales',
    color: '#14b8a6',
    permiso: 'tablero_locales.view',
  },
  {
    id: 'ventas-web',
    areaId: 'web',
    title: 'Ventas web',
    description: 'Pedidos y facturación de la tienda Tiendanube, día por día.',
    icon: ShoppingBag,
    kind: 'internal',
    target: '/web/ventas',
    color: '#a855f7',
    permiso: 'tiendanube.view',
  },
  {
    id: 'web-objetivos',
    areaId: 'web',
    title: 'Objetivos',
    description: 'Objetivo de venta del local WEB por día: la venta 2025 del mismo día de la semana actualizada por el IPC del mes.',
    icon: Target,
    kind: 'internal',
    target: '/web/objetivos',
    color: '#84cc16',
    permiso: 'web_objetivos.view',
  },
  {
    id: 'mayorista-repo',
    areaId: 'mayorista',
    title: 'Repos Mayorista',
    description: 'Preparar repos por local: marcar hecho o faltante.',
    icon: Store,
    kind: 'internal',
    target: '/mayorista',
    color: '#d97706',
    permiso: 'mayorista.view',
    oculto: true,
  },
  {
    id: 'mayorista-mi-repo',
    areaId: 'mayorista',
    title: 'Mi repo',
    description: 'Escaneo en piso: tus locales asignados, artículo por artículo.',
    icon: ScanLine,
    kind: 'internal',
    target: '/mayorista/mi-repo',
    color: '#d97706',
    permiso: 'mayorista.repos_piso',
    soloLegajo: true,
  },
  {
    // Su propia pantalla (/deposito/mi-repo): solo Depósito Indo, sin los repos del mayorista
    id: 'deposito-mi-repo',
    areaId: 'deposito',
    title: 'Mi repo',
    description: 'Transferencias de Depósito Indo: juntar por caja y separar por local.',
    icon: ScanLine,
    kind: 'internal',
    target: '/deposito/mi-repo',
    color: '#ea580c',
    soloDeposito: true,
  },
  {
    id: 'mayorista-pausas',
    areaId: 'mayorista',
    title: 'Pausas por autorizar',
    description: 'Pedidos de pausa del piso: autorizar quién puede parar y por qué.',
    icon: Pause,
    kind: 'internal',
    target: '/mayorista/pausas',
    color: '#f59e0b',
    permiso: 'mayorista.pausas.autorizar',
  },
  {
    id: 'mayorista-transportes',
    areaId: 'mayorista',
    title: 'Transportes Mayorista',
    description: 'ABM de transportes: crear, editar, activar/desactivar.',
    icon: Truck,
    kind: 'internal',
    target: '/mayorista/transportes',
    color: '#0891b2',
    permiso: 'mayorista.transportes.view',
  },
  {
    id: 'mayorista-clientes',
    areaId: 'mayorista',
    title: 'Clientes',
    description: 'ABM de clientes mayoristas, direcciones y condiciones de pago.',
    icon: Users,
    kind: 'internal',
    target: '/mayorista/clientes',
    color: '#d97706',
    permiso: 'mayorista.clientes.view',
  },
  {
    id: 'mayorista-facturacion',
    areaId: 'mayorista',
    title: 'Facturacion Fabrica',
    description: 'Gestion de facturacion, remitos y despachos desde fabrica.',
    icon: FileText,
    kind: 'internal',
    target: '/mayorista/facturacion-fabrica',
    color: '#d97706',
    permiso: 'mayorista.facturacion.view',
  },
  {
    id: 'mayorista-guias',
    areaId: 'mayorista',
    title: 'Guias',
    description: 'Gestion de guias de despacho y pedidos.',
    icon: ClipboardList,
    kind: 'internal',
    target: '/mayorista/guias',
    color: '#0891b2',
    permiso: 'mayorista.guias.view',
  },
  {
    id: 'mayorista-notas-credito',
    areaId: 'mayorista',
    title: 'Notas de Credito',
    description: 'Notas de credito generadas desde guias.',
    icon: FileText,
    kind: 'internal',
    target: '/mayorista/notas-credito',
    color: '#f59e0b',
    permiso: 'mayorista.notas_credito.view',
  },
  {
    id: 'mayorista-pedidos-venta',
    areaId: 'mayorista',
    title: 'Pedidos de venta',
    description: 'Pedidos de clientes mayoristas de Dragonfish: artículos, cantidades y totales.',
    icon: ClipboardList,
    kind: 'internal',
    target: '/mayorista/pedidos-venta',
    color: '#65a30d',
    permiso: 'pedidos_venta.view',
  },
  {
    id: 'mayorista-cancelaciones-venta',
    areaId: 'mayorista',
    title: 'Cancelaciones de venta',
    description: 'Cancelaciones de venta de Dragonfish: qué pedido o remito cancelan, quién, cuándo y por qué.',
    icon: Ban,
    kind: 'internal',
    target: '/mayorista/cancelaciones-venta',
    color: '#be123c',
    permiso: 'pedidos_venta.view',
  },
  {
    id: 'mayorista-estado-pedidos',
    areaId: 'mayorista',
    title: 'Estado de pedidos',
    description: 'Saldo pendiente de cada cliente: pedido, remitido, facturado, cancelado y pendiente por artículo.',
    icon: Scale,
    kind: 'internal',
    target: '/mayorista/estado-pedidos',
    color: '#0891b2',
    permiso: 'pedidos_venta.view',
  },
  {
    id: 'mayorista-cortes-nuevos',
    areaId: 'mayorista',
    title: 'Cortes nuevos',
    description: 'Cuando entra un corte, repartilo entre los clientes que lo esperan y mandalo al piso como pedido de armado (por cliente o todo junto).',
    icon: Scissors,
    kind: 'internal',
    target: '/mayorista/cortes-nuevos',
    color: '#a21caf',
    permiso: 'pedidos_venta.view',
  },
  {
    id: 'mayorista-stock',
    areaId: 'mayorista',
    title: 'Stock',
    description: 'Stock del depósito y de Tapera (lo remitido a clientes sin facturar) de Dragonfish MITO.',
    icon: Warehouse,
    kind: 'internal',
    target: '/mayorista/stock',
    color: '#0284c7',
    permiso: 'mayorista.stock.view',
  },
  {
    id: 'mayorista-consulta-articulos',
    areaId: 'mayorista',
    title: 'F12 Consulta artículos',
    description: 'Datos de MITO por artículo + color + talle: stock, ubicación y precio.',
    icon: PackageSearch,
    kind: 'internal',
    target: '/mayorista/consulta-articulos',
    color: '#d97706',
    permiso: 'mayorista.articulos.view',
  },
  {
    id: 'mayorista-mapeo',
    areaId: 'mayorista',
    title: 'Mapeo depósito',
    description: 'Escaneo por ubicación, orden mapeado y lista de pasillos / niveles.',
    icon: MapIcon,
    kind: 'internal',
    target: '/mayorista/mapeo',
    color: '#d97706',
    permiso: 'mayorista.mapeo.view',
  },
  {
    id: 'mapeo-escanear',
    areaId: 'mayorista-mapeo',
    title: 'Escanear',
    description: 'QR de la ubicación y después los artículos que están ahí.',
    icon: ScanLine,
    kind: 'internal',
    target: '/mayorista/mapeo/escanear',
    color: '#d97706',
    permiso: 'mayorista.mapeo.escanear',
  },
  {
    id: 'mapeo-orden',
    areaId: 'mayorista-mapeo',
    title: 'Orden mapeado',
    description: 'El recorrido del depósito agrupado por ubicación. Exporta a Excel.',
    icon: ListOrdered,
    kind: 'internal',
    target: '/mayorista/mapeo/orden',
    color: '#0891b2',
    permiso: 'mayorista.mapeo.view',
  },
  {
    id: 'mapeo-ubicaciones',
    areaId: 'mayorista-mapeo',
    title: 'Lista pasillos / niveles',
    description: 'Crear pasillos y niveles e imprimir sus QR en membrete.',
    icon: QrCode,
    kind: 'internal',
    target: '/mayorista/mapeo/ubicaciones',
    color: '#7c3aed',
    permiso: 'mayorista.mapeo.view',
  },
  {
    id: 'mayorista-reparto',
    areaId: 'mayorista',
    areaIds: ['mayorista', 'deposito'],
    title: 'Reparto manual',
    description: 'Repartí el stock entre locales con sugerencia y cargalo como lote y pedidos en Dragon.',
    icon: Grid3x3,
    kind: 'internal',
    target: '/transferencias/reparto',
    color: '#f97316',
    permiso: 'transferencias.reparto',
  },
  {
    id: 'mayorista-franquicias',
    areaId: 'mayorista',
    title: 'Franquicias',
    description: 'Reposición diaria automática, reposición sugerida y venta/stock de cada franquicia.',
    icon: Building2,
    kind: 'internal',
    target: '/mayorista/franquicias',
    color: '#d97706',
    permiso: 'mayorista.franquicias.view',
  },
  {
    id: 'mayorista-estadisticas',
    areaId: 'mayorista',
    areaIds: ['rrhh'],
    title: 'Eficiencia mayorista',
    description: 'Repos VTD por día, semana y local, y tiempo real en piso.',
    icon: TrendingUp,
    kind: 'internal',
    target: '/mayorista/estadisticas',
    color: '#0d9488',
    permiso: 'mayorista.estadisticas.view',
  },
  {
    id: 'rrhh-novedades',
    areaId: 'rrhh',
    title: 'Novedades',
    description: 'Carga y resumen de novedades de empleados.',
    icon: FolderOpen,
    kind: 'internal',
    target: '/rrhh/novedades',
    color: '#7c3aed',
    permiso: 'rrhh.novedades.view',
  },
  {
    id: 'rrhh-novedades-carga',
    areaId: 'rrhh-novedades',
    title: 'Carga Novedades',
    description: 'Cargar o editar novedades de empleados.',
    icon: Megaphone,
    kind: 'internal',
    target: '/rrhh/novedades/carga',
    color: '#7c3aed',
    permiso: 'rrhh.novedades.create',
  },
  {
    id: 'rrhh-novedades-resumen',
    areaId: 'rrhh-novedades',
    title: 'Resumen Novedades',
    description: 'Resumen y filtros de novedades de empleados.',
    icon: Megaphone,
    kind: 'internal',
    target: '/rrhh/novedades/resumen',
    color: '#7c3aed',
    permiso: 'rrhh.novedades.view',
  },
  {
    id: 'rrhh-novedades-motivos',
    areaId: 'rrhh-novedades',
    title: 'Motivos',
    description: 'Crear, editar o borrar motivos de novedades y elegir su color.',
    icon: Palette,
    kind: 'internal',
    target: '/rrhh/novedades/motivos',
    color: '#7c3aed',
    permiso: 'rrhh.novedades.view',
  },
  {
    id: 'rrhh-empleados',
    areaId: 'rrhh',
    title: 'Empleados',
    description: 'Nómina activa, planes activos y bajas.',
    icon: Users,
    kind: 'internal',
    target: '/rrhh/empleados',
    color: '#7c3aed',
    permiso: 'rrhh.empleados.view',
  },
  {
    id: 'rrhh-carga-horaria',
    areaId: 'rrhh',
    title: 'Carga horaria',
    description: 'Planilla mensual del horario por local y por legajo, contra las horas del contrato.',
    icon: CalendarClock,
    kind: 'internal',
    target: '/rrhh/carga-horaria',
    color: '#0ea5e9',
    permiso: 'rrhh.horarios.view',
  },
  {
    id: 'rrhh-marcaciones',
    areaId: 'rrhh',
    title: 'Marcaciones',
    description: 'Lo que fichó el reloj, mes a mes, contra la carga horaria (se sube el Excel del reloj).',
    icon: Fingerprint,
    kind: 'internal',
    target: '/rrhh/marcaciones',
    color: '#c026d3',
    permiso: 'rrhh.marcaciones.view',
  },
  {
    id: 'rrhh-cambios-horario',
    areaId: 'rrhh',
    title: 'Planilla cambios de horario',
    description: 'Quién cubre a quién, intercambios y cambios de horario que cargan los locales; al aprobarlos pasan a la carga horaria.',
    icon: Repeat,
    kind: 'internal',
    target: '/cambios-horario',
    color: '#8b5cf6',
    permiso: 'cambios_horario.view',
  },
  {
    id: 'locales-cambios-horario',
    areaId: 'locales',
    title: 'Planilla cambios de horario',
    description: 'Cargá quién cubre a quién, intercambios y cambios de horario de tu local para que RR. HH. los apruebe.',
    icon: Repeat,
    kind: 'internal',
    target: '/cambios-horario',
    color: '#8b5cf6',
    permiso: 'cambios_horario.cargar',
  },
  {
    id: 'rrhh-cumpleanos',
    areaId: 'rrhh',
    title: 'Cumpleaños',
    description: 'Calendario mensual de cumpleaños de empleados.',
    icon: Cake,
    kind: 'internal',
    target: '/rrhh/cumpleanios',
    color: '#ec4899',
    permiso: 'rrhh.empleados.view',
  },
  {
    id: 'rrhh-feriados',
    areaId: 'rrhh',
    title: 'Feriados',
    description: 'Días que un local (o todos) no abre: ese día no lleva objetivo.',
    icon: CalendarOff,
    kind: 'internal',
    target: '/rrhh/feriados',
    color: '#f97316',
    permiso: 'rrhh.feriados.view',
  },
  {
    id: 'rrhh-organigrama',
    areaId: 'rrhh',
    title: 'Organigrama empresarial',
    description: 'Puestos de cada lugar, áreas a cargo y tareas de cada legajo.',
    icon: Network,
    kind: 'internal',
    target: '/rrhh/organigrama',
    color: '#14b8a6',
    permiso: 'rrhh.organigrama.view',
  },
  {
    id: 'polo52-facturacion',
    areaId: 'polo52',
    title: 'Facturacion Fabrica',
    description: 'Despachos POLO52 desde fabrica (solo marcados).',
    icon: FileText,
    kind: 'internal',
    target: '/mayorista/facturacion-fabrica?polo52=1',
    color: '#4f46e5',
    permiso: 'mayorista.facturacion.view',
  },
  {
    id: 'polo52-transferencias',
    areaId: 'polo52',
    title: 'Transferencias Polo 52',
    description: 'Lo que sale de Polo 52 por local: escanear o marcar hecho / faltante.',
    icon: ArrowRightLeft,
    kind: 'internal',
    target: '/polo52/transferencias',
    color: '#0891b2',
    permiso: 'polo52.transferencias.view',
  },
  {
    id: 'polo52-mi-repo',
    areaId: 'polo52',
    title: 'Mi repo',
    description: 'Escaneo en piso: lo que sale de Polo 52, local por local.',
    icon: ScanLine,
    kind: 'internal',
    target: '/polo52/mi-repo',
    color: '#ea580c',
    permiso: 'polo52.transferencias.view',
  },
  {
    id: 'polo52-mapeo',
    areaId: 'polo52',
    title: 'Mapeo de bultos',
    description: 'Escaneá el palet y los bultos que llegan: ves qué artículos hay en cada posición.',
    icon: MapPin,
    kind: 'internal',
    target: '/polo52/mapeo',
    color: '#7c3aed',
    permiso: 'polo52.mapeo.view',
  },
  {
    id: 'deposito-repo',
    areaId: 'deposito',
    title: 'Repos Depósito',
    description: 'Preparar repos por local: marcar hecho o faltante.',
    icon: Store,
    kind: 'internal',
    target: '/deposito',
    color: '#ea580c',
    permiso: 'deposito.view',
  },
  {
    id: 'deposito-consulta-articulos',
    areaId: 'deposito',
    title: 'F12 Consulta artículos INDO',
    description: 'Stock de Depósito Indo por artículo + color + talle: caja, Lista 1 y Lista 4.',
    icon: PackageSearch,
    kind: 'internal',
    target: '/deposito/consulta-articulos',
    color: '#ea580c',
    permiso: 'deposito.view',
  },
  {
    id: 'deposito-rma',
    areaId: 'deposito',
    title: 'RMA',
    description: 'Gestión de RMA (devoluciones).',
    icon: RotateCcw,
    kind: 'internal',
    target: '/deposito/rma',
    color: '#ea580c',
    permiso: 'deposito.view',
  },
  {
    id: 'deposito-picking',
    areaId: 'deposito',
    title: 'Picking',
    description: 'Ingreso físico de pedidos de compra: por proveedor y N° de pedido, marcá lo que llegó.',
    icon: PackageCheck,
    kind: 'internal',
    target: '/deposito/picking',
    color: '#0d9488',
    permiso: 'picking.view',
  },
  {
    // Control físico (27/11/2026): el depósito cuenta lo del picking y desglosa color × talle
    id: 'deposito-control-fisico',
    areaId: 'deposito',
    title: 'Control físico',
    description: 'Contá en el celular lo que llegó según el picking y desglosá en color y talle los códigos sin variante.',
    icon: ClipboardCheck,
    kind: 'internal',
    target: '/deposito/control-fisico',
    color: '#0891b2',
    soloDeposito: true,
  },
  {
    id: 'deposito-controles-fisicos',
    areaId: 'deposito',
    title: 'Controles físicos',
    description: 'Cada control terminado con sus diferencias, el desglose y el precio de compra.',
    icon: ListChecks,
    kind: 'internal',
    target: '/deposito/controles-fisicos',
    color: '#e11d48',
    permiso: 'picking.view',
  },
  {
    id: 'deposito-repo-escaneo',
    areaId: 'deposito',
    title: 'Reposición por escaneo',
    description: 'Cargá el Excel y escaneá: te dice en voz alta en qué caja (local) va cada prenda.',
    icon: ScanLine,
    kind: 'internal',
    target: '/deposito/reposicion-escaneo',
    color: '#0284c7',
    permiso: 'repo_escaneo.view',
  },
  {
    id: 'deposito-mapeo-cajas',
    areaId: 'deposito',
    title: 'Mapeo de cajas',
    description: 'Escaneo por número de caja, cajas llenas, dónde guardar y lista de cajas con QR.',
    icon: MapIcon,
    kind: 'internal',
    target: '/deposito/mapeo-cajas',
    color: '#ea580c',
    permiso: 'deposito.cajas.view',
  },
  {
    id: 'mapeo-cajas-escanear',
    areaId: 'deposito-mapeo-cajas',
    title: 'Escanear',
    description: 'QR o número de la caja y después los artículos que tiene adentro.',
    icon: ScanLine,
    kind: 'internal',
    target: '/deposito/mapeo-cajas/escanear',
    color: '#ea580c',
    permiso: 'deposito.cajas.escanear',
  },
  {
    id: 'mapeo-cajas-orden',
    areaId: 'deposito-mapeo-cajas',
    title: 'Cajas mapeadas',
    description: 'Qué hay en cada caja y en qué caja está cada artículo. Exporta a Excel.',
    icon: ListOrdered,
    kind: 'internal',
    target: '/deposito/mapeo-cajas/orden',
    color: '#0891b2',
    permiso: 'deposito.cajas.view',
  },
  {
    id: 'mapeo-cajas-lugar',
    areaId: 'deposito-mapeo-cajas',
    title: '¿Dónde guardo?',
    description: 'Mercadería nueva: las cajas con lugar (sin tilde de llena) y dónde ya está ese artículo.',
    icon: PackageOpen,
    kind: 'internal',
    target: '/deposito/mapeo-cajas/lugar',
    color: '#16a34a',
    permiso: 'deposito.cajas.view',
  },
  {
    id: 'mapeo-cajas-lista',
    areaId: 'deposito-mapeo-cajas',
    title: 'Lista de cajas',
    description: 'Crear números de caja e imprimir sus QR en membrete.',
    icon: QrCode,
    kind: 'internal',
    target: '/deposito/mapeo-cajas/lista',
    color: '#7c3aed',
    permiso: 'deposito.cajas.view',
  },
  {
    id: 'deposito-recepcion-indo',
    areaId: 'deposito',
    areaIds: ['deposito', 'administracion'],
    title: 'Recepción INDO',
    description: 'Recepción de mercadería: subí el Excel y marcá qué ya se controló.',
    icon: Package,
    kind: 'internal',
    target: '/deposito/recepcion-indo',
    color: '#ea580c',
    permiso: 'deposito.view',
  },
  {
    id: 'transferencias',
    areaId: 'compras',
    areaIds: ['compras', 'locales'],
    title: 'Reposiciones / Transferencias',
    description: 'Subí el Excel; cada local marca lo que ya envió.',
    icon: ArrowRightLeft,
    kind: 'internal',
    // Abre las tarjetas Transferencias / Reposición diaria / Transferencia diaria
    // (los locales, sin transferencias.import, van directo a los lotes)
    target: '/transferencias/inicio',
    color: '#d97706',
    permiso: 'transferencias.view',
  },
  // Repo diaria y Cascada: ya no tienen tarjeta propia en Compras, son tarjetas dentro de
  // Reposiciones / Transferencias (src/pages/TransferenciasHub.tsx).
  {
    id: 'pedidos-compra',
    areaId: 'compras',
    areaIds: ['compras', 'deposito'],
    title: 'Pedidos',
    description: 'Pedidos de compra, cancelaciones y estado del ingreso.',
    icon: ClipboardList,
    kind: 'internal',
    target: '/compras/pedidos',
    color: '#65a30d',
    permiso: 'pedidos_compra.view',
  },
  {
    id: 'ordenes-compras',
    areaId: 'compras',
    areaIds: ['compras', 'deposito', 'diseno', 'arquitectura', 'administracion'],
    title: 'Órdenes de compras',
    description: 'Alta de OC, autorización por WhatsApp, Flexxus y alta en Dragon.',
    icon: ReceiptText,
    kind: 'internal',
    target: '/compras/ordenes',
    color: '#84cc16',
    permiso: 'ordenes_compra.view',
  },
  {
    id: 'comparativa-precios',
    areaId: 'compras',
    title: 'Comparativa de precios',
    description: 'Tus precios contra la web de la marca: dónde estás arriba, abajo o igual.',
    icon: Tag,
    kind: 'internal',
    target: '/compras/comparativa-precios',
    color: '#0891b2',
    permiso: 'compras_precios.view',
  },
  {
    id: 'analisis-ventas',
    areaId: 'compras',
    title: 'Análisis ventas',
    description: 'Venta por día, semana, mes y año: $, tickets, unidades, por proveedor, línea, grupo y más.',
    icon: BarChart3,
    kind: 'internal',
    target: '/compras/analisis-ventas',
    color: '#84cc16',
    permiso: 'analisis_ventas.view',
  },
  {
    id: 'analisis-unidades',
    areaId: 'compras',
    title: 'Análisis unidades',
    description: 'Solo prendas, sin pesos: vendidas, devueltas, año contra año, talles con su stock, por línea y local.',
    icon: Shirt,
    kind: 'internal',
    target: '/compras/analisis-unidades',
    color: '#6366f1',
    permiso: 'analisis_ventas.view',
  },
  {
    id: 'stock-venta',
    areaId: 'compras',
    title: 'Stock y venta',
    description: 'Stock de hoy + tránsito contra lo vendido, por local, proveedor, material, color, talle y artículo.',
    icon: Boxes,
    kind: 'internal',
    target: '/compras/stock-venta',
    color: '#0ea5e9',
    permiso: 'analisis_ventas.view',
  },
  {
    id: 'listado-articulos',
    areaId: 'compras',
    title: 'Liquidación x',
    description: 'Precio, outlet, stock, venta de 12 y 7 meses, pedidos del año, último ingreso y publicado, con Excel.',
    icon: TableProperties,
    kind: 'internal',
    target: '/compras/listado-articulos',
    color: '#06b6d4',
    permiso: 'analisis_ventas.view',
  },
  {
    id: 'historico-precios',
    areaId: 'compras',
    title: 'Histórico de precios',
    description: 'Cada cambio de precio de Dragon: quién, cuándo, en qué lista, precio anterior y nuevo.',
    icon: History,
    kind: 'internal',
    target: '/compras/historico-precios',
    color: '#ec4899',
    permiso: 'analisis_ventas.view',
  },
  {
    id: 'planificacion-compras',
    areaId: 'compras',
    title: 'Planificación de compras',
    description: 'Cobertura, punto de pedido y cantidad a comprar; quiebres, sobrestock, obsoletos e ingresos que vuelan.',
    icon: ClipboardList,
    kind: 'internal',
    target: '/compras/planificacion',
    color: '#7c3aed',
    permiso: 'analisis_ventas.view',
  },
  {
    id: 'transferencias-estadisticas',
    areaId: 'compras',
    title: 'Estadísticas Transferencias',
    description: 'Dashboard de reposiciones/transferencias por local.',
    icon: TrendingUp,
    kind: 'internal',
    target: '/transferencias/estadisticas',
    color: '#65a30d',
    permiso: 'transferencias.view',
  },
  {
    id: 'opiniones',
    areaId: 'locales',
    title: 'Opiniones',
    description: 'Resultados de encuestas por local. Enlace y QR público.',
    icon: Star,
    kind: 'internal',
    target: '/opiniones',
    color: '#f59e0b',
    permiso: 'opiniones.view',
  },
  {
    id: 'contador-clientes',
    areaId: 'locales',
    title: 'Contador de clientes',
    description: 'Entradas y salidas por local desde las cámaras. Conversión con ventas.',
    icon: Footprints,
    kind: 'internal',
    target: '/contador-clientes',
    color: '#16a34a',
    permiso: 'contador.view',
  },
  {
    id: 'tasa-conversion',
    areaId: 'locales',
    title: 'Tasa de conversión',
    description: 'Video en vivo de la puerta con el conteo y conversión entradas vs tickets por local.',
    icon: Percent,
    kind: 'internal',
    target: '/tasa-conversion',
    color: '#db2777',
    permiso: 'conversion.view',
  },
  {
    id: 'objetivos-locales',
    areaId: 'locales',
    title: 'Objetivos',
    description: 'Objetivo de venta por local y por día: la venta 2025 del mismo día de la semana actualizada por el IPC del mes.',
    icon: Target,
    kind: 'internal',
    target: '/objetivos-locales',
    color: '#84cc16',
    permiso: 'objetivos.view',
  },
  {
    id: 'supervisores',
    areaId: 'locales',
    title: 'Supervisores',
    description: 'Vendedores y promos, zapas Converse, SR, competencia Queen Juana, semanas y stock y venta (lo del Power BI SUPERVISORES).',
    icon: UserCheck,
    kind: 'internal',
    target: '/supervisores',
    color: '#2dd4bf',
    permiso: 'supervisores.view',
  },
  {
    id: 'datos-sql',
    areaId: 'sistemas',
    title: 'Datos SQL',
    description: 'Consulta en vivo de vistas del SQL Server de la empresa.',
    icon: Database,
    kind: 'internal',
    target: '/datos-sql',
    color: '#0891b2',
    permiso: 'datos_sql.view',
  },
  {
    id: 'ia-camaras',
    areaId: 'sistemas',
    title: 'IA Cámaras',
    description: 'Vista previa de los conteos de hoy por local y estado de las PCs contadoras.',
    icon: ScanEye,
    kind: 'internal',
    target: '/ia-camaras',
    color: '#0891b2',
    permiso: 'ia_camaras.view',
  },
  {
    id: 'replicas',
    areaId: 'sistemas',
    title: 'Réplicas',
    description: 'Última actualización de cada réplica que copia el Replicador SQL.',
    icon: Copy,
    kind: 'internal',
    target: '/replicas',
    color: '#7c3aed',
  },
  {
    id: 'sistemas-franquicias',
    areaId: 'sistemas',
    title: 'Franquicias: clientes, bases y teléfonos',
    description: 'Asociá cada cliente con su base Dragon, la sucursal de stock y el teléfono de WhatsApp.',
    icon: Building2,
    kind: 'internal',
    target: '/sistemas/franquicias',
    color: '#0891b2',
    permiso: 'mayorista.franquicias.view',
  },
  {
    id: 'organizador-tareas',
    areaId: 'web',
    title: 'Organizador de tareas',
    description: 'Tablero de ideas, en marcha y hechas, con fecha de idea y de terminada.',
    icon: KanbanSquare,
    kind: 'internal',
    target: '/tareas/web',
    color: '#8b5cf6',
    permiso: 'tareas.view',
  },
  {
    id: 'chat-ia',
    areaId: 'sistemas',
    title: 'Chat IA',
    description: 'Preguntale a la IA por stock, ventas, contador, pedidos, OC y transferencias.',
    icon: Bot,
    kind: 'internal',
    target: '/chat-ia',
    color: '#9333ea',
    // permiso que no se asigna a nadie: solo lo ven los administradores
    permiso: 'chat_ia.view',
  },
  {
    id: 'informes',
    areaId: 'sistemas',
    title: 'Envío informes y reportes',
    description: 'Creá informes y recibilos por WhatsApp, a mano o todos los días.',
    icon: FileText,
    kind: 'internal',
    target: '/informes',
    color: '#0891b2',
    permiso: 'sistemas.informes.view',
  },
  {
    id: 'salud-sistema',
    areaId: 'sistemas',
    title: 'Salud del sistema',
    description: 'Puente, agentes y procesos de la PC en verde o rojo, con aviso por Telegram; auditoría de cambios.',
    icon: HeartPulse,
    kind: 'internal',
    target: '/sistemas/salud',
    color: '#16a34a',
    permiso: 'sistemas.salud.view',
  },
  // ===== Arquitectura: carpeta Gestión de Obras (pantallas todavía sin construir) =====
  {
    id: 'arquitectura-obras',
    areaId: 'arquitectura',
    title: 'Gestión de Obras',
    description: 'Presupuestos, pedidos de pago, obras y reportes.',
    icon: FolderOpen,
    kind: 'internal',
    target: '/arquitectura/gestion-obras',
    color: '#0d9488',
  },
  {
    id: 'obras-cargar-presupuesto',
    areaId: 'arquitectura-obras',
    title: 'Cargar presupuesto',
    description: 'Subí el presupuesto de una obra para que lo revisen.',
    icon: FilePlus,
    kind: 'internal',
    target: '/arquitectura/presupuestos/nuevo',
    color: '#0d9488',
  },
  {
    id: 'obras-solicitar-pago',
    areaId: 'arquitectura-obras',
    title: 'Solicitar pago',
    description: 'Pedí un pago a proveedores o contratistas de una obra.',
    icon: CircleDollarSign,
    kind: 'internal',
    target: '/arquitectura/pagos/nuevo',
    color: '#059669',
  },
  {
    id: 'obras-solicitudes-pendientes',
    areaId: 'arquitectura-obras',
    title: 'Solicitudes pendientes',
    description: 'Presupuestos y pagos que esperan aprobación.',
    icon: Clock,
    kind: 'internal',
    target: '/arquitectura/solicitudes/pendientes',
    color: '#d97706',
  },
  {
    id: 'obras-solicitudes-aprobadas',
    areaId: 'arquitectura-obras',
    title: 'Solicitudes aprobadas',
    description: 'Lo que ya se aprobó, con fecha y quién lo aprobó.',
    icon: CircleCheck,
    kind: 'internal',
    target: '/arquitectura/solicitudes/aprobadas',
    color: '#65a30d',
  },
  {
    id: 'obras-solicitudes-rechazadas',
    areaId: 'arquitectura-obras',
    title: 'Solicitudes rechazadas',
    description: 'Lo rechazado y el motivo, para corregir y volver a enviar.',
    icon: CircleX,
    kind: 'internal',
    target: '/arquitectura/solicitudes/rechazadas',
    color: '#e11d48',
  },
  {
    id: 'obras',
    areaId: 'arquitectura-obras',
    title: 'Obras',
    description: 'Listado de obras con su estado, presupuesto y gastos.',
    icon: Home,
    kind: 'internal',
    target: '/arquitectura/obras',
    color: '#4f46e5',
  },
  {
    id: 'obras-reportes',
    areaId: 'arquitectura-obras',
    title: 'Reportes',
    description: 'Gastos por obra y presupuestado contra pagado.',
    icon: TrendingUp,
    kind: 'internal',
    target: '/arquitectura/reportes',
    color: '#0891b2',
  },
  {
    id: 'arquitectura-manual',
    areaId: 'arquitectura',
    title: 'Manual de uso',
    description: 'Paso a paso con capturas: cómo programar, cerrar y manejar los requerimientos.',
    icon: BookOpen,
    kind: 'internal',
    target: '/arquitectura/manual',
    color: '#f59e0b',
    permiso: 'requerimientos.gestionar',
  },
  // ===== Arquitectura: carpeta Requerimientos (pedidos de arreglos de los locales) =====
  {
    id: 'arquitectura-requerimientos',
    areaId: 'arquitectura',
    title: 'Requerimientos',
    description: 'Arreglos que piden los locales: bandeja, programación y tareas.',
    icon: FolderOpen,
    kind: 'internal',
    target: '/arquitectura/requerimientos',
    color: '#14b8a6',
  },
  {
    id: 'requerimientos-bandeja',
    areaId: 'arquitectura-requerimientos',
    title: 'Bandeja de requerimientos',
    description: 'Lo que cargan los locales: asigná día, horario y quién va.',
    icon: Inbox,
    kind: 'internal',
    target: '/arquitectura/requerimientos/bandeja',
    color: '#0284c7',
    permiso: 'requerimientos.gestionar',
  },
  {
    id: 'requerimientos-rubros',
    areaId: 'arquitectura-requerimientos',
    title: 'Rubros',
    description: 'Crear, editar y borrar los rubros del formulario.',
    icon: Tags,
    kind: 'internal',
    target: '/arquitectura/requerimientos/rubros',
    color: '#c026d3',
    permiso: 'requerimientos.rubros',
  },
  // ===== Arquitectura: carpeta Mantenimiento (antes era un área del menú principal) =====
  {
    id: 'arquitectura-mantenimiento',
    areaId: 'arquitectura',
    title: 'Mantenimiento',
    description: 'Arreglos programados en los locales.',
    icon: Wrench,
    kind: 'internal',
    target: '/arquitectura/mantenimiento',
    color: '#64748b',
    permiso: 'requerimientos.tareas',
  },
  {
    id: 'mantenimiento-tareas',
    areaId: 'arquitectura-mantenimiento',
    areaIds: ['arquitectura-requerimientos'],
    title: 'Mis tareas',
    description: 'Arreglos programados en los locales: empezar y terminar.',
    icon: Wrench,
    kind: 'internal',
    target: '/mantenimiento/tareas',
    color: '#64748b',
    permiso: 'requerimientos.tareas',
  },
  // ===== Organizador de tareas en cada área (28/11/2026) =====
  // El mismo tablero de WEB, uno por área: lo ve el que entra al área y cada
  // uno ve sus tarjetas (sql/tareas_tablero_por_area.sql). WEB sigue arriba con tareas.view.
  ...AREAS.filter((a) => a.id !== 'web').map((a): AppDef => ({
    id: `organizador-tareas-${a.id}`,
    areaId: a.id,
    title: 'Organizador de tareas',
    description: 'Tablero de ideas, en marcha y hechas, con fecha de idea y de terminada.',
    icon: KanbanSquare,
    kind: 'internal',
    target: `/tareas/${a.id}`,
    color: '#8b5cf6',
    permiso: `area_${a.id}.view`,
  })),
]

/** Apps del organizador por área (se arman solas, no se reubican desde Roles). */
export const esOrganizadorDeArea = (appId: string) => appId.startsWith('organizador-tareas-')

export function appsDeArea(areaId: string): AppDef[] {
  return APPS.filter((a) => !a.enMenu && !a.oculto && (a.areaId === areaId || a.areaIds?.includes(areaId)))
}

/** Accesos directos del menú principal (Transporte, Control de Locales…). */
export const ACCESOS_MENU: AppDef[] = APPS.filter((a) => a.enMenu)

/** Áreas de una app: las tildadas en Roles (override) o, si no hay, las del código. */
export function areasDeApp(app: AppDef, mapa: Record<string, string[]>): string[] {
  return mapa[app.id] ?? [app.areaId, ...(app.areaIds ?? [])]
}

export function getArea(areaId: string): AreaDef | undefined {
  return AREAS.find((a) => a.id === areaId)
}

/* ------------------------------------------------------------------ */
/*  Overrides de ubicación por área (tabla app_areas)                  */
/*  Permite tildar en qué áreas aparece cada app desde el panel Roles. */
/* ------------------------------------------------------------------ */

let overridesCache: Record<string, string[]> | null = null
let loadPromise: Promise<void> | null = null

/** Devuelve, para cada app, las áreas donde debe aparecer (override). */
export function overridesAreas(): Record<string, string[]> {
  return overridesCache ?? {}
}

/** Invalida el cache de overrides (se llama tras editar la ubicación desde Roles). */
export function invalidarOverridesAreas(): void {
  overridesCache = null
  loadPromise = null
}

/**
 * Carga la config de app_areas una sola vez. Idempotente.
 * Devuelve un mapa app_id -> area_ids.
 */
export async function cargarOverridesAreas(): Promise<Record<string, string[]>> {
  if (overridesCache) return overridesCache
  if (!loadPromise) {
    loadPromise = (async () => {
      const map: Record<string, string[]> = {}
      try {
        if (!supabase) return
        const { data } = await supabase.from('app_areas').select('app_id,area_id')
        for (const r of (data as { app_id: string; area_id: string }[] | null) ?? []) {
          const arr = map[r.app_id] ?? []
          arr.push(r.area_id)
          map[r.app_id] = arr
        }
      } catch { /* si falla, se mantiene la config estática */ }
      overridesCache = map
    })()
  }
  await loadPromise
  return overridesCache ?? {}
}

/** Aplica los overrides a la lista de apps de un área. */
export function appsDeAreaConOverrides(areaId: string, mapa: Record<string, string[]>): AppDef[] {
  const base = appsDeArea(areaId)
  const out = base.filter((a) => {
    const areas = mapa[a.id]
    if (!areas) return true // sin override: conserva el estático
    return areas.includes(areaId)
  })
  // Apps que no estaban en el estático pero se marcaron en esta área
  const idsBase = new Set(base.map((a) => a.id))
  for (const app of APPS) {
    if (idsBase.has(app.id) || app.enMenu || app.oculto) continue
    if ((mapa[app.id] ?? []).includes(areaId)) out.push(app)
  }
  return out
}

/* ------------------------------------------------------------------ */
/*  Acciones por app+área (tabla app_area_acciones)                    */
/*  Permite definir por área qué acciones se pueden hacer en cada app: */
/*  ver, crear, editar, edicion_unica, borrar.                         */
/* ------------------------------------------------------------------ */

export type AccionArea = 'ver' | 'crear' | 'editar' | 'edicion_unica' | 'borrar'
export const ACCIONES_AREA: AccionArea[] = ['ver', 'crear', 'editar', 'edicion_unica', 'borrar']
export const ACCIONES_AREA_LABEL: Record<AccionArea, string> = {
  ver: 'Ver',
  crear: 'Crear',
  editar: 'Editar',
  edicion_unica: 'Edición única',
  borrar: 'Borrar',
}

let accionesCache: Record<string, string[]> | null = null // clave: `${appId}|${areaId}`
let accionesLoadPromise: Promise<void> | null = null

/** Devuelve, para cada (app, área), la lista de acciones permitidas. */
export function accionesArea(): Record<string, string[]> {
  return accionesCache ?? {}
}

/** Invalida el cache de acciones (tras editar desde Roles). */
export function invalidarAccionesArea(): void {
  accionesCache = null
  accionesLoadPromise = null
}

/**
 * Carga app_area_acciones una sola vez. Idempotente.
 * Clave del mapa: `${appId}|${areaId}` → acciones[].
 */
export async function cargarAccionesArea(): Promise<Record<string, string[]>> {
  if (accionesCache) return accionesCache
  if (!accionesLoadPromise) {
    accionesLoadPromise = (async () => {
      const map: Record<string, string[]> = {}
      try {
        if (!supabase) return
        const { data } = await supabase.from('app_area_acciones').select('app_id,area_id,accion')
        for (const r of (data as { app_id: string; area_id: string; accion: string }[] | null) ?? []) {
          const k = `${r.app_id}|${r.area_id}`
          const arr = map[k] ?? []
          arr.push(r.accion)
          map[k] = arr
        }
      } catch { /* si falla, se mantiene el comportamiento por rol */ }
      accionesCache = map
    })()
  }
  await accionesLoadPromise
  return accionesCache ?? {}
}

/** Acciones permitidas para una (app, área) o undefined si no hay config. */
export function accionesDe(appId: string, areaId: string | undefined): string[] | undefined {
  if (!areaId) return undefined
  return accionesCache?.[`${appId}|${areaId}`]
}

const SUFIJO_ACCION = new Set(['view', 'create', 'edit', 'delete', 'import', 'mark', 'ver_todo', 'regenerar', 'borrar'])

/** Base de un permiso: quita el sufijo de acción (ej. 'cuentas_amigos.view' → 'cuentas_amigos'). */
export function moduloDePermiso(permiso: string | undefined): string {
  if (!permiso) return ''
  const i = permiso.lastIndexOf('.')
  if (i === -1) return permiso
  const suf = permiso.slice(i + 1)
  return SUFIJO_ACCION.has(suf) ? permiso.slice(0, i) : permiso
}
