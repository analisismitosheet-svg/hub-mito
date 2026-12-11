/**
 * Telegram (solo servidor, lo usan informes, órdenes de compra y franquicias).
 *
 * Con TELEGRAM_BOT_TOKEN cargado en Vercel, los mensajes salen por acá y WhatsApp deja de usarse.
 * Cada persona abre el bot y toca «Compartir mi número»: Telegram garantiza que el número es suyo
 * y queda en telegram_vinculos qué chat le corresponde a ese teléfono (sql/telegram_vinculos.sql).
 * Un bot no puede iniciar la conversación: a quien no se vinculó no le llega nada.
 *
 * Dos bots (11/12/2026): el de informes (TELEGRAM_BOT_TOKEN, @informes_mito_bot) manda informes, avisos
 * y franquicias; el de autorizaciones (TELEGRAM_BOT_TOKEN_AUTORIZACIONES) pide las autorizaciones de OC
 * y la aprobación de clientes de la tienda. Sin ese segundo token, todo sale por el de informes.
 * (Cargado en Vercel, production, el 11/12/2026. Después de crear o cambiar la variable hace falta un deploy
 *  que toque código: el Redeploy del mismo commit lo cancela scripts/vercel-ignore.sh.)
 * El chat privado de una persona tiene el mismo id en cualquier bot (es su id de usuario), así que
 * telegram_vinculos sirve para los dos; solo hace falta que la persona abra el bot nuevo una vez.
 */
import { createHash } from 'node:crypto'
import { claveTelefono, normalizarTelefono } from './informes.js'

export const telegramActivo = (): boolean => Boolean(process.env.TELEGRAM_BOT_TOKEN)

export type BotTelegram = 'informes' | 'autorizaciones'

/** El bot de autorizaciones tiene su propio token cargado (si no, usa el de informes). */
export const botAutorizacionesPropio = (): boolean => Boolean(process.env.TELEGRAM_BOT_TOKEN_AUTORIZACIONES)

const tokenDe = (bot: BotTelegram): string | undefined =>
  (bot === 'autorizaciones' && process.env.TELEGRAM_BOT_TOKEN_AUTORIZACIONES) || process.env.TELEGRAM_BOT_TOKEN

export interface ResultadoTelegram {
  ok: boolean
  detalle: string
  via: 'telegram' | 'sin_telegram'
  /** La persona todavía no se vinculó: no es una falla para reintentar. */
  sinVinculo?: boolean
}

function rest(ruta: string, init: RequestInit = {}): Promise<Response> {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Falta SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY')
  return fetch(`${url}/rest/v1/${ruta}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  })
}

/** El token va en la URL: los errores nunca muestran la URL, solo lo que contesta Telegram. */
export async function llamar<T>(metodo: string, cuerpo?: BodyInit | Record<string, unknown>, bot: BotTelegram = 'informes'): Promise<{ ok: boolean; result?: T; description?: string; codigo?: number }> {
  const esForm = cuerpo instanceof FormData
  const r = await fetch(`https://api.telegram.org/bot${tokenDe(bot)}/${metodo}`, {
    method: cuerpo ? 'POST' : 'GET',
    ...(cuerpo && !esForm ? { headers: { 'Content-Type': 'application/json' } } : {}),
    ...(cuerpo ? { body: esForm ? (cuerpo as FormData) : JSON.stringify(cuerpo) } : {}),
    signal: AbortSignal.timeout(20_000),
  })
  const j = (await r.json().catch(() => null)) as { ok?: boolean; result?: T; description?: string } | null
  return { ok: Boolean(j?.ok), result: j?.result, description: j?.description ?? `Telegram respondió ${r.status}`, codigo: r.status }
}

/**
 * Vinculado con el bot de informes pero nunca abrió el de autorizaciones: Telegram contesta 403
 * («bot can't initiate conversation») o 400 «chat not found». Cuenta como sin vincular, no como falla.
 */
async function sinAbrirBot(res: { ok: boolean; description?: string; codigo?: number }, bot: BotTelegram): Promise<ResultadoTelegram | null> {
  if (res.ok || bot !== 'autorizaciones' || !botAutorizacionesPropio()) return null
  if (res.codigo !== 403 && !/chat not found/i.test(res.description ?? '')) return null
  const yo = await llamar<{ username?: string }>('getMe', undefined, bot).catch(() => null)
  const nombre = yo?.result?.username ? ` @${yo.result.username}` : ''
  return { ok: false, sinVinculo: true, via: 'sin_telegram', detalle: `Todavía no abrió el bot de autorizaciones${nombre}` }
}

export async function chatDe(telefono: string): Promise<number | null> {
  const r = await rest(`telegram_vinculos?select=chat_id&telefono=eq.${claveTelefono(telefono)}`)
  if (!r.ok) throw new Error(`No se pudieron leer los vínculos (${r.status})`)
  const filas = (await r.json()) as Array<{ chat_id: number }>
  return filas[0]?.chat_id ?? null
}

export type BotonTelegram = { text: string; callback_data?: string; url?: string }

