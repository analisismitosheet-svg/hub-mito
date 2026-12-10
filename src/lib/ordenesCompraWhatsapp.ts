/**
 * Órdenes de compras · WhatsApp (solo servidor, lo usa api/informe.ts).
 *
 * - pedirAutorizacionOc(token, numero): el usuario tocó «Pedir autorización». La RPC
 *   oc_pedir_autorizacion (con SU sesión: valida permisos) deja los envíos en cola y
 *   devuelve a quién mandarle; acá se manda la plantilla con un botón al link de ese envío.
 * - ampliarAvisosOc(): pg_cron cada 5 min (?evento=diarios): si nadie respondió en N horas,
 *   le llega también a los demás autorizadores.
 * - Horario hábil (HORARIO_OC, lun. a vie. de 9 a 18, sin feriados): fuera de hora los pedidos quedan
 *   en cola («en espera») y el cron los manda al abrir; tampoco se amplía fuera de hora.
 * - La respuesta se da en /oc/:token (src/pages/AutorizarOc.tsx, sql/ordenes_compra_link.sql).
 * - Plantilla «oc_autorizar_link» (es_AR): estado y alta en Meta desde Autorizadores (admin).
 */
import { enviarConVentana } from './informesServidor.js'
import { chatDe, enviarDocumentoTelegram, enviarTelegram, llamar, telegramActivo, type BotonTelegram } from './telegram.js'

export const PLANTILLA_OC = 'oc_autorizar_link'
const IDIOMA = 'es_AR'
const URL_OC = 'https://hub-mito.vercel.app/oc/'
/** Cuenta de WhatsApp Business (WABA) de «hub mito informes». */
const WABA_ID = process.env.WHATSAPP_WABA_ID || '3764563940363184'
const version = () => process.env.WHATSAPP_VERSION || 'v23.0'

function rest(ruta: string, init: RequestInit = {}): Promise<Response> {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Falta SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY')
  return fetch(`${url}/rest/v1/${ruta}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  })
}

async function rpcServicio<T>(nombre: string, params: Record<string, unknown>): Promise<T> {
  const r = await rest(`rpc/${nombre}`, { method: 'POST', body: JSON.stringify(params) })
  const j = (await r.json().catch(() => null)) as T & { message?: string }
  if (!r.ok) throw new Error((j as { message?: string })?.message ?? `${nombre}: HTTP ${r.status}`)
  return j
}

/** RPC con la sesión del usuario (la RLS / los permisos los valida la base). */
async function rpcUsuario<T>(token: string, nombre: string, params: Record<string, unknown>): Promise<T> {
  const url = process.env.SUPABASE_URL
  const anon = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !anon) throw new Error('Falta SUPABASE_URL / SUPABASE_ANON_KEY')
  const r = await fetch(`${url}/rest/v1/rpc/${nombre}`, {
    method: 'POST',
    headers: { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  const j = (await r.json().catch(() => null)) as T & { message?: string }
  if (!r.ok) throw new Error((j as { message?: string })?.message ?? `${nombre}: HTTP ${r.status}`)
  return j
}

interface EnvioCola { id: number; nombre: string; telefono: string }
interface DatosOc {
  numero: number; tipo: string; proveedor: string; monto: number | null; observacion: string | null; cargo: string | null
  /** «compra» = autorización de compra (OC de Compras, antes de la financiera) */
  etapa?: 'compra' | 'financiera'
}
interface Lote { envios: EnvioCola[] | null; oc: DatosOc }

const pesos = (v: number | null) => (v == null ? 'sin monto' : '$ ' + Number(v).toLocaleString('es-AR', { minimumFractionDigits: Number.isInteger(Number(v)) ? 0 : 2, maximumFractionDigits: 2 }))
const corto = (s: string | null | undefined, n: number) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return (t.length > n ? t.slice(0, n - 1) + '…' : t) || '-'
}

/** Link por envío, para saber quién respondió. */
async function tokenDelEnvio(id: number): Promise<string | null> {
  const r = await rest(`ordenes_compra_whatsapp?id=eq.${id}&select=token`)
  const filas = r.ok ? ((await r.json().catch(() => [])) as Array<{ token?: string }>) : []
  return filas[0]?.token ?? null
}

export interface ExtrasOc { forma_pago?: string | null; plazo?: string | null; fecha_entrega?: string | null }
interface FilaExtras extends ExtrasOc { archivo_path?: string | null; archivo_url?: string | null }

/** Datos de la OC que no vienen en el lote (solo Telegram: la plantilla de WhatsApp tiene campos fijos). */
async function extrasOc(numero: number): Promise<FilaExtras> {
  const r = await rest(`ordenes_compra?numero=eq.${numero}&select=forma_pago,plazo,fecha_entrega,archivo_path,archivo_url`).catch(() => null)
  return r?.ok ? (((await r.json().catch(() => [])) as FilaExtras[])[0] ?? {}) : {}
}

/** Telegram no acepta más de 50 MB por bot. */
const MAX_ARCHIVO = 50 * 1024 * 1024

/** Baja el archivo adjunto de la OC del bucket privado «ordenes-compra» (service role). */
async function bajarArchivoOc(path: string, bucket = 'ordenes-compra'): Promise<{ archivo: Buffer; nombre: string; tipo: string } | null> {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  const r = await fetch(`${url}/storage/v1/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(30_000),
  })
  if (!r.ok) return null
  const archivo = Buffer.from(await r.arrayBuffer())
  if (!archivo.length || archivo.length > MAX_ARCHIVO) return null
  // «1796417582706_Transporte_2027.pdf» → «Transporte_2027.pdf»
  const nombre = (path.split('/').pop() ?? 'archivo').replace(/^\d{10,}_/, '') || 'archivo'
  return { archivo, nombre, tipo: r.headers.get('content-type') ?? 'application/octet-stream' }
}

