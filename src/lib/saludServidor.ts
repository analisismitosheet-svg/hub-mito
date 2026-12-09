/**
 * Salud del sistema, lado servidor (solo /api/informe).
 *
 *   revisarSalud()  -> prueba el puente (las dos salidas) y los agentes, mira los latidos de la PC
 *                      y avisa por Telegram lo que se cayó y lo que volvió (solo en el cambio).
 *   probarAvisoSalud() -> manda un mensaje de prueba a los teléfonos configurados.
 *
 * Teléfonos: tabla salud_contactos (solo admin), se cargan en Sistemas → Salud del sistema.
 */
import { esCaida, estadoDe, haceCuanto, type EstadoSalud, type ProcesoSalud } from './salud.js'
import { enviarTelegram, escaparHtml, telegramActivo } from './telegram.js'

const HUB_URL = () => process.env.HUB_URL || 'https://hub-mito.vercel.app'
const AGENTES_DEFECTO = 'https://desktop-oa4gu6i.tail8a2a01.ts.net'

function rest(ruta: string, init: RequestInit = {}): Promise<Response> {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Falta SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY')
  return fetch(`${url}/rest/v1/${ruta}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  })
}

async function leerJson<T>(ruta: string): Promise<T> {
  const r = await rest(ruta)
  if (!r.ok) throw new Error(`No se pudo leer ${ruta.split('?')[0]} (${r.status})`)
  return (await r.json()) as T
}

/** GET con tope de tiempo: ok si responde 2xx. */
async function probarUrl(url: string): Promise<{ ok: boolean; detalle: string; ms: number }> {
  const t0 = Date.now()
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10_000) })
    const ms = Date.now() - t0
    return { ok: r.ok, detalle: r.ok ? `Responde (${ms} ms)` : `Respondió ${r.status}`, ms }
  } catch (e) {
    const nombre = (e as Error).name
    return { ok: false, detalle: nombre === 'TimeoutError' ? 'No respondió en 10 s' : `Sin conexión (${nombre})`, ms: Date.now() - t0 }
  }
}

const aSalud = (u: string) => (/\/health\/?$/.test(u) ? u : u.replace(/\/?$/, '/health'))

/** Guarda el resultado de una prueba externa con la misma lógica que registrar_latido. */
async function guardarExterno(p: ProcesoSalud | undefined, proceso: string, r: { ok: boolean; detalle: string; ms: number }) {
  const ahora = new Date().toISOString()
  await rest(`salud_procesos?proceso=eq.${proceso}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      ultimo_fin: ahora,
      ok: r.ok,
      detalle: r.detalle,
      duracion_ms: r.ms,
      errores_seguidos: r.ok ? 0 : (p?.errores_seguidos ?? 0) + 1,
      ...(r.ok ? { ultimo_ok_at: ahora } : {}),
    }),
  })
}

async function probarExternos(procesos: ProcesoSalud[]) {
  const conexion = (await leerJson<Array<{ logicapp_url?: string | null; respaldo_url?: string | null; agentes_url?: string | null }>>(
    'sql_conexion?id=eq.1&select=logicapp_url,respaldo_url,agentes_url',
  ).catch(() => []))[0] ?? {}
  const principal = conexion.logicapp_url?.trim() || process.env.SQL_LOGICAPP_URL?.trim() || ''
  const respaldo = conexion.respaldo_url?.trim() || ''
  // Los agentes salen solo por el Funnel (el túnel de Cloudflare pasa únicamente el puente):
  // mismo host que la salida principal; agentes_url puede quedar con un túnel viejo.
  let agentes = AGENTES_DEFECTO
  try {
    if (/\.ts\.net/.test(principal)) agentes = new URL(principal).origin
    else if (/\.ts\.net/.test(conexion.agentes_url ?? '')) agentes = new URL(conexion.agentes_url!).origin
  } catch {
    /* queda el de siempre */
  }
  const de = (id: string) => procesos.find((p) => p.proceso === id)

  const pruebas: Array<[string, string]> = []
  if (principal) pruebas.push(['puente-principal', aSalud(principal)])
  if (respaldo) pruebas.push(['puente-respaldo', aSalud(respaldo)])
  pruebas.push(['agentes-ia', `${agentes}/api/salud`])

  await Promise.all(
    pruebas
      .filter(([id]) => de(id)?.activo)
      .map(async ([id, url]) => guardarExterno(de(id), id, await probarUrl(url))),
  )
}

