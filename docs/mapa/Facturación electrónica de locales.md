# Facturación electrónica de locales

Locales → **Facturación electrónica** (`/locales/facturacion`, `src/pages/FacturacionLocal.tsx`, desde el 09/12/2026, en prueba en 9 de Julio). El local factura desde el celular: escanea (o cámara), elige vendedor y forma de pago, y sale una **factura electrónica B (consumidor final) o A (cliente por CUIT)** con CAE de ARCA. Una factura emitida es real: se anula solo con nota de crédito en Dragon.

## Cómo viaja
- Hub → `POST /api/sql/factura-local` (`src/lib/facturaLocalApi.ts`, permiso `locales.facturacion.view`). **El local lo decide el servidor**: usuario de local = su `usuarios.local`; el admin manda el que elige.
- → Puente, `accion: 'factura_local'` (`puente-sql/facturacion-locales.js`), ops `datos` / `articulo` / `cliente` / `emitir`.
- **Lectura** de la réplica del local en DESKTOP-OA4GU6I (9 de Julio = `DRAGONFISH_9DEJUL2`, solo lectura): formas de pago `XVAL` (orden por uso en `VAL` 90 días), vendedores `VEN` (los que vendieron en 60 días), artículo `ART` + precio `PRECIOAR` (LISTA1) + stock `COMB` + colores `COL`, códigos de barra `EQUI`, cliente `CLI` por CUIT, promos `PROMOS`.
- **Punto de venta**: el hub pide `PuntoDeVenta` del local (9 de Julio = **66**, en `LOCALES` de `facturacion-locales.js`). El servicio REST de 9 de Julio es el de Tiendanube y su PV sugerido (`PTOVTA.PVSUG`) es el **39 = web**: la primera prueba (FC B 0039-00073785, $ 2, 09/12/2026) salió por ahí y quedó mezclada con la web (Objetivos y el contador excluyen el 39). Si Dragon devuelve otro PV, la pantalla avisa.
- **Caja** (desde el 09/12/2026): la API **no tiene campo de caja**; Dragon usa la «caja activa» del servicio REST. El servicio principal de 9 de Julio (Tiendanube) factura en la **caja 9, la misma de la web** (verificado en `COMPROBANTEV.IDCAJA`; el local usa la caja 1). Por eso **una caja = un servicio**: cada caja extra se configura con `DRAGON_9DJ_C<N>_URL` en `puente-sql/.env` (cliente, clave, usuario, contraseña y base se heredan de `DRAGON_9DJ_*` si no se ponen; la URL nunca). La pantalla tiene el selector **Caja** (recuerda la última por equipo; sugiere la primera que no es la de la web) y el Puente manda la factura por el servicio de esa caja (`cajasDe` en `facturacion-locales.js`, `cajasExtra` en `dragon-local.js`). Facturas emitidas muestra la caja (`IDCAJA`).
- **Nuevo Centro** (código del hub `NVOCED`, desde el 09/12/2026): servicio «nuevo centro app» puerto 8001 en DESKTOP-7V9C1MG (Tailscale 100.91.112.110), cliente de API «HUB NUEVO CENTRO», base NVOCED2, caja activa **2 «caja mobile»** (no es la de la web: `cajaWeb: false`). Factura electrónica del local por el PV 57, remitos por el PV 6, lista LISTA1, código propio NCEND2. Variables `DRAGON_NC_*` en `puente-sql/.env`. Estado: las credenciales pasan pero `/Autenticar` responde 401 «El módulo del servicio no está habilitado» → falta habilitar el módulo en Dragon (licencia Zoo Logic). Faltan los datos fiscales `DRAGON_NC_RAZON/_CUIT/…` para el QR del PDF.
- **Escritura** SOLO por la API REST del local (`scripts/dragon-local.js`, `POST /Facturaelectronica/`), nunca por SQL y nunca contra el servicio de MITO. Precio: lo pone Dragon con la lista; el hub manda artículo/color/talle/cantidad y el `Descuento` % del renglón.
- Idempotencia: cada factura en armado lleva una `clave`; el Puente recuerda las emitidas (en memoria) y un reintento devuelve la misma respuesta. Si se corta por timeout la pantalla dice **no reemitir** y revisar en Dragon.

