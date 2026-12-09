// Locales > Facturación electrónica (hub): factura B/A desde el celular por la API REST de Dragon del local.
//
//   POST / { accion: 'factura_local', op: 'datos',    local }            -> formas de pago (XVAL), vendedores, promos
//   POST / { accion: 'factura_local', op: 'articulo', local, codigo }    -> artículo, precio LISTA1, stock por color/talle y
//                                                                           de qué promos participa
//   POST / { accion: 'factura_local', op: 'cliente',  local, cuit }      -> cliente de Dragon por CUIT (factura A)
//   POST / { accion: 'factura_local', op: 'emitir',   local, factura }   -> POST /Facturaelectronica/ (CAE de ARCA)
//
// Lectura: base del local en las réplicas de esta PC (SOLO LECTURA). Escritura: SOLO por la API REST del local
// (scripts/dragon-local.js), nunca por SQL y nunca contra el servicio de MITO.
const dragonLocal = require('./scripts/dragon-local')

/** Locales del hub con facturación por API: código del hub -> servicio REST + base replicada. */
const LOCALES = {
  '9DEJULIO': { rest: '9DJ', base: 'DRAGONFISH_9DEJUL2', nombre: '9 de Julio', lista: 'LISTA1' },
}

const local = (cod) => {
  const L = LOCALES[String(cod || '').toUpperCase()]
  if (!L) throw new Error(`El local ${cod} todavía no tiene facturación por el hub`)
  return L
}

/* ---------------- Promos (tabla PROMOS, regla en XML) ---------------- */