async function telefonosAviso(): Promise<string[]> {
  const filas = await leerJson<Array<{ telefono: string }>>('salud_contactos?select=telefono').catch(() => [])
  return filas.map((f) => f.telefono).filter((t) => t.trim().length > 0)
}

async function avisar(texto: string): Promise<{ enviados: number; errores: string[] }> {
  const errores: string[] = []
  if (!telegramActivo()) return { enviados: 0, errores: ['Falta TELEGRAM_BOT_TOKEN en Vercel'] }
  const tels = await telefonosAviso()
  if (!tels.length) return { enviados: 0, errores: ['No hay teléfonos cargados para los avisos'] }
  let enviados = 0
  for (const t of tels) {
    const r = await enviarTelegram(t, texto, null, undefined, true)
    if (r.ok) enviados++
    else errores.push(`${t}: ${r.detalle}`)
  }
  return { enviados, errores }
}

function lineaCaida(p: ProcesoSalud, e: EstadoSalud): string {
  const nombre = `<b>${escaparHtml(p.nombre)}</b>`
  const ultimoOk = p.ultimo_ok_at ? `último OK ${haceCuanto(p.ultimo_ok_at)}` : 'nunca anduvo'
  const motivo = e === 'falla' ? `falló ${p.errores_seguidos} veces seguidas` : `no corre bien (${ultimoOk})`
  const detalle = p.ok === false && p.detalle ? `\n   <i>${escaparHtml(p.detalle.slice(0, 200))}</i>` : ''
  return `• ${nombre}: ${motivo}${detalle}`
}

export interface ResultadoSalud {
  revisados: number
  caidos: number
  avisosNuevos: number
  recuperados: number
  enviados: number
  errores: string[]
}

export async function revisarSalud(): Promise<ResultadoSalud> {
  const antes = await leerJson<ProcesoSalud[]>('salud_procesos?select=*&order=orden')
  await probarExternos(antes)
  const procesos = await leerJson<ProcesoSalud[]>('salud_procesos?select=*&order=orden')

  const ahora = Date.now()
  const caen: Array<{ p: ProcesoSalud; e: EstadoSalud }> = []
  const vuelven: ProcesoSalud[] = []
  let caidos = 0
  for (const p of procesos) {
    const e = estadoDe(p, ahora)
    const caido = esCaida(e)
    if (caido) caidos++
    const avisadoCaido = p.estado_avisado === 'falla' || p.estado_avisado === 'atrasado'
    if (caido && !avisadoCaido) caen.push({ p, e })
    else if (!caido && avisadoCaido && (e === 'ok' || e === 'apagado')) vuelven.push(p)
  }

  let enviados = 0
  const errores: string[] = []
  if (caen.length || vuelven.length) {
    const partes: string[] = []
    if (caen.length) partes.push(`🔴 <b>Hub MITO: algo dejó de andar</b>\n${caen.map(({ p, e }) => lineaCaida(p, e)).join('\n')}`)
    if (vuelven.length) partes.push(`🟢 <b>Volvió a andar</b>\n${vuelven.map((p) => `• ${escaparHtml(p.nombre)}`).join('\n')}`)
    partes.push(`Ver: ${HUB_URL()}/sistemas/salud`)
    const r = await avisar(partes.join('\n\n'))
    enviados = r.enviados
    errores.push(...r.errores)
    // Se marca como avisado aunque no haya a quién mandar: así no se repite cada 5 min,
    // y la pantalla muestra el estado igual.
    const marca = new Date().toISOString()
    await Promise.all([
      ...caen.map(({ p, e }) =>
        rest(`salud_procesos?proceso=eq.${encodeURIComponent(p.proceso)}`, {
          method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ estado_avisado: e, avisado_at: marca }),
        }),
      ),
      ...vuelven.map((p) =>
        rest(`salud_procesos?proceso=eq.${encodeURIComponent(p.proceso)}`, {
          method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ estado_avisado: 'ok', avisado_at: marca }),
        }),
      ),
    ])
  }

  return { revisados: procesos.length, caidos, avisosNuevos: caen.length, recuperados: vuelven.length, enviados, errores }
}

export async function probarAvisoSalud(): Promise<{ enviados: number; errores: string[] }> {
  return avisar(`✅ <b>Prueba de avisos del Hub MITO</b>\nSi algo deja de andar (puente, agentes o procesos de la PC), te va a llegar acá.\n${HUB_URL()}/sistemas/salud`)
}