/** «Forma de pago: Bancos», «Plazo: Transferencias», «Entrega: 05/11/2026»; solo lo que está cargado. */
export function lineasExtraOc(x: ExtrasOc): string {
  const limpio = (s?: string | null) => String(s ?? '').replace(/\s+/g, ' ').trim()
  const fecha = /^(\d{4})-(\d{2})-(\d{2})/.exec(x.fecha_entrega ?? '')
  return [
    limpio(x.forma_pago) && `Forma de pago: ${corto(x.forma_pago, 80)}`,
    limpio(x.plazo) && `Plazo: ${corto(x.plazo, 80)}`,
    fecha && `Entrega: ${fecha[3]}/${fecha[2]}/${fecha[1]}`,
  ].filter(Boolean).join('\n')
}

async function mandarPlantilla(envio: EnvioCola, oc: DatosOc): Promise<{ ok: boolean; detalle: string; wamid?: string }> {
  const parametros = [
    envio.nombre, String(oc.numero), oc.tipo, corto(oc.proveedor, 80), pesos(oc.monto), corto(oc.observacion, 200), corto(oc.cargo, 60),
  ]
  try {
    const link = await tokenDelEnvio(envio.id)
    if (!link) return { ok: false, detalle: 'No se pudo generar el link del envío' }
    // Con la ventana de 24 h abierta sale gratis: el mismo texto, con el link en lugar del botón
    const texto = parametros
      .reduce((t, valor, i) => t.replace(`{{${i + 1}}}`, () => valor), CUERPO)
      .replace('Tocá el botón para verla y responder.', `Entrá para verla y responder:\n${URL_OC}${link}`)
    if (telegramActivo()) {
      const fila = await extrasOc(oc.numero)
      const extra = lineasExtraOc(fila)
      const cuerpo = texto
        .replace('hay una orden de compra para autorizar.', oc.etapa === 'compra'
          ? 'hay una orden de compra para la AUTORIZACIÓN DE COMPRA (después pasa a la financiera).'
          : 'hay una orden de compra para la autorización financiera.')
        .replace(/\nQué es:/, extra ? `\n${extra}\nQué es:` : '\nQué es:')
        .replace(/Entrá para verla y responder:[\s\S]*$/, 'Respondé con los botones.')
      const linkExterno = !fila.archivo_path && /^https?:\/\//i.test(fila.archivo_url ?? '') ? fila.archivo_url! : null
      const t = await enviarTelegram(envio.telefono, cuerpo, null, botonesOc(envio.id, link, linkExterno))
      if (!t.ok) return { ok: false, detalle: t.detalle }
      // El archivo adjunto de la OC va justo debajo, para verlo sin salir de Telegram
      if (fila.archivo_path) {
        const a = await bajarArchivoOc(fila.archivo_path).catch(() => null)
        const d = a ? await enviarDocumentoTelegram(envio.telefono, a.archivo, a.nombre, `Archivo de la OC N° ${oc.numero}`, a.tipo) : null
        if (!d?.ok) return { ok: true, detalle: `enviado por Telegram (sin el archivo: ${d?.detalle ?? 'no se pudo bajar'})` }
        return { ok: true, detalle: 'enviado por Telegram con el archivo' }
      }
      return { ok: true, detalle: 'enviado por Telegram' }
    }
    const r = await enviarConVentana(
      envio.telefono,
      { type: 'text', text: { preview_url: true, body: texto } },
      {
        type: 'template',
        template: {
          name: PLANTILLA_OC,
          language: { code: IDIOMA },
          components: [
            { type: 'body', parameters: parametros.map((t) => ({ type: 'text', text: t })) },
            { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: link }] },
          ],
        },
      },
    )
    return r.ok ? { ok: true, detalle: 'enviado', wamid: r.wamid } : { ok: false, detalle: r.detalle }
  } catch (e) {
    return { ok: false, detalle: `No se pudo contactar WhatsApp: ${(e as Error).message}` }
  }
}

