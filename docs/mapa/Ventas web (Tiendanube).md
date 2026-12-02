# Ventas web (Tiendanube)

Área **WEB** (`area_web.view`) → `/web/ventas` (`VentasWeb.tsx`, permiso `tiendanube.view`). Hasta el 30/10/2026 estaba en Administradores; `/administradores/ventas-web` redirige.
Pedidos de la tienda Tiendanube **Indonesiashop** (`indonesiashop.com.ar`, tienda `1245791`): facturado, pedidos, ticket promedio, unidades, por día, más vendidos, medio de pago, envío/retiro, provincia y la lista de pedidos con sus productos.

## De dónde salen los datos
- **API de Tiendanube** con la app privada **«acceso hub mito»** (creada el 30/10/2026, solo lectura). El token y la tienda van en `puente-sql/.env` (`TN_HUB_TOKEN`, `TN_STORE_ID`; opcional `TN_USER_AGENT`, default `Hub MITO`). **Nunca en el código ni en el chat.**
- **Sync**: `puente-sql/scripts/sync-tiendanube.js` (+ `.ps1`), tarea **«MITO - Sync Tiendanube» cada 20 min** en la PC central (`instalar-tarea.ps1`). Trae los pedidos **modificados** desde la última corrida (`updated_at_min`, con 15 min de margen); la marca queda en `puente-sql/data/sync-tiendanube.json` y el log en `data/sync-tiendanube.log`. Sin marca, trae los últimos 3 días.
- **Carga completa**: `node scripts/sync-tiendanube.js --desde=2025-01-01` (va mes por mes por `created_at`). Se corrió el 30/10/2026 desde el 01/01/2025; lo anterior no está en el hub.
- Respeta el límite de la API (balde de 40, 2 por segundo): frena si quedan menos de 5 y reintenta los 429.
- Sube en lotes de 200 por la RPC `tn_pedidos_sync_lote` (PUENTE_TOKEN, como los otros syncs) y cierra con `tn_sync_fin`. Nunca borra pedidos: un cancelado queda con `estado = 'cancelled'`.

## Tablas (`sql/tiendanube.sql`)
- `tn_pedidos`: una fila por pedido (id de Tiendanube). Estados, montos (`subtotal`, `descuento`, `envio`, `total`), `medio_pago` (gateway), `metodo_pago`, `cuotas`, `envio_tipo`/`envio_opcion`, `canal` (storefront), `utm_source`, `cupon`, `cliente`, `provincia`, `ciudad`, `unidades`.
- `tn_pedidos_items`: renglones (`sku`, `nombre` sin variante, `variante` "COLOR / TALLE", `cantidad`, `precio`).
- `tn_sync`: hora de la última corrida (la muestra la pantalla).
- **Datos personales**: no se guardan mail, teléfono, DNI ni dirección; solo el nombre de contacto y provincia/ciudad de entrega (de la sucursal si es retiro).
- RLS: solo lectura con `tiendanube.view`. Lo trae el **rol `web`** (`sql/area_web.sql`, junto con `area_web.view`): registrar a alguien con rol Web alcanza para que vea el área y las ventas. Admin siempre.

## Pantalla
- Rango: Hoy / 7 días / Este mes / Mes anterior o fechas a mano (máx. 400 días). Días en hora de Córdoba.
- Resumen con la RPC `tn_ventas_resumen(desde, hasta)` (SECURITY DEFINER, valida el permiso una vez y agrupa en la base). **«Vendido» = `estado_pago = 'paid'` y no cancelado**; pendientes = `pending`/`authorized`.
- Lista: los últimos 1000 pedidos del rango; tocar uno despliega sus productos.
- **No sondea**: carga al abrir, al cambiar el rango o con «Recargar» (lee Supabase; los datos nuevos llegan con la tarea de 20 min).

