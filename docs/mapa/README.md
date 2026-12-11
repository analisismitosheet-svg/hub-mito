# Mapa del Hub MITO

Notas cortas para ubicar rápido **dónde está cada cosa** sin recorrer el código.
Se abren como bóveda de Obsidian (abrir la carpeta `docs/mapa`) o en cualquier visor de Markdown.
El detalle largo y la historia de cada módulo siguen en `CONTEXTO.md` (raíz del repo).

> Se actualiza solo de lunes a viernes a las 17:30 con los commits del día (tarea programada `actualizar-mapa-hub`).

## Índice
- [[Arquitectura]]: stack, deploy, Supabase, puente SQL, comandos
- [[Permisos y usuarios]]: roles, permisos, helpers `private.*`
- [[Puente SQL y syncs]]: los dos SQL Server, túnel, tareas programadas
- [[Runbook del puente]]: qué hacer cuando se cae el puente, el Funnel, un sync o la PC (paso a paso)
- [[Artículos y F12]]: maestro de artículos, descripción adicional, F12, stock
- [[Picking]]: pickings por registro, cancelaciones, Excel
- [[Recepción INDO]]
- [[Control físico]]: el depósito cuenta el picking de cada factura y desglosa en color × talle los 00/U; Controles físicos con precio de compra
- [[Pedidos compra, venta y cancelaciones]]
- [[Órdenes de compras]]: alta de OC, autorización por WhatsApp, Flexxus y alta en Dragon (reemplaza la planilla)
- [[Armado de pedidos]]: Mayorista pide, el piso arma en Mi repo
- [[Repos Mayorista y Mi repo]]
- [[Reposición por escaneo]]: cargás el Excel, escaneás y te dice en voz alta en qué caja (local) va cada prenda
- [[Franquicias]]: reposición diaria, propuesta, materiales; configuración en Sistemas
- [[Mapeo depósito]]
- [[Mapeo Polo 52]]: bultos que llegan a Polo 52 por posición (palet), con los artículos del remito
- [[Análisis ventas]]: Compras (solo admin), venta por día/semana/mes/año, tickets y tipificaciones desde el puente; participación, canal, año contra año y rango horario. También **Análisis unidades** (solo unidades + talles con su stock)
- [[Supervisores]]: Locales, vendedores y promos, zapas CF / Converse y comisiones CF (Power BI SUPERVISORES)
- [[Stock y venta]]: Compras (solo admin), stock de hoy + tránsito contra la venta del período
- [[Listado de artículos]]: tarjeta «Liquidación x» en Compras (solo admin), precio, outlet, stock, venta 12/7 meses, pedidos del año, último ingreso y publicado, con Excel
- [[Histórico de precios]]: Compras (solo admin), cambios de precio de Dragon (MODPRE/MODIPRECDET de INDOD)
- [[Transferencias]]: reposiciones y estadísticas
- [[Facturación, guías y notas de crédito]]
- [[Informes por WhatsApp]]: Envío informes y reportes (Sistemas)
- [[Tracking de transporte]]: área Administradores, GPS de los choferes (Traccar), puntos de control
- [[Stock valorizado]]: área Administradores, unidades y plata a costo por sucursal
- [[Planificación de compras]]: cobertura, punto de pedido, cantidad sugerida, quiebres, sobrestock, obsoletos, lead time y MOQ por proveedor
- [[Ingresos de mercadería]]: de dónde sale la fecha y la cantidad de cada ingreso (compras en INDOD, marcas propias desde FABRICA)
- [[Stock mayorista]]: Mayorista → Stock, solapas Depósito y Tapera (remitido a clientes sin facturar)
- [[Flexxus]]: área Administración, ventas, saldos de clientes, asientos, sumas y saldos y centros de costo en vivo desde Flexxus (Firebird)
- [[Tablero locales]]: área Administración, hojas Caja y Errores de caja del Tablero del local para varios locales, en vivo desde Dragon
- [[Ventas web (Tiendanube)]]: área WEB (rol `web`), pedidos de la tienda online (sync cada 20 min)
- [[Facturación electrónica de locales]]: Locales → factura B/A con CAE desde el celular por la API REST de Dragon del local (9 de Julio), promos de PROMOS, PDF por WhatsApp/mail
- [[Remitos entre locales]]: área Stock (maqueta), remito de salida contra llegada a la base y aceptación del destino
- [[Requerimientos]]: arreglos que piden los locales; Arquitectura programa, mantenimiento hace, el local confirma
- [[Otros módulos]]: RRHH, RMA, contador de clientes, encuestas, QR, réplicas
- [[UI y estilo]]
- [[Salud y auditoría]]: semáforo del puente, agentes y procesos de la PC con aviso por Telegram; quién cambió qué
- [[Reglas y decisiones]]: lo que no hay que romper

