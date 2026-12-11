import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Loader2, Search, RefreshCw, Scissors, Check, Undo2, ExternalLink, X, PackageCheck, Sparkles } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'
import { avisarArmados } from '@/lib/push'
import { suscribirCambios } from '@/lib/realtime'
import { PRIORIDADES, type PrioridadArmado } from '@/lib/armados'

/**
 * ============================================================
 *  Mayorista > Cortes nuevos (mockups/cortes-nuevos-pedir-armado.html)
 * ============================================================
 * Se busca un artículo que entró y se ven todos los pedidos de venta que lo
 * tienen pendiente, por cliente, color y talle, para repartir el corte.
 *
 * - Pendiente = saldo de Dragon (estado_pedidos_items.saldo) menos lo ya
 *   Separado en Pedidos de venta y lo que está en un armado abierto:
 *   min(saldo, pedido − separado) − en armado.
 * - Stock libre = depósito MITO por SKU (/api/sql/stock-mito) menos lo
 *   separado que todavía no salió y lo que está en armados abiertos.
 * - «Pedir armado del corte» (sql/cortes_pedir_armado.sql) lo manda al piso
 *   como un pedido de armado: uno por cliente, o todo el corte junto para un
 *   solo legajo (en bolsas por cliente). Al cerrarse, lo armado pasa solo a
 *   Separado.
 * - «Marcar armado» (por cliente) sigue: escribe directo en
 *   pedidos_venta_separado, para lo que ya se separó a mano.
 * - Aviso «Entraron cortes nuevos»: se registra el stock de los artículos
 *   pendientes (cortes_registrar_stock) y la base avisa los que pasaron de 0
 *   a tener stock (cortes_nuevos_avisos).
 */

interface ArtPendiente { art: string; desc: string; clientes: number; pedidos: number; saldo: number }
interface FilaArt {
  codigo: string
  numero: number | null
  fecha: string | null
  cliente: string | null
  cliente_nombre: string | null
  motivo: string | null
  descripcion: string | null
  color: string | null
  color_nombre: string | null
  talle: string | null
  pedido: number | null
  saldo: number | null
}
interface Cabecera {
  codigo: string
  numero: number | null
  fecha: string | null
  cliente: string | null
  cliente_nombre: string | null
  motivo: string | null
}
interface Linea { pedido: number; saldo: number; sep: number }
interface PedidoCorte { cab: Cabecera; lineas: Map<string, Linea> }
type Modo = 'fifo' | 'prop' | 'manual'
type Reparto = Record<string, Record<string, number>> // codigo -> "color|talle" -> unidades

/** Una fila de cortes_en_armado: renglón de un armado abierto (o de un corte cerrado hace poco) */
interface FilaEnArmado {
  armado_id: string
  codigo: string
  estado: 'pendiente' | 'aceptado' | 'hecho'
  corte: boolean
  grupo: string | null
  prioridad: PrioridadArmado
  aceptado_nombre: string | null
  aceptado_legajo: string | null
  creado_at: string
  hecho_at: string | null
  faltantes: number
  color: string
  talle: string
  cantidad: number
  escaneadas: number
}
interface EstadoCorte {
  id: string
  estado: 'pendiente' | 'aceptado' | 'hecho'
  nombre: string | null
  junto: boolean
  cant: number
  esc: number
  faltantes: number
  creado: string
}
interface AvisoCorte { articulo: string; descripcion: string | null; clientes: number; saldo: number; stock: number; entro_at: string }

const n0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const up = (v: unknown) => String(v ?? '').trim().toUpperCase()
const sku = (c: unknown, t: unknown) => `${up(c)}|${up(t)}`
const ORDEN_TALLES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL']
function compararTalles(a: string, b: string) {
  const ia = ORDEN_TALLES.indexOf(a), ib = ORDEN_TALLES.indexOf(b)
  if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
  const na = Number(a), nb = Number(b)
  if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb
  return a.localeCompare(b, 'es', { numeric: true })
}
const fechaCorta = (f: string | null) => (f ? f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(2, 4) : '—')
const diasDesde = (f: string | null) => (f ? Math.max(0, Math.round((Date.now() - new Date(f + 'T12:00:00').getTime()) / 864e5)) : 0)
const haceCuanto = (iso: string) => {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (min < 60) return `hace ${min} min`
  const h = Math.round(min / 60)
  return h < 24 ? `hace ${h} h` : `hace ${Math.round(h / 24)} d`
}
/** Cada cuánto se vuelve a mirar el stock de todos los pendientes para el aviso */
const STOCK_VISTO_CADA = 10 * 60 * 1000

