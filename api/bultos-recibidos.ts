/**
 * Proxy de lectura: devuelve los números de remito que POLO marcó como
 * RECIBIDO en la app de Transporte, para pintarlos en verde en
 * Facturación Fábrica.
 *
 * Flujo: PWA Mito (JWT Supabase) -> esta función -> edge function de Transporte
 *        (bultos-recibidos) -> Supabase de Transporte (tabla bultos)
 *
 * El endpoint apunta al proyecto de transporte (URL propia + anon key pública)
 * y lleva un secret compartido (MITO_CRUCE_KEY) que la edge function valida.
 * NUNCA se exponen secrets al navegador: solo viajan del server de Mito al server de transporte.
 *
 * Variables de entorno en Vercel (sin prefijo VITE_):
 *   TRANSPORTE_URL                 - URL base Supabase de transporte, ej https://lrizsqpefuprmrwbtbtu.supabase.co
 *   TRANSPORTE_ANON_KEY            - anon key de transporte (pública)
 *   MITO_CRUCE_KEY                 - secret compartido con la edge function de transporte
 */
import webpush from 'web-push'
import { autorizado, mismoSecreto } from '../src/lib/apiAuth.js'

type Req = {
  method?: string
  headers: { authorization?: string; 'x-mito-secret'?: string | string[] }
  body?: string | Record<string, unknown>
  query?: Record<string, string | string[] | undefined>
}

type Res = {
  status(code: number): Res
  setHeader(name: string, value: string): Res
  json(body: unknown): void
}

/** Usuario aprobado en la base (no alcanza con un JWT válido: el registro es abierto); Facturación fábrica (única pantalla que lo usa). */
const usuarioValido = (token: string) => autorizado(token, ['mayorista.facturacion.view'])

/* ------------------------------------------------------------------ */
/*  Destinos con escala (ej. BULL, que pasa por CENTRAL)               */
/* ------------------------------------------------------------------ */
/*
 * POST /api/bultos-recibidos?tipo=escala  (header x-mito-secret = MITO_CRUCE_KEY)
 *   { evento: 'llegada' | 'entrega', remitos: [{ remito, fecha, bultos, destino, escala }] }
 *
 * Lo llama la edge function notificar-escala de Transporte cuando el depósito
 * de escala tilda que llegaron los bultos (llegada) o los entrega al destino
 * con la foto del remito firmado (entrega). Completa en Facturación fábrica:
 *   llegada -> F.Recep (fecha_recepcion_polo)
 *   entrega -> F.Envio (fecha_envio)
 * solo donde está vacía, y manda la notificación push al rol mayorista.
 * Variables: MITO_CRUCE_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY y las VAPID del push.
 */

interface RemitoEscala { remito: string; fecha: string; bultos: number; destino: string; escala: string }

// Misma regla que FacturacionFabrica.tsx y la edge function bultos-recibidos
function normalizarRemito(raw: string | null | undefined): string {
  let s = (raw ?? '').trim().toUpperCase()
  s = s.replace(/-/g, '/')
  s = s.replace(/\(\d+\/\d+\)$/, '')
  s = s.split('/').map((p) => p.trim()).filter(Boolean).join('/')
  return s
}

function cuerpoDe(req: Req): Record<string, unknown> {
  if (typeof req.body === 'string') return (JSON.parse(req.body || '{}') ?? {}) as Record<string, unknown>
  return req.body ?? {}
}