## Rutas → pantalla
| Ruta | Pantalla (`src/pages`) | Nota |
|---|---|---|
| `/deposito/picking?oc=&prov=` | Picking.tsx | [[Picking]] |
| `/deposito/control-fisico?f=` | ControlFisico.tsx | [[Control físico]] (celular) |
| `/deposito/controles-fisicos?abrir=` | ControlesFisicos.tsx | [[Control físico]] (lista + detalle) |
| `/deposito/recepcion-indo` | RecepcionIndo.tsx | [[Recepción INDO]] |
| `/deposito/rma` (+proveedores, guia) | Rma.tsx, ProveedoresPacho.tsx, GuiaPacho.tsx | [[Otros módulos]] |
| `/deposito/reposicion-escaneo` | ReposicionEscaneo.tsx | [[Reposición por escaneo]] |
| `/compras/ordenes?n=` | OrdenesCompra.tsx | [[Órdenes de compras]] |
| `/compras/analisis-ventas` | AnalisisVentas.tsx | [[Análisis ventas]] |
| `/compras/analisis-unidades` | AnalisisUnidades.tsx | [[Análisis ventas]] |
| `/supervisores` | Supervisores.tsx | [[Supervisores]] |
| `/compras/stock-venta` | StockVenta.tsx | [[Stock y venta]] |
| `/compras/listado-articulos` | ListadoArticulos.tsx | [[Listado de artículos]] |
| `/compras/historico-precios` | HistoricoPrecios.tsx | [[Histórico de precios]] |
| `/compras/planificacion` | PlanificacionCompras.tsx | [[Planificación de compras]] |
| `/compras/ingresos-vuelan` | IngresosVuelan.tsx | [[Ingresos de mercadería]] |
| `/compras/pedidos` | PedidosHub.tsx | [[Pedidos compra, venta y cancelaciones]] |
| `/compras/pedidos-compra?numero=` | PedidosCompra.tsx | idem |
| `/compras/cancelaciones` | Cancelaciones.tsx | idem |
| `/compras/estado-pedidos` | EstadoPedidos.tsx | idem |
| `/mayorista/pedidos-venta` | PedidosVenta.tsx | idem + [[Armado de pedidos]] |
| `/transferencias`, `/transferencias/estadisticas` | Transferencias.tsx, EstadisticasTransferencias.tsx | [[Transferencias]] |
| `/transferencias/reparto` | RepartoTransferencias.tsx | [[Transferencias]] (Reparto manual) |
| `/mayorista` , `/mayorista/mi-repo`, `/mayorista/estadisticas` | Mayorista.tsx, MiRepo.tsx, EstadisticasRendimiento.tsx | [[Repos Mayorista y Mi repo]] |
| `/mayorista/pausas` | PausasPendientes.tsx | [[Repos Mayorista y Mi repo]] |
| `/mayorista/franquicias` (+ `/propuestas`, `/materiales`) | MayoristaFranquicias, MayoristaFranquiciasPropuestas, MayoristaFranquiciasMateriales | [[Franquicias]] |
| `/sistemas/franquicias` | SistemasFranquicias.tsx | [[Franquicias]] |
| `/informes` | Informes.tsx | [[Informes por WhatsApp]] |
| `/administradores/tracking` (+ `/km`) | TrackingTransporte.tsx, TrackingKm.tsx | [[Tracking de transporte]] |
| `/administradores/stock-valorizado` | StockValorizado.tsx | [[Stock valorizado]] |
| `/stock/remitos` | RemitosLocales.tsx | [[Remitos entre locales]] |
| `/locales/facturacion` | FacturacionLocal.tsx | [[Facturación electrónica de locales]] |
| `/web/ventas` | VentasWeb.tsx | [[Ventas web (Tiendanube)]] |
| `/administracion/flexxus` | Flexxus.tsx | [[Flexxus]] |
| `/administracion/tablero-locales` | TableroLocales.tsx | [[Tablero locales]] |
| `/mayorista/mapeo` (+escanear, orden, ubicaciones) | MapeoEscanear/Orden/Ubicaciones.tsx | [[Mapeo depósito]] |
| `/polo52/mapeo` (+posiciones) | PoloMapeo.tsx, PoloPosiciones.tsx | [[Mapeo Polo 52]] |
| `/mayorista/consulta-articulos` | ConsultaArticulos.tsx | [[Artículos y F12]] |
| `/mayorista/facturacion-fabrica`, `/guias`, `/notas-credito`, `/clientes`, `/transportes` | FacturacionFabrica, Guias, NotasCredito, Clientes, Transportes | [[Facturación, guías y notas de crédito]] |
| `/rrhh/*` | Empleados, CargaNovedades, ResumenNovedades, MotivosNovedades, Cumpleanios, OrganigramaRrhh (`/rrhh/organigrama`) | [[Otros módulos]] |
| `/contador-clientes`, `/tasa-conversion`, `/ia-camaras` | ContadorClientes, TasaConversion, IaCamaras, CalibrarCamara | [[Otros módulos]] |
| `/datos-sql`, `/configuraciones/sql`, `/replicas` | DatosSql, SqlConexion, Replicas | [[Puente SQL y syncs]] |
| `/tareas/:areaId` | TareasTablero.tsx | [[Otros módulos]] |
| `/sistemas/salud` | SaludSistema.tsx | [[Salud y auditoría]] |
| `/usuarios`, `/roles`, `/locales`, `/configuraciones` | Usuarios, Roles, Locales, Configuraciones | [[Permisos y usuarios]] |

Rutas: `src/App.tsx`. Menú por áreas y apps: `src/config/areas.ts` (agregar una app = un `AppDef` ahí).
