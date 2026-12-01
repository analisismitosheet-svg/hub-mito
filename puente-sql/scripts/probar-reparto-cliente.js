/**
 * Prueba SOLO LECTURA de reparto-dragon.js contra la base real (sin llamar a Dragon):
 *   node scripts/probar-reparto-cliente.js [busqueda] [codigoCliente]
 * Busca clientes y arma la revisión de un pedido al cliente (modo 'revisar': no carga nada).
 */
const fs = require('fs')
const path = require('path')
for (const linea of fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split(/\r?\n/)) {
  const m = linea.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
  if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
}
const sql = require('mssql')

const { SQL_SERVER, SQL_DATABASE, SQL_USER, SQL_PASSWORD, SQL_ENCRYPT, SQL_TRUST_CERT } = process.env
function hostPuerto(servidor) {
  const m = String(servidor).match(/^(.+?)[,:](\d+)$/)
  return m && !String(servidor).includes('\\') ? { host: m[1], port: Number(m[2]) } : { host: servidor }
}
async function conexionLarga() {
  const { host, port } = hostPuerto(SQL_SERVER)
  const pool = new sql.ConnectionPool({
    server: host, ...(port ? { port } : {}), database: SQL_DATABASE, user: SQL_USER, password: SQL_PASSWORD,
    options: { encrypt: SQL_ENCRYPT === 'true', trustServerCertificate: SQL_TRUST_CERT !== 'false' },
    requestTimeout: 60_000, pool: { max: 1, min: 0, idleTimeoutMillis: 1000 },
  })
  return pool.connect()
}

const reparto = require('../reparto-dragon').crear({
  sql, conexionLarga, enSeco: () => true,
  dragon: { crearPedido: async () => { throw new Error('La prueba no carga nada en Dragon') } },
})

;(async () => {
  const q = process.argv[2] || 'franq'
  const codigo = process.argv[3]
  const { clientes } = await reparto.accion({ modo: 'clientes', q })
  console.log(`clientes «${q}»:`, clientes.slice(0, 8))
  const cod = codigo || clientes[0]?.codigo
  if (!cod) return
  const { motivos } = await reparto.accion({ modo: 'motivos' })
  const { carga } = await reparto.accion({
    modo: 'revisar', pedidos: [],
    cliente: { codigo: cod, motivo: motivos[0].cod, obs: 'PRUEBA REVISAR - NO SE CARGA', items: [{ art: 'PRUEBA1', color: '', talle: '', cantidad: 1 }] },
  })
  console.log('revisar (no carga):', carga.locales, 'confirmacion:', carga.confirmacion)
})().catch((e) => { console.error('Error:', e.message); process.exit(1) })
