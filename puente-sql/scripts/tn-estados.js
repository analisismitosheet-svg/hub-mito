/**
 * Circuito de estados de Tiendanube para los pedidos web que RETIRAN EN UN LOCAL.
 * Pedido del usuario, 03/12/2026 (sin el paso «Empaquetada» desde la misma tarde):
 *   factura en Dragon (PV 39)                           -> «En preparación»     (IN_PREPARATION)
 *   lo escanea un transportista (o el depósito central) -> «En traslado»        (TN_ESTADO_TRASLADO)
 *   lo recibe el local destino (RECIBIDO)               -> «Listo para retirar» (READY_FOR_PICKUP)
 *   el local lo marca retirado en Transporte            -> «Entregado»          (DELIVERED)
 *                                                          (bultos.retirado_en, pantalla «Retiro bultos web»)
 * El escaneo en 9 de Julio (usuario de local) no mueve el estado: solo queda como último evento.
 * Retiro en 9 de Julio (no viaja; pedido del usuario 04/12): la factura en Dragon ya lo deja
 * «Listo para retirar»; retirado en Transporte -> Entregado.
 *
 * Envíos por MiPack (pedido del usuario 07/12/2026; antes se marcaban a mano en Tiendanube).
 * Igual que E-Pick (09/12: «tiene que funcionar como E-Pick»), que hace UNPACKED -> PACKED -> DISPATCHED
 * -> DELIVERED y nunca usa IN_PREPARATION:
 *   factura en Dragon (PV 39)                               -> «Empaquetado» (PACKED)
 *   9 de Julio escanea el membrete al entregárselo a MiPack -> «Enviado»     (DISPATCHED)
 * El membrete MiPack sale del hub con QR 9DEJU2-WEB<pedido>-9DEJU2-SI (no viaja por Transporte).
 * «Entregado» no se sabe (MiPack no avisa): si alguien lo marca a mano en Tiendanube, se respeta.
 * En el hub van con base MIPACK; niveles 0 sin factura · 1 empaquetado · 3 enviado · 4 entregado.
 *
 *   node scripts/tn-estados.js             mueve los estados (tarea «MITO - Estados Tiendanube», cada 1 min)
 *   node scripts/tn-estados.js --simular   solo muestra lo que haría, no toca Tiendanube
 *   node scripts/tn-estados.js --pedido=N  solo ese pedido, sin mirar la memoria (botón «Actualizar estado
 *                                          en Tienda Nube» de la app Transporte, por el puente). La última
 *                                          línea dice qué pasó: «OK #N: …» o «ERROR: …».
 *
 * Solo avanza: nunca vuelve un pedido atrás (si alguien lo adelantó a mano, se respeta).
 * No avisa al cliente (PATCH solo del estado, sin notify_customer).
 * El bulto se reconoce por el QR del membrete del hub: 9DEJU2-WEB<pedido>-<base>-SI
 * (en Transporte queda nro_interno = WEB<pedido>).
 *
 * Configuración (puente-sql/.env):
 *   TN_HUB_TOKEN, TN_STORE_ID          app «acceso hub mito» (con permiso de escritura)
 *   TRANSPORTE_URL, TRANSPORTE_SERVICE_KEY   base de la app de Transporte (solo se lee)
 *   TN_ESTADO_TRASLADO                 valor de la API para «En traslado» (sin él, ese paso se saltea)
 *   TN_DRAGON_BASE                     default DRAGONFISH_9DEJUL2
 *   PUENTE_TOKEN (+ SUPABASE_URL del hub)  para subir los estados al hub (RPC tn_estados_sync_lote)
 * Estado: data/tn-estados.json · Log: data/tn-estados.log
 */

// Las corridas de un solo pedido (botón del hub) no cuentan para Salud del sistema
if (!process.argv.some((a) => a.startsWith('--pedido'))) require('./latido')('tn-estados')
const fs = require('fs')
const path = require('path')

