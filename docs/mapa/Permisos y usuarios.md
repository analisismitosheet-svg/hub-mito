# Permisos y usuarios

- Pantallas: `Usuarios.tsx`, `Roles.tsx`, `Locales.tsx`. Hook: `useAuth()` → `{ isAdmin, can('permiso'), perfil }`; `usePermisosArea('<area>')`.
- Rutas protegidas con `PermissionRoute` (en `src/App.tsx`); apps del menú filtradas por el permiso del `AppDef` (`src/config/areas.ts`).
- Permisos: por rol + overrides individuales por usuario (efecto `grant`/`revoke`).
- **Roles.tsx** (desde 14/10/2026): pestañas *Por rol* / *Por persona* / *Ubicación de menús*. Cada app con niveles rápidos (Sin acceso · Solo ver · Ver y cargar · Todo) + Detalle; por persona muestra origen (por rol / + extra / − quitado), "Copiar permisos de…" y "Quitar extras". Se guarda todo junto con la barra de abajo.
- **Catálogo**: `src/config/permisosCatalogo.ts` lista solo los permisos que el código usa, agrupados por app. **Al crear un permiso nuevo, sumarlo ahí** o no aparece en Roles. La tabla `permisos` tiene ~1.500 claves generadas (`area.app.read/approve/...`) que nadie mira: se ocultan, no se borran. Ojo: `permisos` tiene más de 1.000 filas, la consulta sin filtro corta en 1.000.

## Borrar usuarios y claves (10/12/2026, `sql/usuarios_borrar_y_claves.sql`)
- `borrar_usuario(uid)` (solo admin): sin historial borra el perfil; con historial (FK desde transfer_*, mayorista_*, documentos, manuales, `revisado_por`) lo da de baja (`estado desactivado` + `eliminado_at`) y le saca roles/permisos. Usuarios.tsx no lista los que tienen `eliminado_at`.
- Claves: Auth guarda solo el hash. La que asigna el admin (alta de cuenta de piso o "Contraseña") se guarda en `private.claves_usuarios` por `guardar_clave_usuario`; se lee con `ver_clave_usuario` en el modal de Contraseña. Ambas RPC exigen `private.es_admin()`. Las que eligió el usuario no se pueden ver.

## Helpers SQL (`private.*`)
| Función | Qué hace |
|---|---|
| `private.tengo_permiso('x')` | el usuario actual tiene el permiso (rol o individual) |
| `private.es_admin()` | es admin |
| `private.mi_local()` | local del usuario (usuarios de local) |
| `private.mis_origenes()` | orígenes/locales que ve el usuario (con sinónimos) |

## Permisos usados (los principales)
- `picking.view` → [[Picking]] (ver, registrar y anular).
- `deposito.view` (+ `deposito.import`, `deposito.mark`) → [[Recepción INDO]], depósito.
- `pedidos_compra.view`, `pedidos_venta.view` → [[Pedidos compra, venta y cancelaciones]].
- `mayorista.repos_piso` → piso / Mi repo ([[Repos Mayorista y Mi repo]], [[Armado de pedidos]]).
- `mayorista.franquicias.view` → Franquicias: reposición sugerida, propuestas por link y alta en Dragon. Dado al rol `mayorista` (21/10/2026); antes compartía `mayorista.repos_piso`, con lo que el rol `empleado` también la veía.
- `mayorista.articulos.view` → [[Artículos y F12]].
- `mayorista.stock.view` → [[Stock mayorista]] (Depósito y Tapera), rol `mayorista` (20/11/2026). `mayorista.stock.ajustar` → sacar líneas de Tapera (solo admin; se da individual).
- `mayorista.mapeo.view` / `.escanear` / `.borrar` → [[Mapeo depósito]]. **`.borrar` solo admin + puesto3indo@gmail.com (individual)**; se sacó del rol `mayorista`.
- `mayorista.pausas.autorizar` → autorizar pausas del piso (`/mayorista/pausas`), dado a puesto3 ([[Repos Mayorista y Mi repo]]).
- `mayorista.faltantes.ver` → aviso de faltantes de stock al cerrar un armado, dado a puesto3; admin siempre ([[Armado de pedidos]]).
- `sistemas.informes.view` / `.create` / `.edit` / `.delete` → [[Informes por WhatsApp]].
- `transferencias.view` → [[Transferencias]].
- `contador.view` → contador de clientes ([[Otros módulos]]).
- `tracking.view` / `tracking.gestionar` → [[Tracking de transporte]] (área Administradores, `area_administradores.view`).
- `area_web.view` + `tiendanube.view` → área WEB y [[Ventas web (Tiendanube)]]; los trae el rol `web`.
- `objetivos.view` / `objetivos.ver_todo` → Locales → Objetivos: con `.ver_todo` (rol `supervisor`, 04/11/2026) se ven todos los locales, el detalle y el comparativo; IPC solo admin.
- `rrhh.feriados.view` / `rrhh.feriados.edit` → RR. HH. → Feriados (`/rrhh/feriados`): carga y quita los feriados que dejan a un local sin objetivo. Rol `rr_hh` (04/11/2026); el admin también.
- `web_objetivos.view` → WEB → Objetivos (`/web/objetivos`): la pantalla de Objetivos fija en el local WEB (la RPC `objetivos_locales_dia` acepta `p_local = 'WEB'` con este permiso). Lo trae el rol `web` (04/11/2026).
- `requerimientos.cargar` / `.gestionar` / `.tareas` / `.rubros` → [[Requerimientos]]: cargar y confirmar (rol `locales`), bandeja y rubros (rol `arquitecto`), Mis tareas (rol `mantenimiento`, 04/11/2026).
- `compras_precios.view` → [[Comparativa de precios]] (asignado a administrador y compras).