## Pantalla
- Pestañas **Nueva factura** y **Facturas emitidas** (Hoy / Semana desde el lunes / Mes / fechas, hasta 3 meses; facturas y NC electrónicas `FACTTIPO` 27/28 de la réplica, las de la web —vendedor 999— ocultas salvo que se tilden; marca HUB = `FOBS` empieza con «Hub»; botón PDF = `GET /Facturaelectronica/{CODIGO}/` en vivo para tener el CAE).
- Formas de pago como «código - descripción» (`XVAL.CLVISUALIZ = 1`, las más usadas primero).
- Búsqueda mientras escriben (op `buscar`): código (empieza con), `ARTDES` o `ARTDESADIC` (contiene, todas las palabras), primero con stock. Precios de LISTA1 en memoria del Puente 10 min (`PRECIOAR` de a un artículo tarda ~4 s; la lista entera ~2 s).
- Desarrollo: `node scripts/mock-factura-local.mjs` (:4184, nunca emite) + copia del Puente en :3199; Vite lee **`vite.config.js`** (sin versionar) antes que el `.ts`: el proxy va en los dos.

## Promos
- El Puente lee el XML `CONFIG` de `PROMOS` (vigentes por fecha, día y hora) y para cada artículo dice en qué participantes de cada promo entra (`MATERIAL`, `PROVEEDOR`, `GRUPO`, `LINEA`, `TEMPORADA`, `FAMILIA`, `CODIGO`, `DESCRIPCION` con `DebeSerComienzaCon/IgualA/DistintoA…`, `RelaReglas`). Se saltean las que no entiende (hoy `SALE`) y los recordatorios < 5 % (`TIP1`).
- El hub (`calcularPromos` en `src/lib/facturaLocal.ts`) arma grupos: un participante = una unidad, se llenan con las de mayor precio y el beneficio va a la de menor precio (`AplicarAlDeMenorPrecio`); `Recursiva` = se repite (4 remeras = 2 descuentos). Si varias compiten prueba todos los órdenes (≤ 5) y queda la que más descuenta. Las aplica todas aunque en Dragon alguna sea manual (`AplicaAutomaticamente=false`, p. ej. 2007-05).
- A Dragon va como `Descuento` % por renglón (la línea se parte en unidades con y sin promo). **Sin confirmar** si la API además aplica promos sola o si registra `PROMDET`: la pantalla compara el total de Dragon con el calculado y avisa si difieren.

## PDF
- Lo arma el hub (jsPDF, 80 mm) con CAE, vencimiento y **QR de ARCA**; se comparte con el menú del celular (WhatsApp, mail…) o se descarga. El botón Mail descarga el PDF y abre el mail con asunto y texto.
- Datos fiscales del emisor (razón social, CUIT, domicilio, IVA, IIBB, inicio) en `puente-sql/.env`: `DRAGON_9DJ_RAZON`, `_CUIT`, `_DOMICILIO`, `_IVA`, `_IIBB`, `_INICIO`. **Sin CUIT el PDF sale sin QR.**
- El mail del cliente también va en el campo `Email` de la factura de Dragon (si Dragon lo manda solo depende de su configuración de diseños/mail en el local).

## Sumar un local
1. Servicio REST de Dragon en el local + cliente de API → variables `DRAGON_<L>_*` en `puente-sql/.env` y el local en `LOCALES` de `scripts/dragon-local.js`.
2. Entrada en `LOCALES` de `puente-sql/facturacion-locales.js` (código del hub → `rest`, `base` replicada, lista) y en `LOCALES_FACTURA` de `src/lib/facturaLocal.ts`.
3. Permiso `locales.facturacion.view` al usuario del local.