const RAIZ = path.join(__dirname, '..')
const LOG = path.join(RAIZ, 'data', 'tn-estados.log')
const CACHE = path.join(RAIZ, 'data', 'tn-estados.json')
const LOCK = path.join(RAIZ, 'data', 'tn-estados.lock')
const DIAS = 21
const SIMULAR = process.argv.includes('--simular')
const PEDIDO = (() => {
  const a = process.argv.find((x) => x.startsWith('--pedido='))
  const n = a ? Number(a.slice('--pedido='.length)) : null
  return n && Number.isInteger(n) && n > 0 ? n : null
})()
const NOMBRE_NIVEL = { 0: 'Por empaquetar', 1: 'En preparación', 2: 'En traslado', 3: 'Listo para retirar', 4: 'Entregado' }
const NOMBRE_NIVEL_ENVIO = { 0: 'Por empaquetar', 1: 'Empaquetado', 3: 'Enviado', 4: 'Entregado' }
const ORIGEN = '9DEJU2'
const MIPACK = 'MIPACK' // «base» con la que van al hub los envíos por MiPack (no es una base de Transporte)
const esMiPack = (opcion) => /mi ?pack/i.test(opcion ?? '')

function leerEnv(archivo) {
  const out = {}
  try {
    for (const linea of fs.readFileSync(archivo, 'utf8').split(/\r?\n/)) {
      const m = linea.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  } catch {
    /* opcional */
  }
  return out
}
const envPuente = leerEnv(path.join(RAIZ, '.env'))
const envHub = leerEnv(path.join(RAIZ, '..', '.env'))
const cfg = (k) => process.env[k] ?? envPuente[k]
const SUPABASE_URL = cfg('SUPABASE_URL') ?? envHub.VITE_SUPABASE_URL
const RPC_KEY = (cfg('SUPABASE_SERVICE_ROLE_KEY') ?? envHub.SUPABASE_SERVICE_ROLE_KEY) || (cfg('SUPABASE_ANON_KEY') ?? envHub.VITE_SUPABASE_ANON_KEY)

const TN_TOKEN = cfg('TN_HUB_TOKEN')
const TN_STORE = cfg('TN_STORE_ID')
const TN_UA = cfg('TN_USER_AGENT') || 'Hub MITO'
const TRASLADO = (cfg('TN_ESTADO_TRASLADO') || '').trim().toUpperCase() || null

function anotar(texto) {
  const linea = `${new Date().toLocaleString('sv-SE')}  ${SIMULAR ? '[simulación] ' : ''}${texto}`
  console.log(linea)
  if (SIMULAR) return
  try {
    fs.mkdirSync(path.dirname(LOG), { recursive: true })
    fs.appendFileSync(LOG, linea + '\n')
  } catch {
    /* sin log en disco */
  }
}
const esperar = (ms) => new Promise((r) => setTimeout(r, ms))

// Mismos locales que src/lib/localesRetiroWeb.ts (por el nombre de la opción de envío)
const LOCALES = [
  [/9 de julio/i, '9DEJU2'],
  [/nuevo centro/i, 'NCEND2'],
  [/lugones/i, 'LIBED'],
  [/rivera/i, 'RIVED'],
  [/ruta 9/i, 'R9D'],
  [/jockey/i, 'ESPID'],
  [/carlos paz/i, 'VCPD'],
]
const baseDe = (opcion) => LOCALES.find(([re]) => re.test(opcion ?? ''))?.[1] ?? null

// Orden del circuito (solo se avanza):
// 0 sin factura · 1 en preparación · 2 en traslado · 3 listo para retirar · 4 entregado
// PACKED (si alguien lo marcó a mano) cuenta como «en preparación»: el transportista lo lleva a «en traslado».
const NIVEL = { UNPACKED: 0, IN_PREPARATION: 1, PACKED: 1, READY_FOR_PICKUP: 3, DELIVERED: 4 }
if (TRASLADO) NIVEL[TRASLADO] = 2
const ESTADO_DE = { 1: 'IN_PREPARATION', 2: TRASLADO, 3: 'READY_FOR_PICKUP', 4: 'DELIVERED' }
// Envíos (MiPack), como E-Pick: no hay traslado ni retiro; «enviado» ocupa el nivel 3 (barra llena en el hub).
// IN_PREPARATION no es un paso de E-Pick: cuenta como «por empaquetar» y la factura lo lleva a PACKED.
const NIVEL_ENVIO = { UNPACKED: 0, IN_PREPARATION: 0, PACKED: 1, DISPATCHED: 3, DELIVERED: 4 }
const ESTADO_ENVIO = { 1: 'PACKED', 3: 'DISPATCHED', 4: 'DELIVERED' }
// Versión del circuito de envíos guardada en la caché: si cambia, se vuelven a revisar los envíos
const VERSION_ENVIO = 2
const nivelDe = (status, envio = false) => {
  const s = String(status ?? '').toUpperCase()
  if (envio) {
    if (s in NIVEL_ENVIO) return NIVEL_ENVIO[s]
    anotar(`  estado desconocido de Tiendanube en un envío: ${s}`)
    return 3
  }
  if (s in NIVEL) return NIVEL[s]
  // Estado que no conocemos (seguramente el de «en traslado»): no se lo pisa hacia atrás
  anotar(`  estado desconocido de Tiendanube: ${s} (si es «en traslado», ponerlo en TN_ESTADO_TRASLADO)`)
  return 2
}

/** Sube los estados al hub (Ventas web > Cruce con Dragon, columna «Estado en Tiendanube») */
async function subirHub(filas, cambios, eventos) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/tn_estados_sync_lote`, {
    method: 'POST',
    headers: { apikey: RPC_KEY, Authorization: `Bearer ${RPC_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_token: cfg('PUENTE_TOKEN'), p_filas: filas, p_cambios: cambios, p_eventos: eventos }),
  })
  if (!r.ok) throw new Error(`hub tn_estados_sync_lote: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`)
}