## Pestaña «Cruce con Dragon» (02/12/2026)
`/web/ventas?vista=cruce` (`src/pages/ventasWeb/CruceDragon.tsx`, mismo permiso `tiendanube.view`). Une cada pedido pagado con Dragon: **pedido → operación e-commerce → remito R 0001 → factura B/A 0039**.
- **En Dragon** (`DRAGONFISH_9DEJUL2`, réplica en la PC central): el pedido entra a `ZooLogic.OPECOM` (`NUMERO` = número del pedido, `ECOMMERCE` = `TN2`) y genera solo el remito **R 0001** (lo nombra el texto de `ZADSFW`: «Remito de venta N° R 0001-000xxxxx»). La factura del **PV 39** se hace sobre ese remito: su detalle lo apunta en `AFETIPOCOM = 11 / AFEPTOVEN = 1 / AFENUMCOM`. En `FOBS` de la factura va el número de operación de GOcuotas (8 dígitos) / Mercado Pago (12) = `gateway_id` del pedido (`tn_pedidos.pago_id`); las transferencias traen el texto del banco.
- **Sync**: al final de `sync-tiendanube.js` (misma tarea de 20 min) `copiarDragon()` lee la réplica con usuario de Windows (msnodesqlv8, solo lectura) los últimos 45 días (`--dias-dragon=120` para recargar) y sube todo por `tn_dragon_sync_lote`, que **reemplaza la ventana** (lo que desaparece de Dragon deja de figurar). Base configurable con `TN_DRAGON_BASE`. Si falla Dragon, lo de Tiendanube igual queda copiado (log «ERROR Dragon»).
- **En vivo** (02/12): la pestaña pide la copia en el momento al abrirse, cada minuto mientras está a la vista y con «Actualizar ahora»: `/api/pedidos-sync?tipo=tiendanube` (permiso por la RLS de `tn_sync`) → puente accion `sync_tiendanube` → `sync-tiendanube.js --dias-dragon=3` (1-2 s, una corrida a la vez). Así los membretes se imprimen al instante. Si el puente no responde, avisa y muestra la última copia de la tarea de 20 min.
- **Tablas** (`sql/tiendanube_cruce.sql`): `tn_dragon_ops` (pedido, fecha, remito que dice haber generado), `tn_dragon_comprobantes` (remitos R 0001 y facturas/NC PV 39; de las observaciones solo se guarda `ref_pago`, nunca el texto de la transferencia ni CUIT), `tn_dragon_sync`. Sin acceso directo del navegador: solo la RPC `tn_cruce_dragon(desde, hasta)` (máx. 120 días, pedidos por fecha de pago) y la pantalla clasifica.
- **Solapas**: Sin remito (no entró a Dragon / Dragon no generó el remito / el remito que nombra no está en la réplica), Remito sin factura (con días de espera: verde 0-1, ámbar 2, rojo 3+), Diferencias (neto facturado ≠ total del pedido, o cancelado en TN con factura), Refacturados (más de un comprobante), Facturados, Facturas sin pedido. Botón Excel con todo. Rango propio 7/15/30/60 días.
- **Entrega** (02/12): columna con envío (E-Pick / OCA / MiPack…), punto de retiro o **retiro en local** + estado del envío de Tiendanube (`unshipped` en retiro = «Listo para retirar»). El nombre del local sale de `envio_opcion` por palabras clave (`LOCALES_RETIRO` en `CruceDragon.tsx`: 9 de Julio, Nuevo Centro, Libertad Lugones/Rivera/Ruta 9, Paseo del Jockey, Villa Carlos Paz); un local nuevo hay que sumarlo ahí. Filtro Todas / Envíos / Retiro en local (+ local) que recalcula todo, y panel **Retiros en locales**: pedidos, sin remito, sin factura, sin preparar y listos para retirar por local (tocar uno filtra). La espera se cuenta en días de calendario.
- **Locales de retiro ↔ bases de Transporte** (`src/lib/localesRetiroWeb.ts`, cruzados por la dirección del retiro de Tiendanube contra `tracking_bases`): 9 de Julio 130 → `9DEJU2`, Duarte Quirós 1400 (Nuevo Centro) → `NCEND2`, Fray Luis Beltrán 5008 (Libertad Lugones) → `LIBED`, Bodereau 7571 (Libertad Rivera) → `RIVED`, Sabattini 3250 (Libertad Ruta 9) → `R9D`, Elías Yofre 1050 (Paseo del Jockey) → `ESPID`, 9 de Julio 20 VCP → `VCPD`. `CruceDragon.tsx` usa esta lista (un local nuevo se suma ahí).
- **Membretes con QR para Transporte** (`src/pages/ventasWeb/MembretesWeb.tsx`): misma plantilla que las etiquetas de Facturación fábrica / Guías (clases `.etiqueta-bulto`, mismas medidas predefinidas: `medidasMembrete` / `guardarMedidasMembrete` en `EtiquetasBultos.tsx`, que no pisan origen/destino de Facturación). QR = `9DEJU2-WEB<pedido>-<base del local>-SI` (formato ORIGEN-NRO-DESTINO-flag web que lee `transporte-pwa/src/utils/codigo.ts`). Botón por pedido (al desplegarlo) y «Membretes (N)» con los retiros de la solapa/filtro; los que retiran en 9 de Julio no viajan y no entran en el lote. **Diseño v2 (02/12)**: arriba a la izquierda «ORIGEN: 9 DE JULIO» y «PEDIDO WEB #n» del mismo tamaño, el QR llena el cuarto de arriba a la derecha (se calcula en mm con el ancho/alto), abajo «DESTINO: <nombre del local>», dirección, el cliente en grande y remito/factura chico. **Siempre un bulto por pedido** (sin n/total ni copia); en el modal solo se ajustan ancho, alto y letra.
- Casos vistos el 02/12: #44959 con promo 4x3 sin remito; #45175 cuyo remito R 0001-16938 no está en la réplica; facturas B en $ 0 (73281, 73443).

## Otras cosas de Tiendanube (fuera del hub)
- `D:\tiendanube\api tienda nube`: app **SizeOrder AP** (ordena los talles de las variantes; Vercel `sizeorder-ap`, permisos de productos). Es otra app, con otro token.
- `D:\tiendanube\HANDOFF.md`: landing «Active» y tema de la tienda (FTP / CLI).

Relacionado: [[Puente SQL y syncs]] · [[Permisos y usuarios]] · [[Stock valorizado]]
