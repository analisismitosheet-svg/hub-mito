import { lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import ErrorPantalla, { CargandoPantalla } from '@/components/ErrorPantalla'
import { AuthProvider } from '@/context/AuthContext'
import ProtectedRoute from '@/components/ProtectedRoute'
import PermissionRoute from '@/components/PermissionRoute'
import AdminRoute from '@/components/AdminRoute'
import SoloPisoRedirect from '@/components/SoloPisoRedirect'
import Login from '@/pages/Login'
import Ingreso from '@/pages/Ingreso'
import Register from '@/pages/Register'
import Acceso from '@/pages/Acceso'
import Denegado from '@/pages/Denegado'
import Menu from '@/pages/Menu'
import Area from '@/pages/Area'
import CuentaAmigos from '@/pages/CuentaAmigos'
import Documentos from '@/pages/Documentos'
import Manuales from '@/pages/Manuales'
import Transferencias from '@/pages/Transferencias'
import EstadisticasTransferencias from '@/pages/EstadisticasTransferencias'
import PedidosCompra from '@/pages/PedidosCompra'
import EstadoPedidos from '@/pages/EstadoPedidos'
import Cancelaciones from '@/pages/Cancelaciones'
import PedidosHub from '@/pages/PedidosHub'
import TransferenciasHub from '@/pages/TransferenciasHub'
import PedidosVenta from '@/pages/PedidosVenta'
import SeguimientoPedidos from '@/pages/SeguimientoPedidos'
import CancelacionesVenta from '@/pages/CancelacionesVenta'
import EstadoPedidosVenta from '@/pages/EstadoPedidosVenta'
import CortesNuevos from '@/pages/CortesNuevos'
import Mayorista from '@/pages/Mayorista'
import MiRepo from '@/pages/MiRepo'
import Deposito from '@/pages/Deposito'
import TransferenciasPolo52 from '@/pages/TransferenciasPolo52'
import MiRepoPolo52 from '@/pages/MiRepoPolo52'
import MiRepoDeposito from '@/pages/MiRepoDeposito'
import Rma from '@/pages/Rma'
import Picking from '@/pages/Picking'
import ControlFisico from '@/pages/ControlFisico'
import ControlesFisicos from '@/pages/ControlesFisicos'
import RecepcionIndo from '@/pages/RecepcionIndo'
import Opiniones from '@/pages/Opiniones'
import ContadorClientes from '@/pages/ContadorClientes'
import IaCamaras from '@/pages/IaCamaras'
import TasaConversion from '@/pages/TasaConversion'
import ObjetivosLocales from '@/pages/ObjetivosLocales'
import CalibrarCamara from '@/pages/CalibrarCamara'
import Opinar from '@/pages/Opinar'
import EncuestasAdmin from '@/pages/EncuestasAdmin'
import QrEtiquetaEditor from '@/pages/QrEtiquetaEditor'
import Configuraciones from '@/pages/Configuraciones'
import Informes from '@/pages/Informes'
import SectoresQr from '@/pages/SectoresQr'
import QrLocales from '@/pages/QrLocales'
import Usuarios from '@/pages/Usuarios'
import Roles from '@/pages/Roles'
import LocalesPage from '@/pages/Locales'
import EmpleadosPage from '@/pages/Empleados'
import Cumpleanios from '@/pages/Cumpleanios'
import FeriadosRrhh from '@/pages/FeriadosRrhh'
import OrganigramaRrhh from '@/pages/OrganigramaRrhh'
import CargaHoraria from '@/pages/CargaHoraria'
import Marcaciones from '@/pages/Marcaciones'
import CambiosHorario from '@/pages/CambiosHorario'
import ArqueosLocales from '@/pages/ArqueosLocales'
import MisArqueos from '@/pages/MisArqueos'
import FacturacionLocal from '@/pages/FacturacionLocal'
import RemitosLocal from '@/pages/RemitosLocal'
import RequerimientoNuevo from '@/pages/RequerimientoNuevo'
import RequerimientosBandeja from '@/pages/RequerimientosBandeja'
import RequerimientosRubros from '@/pages/RequerimientosRubros'
import ManualRequerimientos from '@/pages/ManualRequerimientos'
import TareasMantenimiento from '@/pages/TareasMantenimiento'
import ProveedoresPacho from '@/pages/ProveedoresPacho'
import GuiaPacho from '@/pages/GuiaPacho'
import Transportes from '@/pages/Transportes'
import Clientes from '@/pages/Clientes'
import FacturacionFabrica from '@/pages/FacturacionFabrica'
import Guias from '@/pages/Guias'
import NotasCredito from '@/pages/NotasCredito'
import EstadisticasRendimiento from '@/pages/EstadisticasRendimiento'
import PausasPendientes from '@/pages/PausasPendientes'
import MapeoEscanear from '@/pages/MapeoEscanear'
import MapeoOrden from '@/pages/MapeoOrden'
import MapeoUbicaciones from '@/pages/MapeoUbicaciones'
import MapeoCajasEscanear from '@/pages/MapeoCajasEscanear'
import MapeoCajasOrden from '@/pages/MapeoCajasOrden'
import MapeoCajasLista from '@/pages/MapeoCajasLista'
import MapeoCajasLugar from '@/pages/MapeoCajasLugar'
import ConsultaArticulos from '@/pages/ConsultaArticulos'
import ConsultaArticulosIndo from '@/pages/ConsultaArticulosIndo'
import CargaNovedades from '@/pages/CargaNovedades'
import ResumenNovedades from '@/pages/ResumenNovedades'
import MotivosNovedades from '@/pages/MotivosNovedades'
import CarpetaArea from '@/pages/CarpetaArea'
import DatosSql from '@/pages/DatosSql'
import SqlConexion from '@/pages/SqlConexion'
import ComingSoon from '@/pages/ComingSoon'
import Replicas from '@/pages/Replicas'
import SaludSistema from '@/pages/SaludSistema'
import MayoristaFranquicias from '@/pages/MayoristaFranquicias'
import FranquiciasReposicionAuto from '@/pages/FranquiciasReposicionAuto'
import FranquiciasMenu from '@/pages/FranquiciasMenu'
import FranquiciasVentaStock from '@/pages/FranquiciasVentaStock'
import MayoristaFranquiciasPropuestas from '@/pages/MayoristaFranquiciasPropuestas'
import MayoristaFranquiciasMateriales from '@/pages/MayoristaFranquiciasMateriales'
import SistemasFranquicias from '@/pages/SistemasFranquicias'
import PropuestaFranquicia from '@/pages/PropuestaFranquicia'
import AutorizarOc from '@/pages/AutorizarOc'

// Pantallas nuevas: se cargan bajo demanda para no agrandar el bundle principal
// (el service worker no precachea archivos de más de 2 MB y la build falla).
const ComparativaPrecios = lazy(() => import('@/pages/ComparativaPrecios'))
const AnalisisVentas = lazy(() => import('@/pages/AnalisisVentas'))
const AnalisisUnidades = lazy(() => import('@/pages/AnalisisUnidades'))
const StockVenta = lazy(() => import('@/pages/StockVenta'))
const Supervisores = lazy(() => import('@/pages/Supervisores'))
const HistoricoPrecios = lazy(() => import('@/pages/HistoricoPrecios'))
const ListadoArticulos = lazy(() => import('@/pages/ListadoArticulos'))
const IngresosVuelan = lazy(() => import('@/pages/IngresosVuelan'))
const PlanificacionCompras = lazy(() => import('@/pages/PlanificacionCompras'))
const TrackingTransporte = lazy(() => import('@/pages/TrackingTransporte'))
const Menciones = lazy(() => import('@/pages/Menciones'))
const TrackingKm = lazy(() => import('@/pages/TrackingKm'))
const OrdenesCompra = lazy(() => import('@/pages/OrdenesCompra'))
const ReposicionEscaneo = lazy(() => import('@/pages/ReposicionEscaneo'))
const StockValorizado = lazy(() => import('@/pages/StockValorizado'))
const RemitosLocales = lazy(() => import('@/pages/RemitosLocales'))
const Flexxus = lazy(() => import('@/pages/Flexxus'))
const TableroLocales = lazy(() => import('@/pages/TableroLocales'))
const PoloMapeo = lazy(() => import('@/pages/PoloMapeo'))
const PoloPosiciones = lazy(() => import('@/pages/PoloPosiciones'))
const MayoristaStock = lazy(() => import('@/pages/MayoristaStock'))
const RepoDiariaMito = lazy(() => import('@/pages/RepoDiariaMito'))
const RepartoTransferencias = lazy(() => import('@/pages/RepartoTransferencias'))
const VentasWeb = lazy(() => import('@/pages/VentasWeb'))
const ChatIa = lazy(() => import('@/pages/ChatIa'))
const TareasTablero = lazy(() => import('@/pages/TareasTablero'))
const PreciosPublicos = lazy(() => import('@/pages/PreciosPublicos'))

/**
 * Red de contención de todas las rutas: un error al dibujar o un archivo de pantalla que no
 * baja ya no deja la app en blanco (antes las pantallas diferidas sin <Suspense> propio,
 * como el Organizador de tareas, dejaban todo vacío mientras bajaban). Al cambiar de ruta se limpia el error (sin remontar las pantallas).
 */
function Contencion({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  return (
    <ErrorPantalla ruta={pathname}>
      <Suspense fallback={<CargandoPantalla />}>{children}</Suspense>
    </ErrorPantalla>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Contencion>
        <Routes>
          <Route path="/login" element={<Login />} />
          {/* Ingreso de empleados: legajo + contraseña asignada por el admin */}
          <Route path="/ingreso" element={<Ingreso />} />
          <Route path="/register" element={<Register />} />
          {/* Enlace público para que los clientes puntúen un local (compatibilidad) */}
          <Route path="/opinar/:local" element={<Opinar />} />
          {/* Enlace público único por (local + sector) resuelto por token */}
          <Route path="/opinar/qr/:token" element={<Opinar />} />
          {/* Propuesta de reposición para una franquicia: link público por token (sin usuario) */}
          <Route path="/p/:token" element={<PropuestaFranquicia />} />
          {/* Autorizar una orden de compra desde el WhatsApp: link público por token (sin usuario) */}
          <Route path="/oc/:token" element={<AutorizarOc />} />
          {/* Consulta de precios y stock para clientes (versión web del tótem): link público, sin usuario.
              NO CAMBIAR NI SACAR LA RUTA /precios: https://hub-mito.vercel.app/precios va impreso en QR en
              las remeras de los empleados (16/11/2026; QR en docs/qr/). Si algún día se mueve, dejar
              /precios redirigiendo a la nueva. */}
          <Route
            path="/precios"
            element={
              <Suspense fallback={null}>
                <PreciosPublicos />
              </Suspense>
            }
          />
          {/* Pantalla para autenticados no aprobados (pendiente/rechazado/desactivado) */}
          <Route path="/acceso" element={<Acceso />} />

          <Route
            path="/"
            element={
              <ProtectedRoute>
                <SoloPisoRedirect>
                  <Menu />
                </SoloPisoRedirect>
              </ProtectedRoute>
            }
          />
          <Route
            path="/area/:areaId"
            element={
              <ProtectedRoute>
                <SoloPisoRedirect>
                  <Area />
                </SoloPisoRedirect>
              </ProtectedRoute>
            }
          />
          <Route
            path="/cuenta-amigos"
            element={
              <PermissionRoute permiso="cuentas_amigos.view">
                <CuentaAmigos />
              </PermissionRoute>
            }
          />
          <Route
            path="/archivos/:areaId"
            element={
              <PermissionRoute permiso="documentos.view">
                <Documentos />
              </PermissionRoute>
            }
          />
          <Route
            path="/manuales"
            element={
              <PermissionRoute permiso="manuales.view">
                <Manuales />
              </PermissionRoute>
            }
          />
          <Route
            path="/transferencias"
            element={
              <PermissionRoute permiso="transferencias.view">
                <Transferencias />
              </PermissionRoute>
            }
          />
          {/* Reposiciones / Transferencias: tarjetas Transferencias · Reposición diaria · Transferencia diaria */}
          <Route
            path="/transferencias/inicio"
            element={
              <PermissionRoute permiso="transferencias.view">
                <TransferenciasHub />
              </PermissionRoute>
            }
          />
          <Route
            path="/transferencias/reposicion-diaria"
            element={
              <PermissionRoute permiso="transferencias.import">
                <Suspense fallback={null}>
                  <RepoDiariaMito key="repo" />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/transferencias/transferencia-diaria"
            element={
              <PermissionRoute permiso="transferencias.import">
                <Suspense fallback={null}>
                  <RepoDiariaMito key="cascada" modo="cascada" />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/transferencias/reparto"
            element={
              <PermissionRoute permiso={['transferencias.import', 'transferencias.reparto']}>
                <Suspense fallback={null}>
                  <RepartoTransferencias />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route path="/compras/repo-diaria" element={<Navigate to="/transferencias/reposicion-diaria" replace />} />
          <Route path="/compras/cascada" element={<Navigate to="/transferencias/transferencia-diaria" replace />} />
          <Route
            path="/compras/pedidos"
            element={
              <PermissionRoute permiso="pedidos_compra.view">
                <PedidosHub />
              </PermissionRoute>
            }
          />
          <Route
            path="/compras/analisis-ventas"
            element={
              <PermissionRoute permiso="analisis_ventas.view">
                <Suspense fallback={null}>
                  <AnalisisVentas />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/compras/analisis-unidades"
            element={
              <PermissionRoute permiso="analisis_ventas.view">
                <Suspense fallback={null}>
                  <AnalisisUnidades />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/compras/stock-venta"
            element={
              <PermissionRoute permiso="analisis_ventas.view">
                <Suspense fallback={null}>
                  <StockVenta />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/compras/listado-articulos"
            element={
              <PermissionRoute permiso="analisis_ventas.view">
                <Suspense fallback={null}>
                  <ListadoArticulos />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/compras/historico-precios"
            element={
              <PermissionRoute permiso="analisis_ventas.view">
                <Suspense fallback={null}>
                  <HistoricoPrecios />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/compras/planificacion"
            element={
              <PermissionRoute permiso="analisis_ventas.view">
                <Suspense fallback={null}>
                  <PlanificacionCompras />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/compras/ingresos-vuelan"
            element={
              <PermissionRoute permiso="analisis_ventas.view">
                <Suspense fallback={null}>
                  <IngresosVuelan />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/compras/comparativa-precios"
            element={
              <PermissionRoute permiso="compras_precios.view">
                <Suspense fallback={null}>
                  <ComparativaPrecios />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/compras/cancelaciones"
            element={
              <PermissionRoute permiso="pedidos_compra.view">
                <Cancelaciones />
              </PermissionRoute>
            }
          />
          <Route
            path="/compras/estado-pedidos"
            element={
              <PermissionRoute permiso="pedidos_compra.view">
                <EstadoPedidos />
              </PermissionRoute>
            }
          />
          <Route
            path="/compras/pedidos-compra"
            element={
              <PermissionRoute permiso="pedidos_compra.view">
                <PedidosCompra />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/pedidos-venta"
            element={
              <PermissionRoute permiso="pedidos_venta.view">
                <PedidosVenta />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/cancelaciones-venta"
            element={
              <PermissionRoute permiso="pedidos_venta.view">
                <CancelacionesVenta />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/estado-pedidos"
            element={
              <PermissionRoute permiso="pedidos_venta.view">
                <EstadoPedidosVenta />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/cortes-nuevos"
            element={
              <PermissionRoute permiso="pedidos_venta.view">
                <CortesNuevos />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/seguimiento-pedidos"
            element={
              <PermissionRoute permiso="pedidos_venta.view">
                <SeguimientoPedidos />
              </PermissionRoute>
            }
          />
          <Route
            path="/transferencias/estadisticas"
            element={
              <PermissionRoute permiso="transferencias.view">
                <EstadisticasTransferencias />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista"
            element={
              <PermissionRoute permiso="mayorista.view">
                <Mayorista />
              </PermissionRoute>
            }
          />
          {/* Vista de piso: el empleado solo ve los (lote, local) que le asignaron */}
          <Route
            path="/mayorista/mi-repo"
            element={
              <PermissionRoute permiso="mayorista.repos_piso" soloLegajo oDeposito>
                <MiRepo />
              </PermissionRoute>
            }
          />
          {/* Mi repo de Depósito: solo Depósito Indo (rol deposito, legajos de Indo y admin) */}
          <Route
            path="/deposito/mi-repo"
            element={
              <PermissionRoute permiso="deposito.mi_repo" oDeposito>
                <MiRepoDeposito />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/pausas"
            element={
              <PermissionRoute permiso="mayorista.pausas.autorizar">
                <PausasPendientes />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/transportes"
            element={
              <PermissionRoute permiso="mayorista.transportes.view">
                <Transportes />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/clientes"
            element={
              <PermissionRoute permiso="mayorista.clientes.view">
                <Clientes />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/facturacion-fabrica"
            element={
              <PermissionRoute permiso="mayorista.facturacion.view">
                <FacturacionFabrica />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/guias"
            element={
              <PermissionRoute permiso="mayorista.guias.view">
                <Guias />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/notas-credito"
            element={
              <PermissionRoute permiso="mayorista.notas_credito.view">
                <NotasCredito />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/consulta-articulos"
            element={
              <PermissionRoute permiso="mayorista.articulos.view">
                <ConsultaArticulos />
              </PermissionRoute>
            }
          />
          <Route
            path="/deposito/consulta-articulos"
            element={
              <PermissionRoute permiso="deposito.view">
                <ConsultaArticulosIndo />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/mapeo"
            element={
              <PermissionRoute permiso="mayorista.mapeo.view">
                <CarpetaArea carpetaId="mayorista-mapeo" titulo="Mapeo depósito" color="#d97706" />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/mapeo/escanear"
            element={
              <PermissionRoute permiso="mayorista.mapeo.escanear">
                <MapeoEscanear />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/mapeo/orden"
            element={
              <PermissionRoute permiso="mayorista.mapeo.view">
                <MapeoOrden />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/mapeo/ubicaciones"
            element={
              <PermissionRoute permiso="mayorista.mapeo.view">
                <MapeoUbicaciones />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/estadisticas"
            element={
              <PermissionRoute permiso="mayorista.estadisticas.view">
                <EstadisticasRendimiento />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/stock"
            element={
              <PermissionRoute permiso="mayorista.stock.view">
                <Suspense fallback={null}>
                  <MayoristaStock />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/franquicias"
            element={
              <PermissionRoute permiso="mayorista.franquicias.view">
                <FranquiciasMenu />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/franquicias/auto"
            element={
              <PermissionRoute permiso="mayorista.franquicias.view">
                <FranquiciasReposicionAuto />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/franquicias/venta-stock"
            element={
              <PermissionRoute permiso="mayorista.franquicias.view">
                <FranquiciasVentaStock />
              </PermissionRoute>
            }
          />
          {/* Pantallas anteriores: fuera del menú por ahora (27/10/2026), siguen andando por link */}
          <Route
            path="/mayorista/franquicias/diaria"
            element={
              <PermissionRoute permiso="mayorista.franquicias.view">
                <MayoristaFranquicias />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/franquicias/propuestas"
            element={
              <PermissionRoute permiso="mayorista.franquicias.view">
                <MayoristaFranquiciasPropuestas />
              </PermissionRoute>
            }
          />
          <Route
            path="/mayorista/franquicias/materiales"
            element={
              <PermissionRoute permiso="mayorista.franquicias.view">
                <MayoristaFranquiciasMateriales />
              </PermissionRoute>
            }
          />
          <Route path="/administradores/ventas-web" element={<Navigate to="/web/ventas" replace />} />
          <Route path="/mayorista/franquicias/calzado" element={<Navigate to="/mayorista/franquicias/materiales" replace />} />
          <Route path="/mayorista/franquicias/clientes" element={<Navigate to="/sistemas/franquicias" replace />} />
          <Route
            path="/sistemas/franquicias"
            element={
              <PermissionRoute permiso="mayorista.franquicias.view">
                <SistemasFranquicias />
              </PermissionRoute>
            }
          />
          <Route
            path="/rrhh/novedades"
            element={
              <PermissionRoute permiso="rrhh.novedades.view">
                <CarpetaArea carpetaId="rrhh-novedades" />
              </PermissionRoute>
            }
          />
          <Route
            path="/rrhh/novedades/carga"
            element={
              <PermissionRoute permiso="rrhh.novedades.create">
                <CargaNovedades />
              </PermissionRoute>
            }
          />
          <Route
            path="/rrhh/novedades/resumen"
            element={
              <PermissionRoute permiso="rrhh.novedades.view">
                <ResumenNovedades />
              </PermissionRoute>
            }
          />
          <Route
            path="/rrhh/novedades/motivos"
            element={
              <PermissionRoute permiso="rrhh.novedades.view">
                <MotivosNovedades />
              </PermissionRoute>
            }
          />
          <Route
            path="/deposito"
            element={
              <PermissionRoute permiso="deposito.view">
                <Deposito />
              </PermissionRoute>
            }
          />
          <Route
            path="/polo52/mi-repo"
            element={
              <PermissionRoute permiso="polo52.transferencias.view">
                <MiRepoPolo52 />
              </PermissionRoute>
            }
          />
          <Route
            path="/polo52/mapeo"
            element={
              <PermissionRoute permiso="polo52.mapeo.view">
                <Suspense fallback={null}>
                  <PoloMapeo />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/polo52/mapeo/posiciones"
            element={
              <PermissionRoute permiso="polo52.mapeo.gestionar">
                <Suspense fallback={null}>
                  <PoloPosiciones />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/polo52/transferencias"
            element={
              <PermissionRoute permiso="polo52.transferencias.view">
                <TransferenciasPolo52 />
              </PermissionRoute>
            }
          />
          <Route
            path="/deposito/rma"
            element={
              <PermissionRoute permiso="deposito.view">
                <Rma />
              </PermissionRoute>
            }
          />
          <Route
            path="/deposito/picking"
            element={
              <PermissionRoute permiso="picking.view">
                <Picking />
              </PermissionRoute>
            }
          />
          {/* Control físico (sql/control_fisico.sql): cuenta el depósito; Compras lo ve */}
          <Route
            path="/deposito/control-fisico"
            element={
              <PermissionRoute permiso={['picking.view', 'deposito.view']} oDeposito>
                <ControlFisico />
              </PermissionRoute>
            }
          />
          <Route
            path="/deposito/controles-fisicos"
            element={
              <PermissionRoute permiso={['picking.view', 'deposito.view']} oDeposito>
                <ControlesFisicos />
              </PermissionRoute>
            }
          />
          <Route
            path="/compras/ordenes"
            element={
              <PermissionRoute permiso="ordenes_compra.view">
                <Suspense fallback={null}>
                  <OrdenesCompra />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/deposito/mapeo-cajas"
            element={
              <PermissionRoute permiso="deposito.cajas.view">
                <CarpetaArea carpetaId="deposito-mapeo-cajas" titulo="Mapeo de cajas" color="#ea580c" />
              </PermissionRoute>
            }
          />
          <Route
            path="/deposito/mapeo-cajas/escanear"
            element={
              <PermissionRoute permiso="deposito.cajas.escanear">
                <MapeoCajasEscanear />
              </PermissionRoute>
            }
          />
          <Route
            path="/deposito/mapeo-cajas/orden"
            element={
              <PermissionRoute permiso="deposito.cajas.view">
                <MapeoCajasOrden />
              </PermissionRoute>
            }
          />
          <Route
            path="/deposito/mapeo-cajas/lugar"
            element={
              <PermissionRoute permiso="deposito.cajas.view">
                <MapeoCajasLugar />
              </PermissionRoute>
            }
          />
          <Route
            path="/deposito/mapeo-cajas/lista"
            element={
              <PermissionRoute permiso="deposito.cajas.view">
                <MapeoCajasLista />
              </PermissionRoute>
            }
          />
          <Route
            path="/deposito/reposicion-escaneo"
            element={
              <PermissionRoute permiso="repo_escaneo.view">
                <Suspense fallback={null}>
                  <ReposicionEscaneo />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/deposito/recepcion-indo"
            element={
              <PermissionRoute permiso="deposito.view">
                <RecepcionIndo />
              </PermissionRoute>
            }
          />
          <Route
            path="/deposito/rma/proveedores"
            element={
              <PermissionRoute permiso="deposito.view">
                <ProveedoresPacho />
              </PermissionRoute>
            }
          />
          <Route
            path="/deposito/rma/guia"
            element={
              <PermissionRoute permiso="deposito.view">
                <GuiaPacho />
              </PermissionRoute>
            }
          />
          <Route
            path="/opiniones"
            element={
              <PermissionRoute permiso="opiniones.view">
                <Opiniones />
              </PermissionRoute>
            }
          />
          <Route
            path="/administradores/tracking/km"
            element={
              <PermissionRoute permiso="tracking.view">
                <Suspense fallback={null}>
                  <TrackingKm />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/administracion/flexxus"
            element={
              <PermissionRoute permiso="flexxus.view">
                <Suspense fallback={null}>
                  <Flexxus />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/administracion/tablero-locales"
            element={
              <PermissionRoute permiso="tablero_locales.view">
                <Suspense fallback={null}>
                  <TableroLocales />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/stock/remitos"
            element={
              <PermissionRoute permiso="stock.remitos.view">
                <Suspense fallback={null}>
                  <RemitosLocales />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/administradores/stock-valorizado"
            element={
              <PermissionRoute permiso="stock_valorizado.view">
                <Suspense fallback={null}>
                  <StockValorizado />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/web/objetivos"
            element={
              <PermissionRoute permiso="web_objetivos.view">
                <ObjetivosLocales soloLocal="WEB" />
              </PermissionRoute>
            }
          />
          <Route
            path="/web/ventas"
            element={
              <PermissionRoute permiso="tiendanube.view">
                <Suspense fallback={null}>
                  <VentasWeb />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/administradores/tracking"
            element={
              <PermissionRoute permiso="tracking.view">
                <Suspense fallback={null}>
                  <TrackingTransporte />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="/contador-clientes"
            element={
              <PermissionRoute permiso="contador.view">
                <ContadorClientes />
              </PermissionRoute>
            }
          />
          <Route
            path="/tasa-conversion"
            element={
              <PermissionRoute permiso="conversion.view">
                <TasaConversion />
              </PermissionRoute>
            }
          />
          <Route
            path="/supervisores"
            element={
              <PermissionRoute permiso="supervisores.view">
                <Supervisores />
              </PermissionRoute>
            }
          />
          <Route
            path="/objetivos-locales"
            element={
              <PermissionRoute permiso="objetivos.view">
                <ObjetivosLocales />
              </PermissionRoute>
            }
          />
          <Route
            path="/ia-camaras/calibrar"
            element={
              <PermissionRoute permiso="contador.gestionar">
                <CalibrarCamara />
              </PermissionRoute>
            }
          />
          <Route
            path="/ia-camaras"
            element={
              <PermissionRoute permiso="ia_camaras.view">
                <IaCamaras />
              </PermissionRoute>
            }
          />
          <Route
            path="/encuestas"
            element={
              <PermissionRoute permiso="encuestas.gestionar">
                <EncuestasAdmin />
              </PermissionRoute>
            }
          />
          <Route
            path="/qr-etiqueta"
            element={
              <PermissionRoute permiso="banner.editar">
                <QrEtiquetaEditor />
              </PermissionRoute>
            }
          />
          <Route
            path="/sectores-qr"
            element={
              <PermissionRoute permiso="sectores.gestionar">
                <SectoresQr />
              </PermissionRoute>
            }
          />
          <Route
            path="/qr-locales"
            element={
              <AdminRoute>
                <QrLocales />
              </AdminRoute>
            }
          />
          <Route
            path="/datos-sql"
            element={
              <PermissionRoute permiso="datos_sql.view">
                <DatosSql />
              </PermissionRoute>
            }
          />
          <Route
            path="/configuraciones/sql"
            element={
              <AdminRoute>
                <SqlConexion />
              </AdminRoute>
            }
          />
          <Route
            path="/arquitectura/requerimientos"
            element={
              <ProtectedRoute>
                <CarpetaArea carpetaId="arquitectura-requerimientos" titulo="Requerimientos" color="#14b8a6" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/arquitectura/requerimientos/nuevo"
            element={
              <PermissionRoute permiso="requerimientos.cargar">
                <RequerimientoNuevo />
              </PermissionRoute>
            }
          />
          <Route
            path="/arquitectura/requerimientos/bandeja"
            element={
              <PermissionRoute permiso="requerimientos.gestionar">
                <RequerimientosBandeja />
              </PermissionRoute>
            }
          />
          <Route
            path="/arquitectura/manual"
            element={
              <PermissionRoute permiso="requerimientos.gestionar">
                <ManualRequerimientos />
              </PermissionRoute>
            }
          />
          <Route
            path="/arquitectura/requerimientos/rubros"
            element={
              <PermissionRoute permiso="requerimientos.rubros">
                <RequerimientosRubros />
              </PermissionRoute>
            }
          />
          <Route
            path="/arquitectura/mantenimiento"
            element={
              <ProtectedRoute>
                <CarpetaArea carpetaId="arquitectura-mantenimiento" titulo="Mantenimiento" color="#64748b" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/mantenimiento/tareas"
            element={
              <PermissionRoute permiso="requerimientos.tareas">
                <TareasMantenimiento />
              </PermissionRoute>
            }
          />
          <Route
            path="/arquitectura/gestion-obras"
            element={
              <ProtectedRoute>
                <CarpetaArea carpetaId="arquitectura-obras" titulo="Gestión de Obras" color="#0d9488" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/arquitectura/presupuestos/nuevo"
            element={
              <ProtectedRoute>
                <ComingSoon title="Cargar presupuesto" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/arquitectura/pagos/nuevo"
            element={
              <ProtectedRoute>
                <ComingSoon title="Solicitar pago" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/arquitectura/solicitudes/pendientes"
            element={
              <ProtectedRoute>
                <ComingSoon title="Solicitudes pendientes" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/arquitectura/solicitudes/aprobadas"
            element={
              <ProtectedRoute>
                <ComingSoon title="Solicitudes aprobadas" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/arquitectura/solicitudes/rechazadas"
            element={
              <ProtectedRoute>
                <ComingSoon title="Solicitudes rechazadas" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/arquitectura/obras"
            element={
              <ProtectedRoute>
                <ComingSoon title="Obras" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/arquitectura/reportes"
            element={
              <ProtectedRoute>
                <ComingSoon title="Reportes" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/tareas"
            element={<Navigate to="/tareas/web" replace />}
          />
          <Route
            path="/tareas/:areaId"
            element={<TareasTablero />}
          />
          <Route
            path="/menciones"
            element={
              <ProtectedRoute>
                <Menciones />
              </ProtectedRoute>
            }
          />
          <Route
            path="/chat-ia"
            element={
              <AdminRoute>
                <ChatIa />
              </AdminRoute>
            }
          />
          <Route
            path="/replicas"
            element={
              <ProtectedRoute>
                <Replicas />
              </ProtectedRoute>
            }
          />
          <Route
            path="/sistemas/salud"
            element={
              <PermissionRoute permiso="sistemas.salud.view">
                <SaludSistema />
              </PermissionRoute>
            }
          />
          <Route
            path="/informes"
            element={
              <PermissionRoute permiso="sistemas.informes.view">
                <Informes />
              </PermissionRoute>
            }
          />
          <Route
            path="/configuraciones"
            element={
              <AdminRoute>
                <Configuraciones />
              </AdminRoute>
            }
          />
          <Route
            path="/usuarios"
            element={
              <AdminRoute>
                <Usuarios />
              </AdminRoute>
            }
          />
          <Route
            path="/roles"
            element={
              <AdminRoute>
                <Roles />
              </AdminRoute>
            }
          />
          <Route
            path="/locales"
            element={
              <AdminRoute>
                <LocalesPage />
              </AdminRoute>
            }
          />
          <Route
            path="/rrhh/empleados"
            element={
              <PermissionRoute permiso="rrhh.empleados.view">
                <EmpleadosPage />
              </PermissionRoute>
            }
          />
          <Route
            path="/locales/facturacion"
            element={
              <PermissionRoute permiso="locales.facturacion.view">
                <FacturacionLocal />
              </PermissionRoute>
            }
          />
          <Route
            path="/locales/remitos"
            element={
              <PermissionRoute permiso="locales.remitos.view">
                <RemitosLocal />
              </PermissionRoute>
            }
          />
          <Route
            path="/locales/arqueos"
            element={
              <ProtectedRoute>
                <MisArqueos />
              </ProtectedRoute>
            }
          />
          <Route
            path="/tesoreria/arqueos"
            element={
              <PermissionRoute permiso="arqueos.view">
                <ArqueosLocales />
              </PermissionRoute>
            }
          />
          <Route
            path="/rrhh/feriados"
            element={
              <PermissionRoute permiso="rrhh.feriados.view">
                <FeriadosRrhh />
              </PermissionRoute>
            }
          />
          <Route
            path="/rrhh/organigrama"
            element={
              <PermissionRoute permiso="rrhh.organigrama.view">
                <OrganigramaRrhh />
              </PermissionRoute>
            }
          />
          <Route
            path="/rrhh/carga-horaria"
            element={
              <PermissionRoute permiso="rrhh.horarios.view">
                <CargaHoraria />
              </PermissionRoute>
            }
          />
          <Route
            path="/rrhh/marcaciones"
            element={
              <PermissionRoute permiso="rrhh.marcaciones.view">
                <Marcaciones />
              </PermissionRoute>
            }
          />
          <Route
            path="/cambios-horario"
            element={
              <PermissionRoute permiso={['cambios_horario.view', 'cambios_horario.cargar']}>
                <CambiosHorario />
              </PermissionRoute>
            }
          />
          <Route
            path="/rrhh/cumpleanios"
            element={
              <PermissionRoute permiso="rrhh.empleados.view">
                <Cumpleanios />
              </PermissionRoute>
            }
          />
          <Route
            path="/rrhh/empleados/:estado"
            element={
              <PermissionRoute permiso="rrhh.empleados.view">
                <EmpleadosPage />
              </PermissionRoute>
            }
          />
          <Route
            path="/denegado"
            element={
              <ProtectedRoute>
                <Denegado />
              </ProtectedRoute>
            }
          />
          <Route
            path="*"
            element={
              <ProtectedRoute>
                <ComingSoon title="Página no encontrada" />
              </ProtectedRoute>
            }
          />
        </Routes>
        </Contencion>
      </BrowserRouter>
    </AuthProvider>
  )
}