/* ---------------- Botones de Telegram ---------------- */
const botonesOc = (id: number, token: string, archivoUrl?: string | null): BotonTelegram[][] => [
  [{ text: 'Autorizar', callback_data: `oc:a:${id}` }, { text: 'No autorizar', callback_data: `oc:n:${id}` }],
  [{ text: 'Ver detalle', url: `${URL_OC}${token}` }, ...(archivoUrl ? [{ text: 'Ver archivo', url: archivoUrl }] : [])],
]

export interface BotonPulsado {
  id?: string
  data?: string
  from?: { id?: number }
  message?: { message_id?: number; text?: string; chat?: { id?: number } }
}

/**
 * Alguien tocó un botón: un solo toque responde, sin clave ni confirmación (decisión del usuario). El botón
 * solo vale desde el chat vinculado al teléfono de ese envío, y la respuesta queda a nombre de esa persona.
 */
export async function procesarBotonOc(b: BotonPulsado): Promise<void> {
  const responder = (text?: string) => llamar('answerCallbackQuery', { callback_query_id: b.id, ...(text ? { text, show_alert: true } : {}) })
  const m = /^oc:(a|n):(\d+)$/.exec(b.data ?? '')
  const chat = b.message?.chat?.id
  const mensaje = b.message?.message_id
  if (!m || !chat || !mensaje) return void (await responder())
  const [, accion, id] = m

  const r = await rest(`ordenes_compra_whatsapp?id=eq.${id}&select=numero,nombre,telefono,token`)
  const envio = (r.ok ? ((await r.json().catch(() => [])) as Array<{ numero: number; nombre: string; telefono: string; token: string }>) : [])[0]
  const dueno = envio ? await chatDe(envio.telefono) : null
  if (!envio || !dueno || dueno !== chat || b.from?.id !== chat) return void (await responder('Este pedido no es para vos.'))

  let resultado: { oc?: { etapa?: string; autorizada_por?: string | null; cancelada_por?: string | null; no_autorizada?: boolean } | null; error?: string }
  try {
    resultado = await rpcServicio('oc_telegram_responder', { p_envio: Number(id), p_autoriza: accion === 'a' })
  } catch {
    return void (await responder('No se pudo registrar la respuesta. Probá de nuevo.'))
  }
  const oc = resultado.oc
  if (!oc) return void (await responder('No se encontró la orden.'))
  const estado = oc.autorizada_por
    ? (oc.etapa === 'compra' ? `Autorización de compra dada por ${oc.autorizada_por}. Pasa a la financiera.` : `Autorizada por ${oc.autorizada_por}.`)
    : oc.no_autorizada
      ? `No autorizada por ${oc.cancelada_por ?? '—'}.`
      : `Cancelada por ${oc.cancelada_por ?? '—'}.`
  const base = (b.message?.text ?? `OC N° ${envio.numero}`).replace(/\n*Respondé con los botones\.$/, '')
  await llamar('editMessageText', { chat_id: chat, message_id: mensaje, text: `${base}\n\n${estado}`.slice(0, 4096) })
  await responder()
  // Dada la autorización de compra, la financiera se pide sola
  if (oc.etapa === 'compra' && oc.autorizada_por) await pedirFinancieraPendiente(envio.numero).catch(() => undefined)
}