/* ---------------- Tiendanube ---------------- */
async function tn(metodo, ruta, { params, cuerpo } = {}) {
  const url = `https://api.tiendanube.com/v1/${TN_STORE}${ruta}${params ? `?${new URLSearchParams(params)}` : ''}`
  for (let intento = 0; intento < 6; intento++) {
    const r = await fetch(url, {
      method: metodo,
      headers: { Authentication: `bearer ${TN_TOKEN}`, 'User-Agent': TN_UA, 'Content-Type': 'application/json' },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    })
    if (r.status === 429) { await esperar(1500); continue }
    const quedan = Number(r.headers.get('x-rate-limit-remaining'))
    if (Number.isFinite(quedan) && quedan < 5) await esperar(2500)
    const texto = await r.text()
    let json = null
    try { json = texto ? JSON.parse(texto) : null } catch { /* texto plano */ }
    // Listado sin resultados en esa página
    if (r.status === 404 && metodo === 'GET' && params?.page) return []
    if (!r.ok) throw new Error(`Tiendanube ${metodo} ${ruta} -> ${r.status} ${texto.slice(0, 200)}`)
    return json
  }
  throw new Error(`Tiendanube ${ruta}: demasiados 429`)
}

/** Pedidos pagados de los últimos DIAS días que retiran en un local (9 de Julio incluido) o van por MiPack */
async function pedidosCircuito() {
  const desde = new Date(Date.now() - DIAS * 86400000).toISOString()
  const out = []
  for (let page = 1; page < 30; page++) {
    const filas = await tn('GET', '/orders', { params: { payment_status: 'paid', created_at_min: desde, per_page: 200, page } })
    if (!Array.isArray(filas) || filas.length === 0) break
    for (const o of filas) {
      if (o.status === 'cancelled') continue
      const opcion = typeof o.shipping_option === 'string' ? o.shipping_option : o.shipping_option?.name
      const envio = o.shipping_pickup_type !== 'pickup'
      const base = envio ? (esMiPack(opcion) ? MIPACK : null) : baseDe(opcion)
      if (!base) continue
      out.push({ id: o.id, numero: Number(o.number), base, envio, pago: String(o.gateway_id ?? '').trim() || null, pagadoAt: o.paid_at ? new Date(o.paid_at).toISOString() : null })
    }
    if (filas.length < 200) break
  }
  return out
}