/** Manda texto, o una imagen con ese texto debajo. Los botones van solo con texto. */
/** html: el texto va con <b> (escapar lo que venga de datos con escaparHtml). */
export async function enviarTelegram(telefono: string, texto: string, png?: Buffer | null, botones?: BotonTelegram[][], html = false, bot: BotTelegram = 'informes'): Promise<ResultadoTelegram> {
  try {
    const chat = await chatDe(telefono)
    if (!chat) return { ok: false, sinVinculo: true, via: 'sin_telegram', detalle: 'Todavía no vinculó Telegram' }
    let res
    if (png) {
      const form = new FormData()
      form.append('chat_id', String(chat))
      form.append('caption', texto.slice(0, 1024))
      form.append('photo', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'informe.png')
      res = await llamar('sendPhoto', form, bot)
    } else {
      res = await llamar('sendMessage', { chat_id: chat, text: texto.slice(0, 4096), ...(html ? { parse_mode: 'HTML' } : {}), ...(botones ? { reply_markup: { inline_keyboard: botones } } : {}) }, bot)
    }
    const sinAbrir = await sinAbrirBot(res, bot)
    if (sinAbrir) return sinAbrir
    return res.ok ? { ok: true, via: 'telegram', detalle: 'Enviado por Telegram' } : { ok: false, via: 'telegram', detalle: res.description ?? 'Telegram rechazó el mensaje' }
  } catch (e) {
    return { ok: false, via: 'telegram', detalle: `No se pudo contactar Telegram: ${(e as Error).name}` }
  }
}

/** Manda un archivo (PDF, imagen, etc.) como documento, con un texto corto debajo. */
export async function enviarDocumentoTelegram(telefono: string, archivo: Buffer, nombre: string, caption?: string, tipo = 'application/octet-stream', bot: BotTelegram = 'informes'): Promise<ResultadoTelegram> {
  try {
    const chat = await chatDe(telefono)
    if (!chat) return { ok: false, sinVinculo: true, via: 'sin_telegram', detalle: 'Todavía no vinculó Telegram' }
    const form = new FormData()
    form.append('chat_id', String(chat))
    if (caption) form.append('caption', caption.slice(0, 1024))
    form.append('document', new Blob([new Uint8Array(archivo)], { type: tipo }), nombre)
    const res = await llamar('sendDocument', form, bot)
    const sinAbrir = await sinAbrirBot(res, bot)
    if (sinAbrir) return sinAbrir
    return res.ok ? { ok: true, via: 'telegram', detalle: 'Archivo enviado por Telegram' } : { ok: false, via: 'telegram', detalle: res.description ?? 'Telegram rechazó el archivo' }
  } catch (e) {
    return { ok: false, via: 'telegram', detalle: `No se pudo mandar el archivo: ${(e as Error).name}` }
  }
}

/** Secreto del webhook: Telegram lo manda en un encabezado. Sale del token, así no hay otra variable que cargar. */
export const secretoWebhookTelegram = (bot: BotTelegram = 'informes'): string =>
  createHash('sha256').update(`webhook:${tokenDe(bot) ?? ''}`).digest('hex')

type MensajeTelegram = {
  chat?: { id?: number; type?: string }
  from?: { id?: number; first_name?: string; last_name?: string; username?: string }
  text?: string
  contact?: { phone_number?: string; user_id?: number; first_name?: string; last_name?: string }
}

/** «Nombre Apellido» de Telegram (o @usuario), para mostrar quién es cada número */
const nombreDe = (p?: { first_name?: string; last_name?: string; username?: string }): string | null => {
  const n = [p?.first_name, p?.last_name].map((x) => (x ?? '').trim()).filter(Boolean).join(' ')
  return (n || (p?.username ? `@${p.username}` : '')).slice(0, 80) || null
}

const pedirNumero = (chat: number, texto: string, bot: BotTelegram) =>
  llamar('sendMessage', {
    chat_id: chat,
    text: texto,
    reply_markup: { keyboard: [[{ text: 'Compartir mi número', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true },
  }, bot)

const LISTO: Record<BotTelegram, string> = {
  informes: 'Listo, quedaste vinculado. Los avisos de MITO te van a llegar por acá.',
  autorizaciones: 'Listo, quedaste vinculado. Los pedidos de autorización de MITO te van a llegar por acá.',
}

/**
 * Lo que manda Telegram al webhook: el saludo, o el número que la persona compartió.
 * Devuelve el teléfono si se acaba de vincular (para mandarle lo que tenía pendiente).
 */
export async function procesarUpdateTelegram(update: { message?: MensajeTelegram }, bot: BotTelegram = 'informes'): Promise<string | null> {
  const m = update.message
  const chat = m?.chat?.id
  if (!m || !chat || m.chat?.type !== 'private') return null
  if (m.contact) {
    // Solo vale el número propio: se puede compartir el contacto de otra persona
    const tel = normalizarTelefono(m.contact.phone_number ?? '')
    if (!tel || !m.from?.id || m.contact.user_id !== m.from.id) {
      await pedirNumero(chat, 'Necesito tu propio número. Tocá el botón «Compartir mi número».', bot)
      return null
    }
    const r = await rest('telegram_vinculos?on_conflict=telefono', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        telefono: claveTelefono(tel), chat_id: chat, vinculado_at: new Date().toISOString(),
        nombre: nombreDe(m.contact) ?? nombreDe(m.from),
      }),
    })
    await llamar('sendMessage', {
      chat_id: chat,
      text: r.ok ? LISTO[bot] : 'No se pudo guardar. Probá de nuevo en un rato.',
      reply_markup: { remove_keyboard: true },
    }, bot)
    return r.ok ? tel : null
  }
  // Ya vinculado (por ejemplo, con el bot de informes): el chat es el mismo, no hace falta pedir el número otra vez
  const ya = await rest(`telegram_vinculos?select=telefono&chat_id=eq.${chat}&limit=1`).then((x) => (x.ok ? x.json() : [])).catch(() => []) as unknown[]
  if (ya.length) {
    await llamar('sendMessage', { chat_id: chat, text: LISTO[bot], reply_markup: { remove_keyboard: true } }, bot)
    return null
  }
  await pedirNumero(chat, bot === 'autorizaciones'
    ? 'Hola. Para recibir los pedidos de autorización de MITO, tocá el botón «Compartir mi número». Solo se hace una vez.'
    : 'Hola. Para recibir los avisos de MITO, tocá el botón «Compartir mi número». Solo se hace una vez.', bot)
  return null
}