/** OC con la autorización de compra dada y la financiera sin pedir: la pide (una o todas). */
async function pedirFinancieraPendiente(numero: number | null): Promise<number> {
  const lotes = await rpcServicio<Lote[]>('oc_financiera_pendiente', { p_numero: numero })
  let enviados = 0
  for (const l of lotes ?? []) enviados += (await mandarLote(l)).enviados
  return enviados
}

/* ---------------- Horario hábil ---------------- */
/** Los pedidos de autorización salen de lunes a viernes de 9 a 18 (hora de Argentina), sin feriados. */
const HORA_DESDE = 9
const HORA_HASTA = 18
export const HORARIO_OC = `lun. a vie. de ${HORA_DESDE} a ${HORA_HASTA} h`
const EN_ESPERA = `en espera: fuera del horario (${HORARIO_OC}), sale cuando abra`

/** Feriado de RR. HH. → Feriados, la misma regla que los informes diarios. Si no se puede leer, no frena. */
async function esFeriadoOc(fecha: string): Promise<boolean> {
  const r = await rest(`objetivos_feriados?select=local&fecha=eq.${fecha}`).catch(() => null)
  if (!r?.ok) return false
  const filas = (await r.json().catch(() => [])) as Array<{ local: string | null }>
  return filas.some((f) => !f.local || ['INDOD', 'POLO52'].includes(f.local.toUpperCase()))
}

export async function enHorarioOc(now = new Date()): Promise<boolean> {
  const ar = new Date(now.getTime() - 3 * 3600_000)
  const dia = ar.getUTCDay()
  const hora = ar.getUTCHours()
  if (dia === 0 || dia === 6 || hora < HORA_DESDE || hora >= HORA_HASTA) return false
  return !(await esFeriadoOc(ar.toISOString().slice(0, 10)))
}

