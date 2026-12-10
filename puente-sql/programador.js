'use strict'
/**
 * Repo diaria y cascada PROGRAMADAS (Compras > Repo diaria > Automático del hub).
 *
 * Cada minuto le pregunta a Supabase (repo_auto_pendiente, con la clave del puente) si toca
 * correr algo: día de la semana y hora configurados, o «Correr ahora». Cuando toca:
 *
 *   REPO    1. Foto nueva del DWH (la misma de la pantalla, ~80 s).
 *           2. Días a cubrir: los días con venta DESPUÉS del último que ya tiene pedidos
 *              «REPO DIARIA (…)» en Dragon (así un lunes cubre sábado y domingo, y nunca
 *              repite días cargados a mano). Si en 2 semanas no hay ninguno: el último día.
 *           3. Carga un pedido VTD por local en Dragon (mismo código que el botón; saltea
 *              los locales que ya lo tienen).
 *           4. Si está prendido «Pedir armado»: trae los pedidos nuevos al hub
 *              (sync-pedidos-venta.js), pide el armado de esos pedidos y avisa por push.
 *   CASCADA 1. Misma foto (o una nueva si no corrió la repo).
 *           2. Días: los de la última repo cargada en Dragon (la cascada cubre lo que esa
 *              repo no pudo); si no hay, el último día con venta.
 *           3. Calcula con los parámetros guardados y crea el lote en Transferencias
 *              («AAMMDD - CASCADA dd-mm»). Si ya existe, no lo repite. Avisa por push.
 *           4. Indo por corte (10/12/2026, repo-indo.js): la cascada corre sin Indo y lo que
 *              los locales no cubren se guarda (indo_repo_falta). Los lunes y jueves, después
 *              de la cascada, se suma lo guardado y se reparte con el stock de Dragon INDOD de
 *              ese momento («AAMMDD - REPO INDO dd AL dd-mm»); lo pendiente de Indo que ya no
 *              tiene stock pasa a ✕ Faltante automático.
 *
 * El resultado queda en repo_auto_config (repo_log / cascada_log) y en data/programador.log.
 * Si falla, Supabase lo vuelve a ofrecer a los 15 minutos (hasta 3 veces en el día).
 * PUENTE_PROGRAMADOR=0 en .env (o en el entorno) lo apaga: así se prueba un puente de copia.
 */
const fs = require('fs')
const path = require('path')

const repoIndo = require('./repo-indo')

const LOG = path.join(__dirname, 'data', 'programador.log')
const CADA_MS = 60_000

