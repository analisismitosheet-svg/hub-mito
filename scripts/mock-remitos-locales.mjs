/**
 * Mock local de POST /api/sql/remitos-locales (Stock > Remitos entre locales) para desarrollo.
 *
 *   1) Puente SQL corriendo (el de la PC en :3128, o una copia: PUENTE_URL=http://localhost:3199/)
 *   2) node scripts/mock-remitos-locales.mjs       (escucha en :4183)
 *   3) npm run dev                                  (vite proxyea /api/sql/remitos-locales a :4183)
 *
 * Hace lo mismo que src/lib/remitosLocalesApi.ts (sin revisar la sesión): { accion: 'remitos_locales', ... } al puente.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PUENTE = process.env.PUENTE_URL ?? 'http://localhost:3128/'
const PUERTO = Number(process.env.PUERTO_MOCK ?? 4183)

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
    // CORS solo para desarrollo (pantalla en otro puerto de localhost)
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type')
    if (req.method === 'OPTIONS') return res.end()
    let cuerpo = ''
    for await (const c of req) cuerpo += c
    try {
      const body = JSON.parse(cuerpo || '{}')
      const r = await fetch(PUENTE, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Puente-Token': token },
        body: JSON.stringify({ ...body, accion: 'remitos_locales' }),
      })
      res.statusCode = r.ok ? 200 : 502
      const texto = await r.text()
      res.end(texto)
    } catch (e) {
      res.statusCode = 502
      res.end(JSON.stringify({ error: `Puente SQL: ${e.message}` }))
    }
  })
  .listen(PUERTO, () => console.log(`mock remitos-locales en http://localhost:${PUERTO} -> ${PUENTE}`))
