/**
 * Latido de los procesos programados: al terminar cada corrida le avisa a Supabase si salió bien
 * (RPC registrar_latido, sql/salud_y_auditoria.sql). Lo ve Sistemas → Salud del sistema y, si un
 * proceso deja de correr o falla seguido, sale un aviso por Telegram (/api/informe?evento=salud).
 *
 * Uso, una línea arriba de todo en cada script:
 *   require('./latido')('sync-pedidos-compra')
 *
 * Al salir el proceso (bien, con error o con process.exit) manda: ok = código de salida 0,
 * detalle = la última línea que el script escribió en consola, y cuánto tardó. El envío corre
 * en un proceso aparte y sincrónico (un 'exit' no puede esperar un fetch), con tope de 15 s;
 * si falla, no cambia nada del script.
 *
 * Variables (puente-sql/.env): PUENTE_TOKEN, SUPABASE_URL / SUPABASE_ANON_KEY (o las VITE_ del hub).
 * LATIDO=0 lo apaga (pruebas a mano).
 */

const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

const RAIZ = path.join(__dirname, '..')

function leerEnv(archivo) {
  const out = {}
  try {
    for (const linea of fs.readFileSync(archivo, 'utf8').split(/\r?\n/)) {
      const m = linea.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/)
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  } catch {
    /* opcional */
  }
  return out
}

/** Proceso aparte: manda el latido y termina. */
async function enviar(datos) {
  const envPuente = leerEnv(path.join(RAIZ, '.env'))
  const envHub = leerEnv(path.join(RAIZ, '..', '.env'))
  const cfg = (k) => process.env[k] ?? envPuente[k]
  const url = cfg('SUPABASE_URL') ?? envHub.VITE_SUPABASE_URL
  const key = cfg('SUPABASE_ANON_KEY') ?? envHub.VITE_SUPABASE_ANON_KEY
  const token = cfg('PUENTE_TOKEN')
  if (!url || !key || !token) return
  await fetch(`${url}/rest/v1/rpc/registrar_latido`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      p_token: token,
      p_proceso: datos.proceso,
      p_ok: datos.ok,
      p_detalle: datos.detalle || null,
      p_duracion_ms: datos.duracion_ms,
    }),
    signal: AbortSignal.timeout(12_000),
  })
}

if (require.main === module) {
  // node latido.js --enviar '{"proceso":...}'
  const i = process.argv.indexOf('--enviar')
  if (i > 0) {
    enviar(JSON.parse(process.argv[i + 1] || '{}')).catch(() => undefined)
  }
} else {
  module.exports = function latido(proceso) {
    if (process.env.LATIDO === '0') return
    const inicio = Date.now()
    let ultima = ''

    // La última línea que escribe el script es el resumen («OK 12 pedidos», «ERROR ...»)
    const sinFecha = (s) => s.replace(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}\s+/, '').trim()
    for (const metodo of ['log', 'error', 'warn']) {
      const original = console[metodo].bind(console)
      console[metodo] = (...args) => {
        const texto = args.map((a) => (a instanceof Error ? a.message : typeof a === 'string' ? a : String(a))).join(' ')
        const linea = sinFecha(texto.split(/\r?\n/).filter(Boolean).pop() || '')
        if (linea) ultima = linea
        original(...args)
      }
    }

    process.on('exit', (codigo) => {
      const ok = codigo === 0 && !process.exitCode
      const datos = { proceso, ok, detalle: ultima.slice(0, 500), duracion_ms: Date.now() - inicio }
      try {
        execFileSync(process.execPath, [__filename, '--enviar', JSON.stringify(datos)], { timeout: 15_000, stdio: 'ignore', windowsHide: true })
      } catch {
        /* sin latido: Salud del sistema lo va a mostrar atrasado */
      }
    })
  }
}
