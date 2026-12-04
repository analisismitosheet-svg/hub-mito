/**
 * REMITOS ENTRE LOCALES (hub: Stock > Remitos entre locales). SOLO LECTURA.
 *
 *   accion 'remitos_locales' body: { desde: 'AAAA-MM-DD', hasta: 'AAAA-MM-DD', todo?: bool, forzar?: bool }
 *   -> { estado: 'listo', en, desde, hasta, remitos: [...], bases: [...], codigos }
 *    | { estado: 'calculando' } (la pantalla vuelve a preguntar)
 *
 * Cada remito pasa por 3 pasos (ver docs/mapa/Remitos entre locales.md):
 *   salió    : remito FACTTIPO 11 de la base del origen a un cliente local (FPERSON)
 *   en base  : MTRANS de la base del destino con ORIGDEST = código del origen y el mismo REMITO
 *   aceptado : MSTOCK DIRMOV 1 (+ DETMSTOCK) en la base del destino, mismo ORIGDEST + REMITO
 *
 * Estados: nollego (salió hace más de HORAS_BASE y no está en la base del destino), sin (en la base,
 * sin aceptar hace más de 2 días), falta / mas (aceptado con otra cantidad en algún renglón),
 * huerf (entró a la base de un local sin remito de salida en el origen), ok.
 * Por defecto devuelve solo los que tienen diferencia; con `todo` también los ok y los recientes.
 */
const fs = require('fs')
const path = require('path')

const SQL = path.join(__dirname, 'sql', 'remitos-locales.sql')
const CACHE_MS = 5 * 60_000
const ESPERA_MS = 20_000
const HORAS_BASE = 6 // la réplica puede ir atrasada: antes de esto no se dice «no llegó a la base»
const HORAS_ACEPTAR = 48
const MAX_DIAS = 62

/**
 * Bases de los locales y depósitos.
 * [código del local en MTRANS/MSTOCK (ORIGDEST), base, servidor, nombre, códigos con que figura como cliente en los remitos,
 *  otros códigos con que llega como origen]
 * Ojo: algunos locales tienen un código como origen y otro como cliente (MUNOZ/MUNOD, RUTA9D2/R9D, BUSTOSD/BUSTD, CDF/CFD).
 * Lo que manda Polo 52 entra a la base de MITO con ORIGDEST = DEMO (que usan también otros orígenes: sirve para
 * encontrar lo que salió de Polo 52, nunca para marcar «entrada sin salida»).
 */
const LOCALES = [
  ['9DEJU2', 'DRAGONFISH_9DEJUL2', 'local', '9 de Julio', ['9DEJU2', '9DEJU']],
  ['NCEND2', 'DRAGONFISH_NVOCED2', 'local', 'Nuevo Centro', ['NCEND2']],
  ['ESPID', 'DRAGONFISH_ESPINOD', 'local', 'Espinosa', ['ESPID']],
  ['LIBED', 'DRAGONFISH_LIBERD', 'local', 'Libertad', ['LIBED']],
  ['RIVED', 'DRAGONFISH_RIVERAD', 'local', 'Rivera', ['RIVED']],
  ['RUTA9D2', 'DRAGONFISH_RUTA9D2', 'local', 'Ruta 9', ['RUTA9D2', 'R9D']],
  ['VCPD', 'DRAGONFISH_VCPD', 'local', 'Villa Carlos Paz', ['VCPD']],
  ['MUNOZ', 'DRAGONFISH_MUNOZ', 'local', 'Muñoz', ['MUNOZ', 'MUNOD']],
  ['CDF', 'DRAGONFISH_CFD', 'local', 'CF Dino', ['CDF', 'CFD']],
  ['CFPO', 'DRAGONFISH_CFPO', 'local', 'CF Patio Olmos', ['CFPO']],
  ['CFR4', 'DRAGONFISH_CFR4', 'local', 'CF Rivera', ['CFR4']],
  ['BUSTOSD', 'DRAGONFISH_BUSTOD', 'principal', 'Bustos', ['BUSTOSD', 'BUSTD']],
  ['CFR9', 'DRAGONFISH_CFR9', 'principal', 'CF Ruta 9', ['CFR9']],
  ['CFRA', 'DRAGONFISH_CFRA', 'principal', 'CF Río Cuarto', ['CFRA']],
  ['DINOD', 'DRAGONFISH_DINOD', 'principal', 'Dino', ['DINOD']],
  ['GPAZD', 'DRAGONFISH_GRALPAZ', 'principal', 'General Paz', ['GPAZD']],
  ['WALTD', 'DRAGONFISH_WALMARTD', 'principal', 'Walmart', ['WALTD']],
  ['CENTRALD', 'DRAGONFISH_CENTRALD', 'principal', 'Central', ['CENTRALD']],
  ['MITO', 'DRAGONFISH_MITO', 'principal', 'MITO', ['MITO']],
  ['INDOD', 'DRAGONFISH_INDOD', 'principal', 'Depósito Indo', ['INDOD']],
  ['POLO52', 'DRAGONFISH_POLO52', 'principal', 'Polo 52', ['POLO52'], ['DEMO']],
]
const POR_BASE = new Map(LOCALES.map((l) => [l[1].toUpperCase(), l]))
const POR_CLIENTE = new Map(LOCALES.flatMap((l) => l[4].map((c) => [c.toUpperCase(), l])))
const POR_CODIGO = new Map(LOCALES.flatMap((l) => [l[0], ...(l[5] ?? [])].map((c) => [c.toUpperCase(), l])))
const CLIENTES = LOCALES.flatMap((l) => l[4]).join(',')

