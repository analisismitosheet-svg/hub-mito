// Locales > Facturación electrónica (hub): factura B/A desde el celular por la API REST de Dragon del local.
//
//   POST / { accion: 'factura_local', op: 'datos',    local }            -> formas de pago (XVAL), vendedores, promos
//   POST / { accion: 'factura_local', op: 'articulo', local, codigo }    -> artículo, precio LISTA1, stock por color/talle y
//                                                                           de qué promos participa
//   POST / { accion: 'factura_local', op: 'cliente',  local, cuit }      -> cliente de Dragon por CUIT (factura A)
//   POST / { accion: 'factura_local', op: 'emitir',   local, factura }   -> POST /Facturaelectronica/ (CAE de ARCA)
//   POST / { accion: 'factura_local', op: 'buscar',   local, texto }     -> artículos por código / descripción / desc. adicional
//   POST / { accion: 'factura_local', op: 'facturas', local, desde, hasta } -> facturas y NC electrónicas del local
//   POST / { accion: 'factura_local', op: 'factura',  local, codigo }    -> una factura en vivo de la API (para el PDF)
//   Remitos a otros locales (mismo permiso de pantalla aparte, locales.remitos.view):
//   op 'remito_datos' (destinos, motivos, vendedores) · 'remitos' (desde, hasta) · 'remito_detalle' (codigo) · 'remitir' (clave, remito)
//
// Lectura: base del local en las réplicas de esta PC (SOLO LECTURA). Escritura: SOLO por la API REST del local
// (scripts/dragon-local.js), nunca por SQL y nunca contra el servicio de MITO.
const dragonLocal = require('./scripts/dragon-local')

/** Locales del hub con facturación por API: código del hub -> servicio REST + base replicada. */
const LOCALES = {
  // pv: punto de venta de factura electrónica del LOCAL. El servicio REST de 9 de Julio es el de Tiendanube y su sugerido
  // es el 39 (web): sin pedirlo, la factura sale por el 39 y se mezcla con la web (Objetivos y el contador excluyen el 39).
  // pvRemito: talonario de remitos a otros locales.
  // caja: «caja activa» del servicio REST principal (la API no deja elegir caja por factura). La del 9DJ es la 9, la
  // misma que la web (verificado en IDCAJA el 09/12/2026). Otra caja = otro servicio: DRAGON_9DJ_C<N>_URL (dragon-local.js).
  '9DEJULIO': { rest: '9DJ', base: 'DRAGONFISH_9DEJUL2', nombre: '9 de Julio', lista: 'LISTA1', pv: 66, pvRemito: 65, propio: '9DEJU2', caja: 9, cajaWeb: true },
  // Nuevo Centro: servicio «nuevo centro app» (puerto 8001, DESKTOP-7V9C1MG) con caja activa 2 «caja mobile», que no es
  // la de la web. Factura electrónica del local por el PV 57 (caja 1 en Dragon) y remitos por el PV 6 (réplica, 09/12/2026).
  NVOCED: { rest: 'NC', base: 'DRAGONFISH_NVOCED2', nombre: 'Nuevo Centro', lista: 'LISTA1', pv: 57, pvRemito: 6, propio: 'NCEND2', caja: 2, cajaWeb: false },
}

/** Cajas por las que el local puede facturar: [{ nro, rest, web }]. La primera extra (si hay) es la sugerida. */
const cajasDe = (L) => [
  { nro: L.caja, rest: L.rest, web: L.cajaWeb === true },
  ...dragonLocal.cajasExtra(L.rest).filter((n) => n !== L.caja).map((n) => ({ nro: n, rest: `${L.rest}_C${n}`, web: false })),
]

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

const fechaHoy = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)