function leerEnv(archivo) {
  const out = {}
  try {
    for (const linea of fs.readFileSync(archivo, 'utf8').split(/\r?\n/)) {
      const m = linea.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  } catch {
    /* opcional */
  }
  return out
}
const envHub = leerEnv(path.join(__dirname, '..', '.env'))
const cfg = (k) => process.env[k]
const SUPABASE_URL = () => cfg('SUPABASE_URL') ?? envHub.VITE_SUPABASE_URL
const SUPABASE_ANON_KEY = () => cfg('SUPABASE_ANON_KEY') ?? envHub.VITE_SUPABASE_ANON_KEY
const HUB_URL = () => (cfg('HUB_URL') || 'https://hub-mito.vercel.app').replace(/\/$/, '')

function anotar(texto) {
  const linea = `${new Date().toLocaleString('sv-SE')}  ${texto}`
  console.log(`[puente] programador: ${texto}`)
  try {
    fs.mkdirSync(path.dirname(LOG), { recursive: true })
    fs.appendFileSync(LOG, linea + '\n')
  } catch {
    /* sin log en disco */
  }
}

async function rpc(nombre, params) {
  const r = await fetch(`${SUPABASE_URL()}/rest/v1/rpc/${nombre}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY(), Authorization: `Bearer ${SUPABASE_ANON_KEY()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(60_000),
  })
  const cuerpo = await r.json().catch(() => null)
  if (!r.ok) throw new Error(`${nombre}: HTTP ${r.status} ${cuerpo?.message ?? ''}`.trim())
  return cuerpo
}

/** Aviso push del hub (armados nuevos / lote de transferencias). Si falla, queda la campana. */
async function avisarHub(tipo, cuerpo) {
  try {
    const r = await fetch(`${HUB_URL()}/api/push?tipo=${tipo}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Puente-Token': cfg('PUENTE_TOKEN') ?? '' },
      body: JSON.stringify(cuerpo ?? {}),
      signal: AbortSignal.timeout(60_000),
    })
    if (!r.ok) anotar(`aviso ${tipo}: HTTP ${r.status}`)
  } catch (e) {
    anotar(`aviso ${tipo}: ${e.message}`)
  }
}

// ---- Días ----
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * "REPO DIARIA (12/11/2026)" -> ['2026-11-12']
 * "REPO DIARIA (07/11 al 09/11/2026)" -> ['2026-11-07', '2026-11-08', '2026-11-09']
 */
function diasDeObs(obs) {
  const m = String(obs).match(/\((?:(\d{2})\/(\d{2}) al )?(\d{2})\/(\d{2})\/(\d{4})\)/)
  if (!m) return []
  const [, d1, m1, d2, m2, a] = m
  const hasta = new Date(Number(a), Number(m2) - 1, Number(d2))
  if (!d1) return [iso(hasta)]
  const desde = new Date(Number(m1) > Number(m2) ? Number(a) - 1 : Number(a), Number(m1) - 1, Number(d1))
  const out = []
  for (let d = new Date(desde); d <= hasta && out.length < 31; d.setDate(d.getDate() + 1)) out.push(iso(d))
  return out
}

/** Los días que ya tienen repo en Dragon y la última repo cargada (sus días). */
async function repoEnDragon(ctx) {
  const obs = await ctx.obsRepoEnDragon()
  const cubiertos = new Set()
  let ultima = []
  for (const o of obs) {
    const dias = diasDeObs(o)
    dias.forEach((d) => cubiertos.add(d))
    if (dias.length && (!ultima.length || dias[dias.length - 1] > ultima[ultima.length - 1])) ultima = dias
  }
  return { cubiertos, ultima }
}

/**
 * Días de venta que ya tienen lote de cascada, por el nombre del lote:
 * "261114 - CASCADA 12-11" -> ['2026-11-12'] · "261110 - CASCADA 07 AL 09-11" -> 07, 08 y 09/11.
 */
function diasDeLote(nombre) {
  const m = String(nombre).match(/^(\d{2})(\d{2})\d{2} - CASCADA (\d{2})(?: AL (\d{2}))?-(\d{2})\s*$/)
  if (!m) return []
  const [, aa, mmLote, d1, d2, mm] = m
  // La venta es anterior al lote: si el lote es de enero y la venta de diciembre, es del año anterior
  const anio = 2000 + Number(aa) - (Number(mm) > Number(mmLote) ? 1 : 0)
  const desde = new Date(anio, Number(mm) - 1, Number(d1))
  const hasta = new Date(anio, Number(mm) - 1, Number(d2 ?? d1))
  // "28 AL 02-12": el primer día es del mes anterior
  if (desde > hasta) desde.setMonth(desde.getMonth() - 1)
  const out = []
  for (let d = new Date(desde); d <= hasta && out.length < 31; d.setDate(d.getDate() + 1)) out.push(iso(d))
  return out
}

const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
/** «261113 - CASCADA 12-11» / «261110 - CASCADA 07 AL 09-11» (mismo estilo que los lotes que se suben) */
function nombreLote(hoy, dias) {
  const u = dias[dias.length - 1]
  const dd = (x) => x.slice(8, 10)
  const tramo = dias.length > 1 ? `${dd(dias[0])} AL ${dd(u)}-${u.slice(5, 7)}` : `${dd(u)}-${u.slice(5, 7)}`
  return `${hoy.slice(2, 4)}${hoy.slice(5, 7)}${hoy.slice(8, 10)} - CASCADA ${tramo}`
}

// ---- Feriados de hoy (RR. HH. → Feriados): la cascada saca esos locales ----
let feriados = { en: 0, lista: [], enCurso: null }
/** Pide a Supabase los locales con feriado hoy ('*' = todos). Se guarda 5 minutos. */
function refrescarFeriados() {
  const token = cfg('PUENTE_TOKEN')
  if (feriados.enCurso || !token || !SUPABASE_URL()) return feriados.enCurso
  feriados.enCurso = rpc('feriados_hoy_puente', { p_token: token })
    .then((r) => { feriados = { en: Date.now(), lista: Array.isArray(r) ? r.map(String) : [], enCurso: null } })
    .catch((e) => {
      anotar(`feriados de hoy: ${e.message}`)
      feriados = { ...feriados, en: Date.now(), enCurso: null }
    })
  return feriados.enCurso
}
/** Lo último que se sabe (y lo vuelve a pedir si tiene más de 5 minutos). */
function feriadosHoy() {
  if (Date.now() - feriados.en > 5 * 60_000) refrescarFeriados()
  return feriados.lista
}
async function feriadosHoyFrescos() {
  if (Date.now() - feriados.en > 5 * 60_000) await refrescarFeriados()
  return feriados.lista
}

// ---- Pendientes en lotes (la cascada no vuelve a pedir lo que el donante ya tiene pedido) ----
// Indo carga los remitos en Dragon recién el día de la repo: hasta entonces su stock no baja y
// cada cascada volvía a repartir las mismas unidades (lunes 30/11: tres lotes sobre el mismo stock).
let pendLotes = { en: 0, mapa: new Map(), enCurso: null }
/** Map 'BASE|ART COLOR TALLE' → unidades pendientes (lotes de 7 días). Tira error si no puede saberlo. */
function refrescarPendientesLotes() {
  const token = cfg('PUENTE_TOKEN')
  if (pendLotes.enCurso) return pendLotes.enCurso
  if (!token || !SUPABASE_URL()) return Promise.reject(new Error('Sin PUENTE_TOKEN: no se pueden leer los lotes pendientes.'))
  pendLotes.enCurso = rpc('cascada_pendientes_puente', { p_token: token })
    .then((r) => {
      const mapa = new Map()
      for (const f of Array.isArray(r) ? r : []) {
        const k = `${f.origen}|${f.articulo} ${f.color} ${f.talle}`
        mapa.set(k, (mapa.get(k) ?? 0) + (Number(f.unidades) || 0))
      }
      pendLotes = { en: Date.now(), mapa, enCurso: null }
      return mapa
    })
    .catch((e) => {
      anotar(`pendientes en lotes: ${e.message}`)
      pendLotes = { ...pendLotes, enCurso: null }
      throw e
    })
  return pendLotes.enCurso
}
/** Para la pantalla: lo último que se sabe (y lo vuelve a pedir si tiene más de 2 minutos). */
function pendientesLotes() {
  if (Date.now() - pendLotes.en > 2 * 60_000) refrescarPendientesLotes().catch(() => {})
  return pendLotes.mapa
}
/** Para el automático: siempre al día; si falla, la cascada no corre (se reintenta). */
async function pendientesLotesFrescos() {
  return refrescarPendientesLotes()
}

// ---- Locales sin venta (02/12/2026) ----
// El 01/12 CFD dejó de sincronizar su Dragon con el central: en el DWH no tuvo venta y la
// repo automática lo salteó sin decir nada (16 pedidos en vez de 17). Ahora, antes de cargar,
// se mira qué receptor no tiene venta en algún día de la repo y se avisa al admin en la campana.

/** 'YYYY-MM-DD' de 7 días antes (mismo día de la semana anterior). */
function semanaAntes(dia) {
  const d = new Date(`${dia}T12:00:00`)
  d.setDate(d.getDate() - 7)
  return iso(d)
}

/**
 * Receptores sin venta en alguno de `dias` (los demás locales sí vendieron, si no el día no estaría).
 * Para no avisar por un local que cierra siempre ese día de la semana: solo cuenta si ese mismo día
 * de la semana anterior vendió (o, si la foto no llega tan atrás, si vendió algún día de la foto).
 */
function localesSinVenta(foto, dias) {
  const { RECEPTORES_ORDEN, baseDeTienda, clienteDeBase } = require('./repo-diaria')
  const vendio = new Map() // receptor -> Set(días con venta)
  for (const v of foto.ventas) {
    if (!(v.cant > 0)) continue
    const r = clienteDeBase(baseDeTienda(v.tienda))
    if (!vendio.has(r)) vendio.set(r, new Set())
    vendio.get(r).add(v.dia)
  }
  const diasFoto = new Set(foto.dias.filter((d) => d.unidades > 0).map((d) => d.dia))
  const out = []
  for (const local of RECEPTORES_ORDEN) {
    const v = vendio.get(local) ?? new Set()
    const faltan = dias.filter((d) => {
      if (v.has(d)) return false
      const antes = semanaAntes(d)
      return diasFoto.has(antes) ? v.has(antes) : v.size > 0
    })
    if (faltan.length) out.push({ local, dias: faltan, ultima: [...v].sort().pop() ?? null })
  }
  return out
}

/** Deja el aviso en la campana del admin (uno por local y día; no se repite). */
async function avisarSinVenta(sinVenta, token) {
  const dm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`
  for (const s of sinVenta) {
    const diasTxt = s.dias.map(dm).join(', ')
    try {
      const nuevo = await rpc('aviso_sistema_registrar_puente', {
        p_token: token,
        p_clave: `sin_venta|${s.local}|${s.dias.join(',')}`,
        p_tipo: 'sin_venta',
        p_titulo: `${s.local} sin venta el ${diasTxt}: no se le repuso`,
        p_detalle: `En el DWH no hay venta de ${s.local}` + (s.ultima ? ` desde el ${dm(s.ultima)}` : '') +
          '. Si el local abrió, su Dragon no está sincronizando con el central: revisar la PC del local y, cuando lleguen las ventas, correr Repo diaria a mano con esa fecha.',
        p_ruta: '/transferencias/reposicion-diaria',
      })
      if (nuevo) anotar(`aviso: ${s.local} sin venta el ${diasTxt} (última ${s.ultima ?? '—'})`)
    } catch (e) {
      anotar(`aviso sin venta ${s.local}: ${e.message}`)
    }
  }
}

// ---- Tareas ----
async function correrRepo(ctx, pend, token) {
  if (ctx.cargaEnCurso()) throw new Error('Hay una carga a Dragon en curso desde el hub: se reintenta más tarde.')
  const hoy = ctx.hoy()
  const { cubiertos } = await repoEnDragon(ctx)
  const foto = ctx.foto()
  const disponibles = foto.dias.filter((d) => d.unidades > 0 && d.dia < hoy).map((d) => d.dia).sort()
  if (!disponibles.length) throw new Error('No hay días con venta en la foto del DWH')
  const maxCubierto = [...cubiertos].sort().pop() ?? ''
  let dias = maxCubierto ? disponibles.filter((d) => d > maxCubierto).slice(-7) : [disponibles[disponibles.length - 1]]
  const hasta = disponibles[disponibles.length - 1]
  if (!dias.length) return { ok: true, hasta, dias, texto: `Nada nuevo: la venta hasta el ${hasta.slice(8, 10)}/${hasta.slice(5, 7)} ya tiene su repo en Dragon.` }

  // Locales que no aparecen en la venta: aviso al admin (la repo sigue con los demás)
  const sinVenta = localesSinVenta(foto, dias)
  if (sinVenta.length) await avisarSinVenta(sinVenta, token)
  const notaSinVenta = sinVenta.length ? ` · SIN VENTA (no se repuso): ${sinVenta.map((s) => s.local).join(', ')}` : ''

  const plan = ctx.armarPlanDragon({ fechas: dias })
  if (!plan.locales.length) return { ok: true, hasta, dias, texto: `Venta ${plan.fecha_str}: sin nada para reponer desde MITO.` }
  await ctx.marcarExistentes(plan)
  const carga = await ctx.cargarDragon(plan)
  const cargados = carga.locales.filter((l) => l.estado === 'cargado' || l.estado === 'en_seco')
  const ya = carga.locales.filter((l) => l.estado === 'ya_estaba')
  const errores = carga.locales.filter((l) => l.estado === 'error')
  const unidades = cargados.reduce((s, l) => s + l.unidades, 0)
  const nums = cargados.map((l) => l.numero).filter(Boolean)
  let texto = `${plan.obs}: ${cargados.length} pedidos cargados (${unidades} u.)` +
    (nums.length ? ` N° ${Math.min(...nums)}–${Math.max(...nums)}` : '') +
    (carga.enSeco ? ' [EN SECO: no se llamó a Dragon]' : '') +
    (ya.length ? ` · ${ya.length} ya estaban` : '') +
    (errores.length ? ` · ${errores.length} con error: ${errores.map((l) => `${l.cliente} (${l.error})`).join('; ')}` : '')

  // Pedir armado de los pedidos de esta repo (los nuevos y los que ya estaban sin armado)
  if (pend.repo.armado && !carga.enSeco && cargados.length + ya.length > 0) {
    try {
      let arm = null
      for (let intento = 1; intento <= 3; intento++) {
        const s = await ctx.correrSync('sync-pedidos-venta.js')
        if (!s.ok) anotar(`sync pedidos de venta: ${s.error}`)
        arm = await rpc('repo_auto_pedir_armado', { p_token: token, p_obs: plan.obs, p_prioridad: pend.repo.prioridad || 'normal' })
        if (arm.encontrados >= cargados.length + ya.length) break
        await new Promise((r) => setTimeout(r, 30_000)) // Dragon todavía no los mostró: otra vuelta
      }
      texto += ` · armado pedido en ${arm.pedidos_armado}` + (arm.encontrados < cargados.length + ya.length ? ` (faltan ${cargados.length + ya.length - arm.encontrados} pedidos en el hub)` : '')
      if (arm.pedidos_armado > 0) await avisarHub('armado')
    } catch (e) {
      texto += ` · NO se pudo pedir el armado: ${e.message}`
    }
  }
  return { ok: errores.length === 0, hasta, dias, texto: texto + notaSinVenta }
}

/**
 * Días de venta para la cascada:
 *  - si hoy corrió la repo, sus días;
 *  - si no (sábado / domingo sin repo), los días con venta DESPUÉS del último que ya tiene
 *    cascada (hasta 7). El 15/11 tomaba los días de la última repo (12/11), ya cubiertos,
 *    y no cargó nada: el 13 y el 14/11 quedaron sin cascada hasta el lunes;
 *  - sin cascadas recientes: los de la última repo en Dragon, o el último día con venta.
 */
function diasParaCascada({ diasRepo, conVenta, yaCubiertos, ultimaRepo }) {
  const disponibles = [...conVenta].sort()
  let dias = (diasRepo ?? []).filter((d) => conVenta.has(d))
  if (!dias.length && yaCubiertos.size) {
    const maxCubierto = [...yaCubiertos].sort().pop()
    dias = disponibles.filter((d) => d > maxCubierto).slice(-7)
  }
  if (!dias.length) dias = (ultimaRepo ?? []).filter((d) => conVenta.has(d))
  if (!dias.length) dias = disponibles.slice(-1)
  return dias
}

async function correrCascada(ctx, pend, token, diasRepo) {
  const hoy = ctx.hoy()
  const foto = ctx.foto()
  const conVenta = new Set(foto.dias.filter((d) => d.unidades > 0 && d.dia < hoy).map((d) => d.dia))
  // Nunca repetir días de venta que ya tuvieron cascada (el sábado no hay repo y volvía a tomar
  // los días de la última: el 13 y el 14/11 salieron dos lotes «CASCADA 12-11»)
  const lotes = await rpc('cascada_lotes_recientes_puente', { p_token: token })
  const yaCubiertos = new Set((Array.isArray(lotes) ? lotes : []).flatMap(diasDeLote))
  const ultimaRepo = diasRepo?.length ? [] : (await repoEnDragon(ctx)).ultima
  let dias = diasParaCascada({ diasRepo, conVenta, yaCubiertos, ultimaRepo })
  const repetidos = dias.filter((d) => yaCubiertos.has(d))
  dias = dias.filter((d) => !yaCubiertos.has(d))
  if (!dias.length) {
    const u = repetidos[repetidos.length - 1]
    return { ok: true, hasta: u ?? null, texto: `Nada nuevo: la venta ${repetidos.map((d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`).join(', ')} ya tiene su cascada en Transferencias.` }
  }
  const repo = ctx.calcularRepo(foto, { fechas: dias, hoy })
  const optsCascada = { feriados: await feriadosHoyFrescos(), pendientesLotes: await pendientesLotesFrescos() }
  let c = ctx.calcularCascada(foto, repo, pend.params, optsCascada)
  const hasta = repo.dias[repo.dias.length - 1]
  // Indo por corte: lo que los locales no cubrieron queda guardado para la repo de Indo (lunes y
  // jueves). Va ANTES del lote: si algo falla se reintenta todo y el día no queda sin guardar.
  let notaIndo = ''
  if (c.indo_por_corte) {
    try {
      const g = await rpc('indo_falta_registrar_puente', { p_token: token, p_dia: hasta, p_items: c.sin_cubrir })
      notaIndo = g?.usado ? ' · lo sin cubrir de ese día ya estaba en una repo de Indo' : ` · para Indo: ${c.sin_cubrir.reduce((s, f) => s + f.cantidad, 0)} u. sin cubrir guardadas`
    } catch (e) {
      // Sin sql/repo_indo_corte.sql aplicado en Supabase: Indo sigue donando todos los días (como antes)
      if (!/HTTP 404/.test(e.message)) throw e
      const P = { ...(pend.params ?? {}), donante_principal: { ...(pend.params?.donante_principal ?? {}), modo: 'diario' } }
      c = ctx.calcularCascada(foto, repo, P, optsCascada)
      notaIndo = ' · Indo donó en la cascada (falta aplicar sql/repo_indo_corte.sql)'
    }
  }
  if (!c.filas.length) return { ok: true, hasta, texto: `Venta ${repo.fecha_str}: la cascada no dio ningún envío.${notaIndo}` }
  const nombre = nombreLote(hoy, repo.dias)
  const items = c.filas.map((f) => ({
    origen: f.donante, destino: f.receptor, articulo: f.articulo, descripcion: f.descripcion,
    material: f.material, color: f.color, talle: f.talle, cantidad: f.cantidad, tipo: f.tipo ?? 'VENTA',
  }))
  const r = await rpc('cascada_cargar_transferencias_puente', { p_token: token, p_nombre: nombre, p_items: items })
  if (!r.repetido) await avisarHub('transferencia', { lote_id: r.id })
  return {
    ok: true,
    hasta,
    texto: r.repetido
      ? `«${nombre}» ya estaba en Transferencias (${r.renglones} renglones, ${r.unidades} u.): no se repitió.${notaIndo}`
      : `«${nombre}» cargado en Transferencias: ${r.renglones} renglones, ${r.unidades} u. (venta ${repo.fecha_str}, faltaba ${c.faltante_despues_mito} u. después de MITO).${notaIndo}`,
  }
}

/**
 * Repo de Indo del día de corte (lunes y jueves): suma lo que quedó sin cubrir en las cascadas
 * desde el último corte y lo reparte con el stock de Dragon INDOD de ahora (repo-indo.js).
 * Devuelve null si hoy no toca.
 */
async function correrCorteIndo(ctx, pend, token) {
  const hoy = ctx.hoy()
  if (!repoIndo.esDiaDeCorte(hoy)) return null
  const P = ctx.normalizarParams(pend.params)
  if (!P.donante_principal.activo || P.donante_principal.modo !== 'corte') return null
  let datos
  try {
    datos = await rpc('indo_corte_datos_puente', { p_token: token })
  } catch (e) {
    if (/HTTP 404/.test(e.message)) return null // sql/repo_indo_corte.sql sin aplicar: Indo sigue en la cascada diaria
    throw e
  }
  const faltas = (datos?.faltas ?? []).filter((f) => f.dia < hoy)
  const pendientes = datos?.pendientes ?? []
  if (!faltas.length && !pendientes.length) return { ok: true, texto: 'Repo Indo: nada guardado para este corte.' }

  const dragon = await ctx.datosIndoDragon()
  const k = (a, c, t) => `${String(a ?? '').trim()} ${String(c ?? '').trim()} ${String(t ?? '').trim()}`
  const stockIndo = new Map()
  for (const f of dragon.stock) stockIndo.set(k(f.art, f.color, f.talle), (stockIndo.get(k(f.art, f.color, f.talle)) ?? 0) + f.cant)
  // Tildado ✓ Hecho hoy que todavía no tiene su remito en Dragon (por cliente y SKU)
  const remitido = new Map()
  for (const f of dragon.remitidoHoy) remitido.set(`${f.cliente}|${k(f.art, f.color, f.talle)}`, (remitido.get(`${f.cliente}|${k(f.art, f.color, f.talle)}`) ?? 0) + f.cant)
  const hechos = new Map()
  for (const h of datos?.hechos_hoy ?? []) {
    const kk = `${ctx.clienteDeBase(h.destino)}|${k(h.articulo, h.color, h.talle)}`
    hechos.set(kk, (hechos.get(kk) ?? 0) + (Number(h.cantidad) || 0))
  }
  const hechoSinRemito = new Map()
  for (const [kk, u] of hechos) {
    const falta = u - (remitido.get(kk) ?? 0)
    if (falta <= 0) continue
    const s = kk.slice(kk.indexOf('|') + 1)
    hechoSinRemito.set(s, (hechoSinRemito.get(s) ?? 0) + falta)
  }
  // Stock y tránsito de los locales: la foto que se acaba de sacar para la cascada
  const foto = ctx.foto()
  const stockLocales = new Map()
  for (const s of foto.stockLocales) stockLocales.set(`${s.base}|${k(s.art, s.color, s.talle)}`, (stockLocales.get(`${s.base}|${k(s.art, s.color, s.talle)}`) ?? 0) + s.cant)
  const transito = new Set(foto.transito.map((t) => `${t.base}|${t.sku}`))

  const r = repoIndo.calcularRepoIndo({ faltas, pendientes, stockIndo, hechoSinRemito, stockLocales, transito, params: P })
  const dias = [...new Set(faltas.map((f) => f.dia))].sort()
  const nombre = repoIndo.nombreLoteIndo(hoy, dias.length ? dias : [hoy])
  const items = r.filas.map((f) => ({
    origen: f.donante, destino: f.receptor, articulo: f.articulo, descripcion: f.descripcion,
    material: f.material, color: f.color, talle: f.talle, cantidad: f.cantidad, tipo: 'VENTA',
  }))
  const res = await rpc('indo_corte_cargar_puente', {
    p_token: token, p_nombre: nombre, p_items: items,
    p_faltas: faltas.map((f) => f.id), p_sin_stock: r.sin_stock_ids,
  })
  if (res?.lote_id && !res.repetido) await avisarHub('transferencia', { lote_id: res.lote_id })
  const dd = (x) => `${x.slice(8, 10)}/${x.slice(5, 7)}`
  return {
    ok: true,
    texto: res?.repetido
      ? `Repo Indo: «${nombre}» ya estaba en Transferencias: no se repitió.`
      : `Repo Indo (venta ${dias.map(dd).join(', ') || '—'}): ${items.length ? `«${nombre}» ${res?.renglones ?? items.length} renglones, ${r.unidades} u.` : 'sin envíos'}` +
        ` de ${r.pedido} u. sin cubrir (sin stock ${r.no_cubierto.sin_stock}, ya tienen ${r.no_cubierto.ya_tiene}, en tránsito ${r.no_cubierto.transito})` +
        (r.sin_stock_ids.length ? ` · ${res?.sin_stock ?? r.sin_stock_ids.length} pendientes viejos sin stock → ✕ Faltante automático` : '') +
        (r.hecho_sin_remito ? ` · ${r.hecho_sin_remito} u. tildadas hoy sin remito no se repartieron` : ''),
  }
}

// ---- Bucle ----
let ctx = null
let corriendo = false
const estado = { activo: false, ultimo_tick: null, ultimo_error: null, corriendo: false }

async function tick() {
  if (corriendo) return
  const token = cfg('PUENTE_TOKEN')
  if (!token || !SUPABASE_URL() || !SUPABASE_ANON_KEY()) return
  estado.ultimo_tick = new Date().toISOString()
  let pend
  try {
    pend = await rpc('repo_auto_pendiente', { p_token: token })
    estado.ultimo_error = null
  } catch (e) {
    // Sin la función en Supabase (migración sin aplicar) o sin internet: no hay nada que hacer
    if (estado.ultimo_error !== e.message) anotar(`no se pudo consultar: ${e.message}`)
    estado.ultimo_error = e.message
    return
  }
  if (!pend?.repo?.toca && !pend?.cascada?.toca) return

  corriendo = estado.corriendo = true
  try {
    try {
      anotar(`toca ${[pend.repo.toca && 'repo', pend.cascada.toca && 'cascada'].filter(Boolean).join(' + ')}: foto nueva del DWH…`)
      await ctx.fotoNueva()
    } catch (e) {
      const texto = `No se pudo leer el DWH: ${e.message}`
      anotar(texto)
      if (pend.repo.toca) await rpc('repo_auto_registrar', { p_token: token, p_tarea: 'repo', p_ok: false, p_texto: texto }).catch(() => {})
      if (pend.cascada.toca) await rpc('repo_auto_registrar', { p_token: token, p_tarea: 'cascada', p_ok: false, p_texto: texto }).catch(() => {})
      return
    }
    let diasRepo = null
    for (const tarea of ['repo', 'cascada']) {
      if (!pend[tarea].toca) continue
      let r
      try {
        r = tarea === 'repo' ? await correrRepo(ctx, pend, token) : await correrCascada(ctx, pend, token, diasRepo)
        if (tarea === 'repo' && r.ok && r.dias?.length) diasRepo = r.dias
        // Lunes y jueves: la repo de Indo, con el stock de este momento. Si falla, la cascada
        // queda con error y se reintenta a los 15 min (la cascada ya cargada no se repite).
        if (tarea === 'cascada' && r.ok) {
          try {
            const ri = await correrCorteIndo(ctx, pend, token)
            if (ri) r = { ...r, ok: ri.ok, texto: `${r.texto} || ${ri.texto}` }
          } catch (e) {
            r = { ...r, ok: false, texto: `${r.texto} || Repo Indo: ERROR ${e.message}` }
          }
        }
      } catch (e) {
        r = { ok: false, texto: e.message }
      }
      anotar(`${tarea}: ${r.ok ? 'OK' : 'ERROR'} ${r.texto}`)
      await rpc('repo_auto_registrar', { p_token: token, p_tarea: tarea, p_ok: r.ok, p_texto: r.texto, p_hasta: r.hasta ?? null })
        .catch((e) => anotar(`no se pudo registrar ${tarea}: ${e.message}`))
    }
  } finally {
    corriendo = estado.corriendo = false
  }
}

function iniciar(contexto) {
  if (/^(0|false|no)$/i.test(String(cfg('PUENTE_PROGRAMADOR') ?? ''))) {
    console.log('[puente] programador apagado (PUENTE_PROGRAMADOR=0)')
    return
  }
  ctx = contexto
  estado.activo = true
  // Primera vuelta al minuto de arrancar (que se conecte todo primero)
  setTimeout(() => {
    tick().catch((e) => anotar(`ERROR ${e.message}`))
    setInterval(() => tick().catch((e) => anotar(`ERROR ${e.message}`)), CADA_MS).unref?.()
  }, CADA_MS).unref?.()
}

module.exports = { iniciar, localesSinVenta, estado: () => ({ ...estado }), diasDeObs, diasDeLote, diasParaCascada, nombreLote, feriadosHoy, feriadosHoyFrescos, pendientesLotes, correrCorteIndo }
