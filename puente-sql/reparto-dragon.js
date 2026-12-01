/**
 * REPARTO MANUAL → DRAGON: lo que MITO (columna MAYORD) le da a un local en el Reparto manual
 * se carga como PEDIDO DE VENTA en DRAGONFISH_MITO, uno por local, como la Repo diaria
 * (cliente = CLIENTE REPO, lista = la del último pedido VTD del local). El motivo lo elige el
 * usuario (de los motivos que ya usan los pedidos de venta en Dragon). SOLO ALTAS.
 *
 *   accion 'reparto_dragon' body:
 *     { modo:'motivos' }                                   -> { motivos:[{cod, pedidos}] }  (se guarda 1 h)
 *     { modo:'revisar', motivo, obs, pedidos:[{local, items:[{art,color,talle,cantidad}]}] }
 *         -> { carga }  (qué se va a cargar; marca los locales que ya tienen ese pedido)
 *     { modo:'cargar', ...lo mismo, confirmo: obs }      -> { carga }  (corre por detrás)
 *     { modo:'estado' }                                    -> { carga }
 *     { modo:'clientes', q }                               -> { clientes:[{codigo,nombre,lista,cuit,cond}] }
 *
 *   Locales que le dan a MITO para un cliente (desde 01/12/2026): además de `pedidos`, el body
 *   puede traer `cliente: { codigo, motivo, obs, items }`. Se carga UN pedido de venta en
 *   DRAGONFISH_MITO a ese cliente, con su motivo y su observación («VIENE DE LOCALES: …») y la
 *   lista de precios de la ficha del cliente en Dragon (CLI.CLLISPREC; vacía -> la de su último
 *   pedido, si no LISTA2). Si es para MITO depósito el hub no manda `cliente`: no hay pedido.
 *
 * Cuidados (igual que la Repo diaria):
 *  - No se repite: antes de cargar mira en COMPROBANTEV qué clientes ya tienen un pedido con el
 *    mismo motivo y la misma observación en los últimos 30 días; esos se saltean (sirve para reintentar).
 *  - Una carga a la vez. PUENTE_DRAGON_EN_SECO=1 arma todo sin llamar a Dragon.
 */

// Columna del reparto -> cliente de Dragon (CLIENTE REPO de la Repo diaria)
const CLIENTE = {
  VCPD: 'VCPD', WALMARTD: 'WALTD', DINOD: 'DINOD', RIVERAD: 'RIVED', CFRA: 'CFRA', RUTA9D: 'R9D', CFR9: 'CFR9',
  BUSTOD: 'BUSTD', CFD: 'CFD', CFPO: 'CFPO', GRALPAZ: 'GPAZD', MUNOZ: 'MUNOD', '9DEJULIO': '9DEJU2',
  LIBERD: 'LIBED', ESPINOD: 'ESPID', NVOCED: 'NCEND2', CFR4: 'CFR4',
}
const LISTA_REPO = { CFR4: 'LISTA2', R9D: 'LISTA2', VCPD: 'LISTA2' }
const MOTIVOS_MS = 60 * 60_000
const txt = (v) => (v == null ? '' : String(v).trim())