/* ---------------- Dragon: ¿tiene factura? ---------------- */
async function facturados(pedidos) {
  const base = cfg('TN_DRAGON_BASE') || 'DRAGONFISH_9DEJUL2'
  if (!/^[A-Z0-9_]+$/i.test(base)) throw new Error('TN_DRAGON_BASE inválida')
  const desde = new Date(Date.now() - (DIAS + 3) * 86400000).toLocaleDateString('sv-SE')
  const sql = require('mssql/msnodesqlv8')
  const [h2, p2] = String(cfg('SQL2_SERVER') || 'localhost').split(':')
  const pool = await new sql.ConnectionPool({
    connectionString:
      `Driver={${cfg('SQL2_ODBC_DRIVER') || 'ODBC Driver 18 for SQL Server'}};Server=${p2 ? `${h2},${p2}` : h2};` +
      `Database=${base};Trusted_Connection=yes;TrustServerCertificate=yes;ApplicationIntent=ReadOnly;`,
    requestTimeout: 60_000,
  }).connect()
  let ops, facts
  try {
    ops = (await pool.request().input('desde', sql.Date, desde).query(`
      SELECT LTRIM(RTRIM(NUMERO)) AS pedido, CAST(ZADSFW AS varchar(max)) AS z
      FROM ZooLogic.OPECOM WITH (NOLOCK)
      WHERE RTRIM(ECOMMERCE) LIKE 'TN%' AND FECHA >= @desde`)).recordset
    facts = (await pool.request().input('desde', sql.Date, desde).query(`
      SELECT RTRIM(CAST(C.FOBS AS varchar(400))) AS obs, RTRIM(C.FLETRA) AS letra, C.FNUMCOMP AS numero,
             CONVERT(varchar(10), C.FFCH, 120) AS fecha, RTRIM(C.HALTAFW) AS hora,
             (SELECT MIN(D.AFENUMCOM) FROM ZooLogic.COMPROBANTEVDET D WITH (NOLOCK)
               WHERE D.CODIGO = C.CODIGO AND D.AFETIPOCOM = 11 AND D.AFEPTOVEN = 1) AS remito
      FROM ZooLogic.COMPROBANTEV C WITH (NOLOCK)
      WHERE C.FFCH >= @desde AND C.FACTTIPO = 27 AND C.FPTOVEN = 39 AND ISNULL(C.ANULADO, 0) = 0`)).recordset
  } finally {
    await pool.close().catch(() => undefined)
  }
  const remitoDe = new Map()
  for (const o of ops) {
    const m = String(o.z ?? '').match(/R 0001-(\d{8})/)
    if (m) remitoDe.set(Number(o.pedido), Number(m[1]))
  }
  // Hora de la factura (Córdoba, UTC-3) por remito y por número de operación del pago
  const cuando = (f) => (/^\d{2}:\d{2}(:\d{2})?$/.test(f.hora ?? '') ? `${f.fecha}T${f.hora.length === 5 ? f.hora + ':00' : f.hora}-03:00` : `${f.fecha}T12:00:00-03:00`)
  const porRemito = new Map()
  const porPago = new Map()
  const dato = (f) => ({ at: cuando(f), comp: `F ${f.letra ?? ''} 0039-${String(f.numero ?? '').padStart(8, '0')}` })
  for (const f of facts) {
    if (f.remito) porRemito.set(Number(f.remito), dato(f))
    for (const t of String(f.obs ?? '').split(/\s+/)) if (/^(\d{8}|\d{12})$/.test(t)) porPago.set(t, dato(f))
  }
  const out = new Map() // pedido -> { at: hora de la factura, comp }
  for (const p of pedidos) {
    const at = porRemito.get(remitoDe.get(p.numero)) ?? (p.pago ? porPago.get(p.pago) : undefined)
    if (at) out.set(p.numero, at)
  }
  return out
}

