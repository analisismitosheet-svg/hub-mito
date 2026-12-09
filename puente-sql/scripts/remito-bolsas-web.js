/**
 * Remito automático de BOLSAS CFB por las ventas web (pedido del usuario 09/12/2026).
 *
 * Por cada día: facturas del punto de venta 39 (web) de 9 de Julio que tengan 4 o más remeras
 * material 5 de proveedores MO* (ART.ARTFAB LIKE 'MO%', ART.MAT = '5', ARTDES empieza con REMERA).
 * Bolsas del día = suma de esas remeras (ej. factura 1040 = 4 + factura 1041 = 5 -> 9 bolsas).
 * Con eso emite UN remito por la API REST de Dragon de 9 de Julio (dragon-local, '9DJ'):
 *   Letra R · PV 1 (talonario de remitos web) · cliente BOLSA (0000010077) · vendedor 999 · motivo TN
 *   renglón CFB 00/U (BOLSA FRISELINA CAPTAIN FIN) por la cantidad de bolsas -> descuenta stock.
 *
 * Tarea «MITO - Remito bolsas web», todos los días a las 10:00 (remito del día anterior).
 * Si la PC estuvo apagada, al correr completa los días que falten (hasta 7 días atrás, nunca antes de INICIO).
 * Un día ya emitido no se vuelve a emitir: queda en data/remito-bolsas-web.json y, además, se busca en
 * Dragon un remito PV 1 con la marca «BOLSAS CFB WEB <fecha>» en la observación.
 * Si una llamada a Dragon falla a mitad de camino, el día queda «dudoso» y NO se reintenta solo:
 * revisar en Dragon y borrar esa fecha del .json para que se vuelva a intentar.
 *
 *   node scripts/remito-bolsas-web.js                     emite los días pendientes
 *   node scripts/remito-bolsas-web.js --seco              muestra qué haría (no emite)
 *   node scripts/remito-bolsas-web.js --fecha=2026-12-09 --seco   un día puntual
 * Log: data/remito-bolsas-web.log
 */
require('./latido')('remito-bolsas-web')
const fs = require('fs')
const path = require('path')
const { llamar, fechaWcf } = require('./dragon-local')

const RAIZ = path.join(__dirname, '..')
const LOG = path.join(RAIZ, 'data', 'remito-bolsas-web.log')
const ESTADO = path.join(RAIZ, 'data', 'remito-bolsas-web.json')

const INICIO = '2026-12-09' // primer día con remito automático (sale el 10/12 a las 10)
const BASE = 'DRAGONFISH_9DEJUL2'
const PV_WEB = 39
const MIN_REMERAS = 4
const REMITO = {
  local: '9DJ', pv: 1, cliente: '0000010077', vendedor: '999', motivo: 'TN', lista: 'LISTA1',
  articulo: 'CFB', color: '00', talle: 'U',
}

