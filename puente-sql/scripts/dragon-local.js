// Cliente de la API REST de Dragonfish de un LOCAL (9 de Julio, Nuevo Centro…).
// Separado a propósito de dragon.js (producción de MITO, blindado): acá nunca se usan las variables DRAGON_API_*.
//
// Datos en puente-sql/.env, por local (ej. LOCAL = 9DJ):
//   DRAGON_9DJ_URL        http://100.74.121.12:8009/api.Dragonfish
//   DRAGON_9DJ_IDCLIENTE  cliente de API del local (9 de Julio: APPFACTURA)
//   DRAGON_9DJ_AUTH       clave privada de ese cliente
//   DRAGON_9DJ_USUARIO    usuario de Dragon
//   DRAGON_9DJ_PASSWORD   contraseña de ese usuario
//   DRAGON_9DJ_BASE       base (9DEJUL2)
//
// Una caja = un servicio REST (la API no deja elegir la caja por factura: usa la «caja activa» del servicio).
// Otra caja del mismo local: DRAGON_9DJ_C2_URL (obligatoria) y, si cambian, DRAGON_9DJ_C2_IDCLIENTE/_AUTH/_USUARIO/
// _PASSWORD/_BASE; lo que falte se toma del servicio principal (DRAGON_9DJ_*). Se llama con local = '9DJ_C2'.
//
// Token (formato Zoo Logic): JWT HS256 firmado con la clave privada, payload
// { usuario: USUARIO en mayúsculas, password: HMAC-SHA256(PASSWORD, CLAVE) en hex, ambos en mayúsculas, exp }.
// POST /Autenticar lo valida (responde 200 sin cuerpo) y ese mismo JWT va en Authorization.
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const ENV = {}
for (const l of fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split(/\r?\n/)) {
  const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
  if (m) ENV[m[1]] = m[2].replace(/^["']|["']$/g, '').trim()
}
const cfg = (k) => (process.env[k] ?? ENV[k] ?? '').trim()

/** Locales con servicio REST. Solo se puede llamar a estos. */
const LOCALES = {
  '9DJ': { nombre: '9 de Julio' },
  NC: { nombre: 'Nuevo Centro' },
}

/** '9DJ' -> { base: '9DJ' } · '9DJ_C2' -> { base: '9DJ', caja: 2 } */
function partes(local) {
  const m = /^([A-Z0-9]+?)(?:_C(\d{1,3}))?$/.exec(String(local || '').toUpperCase())
  return m ? { base: m[1], caja: m[2] ? Number(m[2]) : null } : { base: '', caja: null }
}

function datos(local) {
  const L = String(local || '').toUpperCase()
  const { base, caja } = partes(L)
  if (!LOCALES[base]) throw new Error(`Local sin servicio REST: ${local}`)
  // La URL de otra caja nunca se hereda: sin ella la factura saldría por la caja del servicio principal
  const de = (k) => (caja ? cfg(`DRAGON_${L}_${k}`) || cfg(`DRAGON_${base}_${k}`) : cfg(`DRAGON_${L}_${k}`))
  const d = {
    local: L,
    url: cfg(`DRAGON_${L}_URL`).replace(/\/$/, ''),
    id: de('IDCLIENTE').toUpperCase(),
    clave: de('AUTH'),
    usuario: de('USUARIO').toUpperCase(),
    pass: de('PASSWORD'),
    base: de('BASE'),
  }
  const faltan = ['url', 'id', 'clave', 'usuario', 'pass'].filter((k) => !d[k])
  if (faltan.length) throw new Error(`Faltan datos de ${L} en puente-sql/.env: ${faltan.join(', ')}`)
  // Blindaje: nunca la URL de producción de MITO
  if (/192\.168\.0\.222:8015/.test(d.url)) throw new Error('dragon-local no puede apuntar al servicio de MITO')
  return d
}

const b64u = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
function firmar(d, segundos = 3600) {
  const cab = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const pass = crypto.createHmac('sha256', d.clave.toUpperCase()).update(d.pass.toUpperCase()).digest('hex')
  const cuerpo = b64u(JSON.stringify({ usuario: d.usuario, password: pass, exp: Math.floor(Date.now() / 1000) + segundos }))
  return `${cab}.${cuerpo}.${b64u(crypto.createHmac('sha256', d.clave).update(`${cab}.${cuerpo}`).digest())}`
}

const tokens = new Map() // local -> { jwt, vence }
async function token(d) {
  const t = tokens.get(d.local)
  if (t && t.vence > Date.now()) return t.jwt
  const jwt = firmar(d)
  const r = await fetch(`${d.url}/Autenticar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ IdCliente: d.id, JWToken: jwt }),
    signal: AbortSignal.timeout(20_000),
  })
  if (!r.ok) throw new Error(`Autenticar ${d.local}: ${r.status} ${(r.headers.get('InformacionAdicional') || r.statusText).split('\\r\\n')[0]}`)
  tokens.set(d.local, { jwt, vence: Date.now() + 50 * 60_000 })
  return jwt
}

/** Llama a la API del local. Devuelve { ok, status, json, texto, info }. */
async function llamar(local, metodo, ruta, cuerpo) {
  const d = datos(local)
  const headers = { IdCliente: d.id, Authorization: await token(d) }
  if (d.base) headers.BaseDeDatos = d.base
  if (cuerpo !== undefined) headers['Content-Type'] = 'application/json'
  const r = await fetch(`${d.url}/${String(ruta).replace(/^\//, '')}`, {
    method: metodo,
    headers,
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(60_000),
  })
  const texto = await r.text()
  let json = null
  try { json = JSON.parse(texto) } catch { /* no era JSON */ }
  return { ok: r.ok, status: r.status, json, texto, info: r.headers.get('InformacionAdicional') || '' }
}

/** Cajas extra con servicio propio configurado (DRAGON_<LOCAL>_C<N>_URL), de menor a mayor. */
function cajasExtra(local) {
  const L = String(local || '').toUpperCase()
  const re = new RegExp(`^DRAGON_${L}_C(\\d{1,3})_URL$`)
  const n = new Set()
  for (const k of [...Object.keys(ENV), ...Object.keys(process.env)]) {
    const m = re.exec(k)
    if (m && cfg(k)) n.add(Number(m[1]))
  }
  return [...n].sort((a, b) => a - b)
}

/** '2026-12-09' -> '/Date(ms-0300)/' (medianoche de Argentina), formato de fecha de WCF */
function fechaWcf(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  return `/Date(${Date.UTC(y, m - 1, d, 3)}-0300)/`
}

/** Datos fiscales del local para el PDF (opcionales, en .env: DRAGON_9DJ_RAZON, _CUIT, _DOMICILIO, _IVA, _IIBB, _INICIO). */
function emisor(local) {
  const L = partes(String(local || '')).base
  const e = { razon: cfg(`DRAGON_${L}_RAZON`), cuit: cfg(`DRAGON_${L}_CUIT`), domicilio: cfg(`DRAGON_${L}_DOMICILIO`), iva: cfg(`DRAGON_${L}_IVA`), iibb: cfg(`DRAGON_${L}_IIBB`), inicio: cfg(`DRAGON_${L}_INICIO`) }
  return e.razon || e.cuit ? e : null
}

module.exports = { LOCALES, llamar, fechaWcf, emisor, cajasExtra }