/* ---------------- Transporte: escaneos de los bultos WEB ---------------- */
async function escaneos(mipack = new Set()) {
  const url = cfg('TRANSPORTE_URL')
  const key = cfg('TRANSPORTE_SERVICE_KEY')
  if (!url || !key) throw new Error('Falta TRANSPORTE_URL / TRANSPORTE_SERVICE_KEY en puente-sql/.env')
  const h = { apikey: key, Authorization: `Bearer ${key}` }
  const get = async (q) => {
    const r = await fetch(`${url.replace(/\/$/, '')}/rest/v1/${q}`, { headers: h })
    if (!r.ok) throw new Error(`Transporte ${r.status}: ${(await r.text()).slice(0, 200)}`)
    return r.json()
  }
  const desde = new Date(Date.now() - DIAS * 86400000).toISOString()
  // retirado_en: lo marca el local en Transporte cuando el cliente se lo lleva (si la columna todavía no existe, sin él)
  const sel = 'codigo,nro_interno,estado,destino_base_id'
  const filtro = `origen_base_id=eq.${ORIGEN}&nro_interno=like.WEB*&created_at=gte.${desde}`
  const bultos = await get(`bultos?select=${sel},retirado_en,retirado_por&${filtro}`)
    .catch((e) => (/retirado_/.test(e.message) ? get(`bultos?select=${sel}&${filtro}`) : Promise.reject(e)))
  const nivel = new Map() // pedido -> { nivel: 0 solo escaneo 9 de Julio / 2 en traslado / 3 recibido / 4 retirado, ultimo: {evento, quien, at}, eventos: [...] }
  if (bultos.length === 0) return nivel
  const usuarios = new Map((await get('usuarios?select=id,rol,nombre')).map((u) => [u.id, u]))
  const sumar = (n, v, ev) => {
    const x = nivel.get(n) ?? { nivel: 0, ultimo: null, eventos: [] }
    x.nivel = Math.max(x.nivel, v)
    if (ev && (!x.ultimo || ev.at > x.ultimo.at)) x.ultimo = ev
    if (ev?.at) x.eventos.push({ ...ev, nivel: v || null })
    nivel.set(n, x)
  }
  const pedidoDe = new Map()
  const en9 = new Set() // bultos que retiran en 9 de Julio (no viajan)
  for (const b of bultos) {
    const n = Number(String(b.nro_interno).replace(/^WEB/i, ''))
    if (!Number.isFinite(n) || n <= 0) continue
    pedidoDe.set(b.codigo, n)
    if (b.destino_base_id === ORIGEN) en9.add(b.codigo)
    sumar(n, b.estado === 'RECIBIDO' || en9.has(b.codigo) ? 3 : 0, null)
    // MiPack: si alguien lo marca retirado en Transporte es que se lo llevó MiPack (enviado, no entregado)
    if (b.retirado_en && mipack.has(n)) {
      sumar(n, 3, { evento: 'Entregado a MiPack', quien: usuarios.get(b.retirado_por)?.nombre ?? null, at: new Date(b.retirado_en).toISOString() })
    } else if (b.retirado_en) {
      sumar(n, 4, { evento: 'Retirado por el cliente', quien: usuarios.get(b.retirado_por)?.nombre ?? null, at: new Date(b.retirado_en).toISOString() })
    }
  }
  const codigos = [...pedidoDe.keys()]
  for (let i = 0; i < codigos.length; i += 40) {
    const lista = codigos.slice(i, i + 40).map((c) => `"${c.replace(/"/g, '')}"`).join(',')
    const hist = await get(`bultos_historial?select=codigo,estado,usuario_registro_id,registrado_en&codigo=in.(${encodeURIComponent(lista)})`)
    for (const x of hist) {
      const n = pedidoDe.get(x.codigo)
      const u = usuarios.get(x.usuario_registro_id)
      // El escaneo en 9 de Julio (usuario de local) no mueve el estado (nivel 0), solo queda como último evento.
      // Si retira en 9 de Julio no viaja: cualquier escaneo lo deja listo para retirar.
      const v = en9.has(x.codigo) || x.estado === 'RECIBIDO' ? 3 : u?.rol === 'TRANSPORTISTA' || u?.rol === 'CENTRAL' ? 2 : 0
      // MiPack: el escaneo en 9 de Julio es cuando se lo entregan a MiPack -> enviado (nivel 3)
      const evento = mipack.has(n) ? 'Entregado a MiPack' : en9.has(x.codigo) ? 'Escaneo 9 de Julio (listo para retirar)' : v === 3 ? 'Recibido en el local' : v === 2 ? 'Escaneo transporte' : 'Escaneo 9 de Julio'
      sumar(n, v, { evento, quien: u?.nombre ?? null, at: x.registrado_en ? new Date(x.registrado_en).toISOString() : null })
    }
  }
  return nivel
}

