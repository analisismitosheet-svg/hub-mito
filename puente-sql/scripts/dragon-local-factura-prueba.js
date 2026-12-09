// Prueba de factura electrónica por la API REST de Dragon de un local (por defecto 9 de Julio).
//   node scripts/dragon-local-factura-prueba.js            -> EN SECO: arma y muestra el cuerpo, no llama al POST
//   node scripts/dragon-local-factura-prueba.js --emitir   -> emite de verdad (factura con CAE: se anula con nota de crédito)
// No se manda PuntoDeVenta ni Numero: los pone Dragon según la configuración del servicio (Caja 1).
const { llamar, fechaWcf } = require('./dragon-local')

const LOCAL = '9DJ'
const EMITIR = process.argv.includes('--emitir')
const hoy = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)

const cuerpo = {
  Fecha: fechaWcf(hoy),
  Letra: 'B',
  Cliente: '', // consumidor final (como los tickets del local)
  ListaDePrecios: 'LISTA1',
  Vendedor: '2058',
  MonedaComprobante: 'PESOS',
  Obs: 'PRUEBA HUB - anular con nota de credito',
  FacturaDetalle: [{ NroItem: 1, Articulo: 'ZH010899', Color: '00', Talle: 'U', Cantidad: 1 }],
  ValoresDetalle: [{ NroItem: 1, Valor: '0', Monto: 1900, Recibido: 1900 }],
}

;(async () => {
  console.log(EMITIR ? 'EMITIENDO en' : 'EN SECO (no se emite) para', LOCAL)
  console.log(JSON.stringify(cuerpo, null, 1))
  if (!EMITIR) return
  const r = await llamar(LOCAL, 'POST', 'Facturaelectronica/', cuerpo)
  console.log('POST Facturaelectronica ->', r.status, r.info.split('\\r\\n')[0].slice(0, 300))
  const f = r.json || {}
  if (r.ok) console.log({ Letra: f.Letra, PuntoDeVenta: f.PuntoDeVenta, Numero: f.Numero, CAE: f.CAE, VtoCAE: f.FechaVencimientoCae, Total: f.Total, Codigo: f.Codigo })
  else console.log(r.texto.slice(0, 1500))
})().catch((e) => { console.error('ERROR', e.message); process.exit(1) })