/** PostgREST del Hub con la service role */
async function rest(ruta: string, init: RequestInit = {}): Promise<Response> {
  const url = process.env.SUPABASE_URL!
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!
  return fetch(`${url}/rest/v1/${ruta}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  })
}

const fechaOk = (f: string) => /^\d{4}-\d{2}-\d{2}$/.test(f)

async function notificarMayorista(evento: 'llegada' | 'entrega', remitos: RemitoEscala[], clientes: string[]) {
  const pub = process.env.VAPID_PUBLIC_KEY
  const priv = process.env.VAPID_PRIVATE_KEY
  if (!pub || !priv) return { enviados: 0, error: 'Faltan las claves VAPID' }
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'https://hub-mito.vercel.app', pub, priv)

  const rU = await rest('usuario_roles?select=usuario_id&rol_codigo=eq.mayorista')
  if (!rU.ok) return { enviados: 0, error: `usuario_roles ${rU.status}` }
  const uids = [...new Set(((await rU.json()) as { usuario_id: string }[]).map((u) => u.usuario_id))]
    .filter((u) => /^[0-9a-f-]{36}$/i.test(u))
  if (!uids.length) return { enviados: 0, receptores: 0 }
  const rS = await rest(`push_suscripciones?select=endpoint,p256dh,auth&usuario_id=in.(${uids.join(',')})`)
  if (!rS.ok) return { enviados: 0, error: `push_suscripciones ${rS.status}` }
  const subs = (await rS.json()) as { endpoint: string; p256dh: string; auth: string }[]

  const destino = remitos[0]?.destino || 'destino'
  const escala = remitos[0]?.escala || 'el depósito'
  const bultos = remitos.reduce((n, r) => n + (Number(r.bultos) || 0), 0)
  const lista = remitos.slice(0, 6).map((r) => r.remito).join(', ') + (remitos.length > 6 ? ` y ${remitos.length - 6} más` : '')
  const quienes = clientes.length ? ` · ${clientes.slice(0, 3).join(', ')}${clientes.length > 3 ? '…' : ''}` : ''
  const nb = `${bultos} bulto${bultos !== 1 ? 's' : ''}`
  const payload = JSON.stringify(evento === 'llegada'
    ? { title: `📦 Para ${destino}: llegó a ${escala}`, body: `${nb} · remito ${lista}${quienes}. F.Recep cargada.`, url: '/mayorista/facturacion-fabrica', urgente: false }
    : { title: `🚚 Entregado a ${destino}`, body: `${escala} entregó ${nb} · remito ${lista}${quienes}. F.Envio cargada.`, url: '/mayorista/facturacion-fabrica', urgente: false })

  let enviados = 0
  const vencidas: string[] = []
  await Promise.all(subs.map((s) =>
    webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400 })
      .then(() => { enviados++ })
      .catch((e: { statusCode?: number }) => { if (e.statusCode === 404 || e.statusCode === 410) vencidas.push(s.endpoint) })))
  if (vencidas.length) {
    await rest(`push_suscripciones?endpoint=in.(${vencidas.map((v) => `"${v.replace(/"/g, '')}"`).join(',')})`, { method: 'DELETE' })
  }
  return { enviados, receptores: uids.length, suscripciones: subs.length }
}

async function eventoEscala(req: Req, res: Res) {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(500).json({ error: 'Falta la configuración de Supabase' })
  }
  let body: Record<string, unknown>
  try { body = cuerpoDe(req) } catch { return res.status(400).json({ error: 'Cuerpo inválido' }) }
  const evento = body.evento === 'llegada' || body.evento === 'entrega' ? body.evento : null
  const remitos = (Array.isArray(body.remitos) ? body.remitos : [])
    .map((r) => r as RemitoEscala)
    .filter((r) => r && typeof r.remito === 'string' && typeof r.fecha === 'string' && fechaOk(r.fecha))
    .map((r) => ({ ...r, remito: normalizarRemito(r.remito) }))
    .filter((r) => r.remito)
    .slice(0, 500)
  if (!evento || !remitos.length) return res.status(400).json({ error: 'Falta evento o remitos' })

  const campo = evento === 'llegada' ? 'fecha_recepcion_polo' : 'fecha_envio'
  const fechaDe = new Map(remitos.map((r) => [r.remito, r.fecha]))

  // Renglones de facturación con ese campo vacío (últimos 6 meses) que coinciden por remito
  // Se filtra por el primer número de cada remito (PostgREST corta en 1000 filas)
  // y después se compara exacto con la misma normalización.
  const desde = new Date(Date.now() - 180 * 86400000).toISOString()
  const nums = [...new Set(remitos.map((r) => r.remito.split('/')[0].replace(/[^0-9A-Z]/g, '')).filter(Boolean))]
  const filtro = `or=(${nums.map((n) => `n_remito.ilike.*${n}*`).join(',')})`
  const rF = await rest(`facturacion_fabrica?select=id,n_remito,razon_social&${campo}=is.null&created_at=gte.${desde}&${filtro}`)
  if (!rF.ok) return res.status(502).json({ error: `No se pudo leer facturacion_fabrica (${rF.status})` })
  const filas = ((await rF.json()) as { id: string; n_remito: string | null; razon_social: string | null }[])
    .filter((f) => fechaDe.has(normalizarRemito(f.n_remito)))

  const destino = remitos[0].destino || 'destino'
  const escala = remitos[0].escala || 'depósito'
  const detalle = evento === 'llegada' ? `llegó a ${escala} (de paso a ${destino})` : `${escala} lo entregó a ${destino}`
  let actualizados = 0
  for (const f of filas) {
    const fecha = fechaDe.get(normalizarRemito(f.n_remito))!
    // El historial va primero: con F.Envio, MITO SRL / REPO LOC se borran solos
    await rest('historial', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ entidad: 'facturacion', registro_id: f.id, accion: 'modificacion', usuario_nombre: 'Transporte', usuario_email: null, detalle: `${campo} = ${fecha} (${detalle})` }),
    }).catch(() => null)
    const rP = await rest(`facturacion_fabrica?id=eq.${f.id}&${campo}=is.null`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ [campo]: fecha }),
    })
    if (rP.ok) actualizados++
  }

  const clientes = [...new Set(filas.map((f) => (f.razon_social ?? '').trim()).filter(Boolean))]
  const push = await notificarMayorista(evento, remitos, clientes).catch((e) => ({ enviados: 0, error: String(e) }))
  return res.status(200).json({ ok: true, campo, actualizados, push })
}

export default async function handler(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'no-store')

  // Aviso de Transporte (servidor a servidor, con el secret compartido)
  const tipo = Array.isArray(req.query?.tipo) ? req.query?.tipo[0] : req.query?.tipo
  if (tipo === 'escala') {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })
    const clave = req.headers['x-mito-secret']
    if (typeof clave !== 'string' || !mismoSecreto(clave, process.env.MITO_CRUCE_KEY ?? '')) {
      return res.status(401).json({ error: 'No autorizado' })
    }
    return eventoEscala(req, res)
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido' })
  }

  const auth = req.headers.authorization ?? ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!token || !(await usuarioValido(token))) {
    return res.status(401).json({ error: 'No autorizado' })
  }

  const trUrl = process.env.TRANSPORTE_URL
  const trAnon = process.env.TRANSPORTE_ANON_KEY
  const secret = process.env.MITO_CRUCE_KEY
  if (!trUrl || !trAnon || !secret) {
    return res.status(500).json({ error: 'Falta configurar TRANSPORTE_URL / TRANSPORTE_ANON_KEY / MITO_CRUCE_KEY' })
  }

  try {
    const fnResp = await fetch(`${trUrl.replace(/\/$/, '')}/functions/v1/bultos-recibidos`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: trAnon,
        Authorization: `Bearer ${trAnon}`,
        'x-mito-secret': secret,
      },
      body: JSON.stringify({}),
    })
    const body = (await fnResp.json().catch(() => ({}))) as { ok?: boolean; recibidos?: string[]; fechas?: Record<string, string>; error?: string }
    if (!fnResp.ok) {
      return res.status(502).json({ error: body.error ?? `Error ${fnResp.status} llamando a transporte` })
    }
    return res.status(200).json({ ok: true, recibidos: body.recibidos ?? [], fechas: body.fechas ?? {} })
  } catch (e) {
    return res.status(502).json({ error: e instanceof Error ? e.message : String(e) })
  }
}