/* ---------------- Circuito ---------------- */
/** PATCH del estado. Si Tiendanube no deja saltar directo (p. ej. de «por empaquetar» a «en traslado»),
 *  pasa por los estados intermedios (IN_PREPARATION, PACKED) y vuelve a intentar. */
async function pasarA(orderId, fo, estado, envio = false) {
  const ruta = `/orders/${orderId}/fulfillment-orders/${fo.id}`
  try {
    await tn('PATCH', ruta, { cuerpo: { status: estado } })
  } catch (e) {
    // Cadena de Tiendanube (el «en traslado» va antes de READY_FOR_PICKUP y no se usa de intermedio).
    // En los envíos: ... PACKED -> DISPATCHED -> DELIVERED (así lo hace el panel al «marcar como enviado»).
    const orden = envio
      ? ['UNPACKED', 'PACKED', 'DISPATCHED', 'DELIVERED']
      : ['UNPACKED', 'IN_PREPARATION', 'PACKED', 'READY_FOR_PICKUP', 'DELIVERED']
    const desde = orden.indexOf(String(fo.status ?? '').toUpperCase())
    const hasta = orden.includes(estado) ? orden.indexOf(estado) : orden.indexOf(envio ? 'DISPATCHED' : 'READY_FOR_PICKUP')
    const intermedios = desde < 0 || estado === 'IN_PREPARATION' ? [] : orden.slice(desde + 1, hasta).filter((x) => x !== estado)
    if (intermedios.length === 0) throw e
    anotar(`  #${orderId}: no deja pasar directo a ${estado} (${e.message.slice(0, 120)}); paso por ${intermedios.join(' → ')}`)
    for (const s of intermedios) await tn('PATCH', ruta, { cuerpo: { status: s } })
    await tn('PATCH', ruta, { cuerpo: { status: estado } })
  }
}
function leerCache() {
  try { return JSON.parse(fs.readFileSync(CACHE, 'utf8')) } catch { return {} }
}