const tag = (x, t) => {
  const m = x.match(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`))
  return m ? m[1].trim() : ''
}
const todos = (x, t) => [...x.matchAll(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, 'g'))].map((m) => m[1])
const des = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&apos;/g, "'").replace(/&quot;/g, '"')

/** Columna de ART para cada atributo de artículo de las reglas. */
const ATR_ART = {
  'ARTICULO.CODIGO': 'cod',
  'ARTICULO.DESCRIPCION': 'des',
  'ARTICULO.MATERIAL.CODIGO': 'mat',
  'ARTICULO.PROVEEDOR.CODIGO': 'prov',
  'ARTICULO.GRUPO.CODIGO': 'grupo',
  'ARTICULO.LINEA.CODIGO': 'linea',
  'ARTICULO.TEMPORADA.CODIGO': 'temp',
  'ARTICULO.FAMILIA.CODIGO': 'fam',
}

/** "( {1} ) And (( {2} ) Or ( {3} ))" -> función (valores por id) => bool. Solo tokens conocidos: sin eval de texto libre. */
function compilarRela(rela) {
  const toks = rela.match(/\{\d+\}|\(|\)|and|or|AND|OR|And|Or/g) || []
  let i = 0
  const exp = () => {
    let v = term()
    while (i < toks.length && /^or$/i.test(toks[i])) { i++; const d = term(); const a = v; v = (r) => a(r) || d(r) }
    return v
  }
  const term = () => {
    let v = fac()
    while (i < toks.length && /^and$/i.test(toks[i])) { i++; const d = fac(); const a = v; v = (r) => a(r) && d(r) }
    return v
  }
  const fac = () => {
    const t = toks[i++]
    if (t === '(') { const v = exp(); i++; return v }
    const id = Number(String(t).slice(1, -1))
    return (r) => r[id] === true
  }
  return toks.length ? exp() : () => true
}

function cumple(regla, valor) {
  const v = String(valor ?? '').trim().toUpperCase()
  const r = String(regla.valor).trim().toUpperCase()
  switch (regla.cmp) {
    case 'DebeSerComienzaCon': return v.startsWith(r)
    case 'DebeSerIgualA': return v === r
    case 'DebeSerDistintoA': return v !== r
    case 'DebeSerMayorIgualA': return v >= r
    case 'DebeSerMenorIgualA': return v <= r
    default: return null // comparación desconocida
  }
}

/** Promo de Dragon -> { codigo, descrip, menor, recursiva, pct, partes: [{id, benef, cuantos}], vigente, evalItem } | null si no se entiende */
function leerPromo(fila, ahora) {
  const x = String(fila.config || '')
  const beneficios = todos(x, 'Beneficio')
  if (beneficios.length !== 1) return null
  const b = beneficios[0]
  if (tag(b, 'Cambio') !== 'CambiarValor' || tag(b, 'Atributo') !== 'DESCUENTO') return null
  const pct = Number(tag(b, 'Valor'))
  if (!(pct > 0 && pct <= 100)) return null
  const destinos = new Map(todos(b, 'DestinoBeneficio').map((d) => [Number(tag(d, 'Participante')), Number(tag(d, 'Cuantos')) || 1]))

  let vigente = true
  const partes = []
  for (const p of todos(x, 'ParticipanteRegla')) {
    const id = Number(tag(p, 'Id'))
    const codigo = tag(p, 'Codigo')
    const reglas = todos(p, 'Regla').map((r) => ({ id: Number(tag(r, 'Id')), atr: tag(r, 'Atributo'), cmp: tag(r, 'Comparacion'), valor: des(tag(r, 'Valor')) }))
    const rela = compilarRela(des(tag(p, 'RelaReglas')))
    if (codigo === 'COMPROBANTE') {
      const res = {}
      for (const r of reglas) {
        if (r.atr === 'FECHA' && r.cmp === 'DebeSerIgualADiaDeLaSemana') res[r.id] = ahora.dow === Number(r.valor)
        else if (r.atr === 'FECHA') res[r.id] = cumple({ ...r, valor: r.valor.slice(0, 10) }, ahora.fecha) === true
        else if (r.atr === 'HORAALTAFW') res[r.id] = cumple(r, ahora.hora) === true
        else if (r.atr === 'LISTADEPRECIOS.CODIGO') res[r.id] = cumple(r, fila.lista) === true
        else return null // condición del comprobante que no sabemos evaluar
      }
      if (!rela(res)) vigente = false
    } else if (codigo === 'COMPROBANTE.FACTURADETALLE.ITEM') {
      if (reglas.some((r) => !ATR_ART[r.atr] || cumple(r, '') === null)) return null
      partes.push({
        id,
        benef: tag(p, 'Beneficiario') === 'true',
        cuantos: destinos.get(id) ?? 0,
        evalItem: (art) => {
          const res = {}
          for (const r of reglas) res[r.id] = cumple(r, art[ATR_ART[r.atr]]) === true
          return rela(res)
        },
      })
    } else return null
  }
  if (!partes.length || !partes.some((p) => p.cuantos > 0)) return null
  return {
    codigo: fila.codigo,
    descrip: fila.descrip,
    menor: tag(x, 'EleccionParticipante') !== 'AplicarATodos',
    recursiva: tag(x, 'Recursiva') !== 'false',
    auto: tag(x, 'AplicaAutomaticamente') === 'true',
    pct,
    partes,
    vigente,
  }
}

function crear(deps) {
  const cachePromos = new Map() // base -> { en, promos }

  async function pool() {
    const srv = deps.servidorLocal()
    await deps.asegurarConexion(srv)
    return srv
  }

  function ahoraAr() {
    const d = new Date(Date.now() - 3 * 3600_000)
    return { fecha: d.toISOString().slice(0, 10), hora: d.toISOString().slice(11, 19), dow: d.getUTCDay() + 1 } // 1 = domingo (como Dragon)
  }

  async function promos(L) {
    const c = cachePromos.get(L.base)
    if (c && Date.now() - c.en < 10 * 60_000) return c.promos
    const srv = await pool()
    const r = await srv.pool.request().query(
      `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
       SELECT RTRIM(CODIGO) AS codigo, RTRIM(DESCRIP) AS descrip, CAST(CONFIG AS NVARCHAR(MAX)) AS config
         FROM [${L.base}].[ZooLogic].[PROMOS]
        WHERE FECHASTA >= CAST(GETDATE() AS DATE) AND FECDESDE <= GETDATE()`,
    )
    const ahora = ahoraAr()
    const lista = []
    const noSoportadas = []
    for (const f of r.recordset ?? []) {
      const p = leerPromo({ ...f, lista: L.lista }, ahora)
      if (p && p.vigente && p.pct >= 5) lista.push(p) // < 5 %: recordatorios (TIP1 «ofrecer cartuchera»)
      else if (!p) noSoportadas.push(f.codigo)
    }
    const res = { lista, noSoportadas }
    cachePromos.set(L.base, { en: Date.now(), promos: res })
    return res
  }

  async function datos(body) {
    const L = local(body.local)
    const srv = await pool()
    const db = `[${L.base}].[ZooLogic]`
    const [valores, vendedores, pr] = await Promise.all([
      srv.pool.request().query(
        `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
         SELECT RTRIM(x.CLCOD) AS cod, RTRIM(x.CLNOM) AS nom, x.CLCFI AS tipo, RTRIM(x.TIPOTARJ) AS tarj, RTRIM(x.OPETAR) AS oper,
                RTRIM(x.CLGRUP) AS grupo, ISNULL(u.n, 0) AS usos
           FROM ${db}.[XVAL] x
           LEFT JOIN (SELECT JJCO, COUNT(*) n FROM ${db}.[VAL] WHERE JJFE >= DATEADD(day, -90, GETDATE()) GROUP BY JJCO) u ON u.JJCO = x.CLCOD
          WHERE x.CLVISUALIZ = 1
          ORDER BY ISNULL(u.n, 0) DESC, x.CLNOM`,
      ).catch(() => srv.pool.request().query(
        `SELECT RTRIM(CLCOD) AS cod, RTRIM(CLNOM) AS nom, CLCFI AS tipo, RTRIM(TIPOTARJ) AS tarj, RTRIM(OPETAR) AS oper, RTRIM(CLGRUP) AS grupo, 0 AS usos
           FROM ${db}.[XVAL] WHERE CLVISUALIZ = 1 ORDER BY CLNOM`,
      )),
      srv.pool.request().query(
        `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
         SELECT RTRIM(v.CLCOD) AS cod, RTRIM(v.CLNOM) AS nom, COUNT(*) AS n
           FROM ${db}.[COMPROBANTEV] c JOIN ${db}.[VEN] v ON v.CLCOD = c.FVEN
          WHERE c.FFCH >= DATEADD(day, -60, GETDATE()) AND RTRIM(v.CLCOD) <> '999'
          GROUP BY v.CLCOD, v.CLNOM ORDER BY v.CLNOM`,
      ),
      promos(L),
    ])
    return {
      local: body.local,
      nombre: L.nombre,
      lista: L.lista,
      valores: (valores.recordset ?? []).map((v) => ({ ...v, tipo: Number(v.tipo) || 0, usos: Number(v.usos) || 0 })),
      vendedores: (vendedores.recordset ?? []).map((v) => ({ cod: v.cod, nom: v.nom })),
      promos: pr.lista.map((p) => ({ codigo: p.codigo, descrip: p.descrip, menor: p.menor, recursiva: p.recursiva, pct: p.pct, auto: p.auto, partes: p.partes.map(({ id, benef, cuantos }) => ({ id, benef, cuantos })) })),
      promosNoSoportadas: pr.noSoportadas,
      emisor: dragonLocal.emisor(L.rest),
    }
  }

  /** Código escaneado -> artículo (+ color/talle si la etiqueta los trae). Formatos: ART!COL!TALLE, ART%CCTALLE, EAN (EQUI). */
  async function articulo(body) {
    const L = local(body.local)
    const texto = String(body.codigo || '').trim().toUpperCase().replace(/^\d+\+/, '')
    if (!texto || texto.length > 60 || /[^A-Z0-9!%()\-_. /]/.test(texto)) throw new Error('Código inválido')
    const srv = await pool()
    const db = `[${L.base}].[ZooLogic]`
    let art = texto
    let color = null
    let talle = null
    if (texto.includes('!')) [art, color, talle] = texto.split('!')
    else if (texto.includes('%')) {
      const [a, resto] = texto.replace(/[()]/g, '').split('%')
      art = a
      if (resto && resto.length >= 2) { color = resto.slice(0, 2); talle = resto.slice(2) || null }
    }
    // EAN / código de barras: tabla EQUI
    const eq = await srv.pool.request().input('c', srv.sql.VarChar(60), texto).query(
      `SELECT TOP 1 RTRIM(CARTICUL) AS art, RTRIM(CCOLOR) AS col, RTRIM(CTALLE) AS tal FROM ${db}.[EQUI] WHERE CCODIGO = @c`,
    )
    if (eq.recordset?.[0]) ({ art, col: color, tal: talle } = eq.recordset[0])
    art = String(art).trim()

    const r = await srv.pool.request().input('a', srv.sql.VarChar(40), art).input('l', srv.sql.VarChar(20), L.lista).query(
      `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
       SELECT RTRIM(ARTCOD) AS cod, RTRIM(ARTDES) AS des, RTRIM(MAT) AS mat, RTRIM(ARTFAB) AS prov, RTRIM(GRUPO) AS grupo,
              RTRIM(LINEA) AS linea, RTRIM(ATEMPORADA) AS temp, RTRIM(FAMILIA) AS fam,
              (SELECT TOP 1 PDIRECTO FROM ${db}.[PRECIOAR] p WHERE p.ARTICULO = a.ARTCOD AND p.LISTAPRE = @l AND p.FECHAVIG <= GETDATE()
                ORDER BY p.FECHAVIG DESC, p.HMODIFW DESC) AS precio
         FROM ${db}.[ART] a WHERE ARTCOD = @a;
       SELECT RTRIM(c.COCOL) AS col, ISNULL(RTRIM(k.COLDES), '') AS colDes, RTRIM(c.TALLE) AS tal, SUM(c.COCANT) AS stock
         FROM ${db}.[COMB] c LEFT JOIN ${db}.[COL] k ON k.COLCOD = c.COCOL
        WHERE c.COART = @a GROUP BY c.COCOL, k.COLDES, c.TALLE`,
    )
    const a = r.recordsets?.[0]?.[0]
    if (!a) return { encontrado: false, codigo: texto }
    const pr = await promos(L)
    const enPromos = {}
    for (const p of pr.lista) {
      const ids = p.partes.filter((x) => x.evalItem(a)).map((x) => x.id)
      if (ids.length) enPromos[p.codigo] = ids
    }
    return {
      encontrado: true,
      art: a.cod,
      des: a.des,
      precio: Number(a.precio) || 0,
      color: color || null,
      talle: talle || null,
      variantes: (r.recordsets?.[1] ?? []).map((v) => ({ col: v.col, colDes: v.colDes, tal: v.tal, stock: Math.round(Number(v.stock) || 0) })),
      promos: enPromos,
    }
  }

  async function cliente(body) {
    const L = local(body.local)
    const cuit = String(body.cuit || '').replace(/\D/g, '')
    if (cuit.length !== 11) throw new Error('El CUIT tiene que tener 11 números')
    const srv = await pool()
    const conGuiones = `${cuit.slice(0, 2)}-${cuit.slice(2, 10)}-${cuit.slice(10)}`
    const r = await srv.pool.request().input('c', srv.sql.VarChar(20), cuit).input('g', srv.sql.VarChar(20), conGuiones).query(
      `SELECT TOP 1 RTRIM(CLCOD) AS cod, RTRIM(CLNOM) AS nom, RTRIM(CLCUIT) AS cuit, RTRIM(CLEMAIL) AS email
         FROM [${L.base}].[ZooLogic].[CLI] WHERE REPLACE(CLCUIT, '-', '') = @c OR CLCUIT = @g`,
    )
    return r.recordset?.[0] ?? null
  }

  const fechaHoy = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)
  const txt = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n)
  const num = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : NaN)

  /** Valida lo que manda el hub y arma el cuerpo de Dragon. No inventa nada: precios los pone Dragon con la lista. */
  function armar(L, f) {
    const letra = f.letra === 'A' ? 'A' : 'B'
    const items = Array.isArray(f.items) ? f.items : []
    if (!items.length || items.length > 60) throw new Error('La factura no tiene artículos')
    const FacturaDetalle = items.map((it, i) => {
      const cant = Math.round(Number(it.cantidad))
      const desc = Number(it.descuento) || 0
      if (!(cant > 0 && cant <= 99)) throw new Error(`Cantidad inválida en ${it.articulo}`)
      if (desc < 0 || desc > 100) throw new Error(`Descuento inválido en ${it.articulo}`)
      const l = { NroItem: i + 1, Articulo: txt(it.articulo, 40), Color: txt(it.color, 10), Talle: txt(it.talle, 10), Cantidad: cant }
      if (desc > 0) l.Descuento = desc
      return l
    })
    const pagos = Array.isArray(f.pagos) ? f.pagos : []
    if (!pagos.length) throw new Error('Falta la forma de pago')
    const ValoresDetalle = pagos.map((p, i) => {
      const monto = num(p.monto)
      if (!(monto > 0)) throw new Error('Monto de pago inválido')
      const v = { NroItem: i + 1, Valor: txt(p.valor, 10), Monto: monto, Recibido: monto }
      if (p.ultimos || p.cupon) {
        v.DatosTarjeta = { UltimosDigitos: txt(p.ultimos, 4).replace(/\D/g, ''), NumeroCupon: txt(p.cupon, 20).replace(/\D/g, '') }
        if (p.cuotas) v.DatosTarjeta.Cuotas = Math.max(1, Math.round(Number(p.cuotas)) || 1)
      }
      return v
    })
    const cuerpo = {
      Fecha: dragonLocal.fechaWcf(fechaHoy()),
      Letra: letra,
      Cliente: letra === 'A' ? txt(f.cliente, 20) : '',
      ListaDePrecios: L.lista,
      Vendedor: txt(f.vendedor, 10),
      MonedaComprobante: 'PESOS',
      Obs: txt(f.obs, 200),
      FacturaDetalle,
      ValoresDetalle,
    }
    if (letra === 'A' && !cuerpo.Cliente) throw new Error('La factura A necesita un cliente de Dragon')
    if (!cuerpo.Vendedor) throw new Error('Falta el vendedor')
    const email = txt(f.email, 120)
    if (email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) cuerpo.Email = email
    return cuerpo
  }

  const emitidas = new Map() // idempotencia: clave del hub -> respuesta (para no facturar dos veces por un reintento)

  async function emitir(body) {
    const L = local(body.local)
    const clave = txt(body.clave, 64)
    if (!clave) throw new Error('Falta la clave de la factura')
    if (emitidas.has(clave)) return emitidas.get(clave)
    const cuerpo = armar(L, body.factura || {})
    if (body.seco === true) return { seco: true, cuerpo }
    emitidas.set(clave, { enCurso: true, error: 'La factura ya se está emitiendo: esperá y revisá en Dragon antes de reintentar' })
    let r
    try {
      r = await dragonLocal.llamar(L.rest, 'POST', 'Facturaelectronica/', cuerpo)
    } catch (e) {
      emitidas.set(clave, { ok: false, error: `No se pudo hablar con Dragon del local (${e.message}). Revisá en Dragon si la factura salió antes de reintentar.`, dudosa: true })
      return emitidas.get(clave)
    }
    const f = r.json || {}
    const info = String(r.info || '').split('\\r\\n')[0].slice(0, 400)
    console.log(`[puente] factura local ${L.rest} ${body.usuario || ''}: ${r.status} ${f.Letra || ''} ${f.PuntoDeVenta || ''}-${f.Numero || ''} CAE ${f.CAE || '-'} total ${f.Total ?? '-'} ${r.ok ? '' : info}`)
    const res = r.ok
      ? {
          ok: true,
          letra: f.Letra,
          puntoDeVenta: f.PuntoDeVenta,
          numero: f.Numero,
          cae: f.CAE || null,
          vtoCae: f.FechaVencimientoCae || null,
          total: Number(f.Total) || 0,
          codigo: f.Codigo || null,
          fecha: fechaHoy(),
          items: (f.FacturaDetalle || []).map((d) => ({
            articulo: d.Articulo, des: d.ArticuloDetalle, color: d.Color, talle: d.Talle, cantidad: d.Cantidad,
            precio: d.Precio, descuento: d.Descuento, montoDescuento: d.MontoDescuento, monto: d.Monto,
          })),
          iva: Number(f.TotalImpuestos) || null,
        }
      : { ok: false, status: r.status, error: info || (r.texto || '').slice(0, 400) || `Dragon respondió ${r.status}` }
    emitidas.set(clave, res)
    if (emitidas.size > 500) emitidas.delete(emitidas.keys().next().value)
    return res
  }

  async function accion(body) {
    switch (body?.op) {
      case 'datos': return datos(body)
      case 'articulo': return articulo(body)
      case 'cliente': return cliente(body)
      case 'emitir': return emitir(body)
      default: throw new Error('Operación desconocida')
    }
  }

  return { accion, LOCALES }
}

module.exports = { crear, LOCALES, leerPromo, compilarRela }
