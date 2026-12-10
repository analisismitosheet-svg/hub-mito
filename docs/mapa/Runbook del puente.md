# Runbook del puente

Qué hacer cuando algo del puente deja de andar, **sin tener que saber programar**. Está escrito para que lo pueda seguir cualquiera con acceso a la PC del puente. Detalle técnico en [[Puente SQL y syncs]] y [[Salud y auditoría]].

> **Regla de oro:** el SQL Server (Dragon) es **solo lectura**. Nada de este runbook escribe ni borra en el SQL. Si una "solución" que encontraste en internet dice `DELETE`, `UPDATE` o `DROP` sobre el SQL, no la apliques.

---

## 1. Qué es el puente, en una línea

El hub (en internet, Vercel) no puede entrar a la red de la oficina. Para eso, una PC de la oficina corre un **programa puente** que lee el SQL de Dragon y le contesta al hub. Esa misma PC corre también las **tareas programadas** que copian datos a Supabase (pedidos, artículos, arqueos, Tiendanube…) y el **servidor de agentes IA**.

```
Hub (Vercel) ──internet──► Tailscale Funnel ──► PC DESKTOP-OA4GU6I ──► SQL Server (Dragon)
                 (si falla) Cloudflare ──────►   :3128 puente SQL         192.168.0.222 (central)
                                                 :4000 agentes IA         DESKTOP-OA4GU6I (réplicas)
                                                 tareas "MITO - …"   ──► Supabase
```

| Dato | Valor |
|---|---|
| PC | **DESKTOP-OA4GU6I**: no renombrarla nunca |
| IP de la PC | 192.168.0.102 (fija, cable). Gateway .1, DNS 8.8.8.8 y 1.1.1.1 |
| Carpeta | `D:\pwa mito\puente-sql` |
| Puente | puerto 3128 · `http://127.0.0.1:3128/health` responde `{"ok":true}` |
| Agentes IA | puerto 4000 (tarea «MITO - Servidor de agentes IA») |
| Salida principal | `https://desktop-oa4gu6i.tail8a2a01.ts.net/sql-bridge` (Tailscale Funnel) |
| Salida de respaldo | túnel de Cloudflare, la URL cambia sola y se publica sola |
| Claves | `puente-sql\.env` (puente, Dragon) y `D:\pwa mito\.env` (Supabase). **No se copian a ningún chat, mail ni WhatsApp.** |

---

## 2. ¿Anda? Chequeo de 1 minuto

1. **En el hub:** Sistemas → **Salud del sistema**. Todo verde = anda. Rojo o «Atrasado» = ir a la tabla de síntomas. Si algo se cae, llega solo un aviso por Telegram a Alejandro.
2. **Desde afuera** (la única prueba que no engaña): abrir en el celular **con datos móviles, sin el wifi de la oficina**
   `https://hub-mito.vercel.app/api/sql/ping`
   → `{"ok":true,…}` = el hub llega al puente.
3. **En la PC del puente** (PowerShell):
   ```powershell
   Invoke-RestMethod http://127.0.0.1:3128/health
   ```
   → `ok : True` = el programa puente está vivo.

> ⚠️ **Desde la oficina el Funnel siempre parece andar**, aunque esté caído para el resto del mundo, porque Tailscale lo enruta por adentro. Para saber si el hub llega, usá el paso 2, nunca el navegador de la oficina.

---

## 3. Síntomas → qué hacer