## Caja (pestaña de Facturación)
- Op `caja` (desde, hasta): pagos de `VAL` (`JJNUM` = `COMPROBANTEV.CODIGO`, monto `PESOS`, vuelto con `ESVUELTO`) × `SIGNOMOV`, de `FACTTIPO` 1-6 (controlador fiscal, PV 77/78 en 9 de Julio) y 27/28 (electrónica), sin la web (vendedor 999). **Caja hub** = `FOBS` empieza con «Hub»; el resto es la caja del local. La suma de pagos cuadra con `FTOTAL`.

## Remitir mercadería (/locales/remitos, permiso `locales.remitos.view`)
- Mismo Puente y misma ruta de Vercel (`api/sql/factura-local`), ops `remito_datos`, `remitos`, `remito_detalle`, `remitir` (`POST /Remito/`, letra R, `PuntoDeVenta` = `pvRemito` del local: 9 de Julio **65**, el 1 es el de la web).
- Destinos = `FPERSON` de los remitos del PV 65 en 180 días (sin el propio, `propio: '9DEJU2'`); motivos de `MOTIVO` (más usados primero, sin «NO USAR»). Solo deja mandar lo que hay en stock.
- `buscar` y `articulo` sirven con cualquiera de los dos permisos. SQL: `sql/remitos_locales.sql`.

### Remitir desde transferencias (09/12/2026, `sql/remitos_desde_transferencias.sql`, aplicado)
- En «Nuevo remito» hay dos modos: **Transferencias que me pidieron** (por defecto, `src/components/RemitoTransferencias.tsx`) y **Remito libre** (el de antes). La pantalla ocupa todo el ancho. Maqueta: `mockups/locales-remitir-transferencias.html`.
- Destino = `transfer_items.destino` de lo pendiente que sale del local (lotes de 30 días). Cliente del remito en Dragon = `clienteDragon()` de `src/lib/remitoTransferencias.ts` (NVOCED→NCEND2, ESPINOD→ESPID, LIBERD→LIBED, RUTA9D2→R9D, MITO*→MITO…, mismo mapeo que reparto-dragon/repo-diaria); si no está entre los destinos de Dragon, se elige a mano.
- **Observación del remito = la de la transferencia** (`transfer_lotes.motivo`, ej. «MERCADERIA URGENTE PARA CLIENTE 01140 ARGENTINA S.R.L.»; las genéricas «Cascada entre locales (automática)» / «Reparto manual» se cambian por el nombre del lote). Varias se juntan con « / », urgentes primero; va primero y al final « · Hub · email» (200 caracteres). La lista de enviados marca HUB si la obs. empieza con «Hub» o contiene «Hub ·».
- Picking: cada lectura pasa por `buscarArticulo` (EAN/código → artículo, color, talle y stock) y se cruza contra lo pedido: no pedido / va a otro local / transferencia no tildada / de más / sin stock en Dragon = rechazo con sonido y no se suma. Lo pickeado se guarda por renglón en `remito_picking` (RPC `remito_picking_mover`, ±1), así se sigue desde otro equipo y la tarjeta del lote muestra quién está pickeando.
- Cierre: cruce (pedido / va / faltante con motivo) + «Revisé la caja» → `remitir` → `remito_transferencias_cerrar`: completo = hecho, nada = faltante, a medias = se parte el renglón (lo enviado hecho + renglón nuevo faltante). Todo queda en `remito_transferencia_log` (remito, enviado, motivo). Si el remito sale y el marcado falla, botón «Reintentar marcar» (saltea lo que ya no está pendiente).
- RPC: `remito_transferencias_pendientes(origen)`, `remito_picking_mover(origen, item, ±1)`, `remito_transferencias_cerrar(origen, remito, destino, obs, items)`; permiso `locales.remitos.view` (usuario de local = solo `private.mis_origenes()`; admin elige el local).