const txt = (v) => (v == null ? '' : String(v).trim())
const up = (v) => txt(v).toUpperCase()
const dia = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : txt(v).slice(0, 10))
const cuando = (f, h) => (f ? `${dia(f)}T${(txt(h) || '00:00:00').slice(0, 8)}` : null)
const horasDesde = (iso, ahora) => (iso ? (ahora - new Date(iso)) / 3_600_000 : null)
const esFecha = (s) => /^\d{4}-\d{2}-\d{2}$/.test(txt(s))
const clave = (r) => `${r.art}|${r.col}|${r.tal}`

function crear(deps) {
  const cache = new Map() // `${desde}|${hasta}` -> { en, datos, prom, error }

  async function leerServidor(srv, bases, desde, hasta) {
    if (!bases.length) return { sal: [], tra: [], acep: [], est: [] }
    await deps.asegurarConexion(srv)
    const larga = await new srv.sql.ConnectionPool({ ...srv.pool.config, requestTimeout: 240_000, pool: { max: 1, min: 0, idleTimeoutMillis: 1000 } }).connect()
    try {
      const r = await larga.request()
        .input('desde', srv.sql.Date, desde)
        .input('hasta', srv.sql.Date, hasta)
        .input('bases', srv.sql.NVarChar(4000), bases.join(','))
        .input('clientes', srv.sql.NVarChar(4000), CLIENTES)
        .query(fs.readFileSync(SQL, 'utf8'))
      const [sal = [], tra = [], acep = [], est = []] = r.recordsets ?? []
      for (const b of bases) if (!est.some((x) => up(x.base) === b.toUpperCase())) est.push({ base: b, ok: false, error: 'No está en este servidor' })
      return { sal, tra, acep, est }
    } finally {
      await larga.close().catch(() => {})
    }
  }

  async function leer(desde, hasta) {
    const partes = await Promise.all(deps.servidores(LOCALES).map(({ srv, bases }) => leerServidor(srv, bases, desde, hasta)))
    const sal = partes.flatMap((p) => p.sal), tra = partes.flatMap((p) => p.tra)
    const acep = partes.flatMap((p) => p.acep), est = partes.flatMap((p) => p.est)
    if (!est.some((b) => b.ok)) throw new Error(`no se leyó ninguna base: ${est.slice(0, 3).map((b) => `${b.base}: ${b.error}`).join('; ')}`)
    return { en: Date.now(), ...cruzar(sal, tra, acep, est, desde, hasta) }
  }

  /** Arma un remito por (origen, destino, número) con sus 3 pasos y sus renglones. */
  function cruzar(sal, tra, acep, est, desde, hasta) {
    const ok = new Set(est.filter((b) => b.ok).map((b) => up(b.base)))
    const k = (o, d, rem) => `${o}|${d}|${rem}`
    const remitos = new Map()
    const R = (o, d, rem) => {
      const id = k(o, d, rem)
      let r = remitos.get(id)
      if (!r) { r = { rem, orig: o, dest: d, salida: null, base: null, acept: null, usr: null, lineas: new Map() }; remitos.set(id, r) }
      return r
    }
    const L = (r, f) => {
      const l = { art: txt(f.art), col: txt(f.col), tal: txt(f.tal) }
      const c = clave(l)
      if (!r.lineas.has(c)) r.lineas.set(c, { ...l, env: 0, rec: 0 })
      return r.lineas.get(c)
    }
    for (const f of sal) {
      const o = POR_BASE.get(up(f.base)), d = POR_CLIENTE.get(up(f.cli))
      if (!o || !d || o === d) continue
      const r = R(o[0], d[0], txt(f.rem))
      r.salida = r.salida ?? cuando(f.fecha, f.hora)
      L(r, f).env += Number(f.cant) || 0
    }
    // llegadas: solo de orígenes que se leyeron (si no, no se puede saber si salió). La base de MITO recibe copia
    // de remitos que iban a otros locales: si el número salió del origen hacia otro destino, no es «entrada sin salida».
    const salieron = new Set([...remitos.values()].map((r) => `${r.orig}|${r.rem}`))
    for (const f of tra) {
      const d = POR_BASE.get(up(f.base)), o = POR_CODIGO.get(up(f.orig))
      if (!d || !o || o === d) continue
      const id = k(o[0], d[0], txt(f.rem))
      const r = remitos.get(id) ?? (ok.has(o[1].toUpperCase()) && dia(f.fecha) >= desde && dia(f.fecha) <= hasta && !salieron.has(`${o[0]}|${txt(f.rem)}`) && up(f.orig) === o[0] ? R(o[0], d[0], txt(f.rem)) : null)
      if (r) r.base = r.base ?? cuando(f.fecha, f.hora)
    }
    for (const f of acep) {
      const d = POR_BASE.get(up(f.base)), o = POR_CODIGO.get(up(f.orig))
      if (!d || !o) continue
      const r = remitos.get(k(o[0], d[0], txt(f.rem)))
      if (!r) continue
      const c = cuando(f.fecha, f.hora)
      if (!r.acept || c < r.acept) { r.acept = c; r.usr = txt(f.usr) }
      L(r, f).rec += Number(f.cant) || 0
    }
    const ultima = {}
    for (const b of est) { const l = POR_BASE.get(up(b.base)); if (l && b.ult_tra) ultima[l[0]] = dia(b.ult_tra) }
    // los que salieron antes de @desde solo servían para cruzar: no se listan
    for (const [id, r] of remitos) if (r.salida && r.salida.slice(0, 10) < desde) remitos.delete(id)
    return {
      remitos: [...remitos.values()].map((r) => ({ ...r, lineas: [...r.lineas.values()] })),
      bases: est.map((b) => ({ base: txt(b.base), local: POR_BASE.get(up(b.base))?.[0] ?? null, ok: !!b.ok, error: b.error ? txt(b.error) : null })),
      ultima,
    }
  }

  function estado(r, ahora) {
    const leidoDest = r._destOk
    // el origen puede ir atrasado (las bases del principal, ej. Walmart): recién después de HORAS_BASE es «sin salida»
    if (!r.salida) return horasDesde(r.base, ahora) >= HORAS_BASE ? 'huerf' : 'reciente'
    if (!r.base && !r.acept) {
      if (!leidoDest) return null // la base del destino no se pudo leer: no se sabe
      return horasDesde(r.salida, ahora) >= HORAS_BASE ? 'nollego' : 'reciente'
    }
    if (!r.acept) return horasDesde(r.salida, ahora) >= HORAS_ACEPTAR ? 'sin' : 'reciente'
    const faltan = r.lineas.some((l) => l.rec < l.env), sobran = r.lineas.some((l) => l.rec > l.env)
    return faltan ? 'falta' : sobran ? 'mas' : 'ok'
  }

  async function accion(body) {
    const hoy = deps.diaLocal(0)
    let hasta = esFecha(body?.hasta) ? txt(body.hasta) : hoy
    let desde = esFecha(body?.desde) ? txt(body.desde) : deps.diaLocal(-15)
    if (hasta > hoy) hasta = hoy
    if (desde > hasta) desde = hasta
    const dias = (new Date(`${hasta}T12:00:00`) - new Date(`${desde}T12:00:00`)) / 86_400_000
    if (dias > MAX_DIAS) throw new Error(`Elegí como mucho ${MAX_DIAS} días`)
    const id = `${desde}|${hasta}`
    let c = cache.get(id)
    if (!c || body?.forzar || (Date.now() - c.en > CACHE_MS && !c.prom)) {
      c = { en: c?.en ?? 0, datos: c?.datos ?? null, error: null, prom: null }
      cache.set(id, c)
      c.prom = leer(desde, hasta)
        .then((d) => { c.datos = d; c.en = d.en; c.error = null })
        .catch((e) => { c.error = e.message; console.error('[puente] remitos_locales:', e.message) })
        .finally(() => { c.prom = null })
      if (cache.size > 20) cache.delete(cache.keys().next().value)
    }
    if (c.prom && !c.datos) {
      await Promise.race([c.prom, new Promise((r) => setTimeout(r, ESPERA_MS))])
      if (!c.datos) {
        if (c.error) throw new Error(c.error)
        return { estado: 'calculando' }
      }
    }
    if (!c.datos) throw new Error(c.error || 'sin datos')
    const ahora = Date.now()
    const destOk = new Set(c.datos.bases.filter((b) => b.ok).map((b) => b.local))
    const todo = !!body?.todo
    const lista = []
    const cuenta = { ok: 0, reciente: 0 }
    for (const r of c.datos.remitos) {
      r._destOk = destOk.has(r.dest)
      const e = estado(r, ahora)
      delete r._destOk
      if (!e) continue
      if (e === 'ok' || e === 'reciente') { cuenta[e]++; if (!todo) continue }
      lista.push({ ...r, estado: e === 'reciente' ? (r.base && r.salida ? 'sin' : 'reciente') : e })
    }
    lista.sort((a, b) => (b.salida || b.base || '').localeCompare(a.salida || a.base || ''))
    return {
      estado: 'listo', en: new Date(c.datos.en).toISOString(), actualizando: !!c.prom, desde, hasta, todo,
      remitos: lista, ok: cuenta.ok, recientes: cuenta.reciente, total: c.datos.remitos.length,
      ultima: c.datos.ultima, bases: c.datos.bases,
      locales: Object.fromEntries(LOCALES.map((l) => [l[0], l[3]])),
    }
  }

  return { accion, LOCALES }
}

module.exports = { crear, LOCALES }
