// Remito entre locales por la API REST de Dragon de un local (por defecto 9 de Julio -> Nuevo Centro).
// ARMADO, TODAVÍA SIN EMITIR: falta confirmar que Dragon arme y mande solo el paquete de transferencia
// (TR_<origen>_B_Remxmovtrans_<N°>.zip, cifrado por Zoo Logic) cuando el remito entra por la API.
//   node scripts/dragon-local-remito-prueba.js             -> EN SECO: arma y muestra el cuerpo
//   node scripts/dragon-local-remito-prueba.js --emitir    -> emite (descuenta stock del local). No usar todavía.
// Datos copiados de los remitos a locales de 9 de Julio: Letra R, PV 65, cliente = código del local destino
// (NCEND2 = Nuevo Centro, MUNOD, ESPID, R9D, RIVED, LIBED, VCPD, BUSTD…), vendedor 782.
const { llamar, fechaWcf } = require('./dragon-local')

const LOCAL = '9DJ'
const EMITIR = process.argv.includes('--emitir')
const hoy = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)

const cuerpo = {
  Fecha: fechaWcf(hoy),
  Letra: 'R',
  PuntoDeVenta: 65,
  Cliente: 'NCEND2',
  Vendedor: '782',
  ListaDePrecios: 'LISTA1',
  MonedaComprobante: 'PESOS',
  Obs: 'PRUEBA HUB - no preparar',
  FacturaDetalle: [{ NroItem: 1, Articulo: 'ZH010899', Color: '00', Talle: 'U', Cantidad: 1 }],
}

;(async () => {
  console.log(EMITIR ? 'EMITIENDO remito en' : 'EN SECO (no se emite) remito en', LOCAL)
  console.log(JSON.stringify(cuerpo, null, 1))
  if (!EMITIR) return
  const r = await llamar(LOCAL, 'POST', 'Remito/', cuerpo)
  console.log('POST Remito ->', r.status, r.info.split('\\r\\n')[0].slice(0, 300))
  const f = r.json || {}
  if (r.ok) console.log({ Letra: f.Letra, PuntoDeVenta: f.PuntoDeVenta, Numero: f.Numero, Total: f.Total, Codigo: f.Codigo })
  else console.log(r.texto.slice(0, 1500))
})().catch((e) => { console.error('ERROR', e.message); process.exit(1) })