/**
 * Completa el nombre de los que se vincularon antes de que se guardara (getChat de cada
 * chat privado). Solo los que no lo tienen, de a pocos: lo llama el estado del bot.
 */
export async function completarNombresTelegram(max = 25): Promise<number> {
  if (!telegramActivo()) return 0
  const r = await rest(`telegram_vinculos?select=telefono,chat_id&nombre=is.null&limit=${max}`)
  if (!r.ok) return 0
  const filas = (await r.json()) as Array<{ telefono: string; chat_id: number }>
  let n = 0
  for (const f of filas) {
    const c = await llamar<{ first_name?: string; last_name?: string; username?: string }>('getChat', { chat_id: f.chat_id }).catch(() => null)
    // Sin nombre (chat cerrado, bot bloqueado): se marca vacío para no volver a preguntar
    const nombre = (c?.ok ? nombreDe(c.result) : null) ?? ''
    const u = await rest(`telegram_vinculos?telefono=eq.${encodeURIComponent(f.telefono)}`, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ nombre }),
    })
    if (u.ok && nombre) n++
  }
  return n
}

export interface EstadoTelegram {
  configurado: boolean
  /** Solo para el de autorizaciones: false = no tiene token propio y usa el de informes. */
  propio?: boolean
  usuario?: string
  conectado?: boolean
  error?: string
}

/** Con bot = 'autorizaciones' y sin token propio, informa el de informes (que es el que manda). */
export async function estadoTelegram(hubUrl: string, pedido: BotTelegram = 'informes'): Promise<EstadoTelegram> {
  const bot: BotTelegram = pedido === 'autorizaciones' && botAutorizacionesPropio() ? 'autorizaciones' : 'informes'
  const propio = pedido === 'autorizaciones' ? { propio: bot === 'autorizaciones' } : {}
  if (!telegramActivo()) return { configurado: false, ...propio }
  try {
    const [yo, hook] = await Promise.all([llamar<{ username?: string }>('getMe', undefined, bot), llamar<{ url?: string; allowed_updates?: string[] }>('getWebhookInfo', undefined, bot)])
    if (!yo.ok) return { configurado: true, ...propio, error: yo.description }
    // Sin callback_query, Telegram no avisa cuando alguien toca un botón
    const conectado = hook.result?.url === urlWebhook(hubUrl, bot) && Boolean(hook.result?.allowed_updates?.includes('callback_query'))
    return { configurado: true, ...propio, usuario: yo.result?.username, conectado }
  } catch (e) {
    return { configurado: true, ...propio, error: `No se pudo contactar Telegram: ${(e as Error).name}` }
  }
}

const urlWebhook = (hubUrl: string, bot: BotTelegram) =>
  `${hubUrl.replace(/\/$/, '')}/api/informe?evento=telegram${bot === 'autorizaciones' ? '&bot=autorizaciones' : ''}`

/** Le dice a Telegram adónde mandar lo que le escriben a cada bot (los dos, si está el de autorizaciones). */
export async function conectarBotTelegram(hubUrl: string): Promise<{ ok: boolean; error?: string }> {
  if (!telegramActivo()) return { ok: false, error: 'Falta TELEGRAM_BOT_TOKEN en Vercel' }
  const bots: BotTelegram[] = botAutorizacionesPropio() ? ['informes', 'autorizaciones'] : ['informes']
  for (const bot of bots) {
    const r = await llamar('setWebhook', { url: urlWebhook(hubUrl, bot), secret_token: secretoWebhookTelegram(bot), allowed_updates: ['message', 'callback_query'] }, bot)
    if (!r.ok) return { ok: false, error: `Bot de ${bot}: ${r.description}` }
  }
  return { ok: true }
}

/** Para textos con parse_mode HTML: lo que viene de datos (nombres) no puede romper el formato. */
export const escaparHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