async function main() {
  if (!TN_TOKEN || !/^\d+$/.test(TN_STORE ?? '')) throw new Error('Falta TN_HUB_TOKEN / TN_STORE_ID')
  const t0 = Date.now()
  const cache = leerCache()

  const todos = await pedidosCircuito()
  const pedidos = PEDIDO ? todos.filter((p) => p.numero === PEDIDO) : todos
  if (PEDIDO && pedidos.length === 0) {
    // No es un retiro en un local ni un envío MiPack (o no está pagado, está cancelado o es de hace más de DIAS días)
    anotar(`OK #${PEDIDO}: no es un retiro en un local ni un envío MiPack pagado de los últimos ${DIAS} días; su estado no se mueve automáticamente`)
    return
  }
  let antesPedido = null // nivel que tenía en Tiendanube el pedido del botón
  const mipack = new Set(pedidos.filter((p) => p.base === MIPACK).map((p) => p.numero))
  const [conFactura, nivelTransporte] = await Promise.all([facturados(pedidos), escaneos(mipack)])
  const filasHub = []
  const eventosHub = []

  let cambios = 0
  let errores = 0
  for (const p of pedidos) {
    const tr = nivelTransporte.get(p.numero)
    const facturaAt = conFactura.get(p.numero) ?? null
    // Factura: En preparación si viaja a otro local, Empaquetado si va por MiPack; si retira en 9 de Julio, ya queda listo para retirar
    const nivelFactura = p.base === ORIGEN ? 3 : 1
    // MiPack: Transporte llega como mucho a «enviado» (3); «entregado» solo a mano en Tiendanube.
    // Un traslado (nivel 2, p. ej. el bulto viaja a otro local) no es «enviado»: queda empaquetado (1).
    const nivelTr = p.envio ? (Math.min(tr?.nivel ?? 0, 3) === 2 ? 1 : Math.min(tr?.nivel ?? 0, 3)) : tr?.nivel ?? 0
    let meta = Math.max(facturaAt ? nivelFactura : 0, nivelTr)
    if (meta === 2 && !TRASLADO) meta = 1 // falta saber cómo se llama «en traslado» en la API
    const nivelFo = (status) => nivelDe(status, p.envio)
    const estadoDe = p.envio ? ESTADO_ENVIO : ESTADO_DE
    // Último paso que vio el circuito (escaneo de Transporte o la factura)
    const ultimo = tr?.ultimo ?? (facturaAt ? { evento: 'Factura Dragon', quien: null, at: new Date(facturaAt.at).toISOString() } : null)
    // Movimientos del pedido (Ventas web › Cruce con Dragon, detalle del pedido)
    const evs = []
    if (p.pagadoAt) evs.push({ at: p.pagadoAt, evento: 'Pago acreditado', nivel: null, quien: null, detalle: null })
    if (facturaAt) evs.push({ at: new Date(facturaAt.at).toISOString(), evento: 'Factura Dragon', nivel: nivelFactura, quien: null, detalle: facturaAt.comp })
    for (const e of tr?.eventos ?? []) evs.push({ at: e.at, evento: e.evento, nivel: e.nivel, quien: e.quien, detalle: null })
    const fila = (nivel, aMano, manoAt) => {
      // Desde cuándo está en ese nivel: el primer evento que lo llevó ahí (o cuándo se vio marcado a mano)
      const primero = evs.filter((e) => e.nivel === nivel).sort((a, b) => a.at.localeCompare(b.at))[0]
      const desde = aMano ? manoAt ?? null : nivel === 0 ? p.pagadoAt : primero?.at ?? null
      if (aMano && manoAt) evs.push({ at: manoAt, evento: 'Marcado en Tiendanube', nivel, quien: null, detalle: null })
      for (const e of evs) eventosHub.push({ pedido: p.numero, ...e })
      filasHub.push({
        pedido: p.numero, base: p.base, nivel, desde,
        evento: aMano ? 'Marcado en Tiendanube' : ultimo?.evento ?? null,
        quien: aMano ? null : ultimo?.quien ?? null,
        evento_at: aMano ? manoAt ?? null : ultimo?.at ?? null,
      })
    }
    const c = cache[p.id]
    // (los marcados a mano de antes del 03/12 no tienen manoAt: se vuelven a leer una vez para tomar la fecha)
    const sinFecha = (c && c.nivel > meta && c.manoAt === undefined) || (p.envio && c && c.v !== VERSION_ENVIO)
    if (!PEDIDO && (meta === 0 || (c && c.nivel >= meta && !sinFecha))) { fila(Math.max(meta, c?.nivel ?? 0), !!c && c.nivel > meta, c?.manoAt); continue }

    try {
      const fos = await tn('GET', `/orders/${p.id}/fulfillment-orders`)
      let visto = meta
      let manoHist = null // cuándo Tiendanube llegó a ese nivel (status_history), para los marcados a mano
      for (const fo of Array.isArray(fos) ? fos : []) {
        for (const h of fo.status_history ?? []) {
          const nh = (p.envio ? NIVEL_ENVIO : NIVEL)[String(h.to_status ?? '').toUpperCase()]
          const at = h.happened_at ? new Date(h.happened_at).toISOString() : null
          if (nh != null && nh > meta && at && (!manoHist || nh > manoHist.n || (nh === manoHist.n && at < manoHist.at))) manoHist = { n: nh, at }
        }
        if (PEDIDO) antesPedido = Math.max(antesPedido ?? 0, Math.min(nivelFo(fo.status), 4))
        visto = Math.max(visto, Math.min(nivelFo(fo.status), 4))
        if (nivelFo(fo.status) >= meta) continue
        const estado = estadoDe[meta]
        if (SIMULAR) {
          anotar(`  #${p.numero} → ${p.base}: ${fo.status} → ${estado}`)
        } else {
          await pasarA(p.id, fo, estado, p.envio)
          anotar(`  #${p.numero} → ${p.base}: ${fo.status} → ${estado}`)
        }
        cambios++
      }
      const manoAt = visto > meta ? c?.manoAt ?? manoHist?.at ?? new Date().toISOString() : undefined
      if (!SIMULAR) cache[p.id] = { numero: p.numero, nivel: visto, at: new Date().toISOString(), manoAt: manoAt ?? null, ...(p.envio ? { v: VERSION_ENVIO } : {}) }
      fila(visto, visto > meta, manoAt)
    } catch (e) {
      errores++
      anotar(`  ERROR #${p.numero}: ${e.message}`)
      delete cache[p.id]
      fila(meta, false)
    }
  }

  if (!SIMULAR) {
    // Se olvidan los pedidos que ya salieron de la ventana
    if (!PEDIDO) {
      const vigentes = new Set(pedidos.map((p) => String(p.id)))
      for (const id of Object.keys(cache)) if (!vigentes.has(id)) delete cache[id]
    }
    fs.mkdirSync(path.dirname(CACHE), { recursive: true })
    fs.writeFileSync(CACHE, JSON.stringify(cache))
    // Con --pedido no se sube: tn_estados_sync_lote reemplaza la ventana completa y borraría los demás
    // pedidos del hub; la tarea de 1 min lo sube en la pasada siguiente.
    if (PEDIDO) { /* nada */ } else if (cfg('PUENTE_TOKEN') && SUPABASE_URL) await subirHub(filasHub, cambios, eventosHub)
    else anotar('  sin PUENTE_TOKEN / SUPABASE_URL: no se sube al hub')
  }
  if (PEDIDO) {
    const f = filasHub[0]
    const nombres = pedidos[0]?.envio ? NOMBRE_NIVEL_ENVIO : NOMBRE_NIVEL
    const ahora = f ? nombres[f.nivel] ?? `nivel ${f.nivel}` : '—'
    if (errores) { anotar(`ERROR: no se pudo actualizar el pedido #${PEDIDO} en Tiendanube`); process.exitCode = 1; return }
    const texto = cambios
      ? `pasó de «${nombres[antesPedido] ?? 'otro estado'}» a «${ahora}» en Tiendanube`
      : `ya estaba en «${ahora}» en Tiendanube (no hay un paso nuevo para avanzar)`
    anotar(`OK #${PEDIDO}: ${texto}`)
    return
  }
  const linea = `${pedidos.length - mipack.size} retiros en locales y ${mipack.size} envíos MiPack, ${conFactura.size} facturados, ${nivelTransporte.size} escaneados en Transporte; ${cambios} cambios${errores ? `, ${errores} errores` : ''}; ${((Date.now() - t0) / 1000).toFixed(1)} s`
  if (errores) { anotar(`ERROR: ${linea}`); process.exitCode = 1 } else if (cambios || SIMULAR) anotar(`OK ${linea}`)
  else console.log(`OK ${linea}`)
}

// Una corrida a la vez (la tarea de 1 min y el botón «Actualizar ahora» del hub)
async function conCandado(fn) {
  // El botón de un pedido espera hasta 40 s a que termine la tarea de 1 min (no se la saltea)
  for (let i = 0; ; i++) {
    let ocupado = false
    try { ocupado = Date.now() - fs.statSync(LOCK).mtimeMs < 5 * 60_000 } catch { /* sin candado */ }
    if (!ocupado) break
    if (!PEDIDO) { console.log('OK otra corrida en curso'); return }
    if (i >= 40) { anotar('ERROR: el circuito de estados está ocupado, probá de nuevo en un minuto'); process.exitCode = 1; return }
    await esperar(1000)
  }
  fs.mkdirSync(path.dirname(LOCK), { recursive: true })
  fs.writeFileSync(LOCK, String(process.pid))
  return fn().finally(() => { try { fs.unlinkSync(LOCK) } catch { /* ya no está */ } })
}

;(SIMULAR ? main() : conCandado(main)).catch((e) => {
  anotar(`ERROR ${e.message}`)
  process.exit(1)
})