async function stockDe(arts: string[]): Promise<Map<string, number>> {
  const m = new Map<string, number>()
  if (!supabase || !arts.length) return m
  const { data } = await supabase.auth.getSession()
  const lotes: string[][] = []
  for (let i = 0; i < arts.length; i += 150) lotes.push(arts.slice(i, i + 150))
  await Promise.all(lotes.map(async (l) => {
    const r = await fetch(`/api/sql/stock-mito?articulos=${encodeURIComponent(l.join(','))}`, {
      headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` },
    })
    const cuerpo = (await r.json().catch(() => null)) as { filas?: { a: string; s: number }[] } | null
    if (!r.ok || !cuerpo?.filas) throw new Error(`stock ${r.status}`)
    for (const f of cuerpo.filas) m.set(up(f.a), (m.get(up(f.a)) ?? 0) + Number(f.s || 0))
  }))
  return m
}

export default function CortesNuevos() {
  const { isAdmin, can, perfil } = useAuth()
  const puedeMarcar = isAdmin || can('pedidos_venta.separar')
  /** Puede repartir más que el stock libre (confirmando): admin o rol mayorista */
  /** Sacar un armado de corte abierto: admin o permiso (rol mayorista, sql/cortes_sacar_armado_mayorista.sql) */
  const puedeSacar = isAdmin || can('mayorista.cortes.sacar_armado')
  const puedePasarse = isAdmin || String(perfil?.rol) === 'mayorista' || (perfil?.roles ?? []).includes('mayorista')

  const [articulos, setArticulos] = useState<ArtPendiente[]>([])
  const [totalArt, setTotalArt] = useState(0)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busqueda, setBusqueda] = useState('')
  const [qLista, setQLista] = useState('')
  const [verTodos, setVerTodos] = useState(false)
  const [art, setArt] = useState<string | null>(null)
  const [filas, setFilas] = useState<FilaArt[]>([])

  const [separados, setSeparados] = useState<Map<string, number | null>>(new Map()) // codigo|color|talle
  const [enArmadoFilas, setEnArmadoFilas] = useState<FilaEnArmado[]>([])
  const [stock, setStock] = useState<Map<string, number> | null>(null)
  const [stockError, setStockError] = useState<string | null>(null)
  const [cargandoArt, setCargandoArt] = useState(false)

  const [stockArt, setStockArt] = useState<Map<string, number> | null>(null)
  const [soloConStock, setSoloConStock] = useState(false)
  const [modo, setModo] = useState<Modo>('fifo')
  const [fuera, setFuera] = useState<Set<string>>(new Set())
  const [reparto, setReparto] = useState<Reparto>({})
  const [ver, setVer] = useState<string | null>(null)
  const [marcando, setMarcando] = useState<string | null>(null)
  const [deshacer, setDeshacer] = useState<Record<string, { c: string; t: string; antes: number }[]>>({})
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null)
  const [sacando, setSacando] = useState<string | null>(null)
  const [recarga, setRecarga] = useState(0)

  // Pedir armado del corte
  const [juntos, setJuntos] = useState(true)
  const [prioridad, setPrioridad] = useState<PrioridadArmado>('normal')
  const [pidiendo, setPidiendo] = useState(false)

  // Aviso «Entraron cortes nuevos»
  const [avisos, setAvisos] = useState<AvisoCorte[]>([])

  const q = busqueda.trim().toUpperCase()
  // La lista se busca en la base, con una pausa corta mientras se escribe
  useEffect(() => {
    const t = setTimeout(() => setQLista(q === art ? '' : q), 300)
    return () => clearTimeout(t)
  }, [q, art])

  /* ---------- Artículos pendientes: la cuenta la hace la base (sql/cortes_nuevos.sql) ---------- */
  useEffect(() => {
    if (!supabase) return
    let vivo = true
    setCargando(true)
    setError(null)
    const limite = qLista || verTodos || soloConStock ? 500 : 5
    void supabase
      .rpc('cortes_articulos_pendientes', { p_buscar: qLista || null, p_limite: limite })
      .then(({ data, error: e }) => {
        if (!vivo) return
        if (e) setError(`No se pudieron cargar los artículos pendientes: ${e.message}`)
        const rows = (data ?? []) as { articulo: string; descripcion: string | null; clientes: number; pedidos: number; saldo: number; total: number }[]
        setArticulos(rows.map((r) => ({ art: up(r.articulo), desc: r.descripcion ?? '', clientes: r.clientes, pedidos: r.pedidos, saldo: Number(r.saldo) })))
        setTotalArt(rows[0]?.total ?? 0)
        setCargando(false)
      })
    return () => { vivo = false }
  }, [qLista, verTodos, soloConStock, recarga])

  // Stock total del depósito MITO de los artículos de la lista (para ver qué cortes entraron)
  useEffect(() => {
    if (!supabase || !articulos.length) return
    let vivo = true
    setStockArt(null)
    void stockDe(articulos.map((a) => a.art))
      .then((m) => { if (vivo) setStockArt(m) })
      .catch(() => { if (vivo) setStockArt(new Map()) })
    return () => { vivo = false }
  }, [articulos])

  /* ---------- Aviso «Entraron cortes nuevos» ---------- */
  const cargarAvisos = useCallback(async () => {
    if (!supabase) return
    const { data } = await supabase.rpc('cortes_nuevos_avisos')
    setAvisos(((data ?? []) as AvisoCorte[]).map((a) => ({ ...a, saldo: Number(a.saldo) })))
  }, [])
  useEffect(() => {
    if (!supabase) return
    let vivo = true
    void (async () => {
      await cargarAvisos()
      // El stock de todos los pendientes se mira cada 10 min como mucho (cada mirada sale al Puente)
      const ultima = Number(localStorage.getItem('cortes_stock_visto_at') ?? 0)
      if (Date.now() - ultima < STOCK_VISTO_CADA) return
      const { data } = await supabase!.rpc('cortes_articulos_pendientes', { p_buscar: null, p_limite: 2000 })
      const arts = ((data ?? []) as { articulo: string }[]).map((r) => up(r.articulo)).filter(Boolean)
      if (!arts.length || !vivo) return
      try {
        const m = await stockDe(arts)
        // Si el Puente no contestó algún artículo no se lo da por 0 (no se lo manda)
        const filasStock = arts.filter((a) => m.has(a) || m.size > 0).map((a) => ({ a, s: m.get(a) ?? 0 }))
        if (!filasStock.length) return
        await supabase!.rpc('cortes_registrar_stock', { p_filas: filasStock })
        localStorage.setItem('cortes_stock_visto_at', String(Date.now()))
        if (vivo) await cargarAvisos()
      } catch {
        /* sin stock no hay aviso nuevo; queda el de la última vez */
      }
    })()
    return () => { vivo = false }
  }, [cargarAvisos, recarga])

  async function descartarAviso(a: string) {
    setAvisos((l) => l.filter((x) => x.articulo !== a))
    await supabase?.rpc('cortes_aviso_descartar', { p_articulo: a })
  }

  const sugerencias = useMemo(
    () => articulos.filter((a) => !soloConStock || (stockArt?.get(a.art) ?? 0) > 0),
    [articulos, soloConStock, stockArt],
  )

  function elegir(a: string) {
    setArt(a)
    setBusqueda(a)
    setModo('fifo')
    setFuera(new Set())
    setDeshacer({})
    setAviso(null)
    setVer(null)
  }
  function buscar() {
    if (!q) return
    const exacto = articulos.find((a) => a.art === q)
    elegir(exacto ? exacto.art : sugerencias.length === 1 ? sugerencias[0].art : q)
  }

  /* ---------- Líneas, separado, armados y stock del artículo elegido ---------- */
  const codigosArt = useMemo(() => [...new Set(filas.map((f) => f.codigo))], [filas])
  const cargarSeparados = useCallback(async (codigos: string[]) => {
    if (!supabase || !art || !codigos.length) { setSeparados(new Map()); return }
    const m = new Map<string, number | null>()
    for (let i = 0; i < codigos.length; i += 200) {
      const { data } = await supabase
        .from('pedidos_venta_separado')
        .select('codigo,color,talle,cantidad')
        .eq('articulo', art)
        .in('codigo', codigos.slice(i, i + 200))
      for (const s of (data ?? []) as { codigo: string; color: string; talle: string; cantidad: number | null }[]) {
        m.set(`${s.codigo}|${sku(s.color, s.talle)}`, s.cantidad)
      }
    }
    setSeparados(m)
  }, [art])
  const cargarEnArmado = useCallback(async () => {
    if (!supabase || !art) { setEnArmadoFilas([]); return }
    const { data } = await supabase.rpc('cortes_en_armado', { p_articulo: art })
    setEnArmadoFilas((data ?? []) as FilaEnArmado[])
  }, [art])

  useEffect(() => {
    if (!art || !supabase) return
    let vivo = true
    setCargandoArt(true)
    setFilas([])
    setSeparados(new Map())
    setEnArmadoFilas([])
    setStock(null)
    setStockError(null)
    void (async () => {
      const stockP = (async () => {
        try {
          const { data } = await supabase!.auth.getSession()
          const r = await fetch(`/api/sql/stock-mito?articulos=${encodeURIComponent(art)}`, {
            headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` },
          })
          const cuerpo = (await r.json().catch(() => null)) as { filas?: { a: string; c: string; t: string; s: number }[]; error?: string } | null
          if (!r.ok || !cuerpo?.filas) throw new Error(cuerpo?.error ?? `Error ${r.status}`)
          const m = new Map<string, number>()
          for (const f of cuerpo.filas) if (up(f.a) === art) m.set(sku(f.c, f.t), (m.get(sku(f.c, f.t)) ?? 0) + Number(f.s || 0))
          if (vivo) setStock(m)
        } catch (e) {
          if (vivo) { setStock(new Map()); setStockError(e instanceof Error ? e.message : 'No se pudo traer el stock') }
        }
      })()
      const { data, error: e } = await supabase!.rpc('cortes_lineas_articulo', { p_articulo: art })
      if (!vivo) return
      if (e) setError(`No se pudieron cargar los pedidos de ${art}: ${e.message}`)
      const rows = (data ?? []) as FilaArt[]
      setFilas(rows)
      await Promise.all([cargarSeparados([...new Set(rows.map((f) => f.codigo))]), cargarEnArmado()])
      await stockP
      if (vivo) setCargandoArt(false)
    })()
    return () => { vivo = false }
  }, [art, recarga, cargarSeparados, cargarEnArmado])

  // En vivo: cuando un legajo acepta, arma o cierra el corte, cambia el estado y el separado
  useEffect(() => {
    if (!art) return
    return suscribirCambios(['mayorista_armados'], () => {
      void cargarEnArmado()
      void cargarSeparados(codigosArt)
    }, { espera: 1500 })
  }, [art, cargarEnArmado, cargarSeparados, codigosArt])

  /** Unidades de cada pedido+SKU que están en un armado abierto (cualquier armado) */
  const enArmado = useMemo(() => {
    const porPedido = new Map<string, number>()
    const porSku = new Map<string, number>()
    for (const f of enArmadoFilas) {
      if (f.estado === 'hecho') continue
      const k = sku(f.color, f.talle)
      porPedido.set(`${f.codigo}|${k}`, (porPedido.get(`${f.codigo}|${k}`) ?? 0) + f.cantidad)
      porSku.set(k, (porSku.get(k) ?? 0) + f.cantidad)
    }
    return { porPedido, porSku }
  }, [enArmadoFilas])

  /** Estado del último armado de corte de este artículo, por pedido */
  const estadoCorte = useMemo(() => {
    const porArmado = new Map<string, { codigo: string } & EstadoCorte>()
    for (const f of enArmadoFilas) {
      if (!f.corte) continue
      const e = porArmado.get(f.armado_id) ?? {
        codigo: f.codigo, id: f.armado_id, estado: f.estado, nombre: f.aceptado_nombre, junto: !!f.grupo,
        cant: 0, esc: 0, faltantes: f.faltantes, creado: f.creado_at,
      }
      e.cant += f.cantidad
      e.esc += Math.min(f.escaneadas, f.cantidad)
      porArmado.set(f.armado_id, e)
    }
    const out = new Map<string, EstadoCorte>()
    for (const e of porArmado.values()) {
      const prev = out.get(e.codigo)
      if (!prev || e.creado > prev.creado) out.set(e.codigo, e)
    }
    return out
  }, [enArmadoFilas])

  /* ---------- Armado de la grilla ---------- */
  const datos = useMemo(() => {
    if (!art) return null
    const pedidos = new Map<string, PedidoCorte>()
    const colores = new Map<string, string>()
    const talles = new Set<string>()
    let desc = ''
    for (const f of filas) {
      desc ||= f.descripcion ?? ''
      const cab: Cabecera = { codigo: f.codigo, numero: f.numero, fecha: f.fecha, cliente: f.cliente, cliente_nombre: f.cliente_nombre, motivo: f.motivo }
      const p = pedidos.get(f.codigo) ?? { cab, lineas: new Map<string, Linea>() }
      const k = sku(f.color, f.talle)
      const l = p.lineas.get(k) ?? { pedido: 0, saldo: 0, sep: 0 }
      l.pedido += Number(f.pedido ?? 0)
      l.saldo += Number(f.saldo ?? 0)
      p.lineas.set(k, l)
      pedidos.set(f.codigo, p)
      colores.set(up(f.color), f.color_nombre?.trim() || '')
      talles.add(up(f.talle))
    }
    for (const [codigo, p] of pedidos) {
      for (const [k, l] of p.lineas) {
        const s = separados.get(`${codigo}|${k}`)
        l.sep = s === undefined ? 0 : Math.round(s ?? l.pedido)
      }
    }
    const lista = [...pedidos.values()].sort(
      (a, b) => (a.cab.fecha ?? '').localeCompare(b.cab.fecha ?? '') || (a.cab.numero ?? 0) - (b.cab.numero ?? 0),
    )
    return {
      desc,
      pedidos: lista,
      // «02 - NEGRO»: código y nombre, uno abajo del otro por código
      colores: [...colores.entries()]
        .map(([id, nombre]) => ({ id, nombre: id && nombre && up(nombre) !== id ? `${id} - ${up(nombre)}` : id || up(nombre) || 'Sin color' }))
        .sort((a, b) => a.id.localeCompare(b.id, 'es', { numeric: true })),
      talles: [...talles].sort(compararTalles),
    }
  }, [art, filas, separados])

  const pend = (p: PedidoCorte, k: string) => {
    const l = p.lineas.get(k)
    if (!l) return 0
    return Math.max(0, Math.min(l.saldo, l.pedido - l.sep) - (enArmado.porPedido.get(`${p.cab.codigo}|${k}`) ?? 0))
  }
  /** Stock libre: depósito menos lo separado que todavía no salió y lo que está en armados abiertos */
  const libre = useCallback(
    (k: string) => {
      if (!datos || !stock) return 0
      const separadoSinSalir = datos.pedidos.reduce((s, p) => {
        const l = p.lineas.get(k)
        return s + (l ? Math.min(l.sep, l.saldo) : 0)
      }, 0)
      return Math.max(0, (stock.get(k) ?? 0) - separadoSinSalir - (enArmado.porSku.get(k) ?? 0))
    },
    [datos, stock, enArmado],
  )

  // Reparto automático (más viejo primero / proporcional). En manual no se pisa lo escrito.
  useEffect(() => {
    if (!datos || !stock || modo === 'manual') return
    const r: Reparto = {}
    for (const p of datos.pedidos) r[p.cab.codigo] = {}
    for (const c of datos.colores) {
      for (const t of datos.talles) {
        const k = sku(c.id, t)
        let disp = libre(k)
        const act = datos.pedidos.filter((p) => !fuera.has(p.cab.codigo) && pend(p, k) > 0)
        if (modo === 'fifo') {
          for (const p of act) { const n = Math.min(disp, pend(p, k)); r[p.cab.codigo][k] = n; disp -= n }
        } else {
          const tot = act.reduce((s, p) => s + pend(p, k), 0)
          if (tot <= disp) { for (const p of act) r[p.cab.codigo][k] = pend(p, k); continue }
          let usado = 0
          for (const p of act) { const n = Math.floor((pend(p, k) * disp) / tot); r[p.cab.codigo][k] = n; usado += n }
          let resto = disp - usado
          for (const p of act) { if (resto <= 0) break; if (r[p.cab.codigo][k] < pend(p, k)) { r[p.cab.codigo][k]++; resto-- } }
        }
      }
    }
    setReparto(r)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, stock, modo, fuera, libre])

  const asig = (codigo: string, k: string) => (fuera.has(codigo) ? 0 : reparto[codigo]?.[k] ?? 0)
  const totCol = (k: string) => (datos ? datos.pedidos.reduce((s, p) => s + asig(p.cab.codigo, k), 0) : 0)
  const excedidos = useMemo(() => {
    if (!datos || !stock) return []
    const out: string[] = []
    for (const c of datos.colores) for (const t of datos.talles) if (totCol(sku(c.id, t)) > libre(sku(c.id, t))) out.push(`${c.nombre} ${t}`)
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, stock, reparto, fuera, libre])

  function escribir(codigo: string, k: string, valor: string, tope: number) {
    const v = Math.max(0, Math.min(tope, Math.round(Number(valor) || 0)))
    setReparto((r) => ({ ...r, [codigo]: { ...(r[codigo] ?? {}), [k]: v } }))
    setModo('manual')
  }
  /** Colores que pide este cliente (uno abajo del otro en la grilla) */
  const coloresDe = (p: PedidoCorte) => (datos ? datos.colores.filter((c) => datos.talles.some((t) => p.lineas.has(sku(c.id, t)))) : [])

  /* ---------- Tilde «completo» del cliente: todos sus colores ---------- */
  const delCliente = (cod: string) => {
    const out: { cod: string; k: string; pe: number }[] = []
    const p = datos?.pedidos.find((x) => x.cab.codigo === cod)
    if (!p || fuera.has(cod)) return out
    for (const k of p.lineas.keys()) { const pe = pend(p, k); if (pe > 0) out.push({ cod, k, pe }) }
    return out
  }
  const estaCompleto = (cs: { cod: string; k: string; pe: number }[]) => cs.length > 0 && cs.every((c) => asig(c.cod, c.k) >= c.pe)
  function alternarCompleto(cs: { cod: string; k: string; pe: number }[]) {
    if (!cs.length) return
    const lleno = estaCompleto(cs)
    setReparto((r) => {
      const n: Reparto = { ...r }
      for (const c of cs) n[c.cod] = { ...(n[c.cod] ?? {}), [c.k]: lleno ? 0 : c.pe }
      return n
    })
    setModo('manual')
  }

  function alternarFuera(codigo: string) {
    setFuera((f) => { const s = new Set(f); if (s.has(codigo)) s.delete(codigo); else s.add(codigo); return s })
  }

  /* ---------- Pedir armado del corte (al piso) ---------- */
  const aPedir = useMemo(() => {
    const items: { codigo: string; color: string; talle: string; cantidad: number }[] = []
    const clientes = new Set<string>()
    if (!datos) return { items, clientes: 0, unidades: 0 }
    for (const p of datos.pedidos) {
      if (fuera.has(p.cab.codigo)) continue
      for (const k of p.lineas.keys()) {
        const v = asig(p.cab.codigo, k)
        if (v <= 0) continue
        const [c, t] = k.split('|')
        items.push({ codigo: p.cab.codigo, color: c, talle: t, cantidad: v })
        clientes.add(p.cab.codigo)
      }
    }
    return { items, clientes: clientes.size, unidades: items.reduce((s, i) => s + i.cantidad, 0) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, reparto, fuera])

  /** Pasarse del stock libre: admin o rol mayorista, confirmando (p. ej. el stock está tomado por un
   *  cliente posterior y se le tiene que dar al que reservó primero). */
  function pasarseOk() {
    if (excedidos.length === 0) return true
    if (!puedePasarse) return false
    return window.confirm(`Se reparte más de lo que hay libre en ${excedidos.join(', ')}. ¿Seguir igual?`)
  }

  async function pedirArmado() {
    if (!supabase || !art || !aPedir.items.length) return
    if (!pasarseOk()) return
    setPidiendo(true)
    setAviso(null)
    const { data, error: e } = await supabase.rpc('pedir_armado_corte', {
      p_articulo: art, p_items: aPedir.items, p_prioridad: prioridad, p_juntos: juntos && aPedir.clientes > 1, p_obs: null,
    })
    setPidiendo(false)
    if (e) { setAviso({ ok: false, texto: `No se pudo pedir el armado: ${e.message}` }); return }
    const r = (data ?? {}) as { creados?: number; unidades?: number; grupo?: string | null; salteados?: { numero: number | null; cliente: string | null; motivo: string }[] }
    const creados = r.creados ?? 0
    const salt = r.salteados ?? []
    if (creados > 0) {
      void avisarArmados()
      // Lo pedido sale del reparto (ya figura «en armado»)
      setReparto({})
      setModo('fifo')
      await Promise.all([cargarEnArmado(), cargarAvisos()])
    }
    const partes = [
      creados === 0
        ? 'No se pidió ningún armado.'
        : r.grupo
          ? `Se mandó al piso el corte entero: ${creados} clientes, ${n0.format(r.unidades ?? 0)} u., para un solo legajo.`
          : `Se mandaron ${creados} armado${creados === 1 ? '' : 's'} al piso (${n0.format(r.unidades ?? 0)} u.).`,
      ...salt.map((s) => `N° ${s.numero ?? '—'} ${s.cliente ?? ''}: ${s.motivo}.`),
    ]
    setAviso({ ok: creados > 0, texto: partes.join(' ') })
  }

  /* ---------- Marcar armado = Separado en Pedidos de venta (sin piso) ---------- */
  async function marcar(p: PedidoCorte) {
    if (!supabase || !art || !puedeMarcar) return
    if (!pasarseOk()) return
    const codigo = p.cab.codigo
    const cambios: { c: string; t: string; antes: number; nuevo: number }[] = []
    for (const [k, l] of p.lineas) {
      const v = asig(codigo, k)
      if (v <= 0) continue
      const [c, t] = k.split('|')
      cambios.push({ c, t, antes: l.sep, nuevo: Math.min(l.pedido, l.sep + v) })
    }
    if (!cambios.length) return
    setMarcando(codigo)
    setAviso(null)
    let falla: string | null = null
    for (const x of cambios) {
      const { error: e } = await supabase.rpc('marcar_separado_pedido', {
        p_codigo: codigo, p_articulo: art, p_color: x.c, p_talle: x.t, p_cantidad: x.nuevo,
      })
      if (e) { falla = e.message; break }
    }
    setDeshacer((d) => ({ ...d, [codigo]: cambios.map(({ c, t, antes }) => ({ c, t, antes })) }))
    setReparto((r) => ({ ...r, [codigo]: {} }))
    await cargarSeparados(codigosArt)
    setMarcando(null)
    setVer(codigo)
    const nombre = p.cab.cliente_nombre || p.cab.cliente || ''
    setAviso(falla
      ? { ok: false, texto: `No se pudo marcar todo: ${falla}` }
      : { ok: true, texto: `${nombre}: pedido N° ${p.cab.numero ?? '—'} marcado en Pedidos de venta (${n0.format(cambios.reduce((s, x) => s + x.nuevo - x.antes, 0))} u.).` })
  }
  async function deshacerMarca(p: PedidoCorte) {
    if (!supabase || !art) return
    const codigo = p.cab.codigo
    const lista = deshacer[codigo]
    if (!lista) return
    setMarcando(codigo)
    for (const x of lista) {
      await supabase.rpc('marcar_separado_pedido', { p_codigo: codigo, p_articulo: art, p_color: x.c, p_talle: x.t, p_cantidad: x.antes })
    }
    setDeshacer((d) => { const n = { ...d }; delete n[codigo]; return n })
    await cargarSeparados(codigosArt)
    setMarcando(null)
    setAviso({ ok: true, texto: `Se deshizo la marca del pedido N° ${p.cab.numero ?? '—'}.` })
  }

  /* ---------- Totales ---------- */
  const tot = useMemo(() => {
    if (!datos) return null
    let pendiente = 0, separado = 0, aSeparar = 0, stockLibre = 0, enArm = 0
    for (const p of datos.pedidos) for (const [k, l] of p.lineas) { pendiente += pend(p, k); separado += Math.min(l.sep, l.saldo); aSeparar += asig(p.cab.codigo, k) }
    for (const c of datos.colores) for (const t of datos.talles) stockLibre += libre(sku(c.id, t))
    for (const v of enArmado.porSku.values()) enArm += v
    return { pendiente, separado, aSeparar, stockLibre, enArm }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, reparto, fuera, libre, enArmado])

  const pedidoVer = datos?.pedidos.find((p) => p.cab.codigo === ver) ?? datos?.pedidos[0] ?? null

  /** Color del casillero: verde completo, ámbar parcial, rojo si se pasa del stock */
  const claseCelda = (cod: string, k: string, pe: number) => {
    const v = asig(cod, k)
    if (v > 0 && totCol(k) > libre(k)) return 'border-brand-500 bg-brand-600/15 text-brand-300'
    return v >= pe ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-300' : v > 0 ? 'border-amber-500/60 bg-amber-500/10 text-amber-300' : 'border-line text-sub'
  }

  /** Chip con el armado de corte del cliente (esperando legajo, armando, armado) */
  const chipEstado = (cod: string) => {
    const e = estadoCorte.get(cod)
    if (!e) return null
    const cls = e.estado === 'hecho'
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
      : e.estado === 'aceptado'
        ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
        : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
    const texto = e.estado === 'hecho'
      ? `Armado ✓ ${e.esc}/${e.cant}${e.faltantes > 0 ? ` · ${e.faltantes} falt.` : ''}`
      : e.estado === 'aceptado'
        ? `Armando ${e.esc}/${e.cant}${e.nombre ? ` · ${e.nombre}` : ''}`
        : `Esperando legajo · ${e.cant} u.`
    return (
      <span className={`inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${cls}`} title={e.junto ? 'Corte entero, un solo legajo' : 'Armado de este cliente'}>
        {texto}
      </span>
    )
  }

  /** Admin o rol mayorista: borra el armado de corte abierto de este cliente (sql/armado_sin_asignar_y_quitar.sql).
   *  Lo que estaba pedido vuelve a quedar pendiente; uno ya cerrado no se toca (ya pasó a Separado). */
  async function sacarArmado(cod: string, numero: number | null) {
    const e = estadoCorte.get(cod)
    if (!supabase || !e || e.estado === 'hecho') return
    const extra = e.junto ? ' Es parte del corte entero: solo sale el de este cliente.' : ''
    if (!window.confirm(`¿Sacar el armado del pedido N° ${numero ?? ''}? Se borra lo escaneado de ese armado.${extra}`)) return
    setSacando(cod)
    const { error: er } = await supabase.rpc('armado_quitar', { p_id: e.id })
    setSacando(null)
    setAviso(er ? { ok: false, texto: `No se pudo sacar el armado: ${er.message}` } : { ok: true, texto: `Se sacó el armado del pedido N° ${numero ?? ''}.` })
    await cargarEnArmado()
  }
  const accionSacar = (p: PedidoCorte, ancho = false) => {
    const e = estadoCorte.get(p.cab.codigo)
    if (!puedeSacar || !e || e.estado === 'hecho') return null
    return (
      <button
        onClick={() => void sacarArmado(p.cab.codigo, p.cab.numero)}
        disabled={sacando !== null}
        title="Borra el armado pedido de este cliente"
        className={`inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-brand-600/40 bg-brand-600/10 px-2.5 py-1 text-[11px] font-semibold text-brand-400 transition hover:bg-brand-600/20 disabled:opacity-50 ${ancho ? 'h-10 w-full text-sm' : ''}`}
      >
        {sacando === p.cab.codigo ? <Loader2 size={12} className="animate-spin" /> : <X size={12} />} Sacar armado
      </button>
    )
  }

  /** Botón «Marcar armado» (o «Marcado» + Deshacer) de un cliente */
  const accionMarcar = (p: PedidoCorte, ancho = false) => {
    const cod = p.cab.codigo
    const todoArt = [...p.lineas.keys()].reduce((s, k) => s + asig(cod, k), 0)
    if (deshacer[cod]) {
      return (
        <span className={`inline-flex items-center gap-2 ${ancho ? 'w-full justify-between' : 'flex-col gap-0.5'}`}>
          <span className={`inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white ${ancho ? 'h-10 flex-1' : ''}`}><Check size={13} /> Marcado</span>
          <button onClick={() => void deshacerMarca(p)} disabled={marcando === cod} className="inline-flex items-center gap-1 px-1 text-[11px] text-sub underline"><Undo2 size={11} /> Deshacer</button>
        </span>
      )
    }
    return (
      <button
        onClick={() => void marcar(p)}
        disabled={!puedeMarcar || fuera.has(cod) || todoArt === 0 || (excedidos.length > 0 && !puedePasarse) || marcando !== null}
        title={!puedeMarcar ? 'Solo admin o quien tenga «Marcar líneas separadas»' : `Ya lo separaron a mano: marca ${todoArt} u. como separadas sin mandarlo al piso`}
        className={`inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-line px-2.5 py-1 text-[11px] font-semibold text-sub transition hover:border-emerald-500/50 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-35 ${ancho ? 'h-10 w-full text-sm' : ''}`}
      >
        {marcando === cod ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Marcar armado
      </button>
    )
  }

  /** Celda de un talle (escritorio y celular) */
  const celdaTalle = (p: PedidoCorte, c: { id: string; nombre: string }, t: string, chica = false) => {
    const cod = p.cab.codigo
    const k = sku(c.id, t)
    const pe = pend(p, k)
    const enArm = enArmado.porPedido.get(`${cod}|${k}`) ?? 0
    if (!p.lineas.has(k)) return chica ? null : <span className="text-sub/40">—</span>
    if (pe === 0) {
      return (
        <span className={`block text-center font-bold ${enArm > 0 ? 'text-sky-300' : 'text-emerald-400'} ${chica ? 'py-2 text-sm' : 'text-[11px]'}`} title={enArm > 0 ? `${enArm} u. en armado` : 'Ya separado'}>
          {enArm > 0 ? `⏳${enArm}` : '✓'}
        </span>
      )
    }
    return (
      <>
        {!chica && <span className="block text-[10px] font-semibold text-sub">pide {pe}{enArm > 0 && <span className="text-sky-300"> ·⏳{enArm}</span>}</span>}
        <input
          type="number" inputMode="numeric" min={0} max={pe} value={asig(cod, k)} disabled={fuera.has(cod)}
          onChange={(e) => escribir(cod, k, e.target.value, pe)}
          aria-label={`${p.cab.cliente_nombre ?? ''} ${c.nombre} ${t}`}
          className={`${chica ? 'mt-0.5 h-10 w-full rounded-md text-base' : 'h-9 w-14 rounded-lg text-[15px]'} border bg-surface2 text-center font-bold tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-sky-400/40 ${claseCelda(cod, k, pe)}`}
        />
      </>
    )
  }

  const nClientesAPedir = aPedir.clientes
  const juntosEfectivo = juntos && nClientesAPedir > 1

  return (
    <Layout>
      <BackButton />
      <header className="mb-3 mt-2 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink"><Scissors size={22} aria-hidden className="text-fuchsia-400" /> Cortes nuevos</h1>
          <p className="text-sm text-sub">Buscá un artículo que entró, repartí el corte entre los clientes que lo esperan y mandalo al piso a armar.</p>
        </div>
        <button
          onClick={() => setRecarga((v) => v + 1)}
          disabled={cargando}
          className="btn-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink transition hover:bg-surface2 disabled:opacity-60"
        >
          <RefreshCw size={15} aria-hidden className={cargando ? 'animate-spin' : ''} /> Actualizar
        </button>
      </header>

      {error && <p role="alert" className="mb-3 rounded-xl border border-brand-600/30 bg-brand-600/10 p-3 text-sm text-brand-400">{error}</p>}

      {/* ---------- Aviso: entraron cortes nuevos ---------- */}
      {avisos.length > 0 && (
        <section className="mb-3 flex flex-wrap items-center gap-3 rounded-2xl border border-lime-400/35 bg-lime-400/[0.07] p-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-lime-400/15 text-lime-300"><Sparkles size={19} aria-hidden /></span>
          <div className="min-w-[14rem] flex-1">
            <p className="text-sm font-bold text-ink">Entraron {avisos.length} corte{avisos.length === 1 ? '' : 's'} nuevo{avisos.length === 1 ? '' : 's'} con clientes esperando</p>
            <p className="text-xs text-sub">Tenían stock 0 y ahora hay en MITO. Tocá uno para repartirlo; deja de avisar cuando pedís el armado.</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {avisos.map((a) => (
              <span key={a.articulo} className={`inline-flex items-center rounded-full border text-xs font-bold ${art === a.articulo ? 'border-lime-400 bg-lime-400/15' : 'border-line2 bg-surface'}`}>
                <button onClick={() => elegir(a.articulo)} className="py-1.5 pl-3 pr-1.5 text-left text-ink" title={`${a.descripcion ?? ''} · entró ${haceCuanto(a.entro_at)}`}>
                  {a.articulo} <span className="font-semibold text-lime-300">+{n0.format(a.stock)} u.</span> <span className="font-normal text-sub">· {a.clientes} cli.</span>
                </button>
                <button onClick={() => void descartarAviso(a.articulo)} aria-label={`No avisar más ${a.articulo}`} title="No avisar más este corte" className="rounded-full p-1.5 text-sub hover:text-ink"><X size={12} /></button>
              </span>
            ))}
          </div>
        </section>
      )}

      {/* ---------- Buscador ---------- */}
      <div className="rounded-2xl border border-line bg-surface p-3">
        <form onSubmit={(e) => { e.preventDefault(); buscar() }} className="relative">
          <Search size={18} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sub" />
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Código del artículo (o parte de la descripción) y Enter"
            aria-label="Buscar artículo"
            className="h-12 w-full rounded-xl border border-line bg-surface2 pl-10 pr-10 text-base font-semibold text-ink outline-none transition placeholder:font-normal placeholder:text-sub/70 focus-visible:border-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500/40"
          />
          {busqueda && (
            <button type="button" aria-label="Limpiar" onClick={() => { setBusqueda(''); setArt(null) }} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-sub hover:bg-surface">
              <X size={16} />
            </button>
          )}
        </form>
      </div>

      {(!art || q !== art) && (
        <section className="mt-3 rounded-2xl border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2.5">
            <p className="text-sm font-semibold text-ink">
              {qLista || verTodos || soloConStock ? 'Artículos pendientes' : 'Los 5 con más unidades pendientes'} <span className="font-normal text-sub">· {sugerencias.length} de {totalArt} · tocá uno para repartir</span>
            </p>
            <label className="flex items-center gap-2 text-xs font-medium text-sub">
              <input type="checkbox" checked={soloConStock} onChange={(e) => setSoloConStock(e.target.checked)} className="h-4 w-4 accent-fuchsia-500" />
              Solo con stock
            </label>
          </div>
          {cargando ? (
            <p className="flex items-center justify-center gap-2 py-10 text-sm text-sub"><Loader2 size={15} className="animate-spin" /> Cargando pedidos pendientes…</p>
          ) : sugerencias.length === 0 ? (
            <p className="py-10 text-center text-sm text-sub">{q ? 'Ningún pedido pendiente tiene ese artículo. Si recién entró, va directo a stock.' : 'No hay artículos para mostrar.'}</p>
          ) : (
            <div className="max-h-[calc(100vh-19rem)] overflow-auto">
              <table className="w-full border-separate border-spacing-0 text-sm">
                <thead className="sticky top-0 z-10 bg-[var(--surface-solid)] text-[11px] uppercase tracking-wide text-sub">
                  <tr>
                    <th className="border-b border-line px-3 py-2 text-left">Artículo</th>
                    <th className="border-b border-line px-2 py-2 text-right">Clientes</th>
                    <th className="border-b border-line px-2 py-2 text-right">Pendiente</th>
                    <th className="border-b border-line px-3 py-2 text-right">Stock</th>
                  </tr>
                </thead>
                <tbody>
                  {sugerencias.map((a) => {
                    const st = stockArt?.get(a.art)
                    return (
                      <tr key={a.art} onClick={() => elegir(a.art)} className="cursor-pointer transition hover:bg-surface2">
                        <td className="border-b border-line/60 px-3 py-2">
                          <span className="block font-display text-[14px] font-bold leading-tight text-ink">{a.art}</span>
                          <span className="block truncate text-xs text-sub">{a.desc}</span>
                        </td>
                        <td className="border-b border-line/60 px-2 text-right font-semibold tabular-nums text-ink">{a.clientes}</td>
                        <td className="border-b border-line/60 px-2 text-right font-semibold tabular-nums text-amber-400">{n0.format(a.saldo)} u.</td>
                        <td className={`border-b border-line/60 px-3 text-right font-semibold tabular-nums ${st ? 'text-sky-300' : 'text-sub'}`}>
                          {stockArt === null ? <Loader2 size={13} className="ml-auto animate-spin" /> : n0.format(st ?? 0)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {!qLista && !soloConStock && totalArt > articulos.length && (
                <button onClick={() => setVerTodos(true)} className="w-full border-t border-line py-2.5 text-sm font-semibold text-fuchsia-300 transition hover:bg-surface2">
                  Ver los {totalArt} artículos pendientes
                </button>
              )}
              {verTodos && !qLista && !soloConStock && (
                <button onClick={() => setVerTodos(false)} className="w-full border-t border-line py-2.5 text-sm font-semibold text-sub transition hover:bg-surface2">
                  Ver solo los 5 primeros
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {art && datos && datos.pedidos.length === 0 && !cargando && !cargandoArt && (
        <p className="mt-3 rounded-2xl border border-line bg-surface px-4 py-10 text-center text-sm text-sub">
          <b className="block text-base text-ink">Sin pedidos pendientes para {art}</b>
          Ningún cliente tiene saldo de este artículo.
        </p>
      )}

      {art && datos && datos.pedidos.length > 0 && tot && (
        <>
          {/* ---------- Artículo ---------- */}
          <section className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-3 sm:gap-4 sm:p-4">
            <div className="hidden h-16 w-16 shrink-0 sm:grid place-items-center rounded-2xl border border-line bg-gradient-to-br from-fuchsia-500/30 to-brand-600/20 text-center font-display text-[11px] font-bold leading-tight text-ink">{art}</div>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-sub">Artículo {art}</p>
              <h2 className="font-display text-lg font-bold leading-tight text-ink sm:text-xl">{datos.desc || art}</h2>
              <p className="text-xs text-sub">
                {datos.pedidos.length} pedidos con saldo · {datos.colores.length} colores · talles {datos.talles.join(' ')}
                {tot.enArm > 0 && <span className="font-semibold text-sky-300"> · ⏳ {n0.format(tot.enArm)} u. en armado</span>}
              </p>
            </div>
            <div className="grid w-full grid-cols-4 gap-1.5 sm:w-auto sm:gap-2">
              {([
                ['Stock libre', stock ? tot.stockLibre : null, '#38bdf8'],
                ['Pendiente', tot.pendiente, '#f59e0b'],
                ['Repartido', tot.aSeparar, '#e2e8f0'],
                ['Ya separado', tot.separado, '#22c55e'],
              ] as const).map(([t, v, c]) => (
                <div key={t} className="rounded-xl border border-line bg-surface2 px-2 py-1.5 text-right sm:px-3 sm:py-2">
                  <p className="text-[9.5px] font-bold uppercase leading-tight tracking-wide text-sub sm:text-[10.5px]">{t}</p>
                  <p className="font-display text-lg font-bold tabular-nums sm:text-xl" style={{ color: c }}>{v === null ? <Loader2 size={16} className="ml-auto animate-spin" /> : n0.format(v)}</p>
                </div>
              ))}
            </div>
          </section>

          {stockError && <p className="mt-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-300">No se pudo traer el stock ({stockError}). Se puede repartir a mano.</p>}
          {aviso && (
            <p role="status" className={`mt-2 rounded-xl border p-2.5 text-sm ${aviso.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400' : 'border-brand-600/30 bg-brand-600/10 text-brand-400'}`}>{aviso.texto}</p>
          )}

          <div className="mt-3 grid items-start gap-4 pb-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
            {/* ---------- Grilla: cliente × color (uno abajo del otro) × talle ---------- */}
            <section className="min-w-0 rounded-2xl border border-line bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-3">
                <p className="text-sm font-semibold text-ink">Reparto por cliente <span className="font-normal text-sub">· más viejo arriba</span></p>
                <div className="flex w-full items-center gap-2 sm:w-auto">
                  <span className="hidden text-[11px] font-bold uppercase tracking-wide text-sub sm:inline">Reparto</span>
                  <div className="flex flex-1 rounded-xl border border-line bg-surface2 p-0.5 sm:inline-flex sm:flex-none">
                    {([['fifo', 'Más viejo primero'], ['prop', 'Proporcional'], ['manual', 'Manual']] as const).map(([m, t]) => (
                      <button key={m} onClick={() => setModo(m)} className={`flex-1 whitespace-nowrap rounded-lg px-2 py-2 text-xs font-bold transition sm:flex-none sm:px-2.5 sm:py-1.5 ${modo === m ? 'bg-surface text-ink shadow-soft' : 'text-sub'}`}>{t}</button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-separate border-spacing-0 text-sm">
                  <thead>
                    <tr className="text-[11px] uppercase tracking-wide text-sub">
                      <th className="w-8 border-b border-line px-2 py-2" />
                      <th className="border-b border-line px-2 py-2 text-left">Cliente / pedido</th>
                      <th className="border-b border-line px-2 py-2 text-left">Color</th>
                      {datos.talles.map((t) => <th key={t} className="border-b border-line px-1.5 py-2 text-center">{t}</th>)}
                      <th className="border-b border-line px-2 py-2 text-center">Total<span className="block text-[10px] font-semibold normal-case tracking-normal">✓ = completo</span></th>
                      <th className="border-b border-line px-2 py-2 text-center">Armado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {datos.pedidos.map((p) => {
                      const cod = p.cab.codigo
                      const out = fuera.has(cod)
                      const cols = coloresDe(p)
                      const pc = [...p.lineas.keys()].reduce((s, k) => s + pend(p, k), 0)
                      const sc = [...p.lineas.keys()].reduce((s, k) => s + asig(cod, k), 0)
                      const sep = [...p.lineas.values()].reduce((s, l) => s + Math.min(l.sep, l.pedido), 0)
                      const d = diasDesde(p.cab.fecha)
                      const fondo = `${out ? 'opacity-40' : ''} ${deshacer[cod] ? 'bg-emerald-500/5' : ''}`
                      return (
                        <Fragment key={cod}>
                          {cols.map((c, i) => {
                            const ultimo = i === cols.length - 1
                            const borde = ultimo ? 'border-b border-line' : 'border-b border-line/20'
                            return (
                              <tr key={c.id} className={`${fondo} hover:bg-surface2/40`}>
                                {i === 0 && (
                                  <>
                                    <td rowSpan={cols.length} className="border-b border-line px-2 py-2 text-center align-top">
                                      <input type="checkbox" checked={!out} onChange={() => alternarFuera(cod)} aria-label="Incluir en el corte" className="mt-1 h-4 w-4 accent-fuchsia-500" />
                                    </td>
                                    <td rowSpan={cols.length} className="border-b border-line px-2 py-2 align-top">
                                      <button onClick={() => setVer(cod)} className="text-left">
                                        <span className="block font-display text-[14px] font-bold leading-tight text-ink">{p.cab.cliente_nombre || p.cab.cliente || '—'}</span>
                                        <span className="block text-[11px] text-sub">
                                          {p.cab.cliente} · N° {p.cab.numero ?? '—'} · <span className={d > 30 ? 'text-brand-400' : ''}>{fechaCorta(p.cab.fecha)} ({d} d)</span>
                                          {p.cab.motivo && <span className="ml-1 rounded bg-surface2 px-1 font-bold">{p.cab.motivo}</span>}
                                        </span>
                                        {sep > 0 && <span className="block text-[11px] font-semibold text-emerald-400">{sep} ya separadas</span>}
                                      </button>
                                    </td>
                                  </>
                                )}
                                <td className={`${borde} whitespace-nowrap px-2 py-1.5 text-[12.5px] font-bold text-ink`}>{c.nombre}</td>
                                {datos.talles.map((t) => (
                                  <td key={t} className={`${borde} px-1 py-1.5 text-center`}>{celdaTalle(p, c, t)}</td>
                                ))}
                                {i === 0 && (
                                  <>
                                    <td rowSpan={cols.length} className="border-b border-line px-2 text-center font-bold tabular-nums text-ink">
                                      <label className="inline-flex cursor-pointer items-center gap-1.5" title="Completar todo lo que pide este cliente (todos los colores)">
                                        <input type="checkbox" checked={estaCompleto(delCliente(cod))} disabled={out || pc === 0} onChange={() => alternarCompleto(delCliente(cod))} className="h-4 w-4 accent-emerald-500" />
                                        <span>{sc}<span className="font-normal text-sub"> / {pc}</span></span>
                                      </label>
                                    </td>
                                    <td rowSpan={cols.length} className="border-b border-line px-2 py-2 text-center">
                                      <span className="flex flex-col items-center gap-1">
                                        {chipEstado(cod)}
                                        {accionSacar(p)}
                                        {accionMarcar(p)}
                                      </span>
                                    </td>
                                  </>
                                )}
                              </tr>
                            )
                          })}
                        </Fragment>
                      )
                    })}
                  </tbody>
                  <tfoot className="text-xs font-bold">
                    <tr><td /><td colSpan={2 + datos.talles.length + 2} className="px-2 pt-3 text-left text-[11px] uppercase tracking-wide text-sub">Repartido / stock libre, por color</td></tr>
                    {datos.colores.map((c) => (
                      <tr key={c.id}>
                        <td /><td />
                        <td className="whitespace-nowrap px-2 py-1 text-left text-ink">{c.nombre}</td>
                        {datos.talles.map((t) => {
                          const k = sku(c.id, t)
                          const a = totCol(k), l = libre(k)
                          if (!stock) return <td key={t} className="text-center text-sub">…</td>
                          if (!a && !l) return <td key={t} className="text-center text-sub/40">—</td>
                          return <td key={t} className={`text-center tabular-nums ${a > l ? 'text-brand-400' : a < l ? 'text-lime-400' : 'text-emerald-400'}`} title={a > l ? `faltan ${a - l}` : a < l ? `sobran ${l - a}` : 'justo'}>{a}/{l}</td>
                        })}
                        <td colSpan={2} />
                      </tr>
                    ))}
                  </tfoot>
                </table>
              </div>

              {/* ---------- Celular: una tarjeta por cliente, colores uno abajo del otro ---------- */}
              <div className="divide-y divide-line md:hidden">
                {datos.pedidos.map((p) => {
                  const cod = p.cab.codigo
                  const out = fuera.has(cod)
                  const pc = [...p.lineas.keys()].reduce((s, k) => s + pend(p, k), 0)
                  const sc = [...p.lineas.keys()].reduce((s, k) => s + asig(cod, k), 0)
                  const d = diasDesde(p.cab.fecha)
                  return (
                    <div key={cod} className={`p-3 ${out ? 'opacity-50' : ''} ${deshacer[cod] ? 'bg-emerald-500/5' : ''}`}>
                      <div className="flex items-start gap-2.5">
                        <input type="checkbox" checked={!out} onChange={() => alternarFuera(cod)} aria-label="Incluir en el corte" className="mt-1 h-5 w-5 shrink-0 accent-fuchsia-500" />
                        <button onClick={() => setVer(cod)} className="min-w-0 flex-1 text-left">
                          <span className="block font-display text-[15px] font-bold leading-tight text-ink">{p.cab.cliente_nombre || p.cab.cliente || '—'}</span>
                          <span className="block text-[11.5px] text-sub">
                            {p.cab.cliente} · N° {p.cab.numero ?? '—'} · <span className={d > 30 ? 'text-brand-400' : ''}>{fechaCorta(p.cab.fecha)} ({d} d)</span>
                            {p.cab.motivo && <span className="ml-1 rounded bg-surface2 px-1 font-bold">{p.cab.motivo}</span>}
                          </span>
                          <span className="mt-1 block">{chipEstado(cod)}</span>
                        </button>
                        <label className="flex shrink-0 cursor-pointer flex-col items-end gap-1 text-right">
                          <span className="font-display text-base font-bold tabular-nums text-ink">{sc}<span className="text-xs font-normal text-sub"> / {pc}</span></span>
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sub">
                            Completo
                            <input type="checkbox" checked={estaCompleto(delCliente(cod))} disabled={out || pc === 0} onChange={() => alternarCompleto(delCliente(cod))} className="h-5 w-5 accent-emerald-500" />
                          </span>
                        </label>
                      </div>
                      {coloresDe(p).map((c) => (
                        <div key={c.id} className="mt-2.5">
                          <p className="mb-1 text-[11.5px] font-bold text-ink">{c.nombre}</p>
                          <div className="grid grid-cols-[repeat(auto-fill,minmax(4.25rem,1fr))] gap-1.5">
                            {datos.talles.filter((t) => p.lineas.has(sku(c.id, t))).map((t) => {
                              const pe = pend(p, sku(c.id, t))
                              return (
                                <label key={t} className={`rounded-lg border px-1 py-1 text-center ${pe === 0 ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-line bg-surface2/40'}`}>
                                  <span className="block text-[11px] font-bold text-ink">{t}{pe > 0 && <span className="font-semibold text-sub"> · {pe}</span>}</span>
                                  {celdaTalle(p, c, t, true)}
                                </label>
                              )
                            })}
                          </div>
                        </div>
                      ))}
                      {accionSacar(p, true) && <div className="mt-2.5">{accionSacar(p, true)}</div>}
                      <div className="mt-2.5">{accionMarcar(p, true)}</div>
                    </div>
                  )
                })}
              </div>

              <p className="border-t border-line px-3 py-2 text-[11px] text-sub">
                Verde: le llega todo · Ámbar: parcial · Rojo: se pasa del stock · ✓: ya separado · ⏳: en un armado abierto. Tocar un número pasa a Manual.
              </p>
            </section>

            {/* ---------- Costado ---------- */}
            <aside className="flex min-w-0 flex-col gap-3 xl:sticky xl:top-4">
              {excedidos.length > 0 && (
                <p className="rounded-xl border border-brand-600/40 bg-brand-600/10 p-2.5 text-xs text-brand-300">Se reparte más de lo que hay en <b>{excedidos.join(', ')}</b>. {puedePasarse ? 'Podés pedirlo igual (te pide confirmar).' : 'Corregí antes de pedir el armado.'}</p>
              )}

              {/* Pedir armado del corte */}
              <div className="rounded-2xl border border-fuchsia-400/30 bg-surface">
                <div className="border-b border-line p-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-fuchsia-300"><PackageCheck size={13} aria-hidden /> Pedir armado del corte</p>
                  <p className="mt-1 text-xs text-sub">Va al piso como un pedido: suena en la campana y en el celular de los legajos. Lleva solo lo repartido.</p>
                </div>
                <div className="space-y-1.5 border-b border-line p-3">
                  {([
                    [true, 'Todo el corte junto', 'Un legajo agarra el corte entero y lo separa en una bolsa por cliente.'],
                    [false, 'Uno por cliente', 'Sale un armado por pedido; cada uno lo puede agarrar un legajo distinto.'],
                  ] as const).map(([v, t, d]) => (
                    <label key={t} className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 transition ${juntos === v ? 'border-fuchsia-400/50 bg-fuchsia-500/10' : 'border-line hover:bg-surface2'}`}>
                      <input type="radio" name="modo-armado" checked={juntos === v} onChange={() => setJuntos(v)} className="mt-0.5 h-4 w-4 accent-fuchsia-500" />
                      <span><b className="block text-[13px] text-ink">{t}</b><span className="text-[11.5px] text-sub">{d}</span></span>
                    </label>
                  ))}
                </div>
                <div className="border-b border-line p-3">
                  <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-sub">Prioridad</p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['urgente', 'normal', 'baja'] as const).map((pr) => {
                      const P = PRIORIDADES[pr]
                      const on = prioridad === pr
                      return (
                        <button key={pr} onClick={() => setPrioridad(pr)} className="h-10 rounded-xl border text-[12.5px] font-bold transition"
                          style={on ? { borderColor: P.color, color: P.color, backgroundColor: `${P.color}22` } : undefined}>
                          <span className={on ? '' : 'text-sub'}>{P.icono} {P.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
                <div className="p-3">
                  <dl className="space-y-1 text-sm">
                    <div className="flex justify-between"><dt className="text-sub">Clientes</dt><dd className="font-bold tabular-nums text-ink">{nClientesAPedir}</dd></div>
                    <div className="flex justify-between"><dt className="text-sub">Unidades</dt><dd className="font-bold tabular-nums text-ink">{n0.format(aPedir.unidades)}</dd></div>
                    <div className="flex justify-between"><dt className="text-sub">Armados que se crean</dt><dd className="font-bold tabular-nums text-ink">{nClientesAPedir === 0 ? 0 : juntosEfectivo ? `1 (${nClientesAPedir} bolsas)` : nClientesAPedir}</dd></div>
                  </dl>
                  <button
                    onClick={() => void pedirArmado()}
                    disabled={pidiendo || aPedir.unidades === 0 || (excedidos.length > 0 && !puedePasarse)}
                    className="btn-press mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-brand-500 to-brand-600 text-sm font-bold text-white shadow-soft transition disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {pidiendo ? <Loader2 size={15} className="animate-spin" /> : <PackageCheck size={15} />} Pedir armado del corte
                  </button>
                  <p className="mt-2 text-[11px] text-sub">Al cerrarse queda como <b className="text-ink">Separado</b> en cada pedido; lo que no se encuentre vuelve a quedar pendiente. Un pedido con otro armado abierto se saltea.</p>
                </div>
              </div>

              {pedidoVer && (
                <div className="rounded-2xl border border-line bg-surface">
                  <div className="border-b border-line p-3">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-sub">Así queda en Pedidos de venta</p>
                    <p className="mt-1 font-display text-[15px] font-bold text-ink">{pedidoVer.cab.cliente_nombre || pedidoVer.cab.cliente}</p>
                    <Link to={`/mayorista/pedidos-venta?abrir=${encodeURIComponent(pedidoVer.cab.codigo)}`} className="inline-flex items-center gap-1 text-xs text-sky-300 hover:underline">
                      Pedido N° {pedidoVer.cab.numero ?? '—'} · {fechaCorta(pedidoVer.cab.fecha)} <ExternalLink size={11} />
                    </Link>
                  </div>
                  <ul className="max-h-[40vh] overflow-y-auto">
                    {[...pedidoVer.lineas.entries()]
                      .sort(([a], [b]) => { const [ca, ta] = a.split('|'), [cb, tb] = b.split('|'); return ca.localeCompare(cb, 'es', { numeric: true }) || compararTalles(ta, tb) })
                      .map(([k, l]) => {
                        const [c, t] = k.split('|')
                        const nuevo = asig(pedidoVer.cab.codigo, k)
                        const enArm = enArmado.porPedido.get(`${pedidoVer.cab.codigo}|${k}`) ?? 0
                        const full = l.sep >= l.pedido
                        const cls = full ? 'bg-emerald-500/15 text-emerald-300' : l.sep > 0 ? 'bg-amber-500/10 text-amber-300' : 'text-sub'
                        return (
                          <li key={k} className={`flex items-center justify-between gap-2 border-b border-line/60 px-3 py-1.5 text-xs last:border-0 ${cls}`}>
                            <span className="min-w-0 truncate text-ink">{datos.colores.find((x) => x.id === c)?.nombre ?? c} · {t}</span>
                            <span className="shrink-0 font-bold tabular-nums">
                              {full ? '✓ ' : ''}{l.sep}/{l.pedido}
                              {enArm > 0 && <span className="ml-1 font-semibold text-sky-300">⏳{enArm}</span>}
                              {nuevo > 0 && <span className="ml-1 font-semibold text-fuchsia-300">+{nuevo}</span>}
                            </span>
                          </li>
                        )
                      })}
                  </ul>
                  <p className="border-t border-line px-3 py-2 text-[11px] text-sub">Separadas / pedidas · ⏳ en armado · en violeta lo repartido ahora.</p>
                </div>
              )}
              {cargandoArt && <p className="flex items-center gap-2 text-xs text-sub"><Loader2 size={13} className="animate-spin" /> Trayendo stock, separados y armados…</p>}
            </aside>
          </div>
        </>
      )}
    </Layout>
  )
}