function crear(deps) {
  const cachePromos = new Map() // base -> { en, promos }
  const cachePrecios = new Map() // base -> { en, mapa: Map(art -> precio), cargando }

  /** Precio vigente de la lista del local para TODOS los artículos (≈100 mil, 2 s). Buscar de a uno en PRECIOAR tarda ~4 s. */
  async function precios(L) {
    const c = cachePrecios.get(L.base)
    if (c?.mapa && Date.now() - c.en < 10 * 60_000) return c.mapa
    if (c?.cargando) return c.cargando
    const cargando = (async () => {
      const srv = await pool()
      const r = await srv.pool.request().input('l', srv.sql.VarChar(20), L.lista).query(
        `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
         SELECT RTRIM(ARTICULO) AS art, PDIRECTO AS precio FROM (
           SELECT ARTICULO, PDIRECTO, ROW_NUMBER() OVER (PARTITION BY ARTICULO ORDER BY FECHAVIG DESC, HMODIFW DESC) AS rn
             FROM [${L.base}].[ZooLogic].[PRECIOAR] WHERE LISTAPRE = @l AND FECHAVIG <= GETDATE()) x
          WHERE rn = 1`,
      )
      const mapa = new Map((r.recordset ?? []).map((f) => [f.art, Number(f.precio) || 0]))
      cachePrecios.set(L.base, { en: Date.now(), mapa })
      return mapa
    })()
    cachePrecios.set(L.base, { ...(c ?? {}), cargando })
    try {
      return await cargando
    } catch (e) {
      cachePrecios.delete(L.base)
      throw e
    }
  }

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
    precios(L).catch(() => undefined) // precarga para que la primera búsqueda sea rápida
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
      cajas: cajasDe(L).map(({ nro, web }) => ({ nro, web })),
      cajaSugerida: (cajasDe(L).find((c) => !c.web) ?? cajasDe(L)[0]).nro,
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

    const r = await srv.pool.request().input('a', srv.sql.VarChar(40), art).query(
      `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
       SELECT RTRIM(ARTCOD) AS cod, RTRIM(ARTDES) AS des, RTRIM(MAT) AS mat, RTRIM(ARTFAB) AS prov, RTRIM(GRUPO) AS grupo,
              RTRIM(LINEA) AS linea, RTRIM(ATEMPORADA) AS temp, RTRIM(FAMILIA) AS fam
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
      precio: (await precios(L)).get(a.cod) ?? 0,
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
      PuntoDeVenta: L.pv,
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


  /** Búsqueda mientras escriben: código (empieza con), descripción o descripción adicional (contiene). Primero los que tienen stock. */
  async function buscar(body) {
    const L = local(body.local)
    const t = String(body.texto || '').trim().toUpperCase()
    if (t.length < 2 || t.length > 40) return { resultados: [] }
    const srv = await pool()
    const db = `[${L.base}].[ZooLogic]`
    const limpio = (w) => w.replace(/[%_[\]]/g, '')
    const palabras = t.split(/\s+/).filter(Boolean).slice(0, 4)
    const [lista] = await Promise.all([precios(L)])
    const req = srv.pool.request().input('pre', srv.sql.VarChar(42), `${limpio(t)}%`)
    palabras.forEach((w, i) => req.input(`w${i}`, srv.sql.VarChar(42), `%${limpio(w)}%`))
    const porTexto = palabras.map((_, i) => `(a.ARTDES LIKE @w${i} OR a.ARTDESADIC LIKE @w${i})`).join(' AND ')
    const r = await req.query(
      `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
       WITH c AS (
         SELECT TOP 60 a.ARTCOD, a.ARTDES, a.ARTDESADIC, CASE WHEN a.ARTCOD LIKE @pre THEN 0 ELSE 1 END AS orden
           FROM ${db}.[ART] a
          WHERE a.BLOQREG = 0 AND (a.ARTCOD LIKE @pre OR (${porTexto}))
          ORDER BY orden, a.ARTCOD)
       SELECT RTRIM(c.ARTCOD) AS art, RTRIM(c.ARTDES) AS des, RTRIM(c.ARTDESADIC) AS desAdic, ISNULL(s.stock, 0) AS stock, c.orden
         FROM c OUTER APPLY (SELECT SUM(COCANT) AS stock FROM ${db}.[COMB] WHERE COART = c.ARTCOD) s
        ORDER BY c.orden, CASE WHEN ISNULL(s.stock, 0) > 0 THEN 0 ELSE 1 END, c.ARTCOD`,
    )
    return {
      resultados: (r.recordset ?? []).slice(0, 25).map((f) => ({
        art: f.art, des: f.des, desAdic: f.desAdic && f.desAdic !== f.des ? f.desAdic : '', stock: Math.round(Number(f.stock) || 0), precio: lista.get(f.art) ?? 0,
      })),
    }
  }

  /** Facturas y notas de crédito electrónicas del local entre dos fechas (lectura de la réplica). */
  async function facturas(body) {
    const L = local(body.local)
    const esFecha = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
    const desde = esFecha(body.desde) ? body.desde : fechaHoy()
    const hasta = esFecha(body.hasta) ? body.hasta : desde
    if (hasta < desde) throw new Error('La fecha «hasta» es anterior a «desde»')
    if ((Date.parse(hasta) - Date.parse(desde)) / 86_400_000 > 93) throw new Error('Elegí un rango de hasta 3 meses')
    const srv = await pool()
    const db = `[${L.base}].[ZooLogic]`
    const r = await srv.pool.request().input('d', srv.sql.Date, desde).input('h', srv.sql.Date, hasta).query(
      `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
       SELECT RTRIM(c.CODIGO) AS codigo, c.FACTTIPO AS tipo, RTRIM(c.FLETRA) AS letra, c.FPTOVEN AS pv, c.FNUMCOMP AS numero,
              CONVERT(char(10), c.FFCH, 23) AS fecha, RTRIM(c.HALTAFW) AS hora, RTRIM(c.FCLIENTE) AS cliente, RTRIM(ISNULL(k.CLNOM, '')) AS clienteNom,
              RTRIM(c.FVEN) AS vendedor, RTRIM(ISNULL(v.CLNOM, '')) AS vendedorNom, c.FTOTAL AS total, c.SIGNOMOV AS signo, c.ANULADO AS anulado,
              CASE WHEN CAST(c.FOBS AS varchar(10)) LIKE 'Hub%' THEN 1 ELSE 0 END AS hub, c.IDCAJA AS caja,
              (SELECT SUM(d.FCANT) FROM ${db}.[COMPROBANTEVDET] d WHERE d.CODIGO = c.CODIGO) AS unidades
         FROM ${db}.[COMPROBANTEV] c
         LEFT JOIN ${db}.[CLI] k ON k.CLCOD = c.FPERSON
         LEFT JOIN ${db}.[VEN] v ON v.CLCOD = c.FVEN
        WHERE c.FACTTIPO IN (27, 28) AND c.FFCH >= @d AND c.FFCH <= @h
        ORDER BY c.FFCH DESC, c.HALTAFW DESC`,
    )
    return {
      desde,
      hasta,
      facturas: (r.recordset ?? []).map((f) => ({
        codigo: f.codigo,
        tipo: Number(f.tipo) === 28 ? 'NC' : 'FC',
        letra: f.letra,
        pv: Number(f.pv),
        numero: Number(f.numero),
        fecha: f.fecha,
        hora: f.hora,
        cliente: f.clienteNom || f.cliente || '',
        vendedor: f.vendedor,
        vendedorNom: f.vendedorNom,
        total: Number(f.total) || 0,
        signo: Number(f.signo) || 1,
        anulado: f.anulado === true || f.anulado === 1,
        hub: Number(f.hub) === 1,
        web: String(f.vendedor) === '999',
        caja: Number(f.caja) || 0,
        unidades: Number(f.unidades) || 0,
      })),
    }
  }

  /** Una factura ya emitida, en vivo de la API del local (para volver a armar el PDF con su CAE). */
  async function factura(body) {
    const L = local(body.local)
    const codigo = String(body.codigo || '').trim()
    if (!/^[0-9A-F]{20,40}$/i.test(codigo)) throw new Error('Código de comprobante inválido')
    const r = await dragonLocal.llamar(L.rest, 'GET', `Facturaelectronica/${codigo}/`)
    if (!r.ok || !r.json) throw new Error(`Dragon respondió ${r.status}: ${String(r.info || '').split('\\r\\n')[0].slice(0, 200)}`)
    return { ok: true, ...mapearFactura(r.json) }
  }

  function mapearFactura(f) {
    const m = /Date\((-?\d+)/.exec(String(f.Fecha || ''))
    return {
      letra: f.Letra,
      puntoDeVenta: f.PuntoDeVenta,
      numero: f.Numero,
      cae: f.CAE || null,
      vtoCae: f.FechaVencimientoCae || null,
      total: Number(f.Total) || 0,
      codigo: f.Codigo || null,
      fecha: m ? new Date(Number(m[1]) - 3 * 3600_000).toISOString().slice(0, 10) : fechaHoy(),
      items: (f.FacturaDetalle || []).map((d) => ({
        articulo: d.Articulo, des: d.ArticuloDetalle, color: d.Color, talle: d.Talle, cantidad: d.Cantidad,
        precio: d.Precio, descuento: d.Descuento, montoDescuento: d.MontoDescuento, monto: d.Monto,
      })),
      iva: Number(f.TotalImpuestos) || null,
      pagos: (f.ValoresDetalle || []).map((v) => ({ nom: v.ValorDetalle || v.Valor, monto: Number(v.Monto) || 0 })),
      cliente: f.ClienteDescripcion || f.Cliente || '',
    }
  }


  /* ------------------------------ Remitos a otros locales ------------------------------ */

  /** Destinos (los clientes a los que el local remitió en 180 días), motivos (los más usados primero) y vendedores. */
  async function remitoDatos(body) {
    const L = local(body.local)
    const srv = await pool()
    const db = `[${L.base}].[ZooLogic]`
    precios(L).catch(() => undefined)
    const [dest, mot, ven] = await Promise.all([
      srv.pool.request().input('pv', srv.sql.Int, L.pvRemito).query(
        `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
         SELECT RTRIM(c.FPERSON) AS cod, RTRIM(MAX(ISNULL(NULLIF(k.CLNOM, ''), c.FCLIENTE))) AS nom, COUNT(*) AS n
           FROM ${db}.[COMPROBANTEV] c LEFT JOIN ${db}.[CLI] k ON k.CLCOD = c.FPERSON
          WHERE c.FACTTIPO = 11 AND c.FPTOVEN = @pv AND c.FFCH >= DATEADD(day, -180, GETDATE()) AND RTRIM(c.FPERSON) <> ''
          GROUP BY c.FPERSON ORDER BY COUNT(*) DESC`,
      ),
      srv.pool.request().input('pv', srv.sql.Int, L.pvRemito).query(
        `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
         SELECT RTRIM(m.MOTCOD) AS cod, RTRIM(m.MOTDES) AS nom, ISNULL(u.n, 0) AS usos
           FROM ${db}.[MOTIVO] m
           LEFT JOIN (SELECT MOTIVO, COUNT(*) n FROM ${db}.[COMPROBANTEV] WHERE FACTTIPO = 11 AND FPTOVEN = @pv AND FFCH >= DATEADD(day, -180, GETDATE()) GROUP BY MOTIVO) u
             ON u.MOTIVO = m.MOTCOD
          WHERE RTRIM(m.MOTDES) <> '' AND m.MOTDES NOT LIKE 'NO USAR%'
          ORDER BY ISNULL(u.n, 0) DESC, m.MOTCOD`,
      ),
      srv.pool.request().query(
        `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
         SELECT RTRIM(v.CLCOD) AS cod, RTRIM(v.CLNOM) AS nom
           FROM ${db}.[COMPROBANTEV] c JOIN ${db}.[VEN] v ON v.CLCOD = c.FVEN
          WHERE c.FFCH >= DATEADD(day, -60, GETDATE()) AND RTRIM(v.CLCOD) <> '999'
          GROUP BY v.CLCOD, v.CLNOM ORDER BY v.CLNOM`,
      ),
    ])
    return {
      local: body.local,
      nombre: L.nombre,
      pv: L.pvRemito,
      destinos: (dest.recordset ?? []).filter((d) => d.cod !== L.propio).map((d) => ({ cod: d.cod, nom: d.nom, usos: Number(d.n) || 0 })),
      motivos: (mot.recordset ?? []).map((m) => ({ cod: m.cod, nom: m.nom, usos: Number(m.usos) || 0 })),
      vendedores: (ven.recordset ?? []).map((v) => ({ cod: v.cod, nom: v.nom })),
    }
  }

  /** Remitos del local a otros locales entre dos fechas (réplica). */
  async function remitos(body) {
    const L = local(body.local)
    const esFecha = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
    const desde = esFecha(body.desde) ? body.desde : fechaHoy()
    const hasta = esFecha(body.hasta) ? body.hasta : desde
    if (hasta < desde) throw new Error('La fecha «hasta» es anterior a «desde»')
    if ((Date.parse(hasta) - Date.parse(desde)) / 86_400_000 > 93) throw new Error('Elegí un rango de hasta 3 meses')
    const srv = await pool()
    const db = `[${L.base}].[ZooLogic]`
    const r = await srv.pool.request().input('d', srv.sql.Date, desde).input('h', srv.sql.Date, hasta).input('pv', srv.sql.Int, L.pvRemito).query(
      `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
       SELECT RTRIM(c.CODIGO) AS codigo, c.FPTOVEN AS pv, c.FNUMCOMP AS numero, CONVERT(char(10), c.FFCH, 23) AS fecha, RTRIM(c.HALTAFW) AS hora,
              RTRIM(c.FPERSON) AS destino, RTRIM(ISNULL(NULLIF(k.CLNOM, ''), c.FCLIENTE)) AS destinoNom, RTRIM(c.MOTIVO) AS motivo, RTRIM(ISNULL(m.MOTDES, '')) AS motivoNom,
              RTRIM(c.FVEN) AS vendedor, RTRIM(ISNULL(v.CLNOM, '')) AS vendedorNom, c.ANULADO AS anulado, CAST(c.FOBS AS varchar(200)) AS obs,
              (SELECT SUM(d.FCANT) FROM ${db}.[COMPROBANTEVDET] d WHERE d.CODIGO = c.CODIGO) AS unidades
         FROM ${db}.[COMPROBANTEV] c
         LEFT JOIN ${db}.[CLI] k ON k.CLCOD = c.FPERSON
         LEFT JOIN ${db}.[VEN] v ON v.CLCOD = c.FVEN
         LEFT JOIN ${db}.[MOTIVO] m ON m.MOTCOD = c.MOTIVO
        WHERE c.FACTTIPO = 11 AND c.FPTOVEN = @pv AND c.FFCH >= @d AND c.FFCH <= @h
        ORDER BY c.FFCH DESC, c.HALTAFW DESC`,
    )
    return {
      desde,
      hasta,
      remitos: (r.recordset ?? []).map((f) => ({
        codigo: f.codigo,
        pv: Number(f.pv),
        numero: Number(f.numero),
        fecha: f.fecha,
        hora: f.hora,
        destino: f.destino,
        destinoNom: f.destinoNom,
        motivo: f.motivo,
        motivoNom: f.motivoNom,
        vendedor: f.vendedor,
        vendedorNom: f.vendedorNom,
        anulado: f.anulado === true || f.anulado === 1,
        hub: String(f.obs || '').startsWith('Hub'),
        obs: String(f.obs || '').trim(),
        unidades: Number(f.unidades) || 0,
      })),
    }
  }

  /** Renglones de un remito (réplica), para verlo desde la lista. */
  async function remitoDetalle(body) {
    const L = local(body.local)
    const codigo = String(body.codigo || '').trim()
    if (!/^[0-9A-F]{20,40}$/i.test(codigo)) throw new Error('Código de comprobante inválido')
    const srv = await pool()
    const db = `[${L.base}].[ZooLogic]`
    const r = await srv.pool.request().input('c', srv.sql.VarChar(40), codigo).query(
      `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
       SELECT RTRIM(d.FART) AS art, RTRIM(d.FTXT) AS des, RTRIM(d.CCOLOR) AS color, RTRIM(d.TALLE) AS talle, d.FCANT AS cantidad
         FROM ${db}.[COMPROBANTEVDET] d WHERE d.CODIGO = @c ORDER BY d.NROITEM`,
    )
    return { items: (r.recordset ?? []).map((x) => ({ ...x, cantidad: Number(x.cantidad) || 0 })) }
  }


  /**
   * Caja: lo cobrado por forma de pago entre dos fechas, separando lo facturado desde el hub (FOBS «Hub…»)
   * del total del local en Dragon (tickets del controlador fiscal, facturas electrónicas y sus NC; sin la web).
   */
  async function caja(body) {
    const L = local(body.local)
    const esFecha = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
    const desde = esFecha(body.desde) ? body.desde : fechaHoy()
    const hasta = esFecha(body.hasta) ? body.hasta : desde
    if (hasta < desde) throw new Error('La fecha «hasta» es anterior a «desde»')
    if ((Date.parse(hasta) - Date.parse(desde)) / 86_400_000 > 93) throw new Error('Elegí un rango de hasta 3 meses')
    const srv = await pool()
    const db = `[${L.base}].[ZooLogic]`
    const r = await srv.pool.request().input('d', srv.sql.Date, desde).input('h', srv.sql.Date, hasta).query(
      `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
       WITH c AS (
         SELECT CODIGO, SIGNOMOV, CASE WHEN CAST(FOBS AS varchar(10)) LIKE 'Hub%' THEN 1 ELSE 0 END AS hub
           FROM ${db}.[COMPROBANTEV]
          WHERE FFCH >= @d AND FFCH <= @h AND ANULADO = 0 AND FACTTIPO IN (1, 2, 3, 4, 5, 6, 27, 28)
            AND (RTRIM(FVEN) <> '999' OR CAST(FOBS AS varchar(10)) LIKE 'Hub%')
       )
       SELECT RTRIM(v.JJCO) AS cod, RTRIM(ISNULL(MAX(x.CLNOM), MAX(v.JJDE))) AS nom, c.hub,
              SUM(c.SIGNOMOV * CASE WHEN v.ESVUELTO = 1 THEN -1 ELSE 1 END * v.PESOS) AS monto,
              COUNT(DISTINCT c.CODIGO) AS comprobantes
         FROM c JOIN ${db}.[VAL] v ON v.JJNUM = c.CODIGO
         LEFT JOIN ${db}.[XVAL] x ON x.CLCOD = v.JJCO
        GROUP BY v.JJCO, c.hub`,
    )
    const t = await srv.pool.request().input('d', srv.sql.Date, desde).input('h', srv.sql.Date, hasta).query(
      `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
       SELECT CASE WHEN CAST(FOBS AS varchar(10)) LIKE 'Hub%' THEN 1 ELSE 0 END AS hub, COUNT(*) AS n, SUM(SIGNOMOV * FTOTAL) AS total
         FROM ${db}.[COMPROBANTEV]
        WHERE FFCH >= @d AND FFCH <= @h AND ANULADO = 0 AND FACTTIPO IN (1, 2, 3, 4, 5, 6, 27, 28)
          AND (RTRIM(FVEN) <> '999' OR CAST(FOBS AS varchar(10)) LIKE 'Hub%')
        GROUP BY CASE WHEN CAST(FOBS AS varchar(10)) LIKE 'Hub%' THEN 1 ELSE 0 END`,
    )
    const formas = new Map()
    for (const x of r.recordset ?? []) {
      const f = formas.get(x.cod) ?? { cod: x.cod, nom: x.nom, hub: 0, total: 0 }
      const m = Math.round((Number(x.monto) || 0) * 100) / 100
      f.total += m
      if (x.hub) f.hub += m
      formas.set(x.cod, f)
    }
    const tot = { hub: { comprobantes: 0, total: 0 }, dragon: { comprobantes: 0, total: 0 } }
    for (const x of t.recordset ?? []) {
      const n = Number(x.n) || 0
      const m = Number(x.total) || 0
      tot.dragon.comprobantes += n
      tot.dragon.total += m
      if (x.hub) { tot.hub.comprobantes += n; tot.hub.total += m }
    }
    return { desde, hasta, ...tot, formas: [...formas.values()].sort((a, b) => b.hub - a.hub || b.total - a.total) }
  }

  const remitidos = new Map() // idempotencia de remitos (clave -> respuesta)

  async function remitir(body) {
    const L = local(body.local)
    const clave = txt(body.clave, 64)
    if (!clave) throw new Error('Falta la clave del remito')
    if (remitidos.has(clave)) return remitidos.get(clave)
    const r0 = body.remito || {}
    const destino = txt(r0.destino, 20)
    if (!destino) throw new Error('Falta el local destino')
    if (destino === L.propio) throw new Error('No se puede remitir al mismo local')
    const items = Array.isArray(r0.items) ? r0.items : []
    if (!items.length || items.length > 200) throw new Error('El remito no tiene artículos')
    const cuerpo = {
      Fecha: dragonLocal.fechaWcf(fechaHoy()),
      Letra: 'R',
      PuntoDeVenta: L.pvRemito,
      Cliente: destino,
      Vendedor: txt(r0.vendedor, 10),
      ListaDePrecios: L.lista,
      MonedaComprobante: 'PESOS',
      Motivo: txt(r0.motivo, 10),
      Obs: txt(r0.obs, 200),
      FacturaDetalle: items.map((it, i) => {
        const cant = Math.round(Number(it.cantidad))
        if (!(cant > 0 && cant <= 999)) throw new Error(`Cantidad inválida en ${it.articulo}`)
        return { NroItem: i + 1, Articulo: txt(it.articulo, 40), Color: txt(it.color, 10), Talle: txt(it.talle, 10), Cantidad: cant }
      }),
    }
    if (!cuerpo.Vendedor) throw new Error('Falta quién remite (vendedor)')
    if (!cuerpo.Motivo) throw new Error('Falta el motivo')
    if (body.seco === true || process.env.PUENTE_DRAGON_EN_SECO === '1') return { seco: true, cuerpo }
    remitidos.set(clave, { ok: false, error: 'El remito ya se está generando: esperá y revisá en Dragon antes de reintentar', dudosa: true })
    let r
    try {
      r = await dragonLocal.llamar(L.rest, 'POST', 'Remito/', cuerpo)
    } catch (e) {
      remitidos.set(clave, { ok: false, error: `No se pudo hablar con Dragon del local (${e.message}). Revisá en Dragon si el remito salió antes de reintentar.`, dudosa: true })
      return remitidos.get(clave)
    }
    const f = r.json || {}
    const info = String(r.info || '').split('\\r\\n')[0].slice(0, 400)
    console.log(`[puente] remito local ${L.rest} ${body.usuario || ''}: ${r.status} R ${f.PuntoDeVenta || ''}-${f.Numero || ''} a ${destino} ${r.ok ? '' : info}`)
    const res = r.ok
      ? {
          ok: true,
          puntoDeVenta: f.PuntoDeVenta,
          numero: f.Numero,
          codigo: f.Codigo || null,
          destino,
          unidades: cuerpo.FacturaDetalle.reduce((a, x) => a + x.Cantidad, 0),
          avisoPv: Number(f.PuntoDeVenta) !== L.pvRemito ? `Dragon lo generó por el punto de venta ${f.PuntoDeVenta} y no por el ${L.pvRemito}: revisalo en Dragon.` : undefined,
        }
      : { ok: false, status: r.status, error: info || (r.texto || '').slice(0, 400) || `Dragon respondió ${r.status}` }
    remitidos.set(clave, res)
    if (remitidos.size > 500) remitidos.delete(remitidos.keys().next().value)
    return res
  }

  const emitidas = new Map() // idempotencia: clave del hub -> respuesta (para no facturar dos veces por un reintento)

  async function emitir(body) {
    const L = local(body.local)
    const clave = txt(body.clave, 64)
    if (!clave) throw new Error('Falta la clave de la factura')
    if (emitidas.has(clave)) return emitidas.get(clave)
    const cuerpo = armar(L, body.factura || {})
    // Cada caja tiene su servicio REST: la caja se elige mandando la factura por el servicio de esa caja
    const nroCaja = Number(body.factura?.caja)
    const caja = cajasDe(L).find((c) => c.nro === nroCaja)
    if (!caja) throw new Error(`La caja ${body.factura?.caja ?? ''} no tiene servicio de Dragon configurado en ${L.nombre}`)
    // Copias de prueba del Puente (PUENTE_DRAGON_EN_SECO=1) nunca emiten
    if (body.seco === true || process.env.PUENTE_DRAGON_EN_SECO === '1') return { seco: true, caja: caja.nro, servicio: caja.rest, cuerpo }
    emitidas.set(clave, { enCurso: true, error: 'La factura ya se está emitiendo: esperá y revisá en Dragon antes de reintentar' })
    let r
    try {
      r = await dragonLocal.llamar(caja.rest, 'POST', 'Facturaelectronica/', cuerpo)
    } catch (e) {
      emitidas.set(clave, { ok: false, error: `No se pudo hablar con Dragon del local (${e.message}). Revisá en Dragon si la factura salió antes de reintentar.`, dudosa: true })
      return emitidas.get(clave)
    }
    const f = r.json || {}
    const info = String(r.info || '').split('\\r\\n')[0].slice(0, 400)
    console.log(`[puente] factura local ${caja.rest} caja ${caja.nro} ${body.usuario || ''}: ${r.status} ${f.Letra || ''} ${f.PuntoDeVenta || ''}-${f.Numero || ''} CAE ${f.CAE || '-'} total ${f.Total ?? '-'} ${r.ok ? '' : info}`)
    const res = r.ok
      ? { ok: true, ...mapearFactura(f), caja: caja.nro }
      : { ok: false, status: r.status, error: info || (r.texto || '').slice(0, 400) || `Dragon respondió ${r.status}` }
    if (res.ok && Number(res.puntoDeVenta) !== L.pv) {
      res.avisoPv = `Dragon la emitió por el punto de venta ${res.puntoDeVenta} y no por el ${L.pv}: revisalo en Dragon.`
      console.log(`[puente] OJO factura local ${L.rest}: pidió PV ${L.pv} y salió por ${res.puntoDeVenta}`)
    }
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
      case 'buscar': return buscar(body)
      case 'facturas': return facturas(body)
      case 'factura': return factura(body)
      case 'caja': return caja(body)
      case 'remito_datos': return remitoDatos(body)
      case 'remitos': return remitos(body)
      case 'remito_detalle': return remitoDetalle(body)
      case 'remitir': return remitir(body)
      default: throw new Error('Operación desconocida')
    }
  }

  return { accion, LOCALES }
}

module.exports = { crear, LOCALES, leerPromo, compilarRela }
