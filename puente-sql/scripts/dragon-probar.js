// Prueba de conexión con la API REST de Dragonfish (SOLO LECTURA: autentica y consulta un cliente).
//   node scripts/dragon-probar.js            (HMAC de la contraseña en hex)
//   node scripts/dragon-probar.js --b64      (HMAC en base64, si la primera da 401)
//   node scripts/dragon-probar.js --local=9DJ   (usa DRAGON_9DJ_URL, DRAGON_9DJ_IDCLIENTE, DRAGON_9DJ_AUTH,
//                                                DRAGON_9DJ_TOKEN, DRAGON_9DJ_BASE… para el servicio de un local)
//
// Datos en puente-sql/.env (nunca en el chat):
//   DRAGON_API_URL        http://192.168.0.222:8015/api.Dragonfish
//   DRAGON_API_IDCLIENTE  código del Cliente REST API (ej. MITO)
//   DRAGON_API_AUTH       clave privada de ese Cliente REST API
//   DRAGON_USUARIO        usuario de Dragonfish
//   DRAGON_PASSWORD       contraseña de ese usuario
//   DRAGON_API_TOKEN      (alternativa) token JWT ya generado, como el que usa la otra integración;
//                         si está, se prueba primero directo en Authorization y si no, en /Autenticar
//
// Cómo arma el token Zoo Logic (campus.zoologic.com.ar, "Servicio REST API"):
//   JWT HS256 firmado con la clave privada, payload { usuario, password, exp }
//   usuario = usuario de Dragon en mayúsculas
//   password = HMAC-SHA256(mensaje = contraseña, clave = clave privada), ambos en mayúsculas
//   exp = vencimiento en epoch (segundos)
//   POST /Autenticar { IdCliente, JWToken } -> devuelve el token para el header Authorization.
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

for (const l of fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split(/\r?\n/)) {
  const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
  if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
}
const LOCAL = ((process.argv.find((a) => a.startsWith('--local=')) || '').split('=')[1] || '').toUpperCase()
// Nombres de variables: MITO usa DRAGON_API_* / DRAGON_USUARIO; un local usa DRAGON_<LOCAL>_*
const V = LOCAL
  ? { URL: `DRAGON_${LOCAL}_URL`, ID: `DRAGON_${LOCAL}_IDCLIENTE`, AUTH: `DRAGON_${LOCAL}_AUTH`, TOKEN: `DRAGON_${LOCAL}_TOKEN`, USUARIO: `DRAGON_${LOCAL}_USUARIO`, PASS: `DRAGON_${LOCAL}_PASSWORD`, BASE: `DRAGON_${LOCAL}_BASE` }
  : { URL: 'DRAGON_API_URL', ID: 'DRAGON_API_IDCLIENTE', AUTH: 'DRAGON_API_AUTH', TOKEN: 'DRAGON_API_TOKEN', USUARIO: 'DRAGON_USUARIO', PASS: 'DRAGON_PASSWORD', BASE: 'DRAGON_API_BASE' }
const URL_API = (process.env[V.URL] || 'http://192.168.0.222:8015/api.Dragonfish').replace(/\/$/, '')
const ID = (process.env[V.ID] || '').trim().toUpperCase()
const CLAVE = (process.env[V.AUTH] || '').trim()
const USUARIO = (process.env[V.USUARIO] || '').trim().toUpperCase()
const PASS = (process.env[V.PASS] || '').trim()
const TOKEN = (process.env[V.TOKEN] || '').trim()
const BASE = (process.env[V.BASE] || (LOCAL ? '' : 'MITO')).trim()
// MITO: lee el cliente 01140; en un local (otra base) solo lista clientes
const RUTA = LOCAL ? '/Cliente/' : '/Cliente/01140/'
const faltan = (TOKEN ? [V.ID] : [V.ID, V.AUTH, V.USUARIO, V.PASS]).concat(LOCAL ? [V.URL] : []).filter((k) => !process.env[k])
if (faltan.length) { console.error('Faltan en puente-sql/.env:', faltan.join(', ')); process.exit(1) }

const b64url = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
const enc = process.argv.includes('--b64') ? 'base64' : 'hex'
const hmacPass = crypto.createHmac('sha256', CLAVE.toUpperCase()).update(PASS.toUpperCase()).digest(enc)
const cabecera = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
const cuerpo = b64url(JSON.stringify({ usuario: USUARIO, password: hmacPass, exp: Math.floor(Date.now() / 1000) + 3600 }))
const firma = b64url(crypto.createHmac('sha256', CLAVE).update(`${cabecera}.${cuerpo}`).digest())
const jwt = TOKEN || `${cabecera}.${cuerpo}.${firma}`

const cabeceras = (auth) => Object.assign({ IdCliente: ID, Authorization: auth }, BASE ? { BaseDeDatos: BASE } : {})

async function leerCliente(auth, etiqueta) {
  const c = await fetch(`${URL_API}${RUTA}`, { headers: cabeceras(auth) })
  const cj = await c.text()
  console.log(`GET ${RUTA} (${etiqueta}) ->`, c.status, c.statusText, c.headers.get('InformacionAdicional') || '')
  if (c.ok) console.log(cj.slice(0, 400))
  return c.ok
}

;(async () => {
  if (TOKEN) {
    if (TOKEN.split('.').length === 3) {
      try { console.log('Token: vence', new Date(JSON.parse(Buffer.from(TOKEN.split('.')[1], 'base64url').toString()).exp * 1000).toISOString()) } catch { /* sin exp */ }
    }
    if (await leerCliente(TOKEN, 'token directo')) return
    if (!USUARIO) { console.log(`El token no sirve para el cliente de API ${ID} (¿hay dos ${V.ID} en el .env?)`); process.exit(2) }
  }
  console.log(`Autenticando ${ID} con el usuario ${USUARIO} (HMAC en ${enc})…`)
  const r = await fetch(`${URL_API}/Autenticar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ IdCliente: ID, JWToken: jwt }),
  })
  const texto = await r.text()
  console.log('Autenticar ->', r.status, r.statusText, r.headers.get('InformacionAdicional') || '')
  if (!r.ok) { console.log(texto.slice(0, 300)); process.exit(2) }
  let token = texto.trim()
  try { const j = JSON.parse(texto); token = j.token || j.Token || j.JWToken || j.AccessToken || j.access_token || (typeof j === 'string' ? j : token); console.log('Campos de la respuesta:', Object.keys(j)) } catch { /* texto plano */ }
  token = String(token).replace(/^"|"$/g, '')
  // /Autenticar puede responder 200 con cuerpo vacío: solo valida, y el mismo JWT va en Authorization
  if (!token) { console.log('Autenticar no devolvió token: uso el mismo JWT firmado'); token = jwt }

  const c = await fetch(`${URL_API}${RUTA}`, { headers: cabeceras(token) })
  const cj = await c.text()
  console.log(`GET ${RUTA} ->`, c.status, c.statusText, c.headers.get('InformacionAdicional') || '')
  console.log(cj.slice(0, 400))
})().catch((e) => { console.error('ERROR', e.message); process.exit(1) })