async function marcarEnvio(id: number, cambios: Record<string, unknown>) {
  await rest(`ordenes_compra_whatsapp?id=eq.${id}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify(cambios),
  }).catch(() => undefined)
}

/**
 * Al abrir el horario (cron de cada 5 min): manda los pedidos que quedaron en espera. Si la OC ya se respondió
 * o se canceló mientras tanto, no se manda. La espera para ampliar (`horas_espera`) arranca recién ahora.
 */
async function mandarEnEspera(): Promise<number> {
  const r = await rest(`ordenes_compra_whatsapp?estado=eq.pendiente&respuesta=is.null&detalle=like.en%20espera*&select=id,numero,nombre,telefono,motivo&order=id`)
  const envios = r.ok ? ((await r.json().catch(() => [])) as Array<EnvioCola & { numero: number; motivo: string }>) : []
  if (!envios.length) return 0
  const numeros = [...new Set(envios.map((e) => e.numero))]
  const rO = await rest(`ordenes_compra?numero=in.(${numeros.join(',')})&select=numero,tipo,proveedor,monto_bruto,observacion,creada_por_nombre,responsable,pasos,cancelada_at`)
  const ocs = rO.ok ? ((await rO.json().catch(() => [])) as Array<{
    numero: number; tipo: string; proveedor: string; monto_bruto: number | null; observacion: string | null
    creada_por_nombre: string | null; responsable: string | null; pasos: Record<string, unknown> | null; cancelada_at: string | null
  }>) : []
  let enviados = 0
  const pedidas = new Set<number>()
  for (const e of envios) {
    const o = ocs.find((x) => x.numero === e.numero)
    if (!o) continue
    const paso = e.motivo === 'compra' ? 'acomp' : 'autor'
    if (o.cancelada_at || o.pasos?.[paso]) {
      await marcarEnvio(e.id, { estado: 'error', detalle: 'no se mandó: la OC ya estaba respondida o cancelada al abrir el horario' })
      continue
    }
    const res = await mandarPlantilla(e, {
      numero: o.numero, tipo: o.tipo, proveedor: o.proveedor, monto: o.monto_bruto, observacion: o.observacion,
      cargo: o.creada_por_nombre ?? o.responsable, etapa: e.motivo === 'compra' ? 'compra' : 'financiera',
    })
    await marcarEnvio(e.id, { estado: res.ok ? 'enviado' : 'error', detalle: res.detalle.slice(0, 400), wamid: res.wamid ?? null })
    if (res.ok) enviados++
    if (e.motivo === 'pedido') pedidas.add(e.numero)
  }
  // Las horas para ampliar el aviso se cuentan desde que salió de verdad, no desde la noche anterior
  const ahora = new Date().toISOString()
  for (const n of pedidas) {
    await rest(`ordenes_compra?numero=eq.${n}&ampliada_at=is.null`, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ pedida_at: ahora }),
    }).catch(() => undefined)
  }
  return enviados
}

async function mandarLote(l: Lote): Promise<{ enviados: number; enEspera: number; errores: string[]; destinatarios: string[] }> {
  const out = { enviados: 0, enEspera: 0, errores: [] as string[], destinatarios: [] as string[] }
  // Fuera de horario quedan en cola (estado pendiente) y los manda el cron cuando abre
  if (l.envios?.length && !(await enHorarioOc())) {
    for (const e of l.envios) {
      await marcarEnvio(e.id, { detalle: EN_ESPERA })
      out.enEspera++
      out.destinatarios.push(e.nombre)
    }
    return out
  }
  for (const e of l.envios ?? []) {
    const r = await mandarPlantilla(e, l.oc)
    await rest(`ordenes_compra_whatsapp?id=eq.${e.id}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ estado: r.ok ? 'enviado' : 'error', detalle: r.detalle.slice(0, 400), wamid: r.wamid ?? null }),
    }).catch(() => undefined)
    if (r.ok) { out.enviados++; out.destinatarios.push(e.nombre) } else out.errores.push(`${e.nombre}: ${r.detalle}`)
  }
  return out
}

export async function pedirAutorizacionOc(token: string, numero: number) {
  const lote = await rpcUsuario<Lote>(token, 'oc_pedir_autorizacion', { p_numero: numero })
  const r = await mandarLote(lote)
  return { ok: r.enviados > 0 || r.enEspera > 0, horario: HORARIO_OC, ...r }
}

export async function ampliarAvisosOc(): Promise<{ ocs: number; enviados: number; fueraDeHorario?: boolean }> {
  // Fuera de horario no se manda ni se amplía nada: lo que espera sale al abrir
  if (!(await enHorarioOc())) return { ocs: 0, enviados: 0, fueraDeHorario: true }
  const enEspera = await mandarEnEspera().catch(() => 0)
  const lotes = await rpcServicio<Lote[]>('oc_ampliar_avisos', {})
  // También las que recibieron la autorización de compra por el link o el hub (Telegram la pide al instante)
  let enviados = await pedirFinancieraPendiente(null).catch(() => 0)
  for (const l of lotes ?? []) enviados += (await mandarLote(l)).enviados
  return { ocs: lotes?.length ?? 0, enviados: enviados + enEspera }
}