### Sumados en noviembre 2026 (todos visibles en Roles; repaso del 30/11/2026)
| Permiso | Pantalla | Roles que lo traen |
|---|---|---|
| `ordenes_compra.view` · `.ver_todas` · `.compras` · `.flexxus` · `.autorizar` · `.tildar` · `.admin` | [[Órdenes de compras]] | view: administracion, arquitecto, compras, deposito · ver_todas: administracion, compras · compras: compras · flexxus y tildar: administracion · autorizar y admin: individuales |
| `analisis_ventas.view` | Compras → [[Análisis ventas]] | compras (desde el 30/11/2026) |
| `polo52.transferencias.view` / `.mark` | Polo 52 → Transferencias y Mi repo | polo52 |
| `polo52.mapeo.view` / `.escanear` / `.gestionar` | [[Mapeo Polo 52]] | polo52 |
| `deposito.cajas.view` / `.escanear` / `.gestionar` / `.borrar` | Depósito → Mapeo de cajas ([[Mapeo depósito]]) | deposito |
| `repo_escaneo.view` / `.cargar` | [[Reposición por escaneo]] | deposito |
| `rrhh.horarios.view` | RR. HH. → Carga horaria | rr_hh (modificar: solo admin y rol rr_hh por `private.es_rrhh()`; `rrhh.horarios.edit` quedó sin uso) |
| `rrhh.marcaciones.view` | RR. HH. → Marcaciones | rr_hh (subir el Excel: solo admin y rr_hh) |
| `cambios_horario.view` / `.cargar` | RR. HH. / Locales → Planilla cambios de horario | view: rr_hh · cargar: locales (aprueban admin y rr_hh) |
| `arqueos.view` / `.edit` | Tesorería → Arqueos de locales | tesoreria |
| `flexxus.view` / `.clasificar` | Administración → [[Flexxus]] | administracion (desde el 01/12/2026) |
| `tablero_locales.view` | Administración → [[Tablero locales]] | administracion (desde el 01/12/2026) |
| `stock_valorizado.view` | Administradores → [[Stock valorizado]] | ninguno (individual) |
| `tareas.view` | WEB → Organizador de tareas (el de las otras áreas va con `area_<id>.view`; tablero compartido del área, 07/12/2026) | web |
| `area_stock.view` · `stock.remitos.view` | Área Stock → [[Remitos entre locales]] (y el acceso directo Control de Locales) | stock (04/12/2026, `sql/rol_stock.sql`; asignado a Lucas, stock.indonesiashop@gmail.com) |
| `pedidos_venta.separar` | Mayorista → Pedidos de venta: tildar líneas separadas | ninguno (individual: Nahuel, puesto3indo@gmail.com, 04/12/2026) |
| `rrhh.organigrama.view` | RR. HH. → Organigrama empresarial | rr_hh (modificar: solo admin y rol rr_hh por `private.es_rrhh()`) |
| `locales.facturacion.view` | Locales → [[Facturación electrónica de locales]] (`/locales/facturacion`) | ninguno (individual: 9dejulio.indonesiashop@gmail.com, `sql/facturacion_locales.sql`, 09/12/2026); el admin elige la base |

### Sin permiso propio (a propósito)
- **Mi repo y Control físico de Depósito**: los ve quien tiene rol `deposito` o legajo de Depósito Indo (`veMiRepoDeposito`, `soloDeposito` en `areas.ts`). La clave `deposito.mi_repo` de la ruta no existe en la tabla: no se da por permiso.
- **Chat IA** (`/chat-ia`): solo admin (`AdminRoute`); `chat_ia.view` no está en la tabla.
- `mayorista.stock.ajustar` (sacar líneas de Tapera): solo admin desde el 20/11, no se lista en Roles.

### Cómo revisar que no falte nada
Comparar las claves de `can('…')`, `permiso: '…'`, `<PermissionRoute permiso>` y `tengo_permiso('…')` (en `sql/`) contra `permisosCatalogo.ts`; las `area_*.view` las arma `claveArea()` y no van en el catálogo.

## Pruebas de RLS
Patrón: `begin; select set_config('request.jwt.claims', '{"sub":"<uuid>","role":"authenticated"}', true); set local role authenticated; ...; rollback;`