const ENV = {}
for (const l of fs.readFileSync(path.join(RAIZ, '.env'), 'utf8').split(/\r?\n/)) {
  const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
  if (m) ENV[m[1]] = m[2].replace(/^["']|["']$/g, '').trim()
}
const cfg = (k) => (process.env[k] ?? ENV[k] ?? '').trim()

const SECO = process.argv.includes('--seco')
const FECHA = (process.argv.find((a) => a.startsWith('--fecha=')) || '').slice(8)
if (FECHA && !/^\d{4}-\d{2}-\d{2}$/.test(FECHA)) throw new Error('--fecha=AAAA-MM-DD')

function anotar(txt) {
  const linea = `${new Date().toLocaleString('sv-SE', { timeZone: 'America/Argentina/Cordoba' })}  ${SECO ? '[seco] ' : ''}${txt}`
  console.log(linea)
  try {
    fs.mkdirSync(path.dirname(LOG), { recursive: true })
    fs.appendFileSync(LOG, linea + '\n')
  } catch { /* sin log */ }
}
const leerEstado = () => { try { return JSON.parse(fs.readFileSync(ESTADO, 'utf8')) } catch { return {} } }
const guardarEstado = (e) => fs.writeFileSync(ESTADO, JSON.stringify(e, null, 1))
const hoyCba = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Cordoba' })
const sumarDias = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10)
const marca = (fecha) => `BOLSAS CFB WEB ${fecha}`

async function conectar() {
  const sql = require('mssql/msnodesqlv8')
  const [h, p] = String(cfg('SQL2_SERVER') || 'localhost').split(':')
  const pool = await new sql.ConnectionPool({
    connectionString:
      `Driver={${cfg('SQL2_ODBC_DRIVER') || 'ODBC Driver 18 for SQL Server'}};Server=${p ? `${h},${p}` : h};` +
      `Database=${BASE};Trusted_Connection=yes;TrustServerCertificate=yes;ApplicationIntent=ReadOnly;`,
    requestTimeout: 60_000,
  }).connect()
  return { sql, pool }
}

/** Facturas del PV 39 del día con sus remeras MO material 5 (solo lectura, réplica). */
async function facturasDelDia({ sql, pool }, fecha) {
  const r = await pool.request().input('d', sql.Date, fecha).input('pv', sql.Int, PV_WEB).query(`
    SELECT RTRIM(c.FLETRA) AS letra, c.FNUMCOMP AS numero,
           SUM(CAST(d.FCANT AS int)) AS remeras
      FROM ZooLogic.COMPROBANTEV c WITH (NOLOCK)
      JOIN ZooLogic.COMPROBANTEVDET d WITH (NOLOCK) ON d.CODIGO = c.CODIGO
      JOIN ZooLogic.ART a WITH (NOLOCK) ON a.ARTCOD = d.FART
     WHERE c.FFCH = @d AND c.FPTOVEN = @pv AND ISNULL(c.ANULADO, 0) = 0 AND c.SIGNOMOV = 1
       AND Funciones.ObtenerIdentificadorDeComprobante(c.FACTTIPO) IN ('TFC', 'FEN', 'FCV')
       AND RTRIM(a.ARTFAB) LIKE 'MO%' AND RTRIM(a.MAT) = '5' AND LTRIM(a.ARTDES) LIKE 'REMERA%'
     GROUP BY c.FLETRA, c.FNUMCOMP`)
  return r.recordset.map((x) => ({ comp: `${x.letra} 0039-${String(x.numero).padStart(8, '0')}`, remeras: Number(x.remeras) || 0 }))
}

/** ¿Ya hay en Dragon un remito de bolsas de ese día? (por si el .json se perdió) */
async function yaEmitido({ sql, pool }, fecha) {
  const r = await pool.request().input('pv', sql.Int, REMITO.pv).input('m', sql.VarChar, `%${marca(fecha)}%`).query(`
    SELECT TOP 1 c.FNUMCOMP AS numero FROM ZooLogic.COMPROBANTEV c WITH (NOLOCK)
     WHERE c.FACTTIPO = 11 AND c.FPTOVEN = @pv AND c.FFCH >= DATEADD(day, -40, GETDATE())
       AND ISNULL(c.ANULADO, 0) = 0 AND CAST(c.FOBS AS varchar(400)) LIKE @m`)
  return r.recordset[0]?.numero ?? null
}

async function procesar(db, fecha, estado) {
  const facts = await facturasDelDia(db, fecha)
  const van = facts.filter((f) => f.remeras >= MIN_REMERAS).sort((a, b) => a.comp.localeCompare(b.comp))
  const bolsas = van.reduce((a, f) => a + f.remeras, 0)
  const detalle = van.map((f) => `${f.comp.replace(/ 0039-0*/, ' ')}=${f.remeras}`).join(', ')
  anotar(`${fecha}: ${facts.length} facturas PV 39 con remeras MO mat 5; ${van.length} con ${MIN_REMERAS}+ -> ${bolsas} bolsas${detalle ? ` (${detalle})` : ''}`)
  if (bolsas === 0) {
    if (!SECO) estado[fecha] = { bolsas: 0, facturas: [], at: new Date().toISOString() }
    return
  }
  const previo = await yaEmitido(db, fecha)
  if (previo) {
    anotar(`${fecha}: ya hay remito R 0001-${String(previo).padStart(8, '0')} con la marca en Dragon; no se emite otro`)
    if (!SECO) estado[fecha] = { bolsas, facturas: van, numero: previo, at: new Date().toISOString(), encontrado: true }
    return
  }
  const cuerpo = {
    Fecha: fechaWcf(hoyCba()),
    Letra: 'R',
    PuntoDeVenta: REMITO.pv,
    Cliente: REMITO.cliente,
    Vendedor: REMITO.vendedor,
    ListaDePrecios: REMITO.lista,
    MonedaComprobante: 'PESOS',
    Motivo: REMITO.motivo,
    Obs: `${marca(fecha)}: ${detalle}`.slice(0, 200),
    FacturaDetalle: [{ NroItem: 1, Articulo: REMITO.articulo, Color: REMITO.color, Talle: REMITO.talle, Cantidad: bolsas }],
  }
  if (SECO) { anotar(`${fecha}: emitiría ${JSON.stringify(cuerpo)}`); return }

  // Antes de llamar: si se corta a mitad de camino, el día queda dudoso y no se reintenta solo
  estado[fecha] = { bolsas, facturas: van, dudoso: true, at: new Date().toISOString() }
  guardarEstado(estado)
  const r = await llamar(REMITO.local, 'POST', 'Remito/', cuerpo)
  const f = r.json || {}
  if (!r.ok) {
    const info = String(r.info || '').split('\\r\\n')[0].slice(0, 300)
    anotar(`ERROR ${fecha}: Dragon respondió ${r.status} ${info} ${String(r.texto || '').slice(0, 300)}`)
    // Un rechazo claro de Dragon (4xx) no creó nada: se puede reintentar en la próxima corrida
    if (r.status >= 400 && r.status < 500) delete estado[fecha]
    else estado[fecha] = { ...estado[fecha], error: `${r.status} ${info}`.slice(0, 300) }
    return
  }
  estado[fecha] = { bolsas, facturas: van, pv: f.PuntoDeVenta, numero: f.Numero, codigo: f.Codigo || null, at: new Date().toISOString() }
  anotar(`OK ${fecha}: remito R ${String(f.PuntoDeVenta ?? '').padStart(4, '0')}-${String(f.Numero ?? '').padStart(8, '0')} a BOLSA, CFB 00/U x ${bolsas}` +
    (Number(f.PuntoDeVenta) !== REMITO.pv ? ` (OJO: Dragon lo hizo por el PV ${f.PuntoDeVenta}, no por el ${REMITO.pv})` : ''))
}

;(async () => {
  const estado = leerEstado()
  const ayer = sumarDias(hoyCba(), -1)
  let fechas
  if (FECHA) fechas = [FECHA]
  else {
    fechas = []
    const desde = [INICIO, sumarDias(ayer, -6)].sort()[1]
    for (let d = desde; d <= ayer; d = sumarDias(d, 1)) if (!estado[d]) fechas.push(d)
  }
  const dudosos = Object.entries(estado).filter(([, v]) => v.dudoso && !v.numero).map(([k]) => k)
  if (dudosos.length) anotar(`OJO: días dudosos sin confirmar (revisar en Dragon y borrarlos de data/remito-bolsas-web.json): ${dudosos.join(', ')}`)
  if (!fechas.length) { anotar('Nada pendiente'); return }
  const db = await conectar()
  try {
    for (const fecha of fechas) {
      if (estado[fecha] && !SECO) { anotar(`${fecha}: ya procesado, se saltea`); continue }
      await procesar(db, fecha, estado)
      if (!SECO) guardarEstado(estado)
    }
  } finally {
    await db.pool.close().catch(() => undefined)
  }
})().catch((e) => { anotar(`ERROR ${e.message}`); process.exitCode = 1 })