/* ---------------- Plantilla en Meta ---------------- */
const CUERPO =
  'Hola {{1}}, hay una orden de compra para autorizar.\n\n' +
  'OC N° {{2}} · {{3}}\nProveedor: {{4}}\nMonto bruto: {{5}}\nQué es: {{6}}\nCargó: {{7}}\n\n' +
  'Tocá el botón para verla y responder.'
const EJEMPLO = ['Diego', '15550', 'Gastos', 'LAVORIS SRL', '$ 39.688', 'Control de ausentismo a domicilio', 'Sanchez Silvina']

export async function estadoPlantillaOc(): Promise<{ existe: boolean; estado?: string; motivo?: string; error?: string }> {
  const token = process.env.WHATSAPP_TOKEN
  if (!token) return { existe: false, error: 'Falta WHATSAPP_TOKEN en Vercel' }
  const r = await fetch(`https://graph.facebook.com/${version()}/${WABA_ID}/message_templates?name=${PLANTILLA_OC}&fields=name,status,language,rejected_reason`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const j = (await r.json().catch(() => null)) as { data?: Array<{ name: string; status: string; language: string; rejected_reason?: string }>; error?: { message?: string } } | null
  if (!r.ok) return { existe: false, error: j?.error?.message ?? `Meta respondió ${r.status}` }
  const t = j?.data?.find((x) => x.name === PLANTILLA_OC && x.language === IDIOMA)
  return t ? { existe: true, estado: t.status, motivo: t.rejected_reason && t.rejected_reason !== 'NONE' ? t.rejected_reason : undefined } : { existe: false }
}

export async function crearPlantillaOc(): Promise<{ existe: boolean; estado?: string; motivo?: string; error?: string }> {
  const token = process.env.WHATSAPP_TOKEN
  if (!token) return { existe: false, error: 'Falta WHATSAPP_TOKEN en Vercel' }
  const ya = await estadoPlantillaOc()
  if (ya.existe) return ya
  const r = await fetch(`https://graph.facebook.com/${version()}/${WABA_ID}/message_templates`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: PLANTILLA_OC,
      language: IDIOMA,
      category: 'UTILITY',
      components: [
        { type: 'BODY', text: CUERPO, example: { body_text: [EJEMPLO] } },
        { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'Ver y responder', url: `${URL_OC}{{1}}`, example: [`${URL_OC}ejemplo`] }] },
      ],
    }),
  })
  const j = (await r.json().catch(() => null)) as { id?: string; status?: string; category?: string; error?: { message?: string; error_user_msg?: string } } | null
  if (!r.ok) return { existe: false, error: j?.error?.error_user_msg ?? j?.error?.message ?? `Meta respondió ${r.status}` }
  return { existe: true, estado: j?.status ?? 'PENDING', motivo: j?.category && j.category !== 'UTILITY' ? `Meta la pasó a ${j.category}` : undefined }
}

/* ---------------- Solicitud de alta de proveedor en Flexxus ---------------- */
interface FilaAlta {
  id: number; razon_social: string; cuit: string; contacto: string | null; telefono: string; mail: string; alias: string
  banco: string | null; cbu: string | null; titular: string | null; forma_pago: string; plazo_pago: string
  constancia_path: string; observacion: string | null; pedida_por: string | null; pedida_por_nombre: string | null; aviso_at: string | null
}
const FORMAS_ALTA: Record<string, string> = { Bancos: 'Bancos', Cheques3ros: 'Cheques de terceros', Efectivo: 'Efectivo', MercadoPago: 'Mercado Pago' }
const cuitTxt = (c: string) => (c.length === 11 ? `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}` : c)

/** Aviso por Telegram de una solicitud de alta recién pedida (sql/ordenes_compra_altas_aviso.sql): texto con los
    datos y la constancia en PDF a los contactos de ordenes_compra_config.avisar_altas. Una sola vez por solicitud
    y solo la puede disparar quien la pidió. */
