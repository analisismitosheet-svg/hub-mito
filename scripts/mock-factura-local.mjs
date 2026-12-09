/**
 * Mock local de POST /api/sql/factura-local (Locales > Facturación electrónica) para desarrollo.
 *
 *   1) Copia del Puente en :3199 (launch «puente-copia», PUENTE_DRAGON_EN_SECO=1)
 *   2) node scripts/mock-factura-local.mjs        (escucha en :4184)
 *   3) npm run dev                                  (vite proxyea /api/sql/factura-local a :4184)
 *
 * Hace lo mismo que src/lib/facturaLocalApi.ts sin revisar la sesión (local fijo 9DEJULIO).
 * NUNCA emite: 'emitir' va siempre en seco y vuelve como error «modo prueba».
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PUENTE = process.env.PUENTE_URL ?? 'http://localhost:3199/'
const PUERTO = Number(process.env.PUERTO_MOCK ?? 4184)

function tokenPuente() {
  if (process.env.PUENTE_TOKEN) return process.env.PUENTE_TOKEN
  const archivo = path.join(raiz, 'puente-sql', '.env')
  for (const linea of fs.existsSync(archivo) ? fs.readFileSync(archivo, 'utf8').split(/\r?\n/) : []) {
    const m = linea.match(/^\s*PUENTE_TOKEN\s*=\s*(.*)\s*$/)
    if (m) return m[1].replace(/^["']|["']$/g, '')
  }
  return ''
}
const token = tokenPuente()

http
  .createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    let cuerpo = ''
    for await (const c of req) cuerpo += c
    try {
      const body = JSON.parse(cuerpo || '{}')
      const pedido = { ...body, accion: 'factura_local', local: body.local || '9DEJULIO', usuario: 'mock' }
      if (body.op === 'emitir' || body.op === 'remitir') pedido.seco = true
      const r = await fetch(PUENTE, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Puente-Token': token },
        body: JSON.stringify(pedido),
      })
      const j = await r.json().catch(() => null)
      if ((body.op === 'emitir' || body.op === 'remitir') && j?.seco) {
        res.statusCode = 200
        return res.end(JSON.stringify({ ok: false, error: `Modo prueba: NO se emitió. ${j.caja ? `Iba por la caja ${j.caja} (servicio ${j.servicio}). ` : ""}Dragon hubiera recibido ${j.cuerpo.FacturaDetalle.length} renglón(es)${j.cuerpo.ValoresDetalle ? ` y ${j.cuerpo.ValoresDetalle.length} pago(s)` : ` para ${j.cuerpo.Cliente} (PV ${j.cuerpo.PuntoDeVenta})`}.` }))
      }
      res.statusCode = r.ok ? 200 : r.status === 400 ? 400 : 502
      res.end(JSON.stringify(j))
    } catch (e) {
      res.statusCode = 502
      res.end(JSON.stringify({ error: `Puente SQL: ${e.message}` }))
    }
  })
  .listen(PUERTO, () => console.log(`mock factura-local en http://localhost:${PUERTO} -> ${PUENTE}`))