function crear(deps) {
  let motivos = null // { en, lista }
  let carga = null

  async function leerMotivos() {
    if (motivos && Date.now() - motivos.en < MOTIVOS_MS) return motivos.lista
    const pool = await deps.conexionLarga()
    try {
      const r = await pool.request().query(`
        SELECT RTRIM(MOTIVO) AS cod, COUNT(*) AS pedidos
          FROM DRAGONFISH_MITO.ZooLogic.COMPROBANTEV
         WHERE FACTTIPO = 23 AND FFCH >= DATEADD(day, -365, GETDATE()) AND RTRIM(ISNULL(MOTIVO, '')) <> ''
         GROUP BY RTRIM(MOTIVO)
         ORDER BY COUNT(*) DESC`)
      const lista = r.recordset.map((f) => ({ cod: txt(f.cod).toUpperCase(), pedidos: Number(f.pedidos) || 0 }))
      motivos = { en: Date.now(), lista }
      return lista
    } finally {
      await pool.close().catch(() => {})
    }
  }

  const validarItems = (items, quien) => {
    const xs = (Array.isArray(items) ? items : []).map((i) => ({
      art: txt(i?.art).toUpperCase(), color: txt(i?.color).toUpperCase(), talle: txt(i?.talle).toUpperCase(), cantidad: Number(i?.cantidad),
    }))
    if (!xs.length || xs.length > 3000) throw new Error(`Pedido de ${quien} vacío o demasiado grande`)
    for (const i of xs) {
      if (!/^[A-Z0-9]{1,20}$/.test(i.art) || !/^[A-Z0-9 ._\-/]{0,10}$/.test(i.color) || !/^[A-Z0-9 ._\-/]{0,10}$/.test(i.talle) || !Number.isInteger(i.cantidad) || i.cantidad < 1 || i.cantidad > 999) {
        throw new Error(`Renglón inválido en ${quien}: ${i.art} ${i.color} ${i.talle} × ${i.cantidad}`)
      }
    }
    return xs
  }
  const limpiarObs = (v) => txt(v).replace(/\s+/g, ' ').slice(0, 250)
  async function validarMotivo(v) {
    const motivo = txt(v).toUpperCase()
    if (!(await leerMotivos()).some((m) => m.cod === motivo)) throw new Error(`Motivo «${motivo}» no existe en los pedidos de venta de Dragon`)
    return motivo
  }

  /** Valida y agrupa lo que manda el hub: un pedido por local (MITO -> local) y, si hay, uno al cliente. */
  async function armarPlan(body) {
    const pedidos = Array.isArray(body?.pedidos) ? body.pedidos : []
    const cli = body?.cliente && typeof body.cliente === 'object' ? body.cliente : null
    if (!pedidos.length && !cli) throw new Error('No hay nada para cargar en Dragon')
    if (pedidos.length > 30) throw new Error('Demasiados locales')
    const entradas = []
    let motivo = ''
    let obs = ''
    if (pedidos.length) {
      motivo = await validarMotivo(body?.motivo)
      obs = limpiarObs(body?.obs)
      if (obs.length < 3) throw new Error('Falta la observación del pedido')
      const porCliente = new Map()
      for (const p of pedidos) {
        const local = txt(p?.local).toUpperCase()
        const cliente = CLIENTE[local]
        if (!cliente) throw new Error(`El local ${local || '?'} no recibe pedidos de MITO`)
        const items = validarItems(p?.items, local)
        if (!porCliente.has(cliente)) porCliente.set(cliente, { tipo: 'local', cliente, local, motivo, obs, items: [] })
        porCliente.get(cliente).items.push(...items)
      }
      entradas.push(...porCliente.values())
    }
    if (cli) {
      const codigo = txt(cli.codigo).toUpperCase()
      if (!/^[A-Z0-9]{1,15}$/.test(codigo)) throw new Error('Código de cliente inválido')
      const cMotivo = await validarMotivo(cli.motivo)
      const cObs = limpiarObs(cli.obs)
      if (cObs.length < 3) throw new Error('Falta la observación del pedido del cliente')
      if (entradas.some((e) => e.cliente === codigo)) throw new Error('El cliente elegido es el mismo de un local del reparto')
      entradas.push({ tipo: 'cliente', cliente: codigo, local: '', motivo: cMotivo, obs: cObs, items: validarItems(cli.items, codigo) })
      if (!motivo) {
        motivo = cMotivo
        obs = cObs
      }
    }
    const locales = entradas.map((l) => ({ ...l, renglones: l.items.length, unidades: l.items.reduce((a, i) => a + i.cantidad, 0) }))
    // lo que el hub repite al confirmar: todas las observaciones
    const confirmacion = [...new Set(locales.map((l) => l.obs))].join(' | ')
    return { motivo, obs, confirmacion, locales }
  }

  /** Busca clientes activos de DRAGONFISH_MITO por código o nombre. */
  async function buscarClientes(q) {
    const t = txt(q).replace(/[%_[\]]/g, '').slice(0, 40)
    if (t.length < 2) return []
    const pool = await deps.conexionLarga()
    try {
      const r = await pool.request().input('q', deps.sql.VarChar(50), t).query(`
        SELECT TOP 25 RTRIM(CLCOD) AS codigo, RTRIM(ISNULL(CLNOM, '')) AS nombre, RTRIM(ISNULL(CLLISPREC, '')) AS lista,
               RTRIM(ISNULL(CLCUIT, '')) AS cuit, RTRIM(ISNULL(CLCONDPAG, '')) AS cond
          FROM DRAGONFISH_MITO.ZooLogic.CLI
         WHERE ISNULL(INACTIVOFW, 0) = 0 AND (CLCOD LIKE @q + '%' OR CLNOM LIKE '%' + @q + '%')
         ORDER BY CASE WHEN CLCOD LIKE @q + '%' THEN 0 ELSE 1 END, CLNOM`)
      return r.recordset.map((f) => ({ codigo: txt(f.codigo), nombre: txt(f.nombre), lista: txt(f.lista), cuit: txt(f.cuit), cond: txt(f.cond) }))
    } finally {
      await pool.close().catch(() => {})
    }
  }

  /** Qué pedidos ya están (cliente + motivo + obs, 30 días) y con qué lista cargar cada uno. */
  async function marcarExistentes(plan) {
    const pool = await deps.conexionLarga()
    try {
      const V = deps.sql.VarChar(250)
      const req = pool.request()
      const obsU = [...new Set(plan.locales.map((l) => l.obs))]
      obsU.forEach((o, i) => req.input(`o${i}`, V, o))
      const cli = plan.locales.find((l) => l.tipo === 'cliente')
      req.input('cli', deps.sql.VarChar(20), cli ? cli.cliente : '')
      const r = await req.query(`
        SELECT RTRIM(FPERSON) AS cliente, RTRIM(MOTIVO) AS motivo, RTRIM(CAST(FOBS AS varchar(250))) AS obs, MAX(FNUMCOMP) AS numero
          FROM DRAGONFISH_MITO.ZooLogic.COMPROBANTEV
         WHERE FACTTIPO = 23 AND FFCH >= DATEADD(day, -30, GETDATE())
           AND RTRIM(CAST(FOBS AS varchar(250))) IN (${obsU.map((_, i) => `@o${i}`).join(', ')})
         GROUP BY RTRIM(FPERSON), RTRIM(MOTIVO), RTRIM(CAST(FOBS AS varchar(250)));
        SELECT cliente, lista FROM (
          SELECT RTRIM(FPERSON) AS cliente, RTRIM(CODLISTA) AS lista,
                 ROW_NUMBER() OVER (PARTITION BY RTRIM(FPERSON) ORDER BY FFCH DESC, FNUMCOMP DESC) AS n
            FROM DRAGONFISH_MITO.ZooLogic.COMPROBANTEV
           WHERE FACTTIPO = 23 AND RTRIM(MOTIVO) = 'VTD' AND FFCH >= DATEADD(day, -60, GETDATE())) x
         WHERE n = 1;
        SELECT RTRIM(CLCOD) AS codigo, RTRIM(ISNULL(CLNOM, '')) AS nombre, RTRIM(ISNULL(CLLISPREC, '')) AS lista,
               CAST(ISNULL(INACTIVOFW, 0) AS int) AS inactivo,
               (SELECT TOP 1 RTRIM(CODLISTA) FROM DRAGONFISH_MITO.ZooLogic.COMPROBANTEV v
                 WHERE v.FACTTIPO = 23 AND v.FPERSON = c.CLCOD ORDER BY v.FFCH DESC, v.FNUMCOMP DESC) AS ultima
          FROM DRAGONFISH_MITO.ZooLogic.CLI c WHERE c.CLCOD = @cli;`)
      const clave = (c, m, o) => `${txt(c).toUpperCase()}|${txt(m).toUpperCase()}|${txt(o)}`
      const existentes = new Map(r.recordsets[0].map((f) => [clave(f.cliente, f.motivo, f.obs), f.numero]))
      const listas = new Map(r.recordsets[1].map((f) => [txt(f.cliente).toUpperCase(), txt(f.lista)]))
      const ficha = r.recordsets[2][0]
      for (const l of plan.locales) {
        if (l.tipo === 'cliente') {
          if (!ficha) throw new Error(`El cliente ${l.cliente} no existe en Dragon (MITO)`)
          if (ficha.inactivo) throw new Error(`El cliente ${l.cliente} está inactivo en Dragon`)
          l.local = txt(ficha.nombre)
          l.lista = txt(ficha.lista) || txt(ficha.ultima) || 'LISTA2'
        } else {
          l.lista = listas.get(l.cliente) || LISTA_REPO[l.cliente] || 'LISTA1'
        }
        l.numero = existentes.get(clave(l.cliente, l.motivo, l.obs)) ?? null
        l.estado = l.numero ? 'ya_estaba' : 'pendiente'
        l.error = null
      }
      return plan
    } finally {
      await pool.close().catch(() => {})
    }
  }

  const vista = (c) =>
    c && {
      motivo: c.motivo,
      obs: c.obs,
      confirmacion: c.confirmacion,
      en_curso: !!c.enCurso,
      en_seco: !!c.enSeco,
      inicio: c.inicio ? new Date(c.inicio).toISOString() : null,
      fin: c.fin ? new Date(c.fin).toISOString() : null,
      locales: c.locales.map(({ items, ...l }) => l),
    }

  function ejecutar(plan) {
    const c = { ...plan, enCurso: true, enSeco: deps.enSeco(), inicio: Date.now(), fin: null }
    carga = c
    ;(async () => {
      for (const l of c.locales) {
        if (l.estado !== 'pendiente') continue
        l.estado = 'cargando'
        try {
          const r = await deps.dragon.crearPedido({ cliente: l.cliente, lista: l.lista, motivo: l.motivo, obs: l.obs, items: l.items, soloArmar: c.enSeco })
          if (r.ok) {
            l.estado = c.enSeco ? 'en_seco' : 'cargado'
            l.numero = r.numero ?? r.codigo ?? null
          } else {
            l.estado = 'error'
            l.error = r.detalle
          }
        } catch (e) {
          l.estado = 'error'
          l.error = e.message
        }
        console.log(`[puente] reparto → Dragon ${l.cliente} (${l.motivo}): ${l.estado}${l.numero ? ` N° ${l.numero}` : ''}${l.error ? ` ${l.error}` : ''}`)
      }
    })().finally(() => {
      c.enCurso = false
      c.fin = Date.now()
    })
  }

  async function accion(body) {
    const modo = txt(body?.modo)
    if (modo === 'motivos') return { motivos: await leerMotivos() }
    if (modo === 'estado') return { carga: vista(carga) }
    if (modo === 'clientes') return { clientes: await buscarClientes(body?.q) }
    if (modo !== 'revisar' && modo !== 'cargar') throw new Error('Modo inválido')
    if (modo === 'cargar' && carga?.enCurso) throw new Error('Ya hay una carga del reparto a Dragon en curso: esperá a que termine.')
    const plan = await marcarExistentes(await armarPlan(body))
    if (modo === 'revisar') return { carga: vista({ ...plan, enSeco: deps.enSeco() }) }
    // el hub repite la observación que mostró al confirmar
    if (txt(body?.confirmo) !== plan.confirmacion) throw new Error('La confirmación no coincide: revisalo de nuevo.')
    ejecutar(plan)
    return { carga: vista(carga) }
  }

  return { accion }
}

module.exports = { crear, CLIENTE }