export async function avisarAltaProveedor(uid: string, id: number): Promise<{ enviados: string[]; errores: string[] }> {
  const r = await rest(`ordenes_compra_altas_proveedor?id=eq.${id}&select=*`)
  const a = ((await r.json().catch(() => [])) as FilaAlta[])[0]
  if (!a) throw new Error('No existe la solicitud')
  if (a.pedida_por !== uid) throw new Error('Solo quien pidió el alta puede avisar')
  if (a.aviso_at) return { enviados: [], errores: ['El aviso ya se había mandado'] }

  const marcar = (detalle: string) => rest(`ordenes_compra_altas_proveedor?id=eq.${id}`, {
    method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ aviso_at: new Date().toISOString(), aviso_detalle: detalle }),
  })
  const rc = await rest('ordenes_compra_config?id=eq.1&select=avisar_altas')
  const ids = (((await rc.json().catch(() => [])) as Array<{ avisar_altas: string[] }>)[0]?.avisar_altas ?? []).filter((x) => /^[0-9a-f-]{36}$/i.test(x))
  if (!ids.length) { await marcar('sin destinatarios (Autorizadores › Avisos de alta)'); return { enviados: [], errores: ['No hay nadie elegido para el aviso'] } }
  if (!telegramActivo()) { await marcar('Telegram no está configurado'); return { enviados: [], errores: ['Telegram no está configurado'] } }
  const rk = await rest(`informes_contactos?id=in.(${ids.join(',')})&activo=eq.true&select=nombre,telefono`)
  const contactos = (await rk.json().catch(() => [])) as Array<{ nombre: string; telefono: string }>

  const texto = [
    'Hola {nombre}, hay una SOLICITUD DE ALTA DE PROVEEDOR en Flexxus.',
    '',
    `N° ${a.id} · ${corto(a.razon_social, 80)}`,
    `CUIT: ${cuitTxt(a.cuit)}`,
    `Contacto: ${[a.contacto, a.telefono].filter(Boolean).join(' · ')}`,
    `Mail: ${a.mail}`,
    `Alias: ${a.alias}`,
    [a.banco && `Banco: ${a.banco}`, a.cbu && `CBU/CVU: ${a.cbu}`, a.titular && `Titular: ${a.titular}`].filter(Boolean).join(' · '),
    `Pago: ${FORMAS_ALTA[a.forma_pago] ?? a.forma_pago} · ${a.plazo_pago}`,
    a.observacion ? `Obs.: ${corto(a.observacion, 300)}` : '',
    `Pidió: ${a.pedida_por_nombre ?? '-'}`,
    '',
    'Cuando esté cargado, marcalo «Dada de alta» en Órdenes de compras › Alta de proveedor.',
  ].filter((l, i, arr) => l !== '' || (i > 0 && arr[i - 1] !== '')).join('\n')
  const pdf = await bajarArchivoOc(a.constancia_path, 'oc-altas-proveedor').catch(() => null)

  const enviados: string[] = []
  const errores: string[] = []
  for (const c of contactos) {
    const t = await enviarTelegram(c.telefono, texto.replace('{nombre}', c.nombre.split(' ')[0]), null,
      [[{ text: 'Abrir altas de proveedor', url: 'https://hub-mito.vercel.app/compras/ordenes?altas=1' }]])
    if (!t.ok) { errores.push(`${c.nombre}: ${t.detalle}`); continue }
    if (pdf) await enviarDocumentoTelegram(c.telefono, pdf.archivo, pdf.nombre, `Constancia de CUIT · alta N° ${a.id}`, 'application/pdf').catch(() => null)
    enviados.push(c.nombre)
  }
  await marcar(enviados.length ? `Telegram a ${enviados.join(', ')}${pdf ? '' : ' (sin el PDF)'}${errores.length ? ` · errores: ${errores.join('; ')}` : ''}`
    : `no salió: ${errores.join('; ') || 'nadie activo en la agenda'}`)
  return { enviados, errores }
}
