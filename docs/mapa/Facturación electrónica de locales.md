# Facturación electrónica de locales

Locales → **Facturación electrónica** (`/locales/facturacion`, `src/pages/FacturacionLocal.tsx`, desde el 09/12/2026, en prueba en 9 de Julio). El local factura desde el celular: escanea (o cámara), elige vendedor y forma de pago, y sale una **factura electrónica B (consumidor final) o A (cliente por CUIT)** con CAE de ARCA. Una factura emitida es real: se anula solo con nota de crédito en Dragon.

## Cómo viaja
- Hub → `POST /api/sql/factura-local` (`src/lib/facturaLocalApi.ts`, permiso `locales.facturacion.view`). **El local lo decide el servidor**: usuario de local = su `usuarios.local`; el admin manda el que elige.
- → Puente, `accion: 'factura_local'` (`puente-sql/facturacion-locales.js`), ops `datos` / `articulo` / `cliente` / `emitir`.
- **Lectura** de la réplica del local en DESKTOP-OA4GU6I (9 de Julio = `DRAGONFISH_9DEJUL2`, solo lectura): formas de pago `XVAL` (orden por uso en `VAL` 90 días), vendedores `VEN` (los que vendieron en 60 días), artículo `ART` + precio `PRECIOAR` (LISTA1) + stock `COMB` + colores `COL`, códigos de barra `EQUI`, cliente `CLI` por CUIT, promos `PROMOS`.
- **Escritura** SOLO por la API REST del local (`scripts/dragon-local.js`, `POST /Facturaelectronica/`), nunca por SQL y nunca contra el servicio de MITO. Precio: lo pone Dragon con la lista; el hub manda artículo/color/talle/cantidad y el `Descuento` % del renglón.
- Idempotencia: cada factura en armado lleva una `clave`; el Puente recuerda las emitidas (en memoria) y un reintento devuelve la misma respuesta. Si se corta por timeout la pantalla dice **no reemitir** y revisar en Dragon.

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