| Lo que se ve | Causa probable | Ir a |
|---|---|---|
| Salud: **Puente principal** en rojo, ping desde afuera falla, `/health` local OK | Se cayó el Funnel de Tailscale | [B](#b-re-publicar-el-funnel-de-tailscale) |
| `/health` local no responde | El programa puente se cayó o se colgó | [A](#a-reiniciar-el-puente) |
| Salud: **todo** en rojo/atrasado a la vez | La PC está apagada, sin sesión iniciada o sin internet | [D](#d-la-pc-se-reinicio-o-se-corto-la-luz) |
| Datos SQL / Réplicas dicen **«Connection is closed»** para un servidor | Conexión al SQL quedó trabada tras un corte | [A](#a-reiniciar-el-puente) |
| Datos SQL tarda y dice «No se pudo contactar el Puente SQL» (504) | Funnel caído (y el respaldo también) | [B](#b-re-publicar-el-funnel-de-tailscale) y [C](#c-tunel-de-respaldo-cloudflare) |
| El chat IA no contesta pero Datos SQL anda | Servidor de agentes caído (el respaldo de Cloudflare solo cubre el puente) | [E](#e-servidor-de-agentes-ia) |
| Un proceso puntual en rojo en Salud (ej. «Sync pedidos venta») | Falló ese script | [F](#f-fallo-un-sync) |
| Todo cayó justo después de un corte de luz/router o de tocar la red | Cambió la IP o el DNS | [G](#g-cambio-la-ip-o-el-dns) |
| Pantallas de Flexxus dan error de login | Se perdió la clave del servidor vinculado | [H](#h-flexxus-sin-clave) |
| Se acaba de cambiar `server.js` y «no aparece» lo nuevo | El puente sigue con el código viejo | [A](#a-reiniciar-el-puente) |

Antes de tocar nada, mirá si **el vigilante ya lo arregló**: cada 5 minutos revisa el puente y el Funnel y los levanta solo. Su log está en `puente-sql\data\vigilante.log`. Si el último renglón dice «OK de nuevo» o «vuelve a llegar», esperá 5 minutos y volvé a chequear.

---

## 4. Procedimientos

Todo en **PowerShell** en la PC del puente (no en Git Bash: rompe las rutas de Tailscale).

### A. Reiniciar el puente
El puente corre dentro de la tarea «MITO - Puente SQL», que lo vuelve a levantar sola **a los ~15–20 segundos** de que se cierra. Para reiniciarlo alcanza con cerrar el proceso:
```powershell
Get-NetTCPConnection -LocalPort 3128 -State Listen | Select-Object OwningProcess
```
```powershell
Stop-Process -Id <el número que salió> -Force
```
Esperá 20 segundos y comprobá con `Invoke-RestMethod http://127.0.0.1:3128/health`.
- Si no vuelve: `Start-ScheduledTask -TaskName 'MITO - Puente SQL'`.
- Si sigue sin volver: mirá el final de `puente-sql\data\puente-errores.log` (ahí queda el motivo: clave mal, puerto ocupado, error de código).
- Mientras se reinicia, Datos SQL y los agentes se cortan unos segundos. Es normal.

### B. Re-publicar el Funnel de Tailscale
1. Verificá que Tailscale esté conectado (ícono en la barra de tareas, o `tailscale status`).
2. Volvé a publicar las rutas:
   ```powershell
   tailscale funnel --https=443 off
   ```
   ```powershell
   tailscale funnel --bg --https=443 http://127.0.0.1:4000
   ```
   ```powershell
   tailscale funnel --bg --https=443 --set-path=/sql-bridge http://127.0.0.1:3128
   ```
   El video del contador de clientes usa el 8443: si también se perdió, `tailscale funnel --bg --https=8443 http://127.0.0.1:8765`.
3. Esperá 1 minuto y probá el ping **desde afuera** (sección 2, paso 2).
4. Si sigue sin andar: entrar a la consola web de Tailscale (login.tailscale.com) → Machines → DESKTOP-OA4GU6I y **editar el nombre del nodo** (dejarlo igual o volver a escribirlo, que quede `desktop-oa4gu6i`). Las veces que pasó, se arregló así. **No cambiar el nombre a otro**: el hub, los agentes y el contador lo tienen escrito.

### C. Túnel de respaldo (Cloudflare)
- Lo levanta la tarea «MITO - Tunel emergencia» al iniciar sesión, y publica su URL sola en el hub. El hub lo usa sin que nadie haga nada si el Funnel falla. **Solo cubre el puente SQL**: agentes IA y video del contador dependen del Funnel.
- Si la tarea no está «Running»: `Start-ScheduledTask -TaskName 'MITO - Tunel emergencia'`.
- La URL actual queda en `puente-sql\data\tunel-url.txt`; el historial en `data\tunel-emergencia.log`.
- En Configuraciones → Conexión SQL del hub se ven las dos salidas (principal y respaldo).

### D. La PC se reinició o se cortó la luz
Las tareas arrancan **al iniciar sesión**, no al prender la PC. Entonces:
1. Prender la PC e **iniciar sesión en Windows** con el usuario de siempre (el que corre el puente: el SQL local solo acepta ese usuario de Windows).
2. Esperar 2–3 minutos. Tailscale, el puente, los agentes y el túnel de respaldo arrancan solos.
3. Chequeo de 1 minuto (sección 2). Si el puente no aparece: [A](#a-reiniciar-el-puente). Si el ping desde afuera falla: [B](#b-re-publicar-el-funnel-de-tailscale).
4. Que el SQL Server de la PC (servicio `MSSQLSERVER` o la instancia local) esté corriendo: `Get-Service *SQL*`.

### E. Servidor de agentes IA
- Tarea «MITO - Servidor de agentes IA» (código en `D:\PWA\mito-server`). Probar: `Invoke-RestMethod http://127.0.0.1:4000/api/salud`.
- Si no responde: `Start-ScheduledTask -TaskName 'MITO - Servidor de agentes IA'`.
- Desde afuera lo prueba Salud del sistema (fila «Agentes IA»).

### F. Falló un sync
1. En Salud del sistema, la fila dice el **último mensaje** del script y cuántas veces seguidas falló.
2. El log completo está en `puente-sql\data\<nombre-del-script>.log` (ej. `sync-pedidos-venta.log`).
3. Para correrlo a mano y ver el error en pantalla:
   ```powershell
   cd "D:\pwa mito\puente-sql"; node scripts\sync-pedidos-venta.js
   ```
   (cambiando el nombre por el del script). Correrlo a mano es seguro: los syncs solo leen del SQL y actualizan Supabase.
4. Errores típicos:
   - `Login failed` / `ELOGIN` → cambió la clave del usuario `dwh_consultas` en el SQL central (va en `SQL_PASSWORD` de `puente-sql\.env`).
   - `ETIMEOUT` / `ESOCKET` contra 192.168.0.222 → el servidor central está caído o lento; esperar.
   - `fetch failed` / `ENOTFOUND` → la PC no tiene internet (ver [G](#g-cambio-la-ip-o-el-dns)).
   - `401` de Supabase → cambió la clave de servicio de Supabase (`D:\pwa mito\.env`).
5. Si una tarea quedó deshabilitada: `Enable-ScheduledTask -TaskName 'MITO - …'`.

### G. Cambió la IP o el DNS
La PC **tiene que** tener IP fija **192.168.0.102**: el SQL central (192.168.0.222) tiene un servidor vinculado que apunta a esa IP, y la repo diaria depende de eso (se rompió el 01/12/2026 cuando cambió).
```powershell
Get-NetIPAddress -AddressFamily IPv4 | Where-Object IPAddress -like '192.168.*'
```
```powershell
Get-DnsClientServerAddress -AddressFamily IPv4
```
- La IP tiene que ser `192.168.0.102` y el DNS `8.8.8.8` y `1.1.1.1` (ojo con errores de tipeo: el 11/11 estaba `88.8.8.8`).
- Si otro equipo (un celular) tomó la .102, hay que sacarlo de ahí desde el router y volver a fijarla en la PC (necesita permisos de administrador).
- Si la IP **tiene** que cambiar sí o sí: avisar, porque hay que recrear el servidor vinculado en el SQL central (`puente-sql\sql\vinculado-dwh-ip-102.sql`, cambiando la IP).

### H. Flexxus sin clave
Si se recreó el servidor vinculado `FLEXXUS`, se pierde la clave. Se vuelve a cargar con:
```powershell
powershell -ExecutionPolicy Bypass -File "D:\pwa mito\puente-sql\scripts\flexxus-cargar-clave.ps1"
```
Pide la clave por teclado (no queda escrita en ningún lado) y la prueba.

### I. Cambiar el token del puente
El token del puente es la «contraseña» entre el hub y la PC. Si se filtró y hay que cambiarlo, se cambia en **tres lugares a la vez**:
1. `PUENTE_TOKEN` en `puente-sql\.env`.
2. `SQL_BRIDGE_TOKEN` en Vercel (proyecto del hub) → redeploy.
3. El hash en Supabase (`puente_secreto`): sin eso, la PC no puede publicar la URL del túnel de respaldo ni mandar los latidos de Salud.

Después, reiniciar el puente ([A](#a-reiniciar-el-puente)).

---

## 5. Tareas programadas

Se ven en el **Programador de tareas** de Windows, todas empiezan con «MITO -». Se instalan con `puente-sql\scripts\instalar-tarea.ps1`.

| Tarea | Qué hace | Cada cuánto | Log (`puente-sql\data\`) |
|---|---|---|---|
| MITO - Puente SQL | Mantiene vivo el puente (`servicio.ps1`) | siempre (al iniciar sesión) | servicio.log, puente-errores.log |
| MITO - Vigilante puente | Revisa puente + Funnel y los levanta | 5 min | vigilante.log |
| MITO - Tunel emergencia | Túnel de respaldo de Cloudflare | siempre (al iniciar sesión) | tunel-emergencia.log |
| MITO - Servidor de agentes IA | Chat IA (`D:\PWA\mito-server`) | siempre | (en mito-server) |
| MITO - Pedidos franquicias | Franquicias → Dragon, reposición automática, OC a Dragon, ventas de locales, arqueos | 1 min | sync-franquicias-dragon.log, reposicion-franquicias-auto.log, sync-oc-dragon.log, sync-ventas-locales.log, sync-arqueos.log |
| MITO - Estados Tiendanube | Estados de los retiros en locales | 1 min | tn-estados.log |
| MITO - Sync pedidos venta | Pedidos de venta, cancelaciones, estados (7 días) | 15 min | sync-pedidos-venta.log |
| MITO - Sync pedidos venta completo | Lo mismo, todo | 06:30 | sync-pedidos-venta.log |
| MITO - Sync Tiendanube | Pedidos de la tienda web | 20 min | sync-tiendanube.log |
| MITO - Sync pedidos compra | Pedidos de compra, proveedores | 1 hora | sync-pedidos-compra.log |
| MITO - Sync equivalencias | Equivalencias | 07:00 | sync-equivalencias.log |
| MITO - Sync articulos | Maestro de artículos | 07:15 | sync-articulos.log |
| MITO - Sync fotos Tiendanube | Fotos de la tienda | 07:40 | sync-fotos-tiendanube.log |
| MITO - Remito bolsas web | Remito de bolsas web | 10:00 | remito-bolsas-web.log |

Cada una avisa a **Salud del sistema** al terminar. Si una no corre más, Salud la marca «Atrasado» y llega el aviso por Telegram.

---

## 6. Lo que NO hay que hacer

- **No renombrar la PC** ni el nodo de Tailscale a otro nombre.
- **No cambiarle la IP** (192.168.0.102) sin avisar.
- **No pasar el SQL local a modo mixto ni reiniciar SQL Server** en horario de trabajo: corta el Replicador de Dragon.
- **No escribir en el SQL** (ni el central ni el local). Solo lectura.
- **No pegar claves** del `.env` en chats, mails ni capturas.
- **No cerrar sesión de Windows** en la PC del puente (cerrar la sesión apaga las tareas; bloquear la pantalla está bien).
- **No usar Git Bash** para los comandos de Tailscale.

---

## 7. Historial de caídas (para reconocer el patrón)

| Fecha | Qué pasó | Cómo se arregló |
|---|---|---|
| 29–30/09/2026 | Alguien renombró la máquina en Tailscale | Volver al nombre `desktop-oa4gu6i` |
| 21–22/10/2026 | El Funnel dejó de publicarse (decía «on» pero no salía) | Tocar el nombre del nodo en la consola de Tailscale ([B](#b-re-publicar-el-funnel-de-tailscale) paso 4) |
| 22/10/2026 | «Connection is closed» en un servidor | Reinicio del puente; desde entonces reconecta solo |
| 11/11/2026 | DNS mal tipeado (`88.8.8.8`) | Corregir DNS ([G](#g-cambio-la-ip-o-el-dns)) |
| 01/12/2026 | Un celular tomó la IP de la PC; se rompió la repo diaria | IP fija .102 y servidor vinculado recreado |

Sumá acá cada caída nueva con fecha, síntoma y arreglo.

---

## 8. Para completar (quién tiene acceso)

| Acceso | Quién | Para qué |
|---|---|---|
| Usuario de Windows de la PC del puente | _completar_ | Sección D |
| Consola de Tailscale | _completar_ | Sección B paso 4 |
| Vercel (proyecto hub) | _completar_ | Token del puente, redeploy |
| Supabase (proyecto del hub) | _completar_ | Hash del token, claves |
| Router de la oficina | _completar_ | IP fija (sección G) |
| SQL Server central (M1T0O1) | _completar_ | Clave de `dwh_consultas`, servidores vinculados |
| Avisos de Telegram | Alejandro | Se cargan en Salud del sistema → Avisos |
