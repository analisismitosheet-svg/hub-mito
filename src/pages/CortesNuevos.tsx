import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Loader2, Search, RefreshCw, Scissors, Check, Undo2, ExternalLink, X } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'

/**
 * ============================================================
 *  Mayorista > Cortes nuevos (mockups/cortes-nuevos.html)
 * ============================================================
 * Se busca un artículo que entró y se ven todos los pedidos de venta que lo
 * tienen pendiente, por cliente, color y talle, para repartir el corte.
 *
 * - Pendiente = saldo de Dragon (estado_pedidos_items.saldo, el mismo de
 *   Estado de pedidos) menos lo que ya se marcó Separado en Pedidos de venta:
 *   min(saldo, pedido − separado).
 * - Stock = depósito MITO por SKU (/api/sql/stock-mito). Lo ya separado y
 *   todavía no remitido sigue en el depósito, así que se descuenta: libre.
 * - «Marcar armado» va por cliente y escribe en pedidos_venta_separado
 *   (RPC marcar_separado_pedido, admin o pedidos_venta.separar): la línea se
 *   pinta en la columna Separado de Pedidos de venta. No le pide nada al piso.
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

export default function CortesNuevos() {
  const { isAdmin, can } = useAuth()
  const puedeMarcar = isAdmin || can('pedidos_venta.separar')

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
  const [stock, setStock] = useState<Map<string, number> | null>(null)
  const [stockError, setStockError] = useState<string | null>(null)
  const [cargandoArt, setCargandoArt] = useState(false)

  const [stockArt, setStockArt] = useState<Map<string, number> | null>(null)
  const [soloConStock, setSoloConStock] = useState(false)
  const [color, setColor] = useState<string>('')
  const [modo, setModo] = useState<Modo>('fifo')
  const [fuera, setFuera] = useState<Set<string>>(new Set())
  const [reparto, setReparto] = useState<Reparto>({})
  const [ver, setVer] = useState<string | null>(null)
  const [marcando, setMarcando] = useState<string | null>(null)
  const [deshacer, setDeshacer] = useState<Record<string, { c: string; t: string; antes: number }[]>>({})
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null)
  const [recarga, setRecarga] = useState(0)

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
    void (async () => {
      try {
        const { data } = await supabase!.auth.getSession()
        const arts = articulos.map((a) => a.art)
        const lotes: string[][] = []
        for (let i = 0; i < arts.length; i += 150) lotes.push(arts.slice(i, i + 150))
        const m = new Map<string, number>()
        await Promise.all(lotes.map(async (l) => {
          const r = await fetch(`/api/sql/stock-mito?articulos=${encodeURIComponent(l.join(','))}`, {
            headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` },
          })
          const cuerpo = (await r.json().catch(() => null)) as { filas?: { a: string; s: number }[] } | null
          for (const f of cuerpo?.filas ?? []) m.set(up(f.a), (m.get(up(f.a)) ?? 0) + Number(f.s || 0))
        }))
        if (vivo) setStockArt(m)
      } catch {
        if (vivo) setStockArt(new Map())
      }
    })()
    return () => { vivo = false }
  }, [articulos])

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

  /* ---------- Líneas, separado y stock del artículo elegido ---------- */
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

  useEffect(() => {
    if (!art || !supabase) return
    let vivo = true
    setCargandoArt(true)
    setFilas([])
    setSeparados(new Map())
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
      await cargarSeparados([...new Set(rows.map((f) => f.codigo))])
      await stockP
      if (vivo) setCargandoArt(false)
    })()
    return () => { vivo = false }
  }, [art, recarga, cargarSeparados])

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
      colores.set(up(f.color), f.color_nombre?.trim() || up(f.color) || 'Sin color')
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
      colores: [...colores.entries()].map(([id, nombre]) => ({ id, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre)),
      talles: [...talles].sort(compararTalles),
    }
  }, [art, filas, separados])

  const pend = (p: PedidoCorte, k: string) => {
    const l = p.lineas.get(k)
    return l ? Math.max(0, Math.min(l.saldo, l.pedido - l.sep)) : 0
  }
  /** Stock libre: depósito menos lo separado que todavía no salió */
  const libre = useCallback(
    (k: string) => {
      if (!datos || !stock) return 0
      const separadoSinSalir = datos.pedidos.reduce((s, p) => {
        const l = p.lineas.get(k)
        return s + (l ? Math.min(l.sep, l.saldo) : 0)
      }, 0)
      return Math.max(0, (stock.get(k) ?? 0) - separadoSinSalir)
    },
    [datos, stock],
  )

  useEffect(() => {
    if (datos && !datos.colores.some((c) => c.id === color)) setColor(datos.colores[0]?.id ?? '')
  }, [datos, color])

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
  /* ---------- Tilde «completo» del cliente (fila) en el color elegido ---------- */
  const celdas = (filtro: (p: PedidoCorte, t: string) => boolean) => {
    const out: { cod: string; k: string; pe: number }[] = []
    if (!datos) return out
    for (const p of datos.pedidos) {
      if (fuera.has(p.cab.codigo)) continue
      for (const t of datos.talles) {
        const k = sku(color, t)
        const pe = pend(p, k)
        if (pe > 0 && filtro(p, t)) out.push({ cod: p.cab.codigo, k, pe })
      }
    }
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
  const delCliente = (cod: string) => celdas((p) => p.cab.codigo === cod)

  function alternarFuera(codigo: string) {
    setFuera((f) => { const s = new Set(f); if (s.has(codigo)) s.delete(codigo); else s.add(codigo); return s })
  }

  /* ---------- Marcar armado = Separado en Pedidos de venta ---------- */
  async function marcar(p: PedidoCorte) {
    if (!supabase || !art || !puedeMarcar) return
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
    let pendiente = 0, separado = 0, aSeparar = 0, stockLibre = 0
    for (const p of datos.pedidos) for (const [k, l] of p.lineas) { pendiente += pend(p, k); separado += Math.min(l.sep, l.saldo); aSeparar += asig(p.cab.codigo, k) }
    for (const c of datos.colores) for (const t of datos.talles) stockLibre += libre(sku(c.id, t))
    return { pendiente, separado, aSeparar, stockLibre }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, reparto, fuera, libre])

  const colorSel = datos?.colores.find((c) => c.id === color)
  const pedidosColor = datos ? datos.pedidos.filter((p) => datos.talles.some((t) => p.lineas.has(sku(color, t)))) : []
  const pedidoVer = datos?.pedidos.find((p) => p.cab.codigo === ver) ?? pedidosColor[0] ?? null

  /** Color del casillero: verde completo, ámbar parcial, rojo si se pasa del stock */
  const claseCelda = (cod: string, k: string, pe: number) => {
    const v = asig(cod, k)
    if (v > 0 && totCol(k) > libre(k)) return 'border-brand-500 bg-brand-600/15 text-brand-300'
    return v >= pe ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-300' : v > 0 ? 'border-amber-500/60 bg-amber-500/10 text-amber-300' : 'border-line text-sub'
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
        disabled={!puedeMarcar || fuera.has(cod) || todoArt === 0 || excedidos.length > 0 || marcando !== null}
        title={!puedeMarcar ? 'Solo admin o quien tenga «Marcar líneas separadas»' : `Marca ${todoArt} u. (todos los colores) como separadas en el pedido de venta`}
        className={`inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-35 ${ancho ? 'h-10 w-full text-sm' : ''}`}
      >
        {marcando === cod ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Marcar armado{todoArt > 0 ? ` · ${todoArt}` : ''}
      </button>
    )
  }

  return (
    <Layout>
      <BackButton />
      <header className="mb-3 mt-2 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink"><Scissors size={22} aria-hidden className="text-fuchsia-400" /> Cortes nuevos</h1>
          <p className="text-sm text-sub">Buscá un artículo que entró y repartí el corte entre los clientes que lo tienen pendiente.</p>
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

      {art && datos && datos.pedidos.length === 0 && !cargando && (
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
              <p className="text-xs text-sub">{datos.pedidos.length} pedidos con saldo · {datos.colores.length} colores · talles {datos.talles.join(' ')}</p>
            </div>
            <div className="grid w-full grid-cols-4 gap-1.5 sm:w-auto sm:gap-2">
              {([
                ['Stock libre', stock ? tot.stockLibre : null, '#38bdf8'],
                ['Pendiente', tot.pendiente, '#f59e0b'],
                ['A separar', tot.aSeparar, '#e2e8f0'],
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
            {/* ---------- Grilla ---------- */}
            <section className="min-w-0 rounded-2xl border border-line bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-3">
                <div className="-mx-1 flex max-w-full gap-1.5 overflow-x-auto px-1 pb-0.5 sm:flex-wrap">
                  {datos.colores.map((c) => {
                    const p = datos.pedidos.reduce((s, x) => s + datos.talles.reduce((y, t) => y + pend(x, sku(c.id, t)), 0), 0)
                    const st = datos.talles.reduce((y, t) => y + libre(sku(c.id, t)), 0)
                    const on = c.id === color
                    return (
                      <button key={c.id} onClick={() => setColor(c.id)} className={`shrink-0 whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-bold transition ${on ? 'border-fuchsia-400/60 bg-fuchsia-500/15 text-ink' : 'border-line text-sub hover:bg-surface2'}`}>
                        {c.nombre} <span className="ml-1 rounded-full bg-surface2 px-1.5 py-0.5 font-semibold tabular-nums">{stock ? n0.format(st) : '…'} / {n0.format(p)}</span>
                      </button>
                    )
                  })}
                </div>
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
                      {datos.talles.map((t) => <th key={t} className="border-b border-line px-1.5 py-2 text-center">{t}</th>)}
                      <th className="border-b border-line px-2 py-2 text-center">Total<span className="block text-[10px] font-semibold normal-case tracking-normal">✓ = completo</span></th>
                      <th className="border-b border-line px-2 py-2 text-center">Pedido de venta</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pedidosColor.map((p) => {
                      const cod = p.cab.codigo
                      const out = fuera.has(cod)
                      const pc = datos.talles.reduce((s, t) => s + pend(p, sku(color, t)), 0)
                      const sc = datos.talles.reduce((s, t) => s + asig(cod, sku(color, t)), 0)
                      const sepCol = datos.talles.reduce((s, t) => s + (p.lineas.get(sku(color, t))?.sep ?? 0), 0)
                      const d = diasDesde(p.cab.fecha)
                      return (
                        <tr key={cod} className={`${out ? 'opacity-40' : ''} ${deshacer[cod] ? 'bg-emerald-500/5' : ''} hover:bg-surface2/50`}>
                          <td className="border-b border-line/60 px-2 py-2 text-center">
                            <input type="checkbox" checked={!out} onChange={() => alternarFuera(cod)} aria-label="Incluir en el corte" className="h-4 w-4 accent-fuchsia-500" />
                          </td>
                          <td className="border-b border-line/60 px-2 py-2">
                            <button onClick={() => setVer(cod)} className="text-left">
                              <span className="block font-display text-[14px] font-bold leading-tight text-ink">{p.cab.cliente_nombre || p.cab.cliente || '—'}</span>
                              <span className="block text-[11px] text-sub">
                                {p.cab.cliente} · N° {p.cab.numero ?? '—'} · <span className={d > 30 ? 'text-brand-400' : ''}>{fechaCorta(p.cab.fecha)} ({d} d)</span>
                                {p.cab.motivo && <span className="ml-1 rounded bg-surface2 px-1 font-bold">{p.cab.motivo}</span>}
                                {sepCol > 0 && <span className="ml-1 font-semibold text-emerald-400">· {sepCol} ya separadas</span>}
                              </span>
                            </button>
                          </td>
                          {datos.talles.map((t) => {
                            const k = sku(color, t)
                            const pe = pend(p, k)
                            if (!p.lineas.has(k)) return <td key={t} className="border-b border-line/60 text-center text-sub/40">—</td>
                            if (pe === 0) return <td key={t} className="border-b border-line/60 text-center text-[11px] font-bold text-emerald-400">✓</td>
                            const v = asig(cod, k)
                            const cls = claseCelda(cod, k, pe)
                            return (
                              <td key={t} className="border-b border-line/60 px-1 py-1.5 text-center">
                                <span className="block text-[10px] font-semibold text-sub">pide {pe}</span>
                                <input
                                  type="number" inputMode="numeric" min={0} max={pe} value={v} disabled={out}
                                  onChange={(e) => escribir(cod, k, e.target.value, pe)}
                                  aria-label={`${p.cab.cliente_nombre ?? ''} ${colorSel?.nombre ?? ''} ${t}`}
                                  className={`h-9 w-14 rounded-lg border bg-surface2 text-center text-[15px] font-bold tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-sky-400/40 ${cls}`}
                                />
                              </td>
                            )
                          })}
                          <td className="border-b border-line/60 px-2 text-center font-bold tabular-nums text-ink">
                            <label className="inline-flex cursor-pointer items-center gap-1.5" title="Completar todo lo que pide este cliente en este color">
                              <input type="checkbox" checked={estaCompleto(delCliente(cod))} disabled={out || pc === 0} onChange={() => alternarCompleto(delCliente(cod))} className="h-4 w-4 accent-emerald-500" />
                              <span>{sc}<span className="font-normal text-sub"> / {pc}</span></span>
                            </label>
                          </td>
                          <td className="border-b border-line/60 px-2 py-2 text-center">
                            {accionMarcar(p)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                  <tfoot className="text-xs font-bold">
                    <tr>
                      <td /><td className="px-2 py-2 text-left text-ink">A separar</td>
                      {datos.talles.map((t) => <td key={t} className="text-center tabular-nums text-ink">{totCol(sku(color, t))}</td>)}
                      <td colSpan={2} />
                    </tr>
                    <tr className="text-sky-300">
                      <td /><td className="px-2 py-2 text-left">Stock libre {colorSel?.nombre.toLowerCase()}</td>
                      {datos.talles.map((t) => <td key={t} className="text-center tabular-nums">{stock ? libre(sku(color, t)) : '…'}</td>)}
                      <td colSpan={2} />
                    </tr>
                    <tr>
                      <td /><td className="px-2 py-2 text-left text-sub">Queda</td>
                      {datos.talles.map((t) => {
                        const b = libre(sku(color, t)) - totCol(sku(color, t))
                        return <td key={t} className={`text-center tabular-nums ${b < 0 ? 'text-brand-400' : b > 0 ? 'text-lime-400' : 'text-emerald-400'}`}>{b < 0 ? `faltan ${-b}` : b > 0 ? `sobran ${b}` : '0'}</td>
                      })}
                      <td colSpan={2} />
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* ---------- Celular: una tarjeta por cliente ---------- */}
              <div className="divide-y divide-line md:hidden">
                {pedidosColor.map((p) => {
                  const cod = p.cab.codigo
                  const out = fuera.has(cod)
                  const pc = datos.talles.reduce((s, t) => s + pend(p, sku(color, t)), 0)
                  const sc = datos.talles.reduce((s, t) => s + asig(cod, sku(color, t)), 0)
                  const sepCol = datos.talles.reduce((s, t) => s + (p.lineas.get(sku(color, t))?.sep ?? 0), 0)
                  const d = diasDesde(p.cab.fecha)
                  const talles = datos.talles.filter((t) => p.lineas.has(sku(color, t)))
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
                          {sepCol > 0 && <span className="block text-[11.5px] font-semibold text-emerald-400">{sepCol} ya separadas</span>}
                        </button>
                        <label className="flex shrink-0 cursor-pointer flex-col items-end gap-1 text-right">
                          <span className="font-display text-base font-bold tabular-nums text-ink">{sc}<span className="text-xs font-normal text-sub"> / {pc}</span></span>
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sub">
                            Completo
                            <input type="checkbox" checked={estaCompleto(delCliente(cod))} disabled={out || pc === 0} onChange={() => alternarCompleto(delCliente(cod))} className="h-5 w-5 accent-emerald-500" />
                          </span>
                        </label>
                      </div>
                      <div className="mt-2.5 grid grid-cols-[repeat(auto-fill,minmax(4.25rem,1fr))] gap-1.5">
                        {talles.map((t) => {
                          const k = sku(color, t)
                          const pe = pend(p, k)
                          if (pe === 0) {
                            return (
                              <div key={t} className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 py-1 text-center">
                                <span className="block text-[11px] font-bold text-ink">{t}</span>
                                <span className="block py-2 text-sm font-bold text-emerald-400">✓</span>
                              </div>
                            )
                          }
                          return (
                            <label key={t} className="rounded-lg border border-line bg-surface2/40 px-1 py-1 text-center">
                              <span className="block text-[11px] font-bold text-ink">{t} <span className="font-semibold text-sub">· {pe}</span></span>
                              <input
                                type="number" inputMode="numeric" min={0} max={pe} value={asig(cod, k)} disabled={out}
                                onChange={(e) => escribir(cod, k, e.target.value, pe)}
                                aria-label={`${p.cab.cliente_nombre ?? ''} ${colorSel?.nombre ?? ''} ${t}`}
                                className={`mt-0.5 h-10 w-full rounded-md border bg-surface2 text-center text-base font-bold tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-sky-400/40 ${claseCelda(cod, k, pe)}`}
                              />
                            </label>
                          )
                        })}
                      </div>
                      <div className="mt-2.5">{accionMarcar(p, true)}</div>
                    </div>
                  )
                })}
                <div className="p-3">
                  <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-sub">Por talle · {colorSel?.nombre}</p>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(4.25rem,1fr))] gap-1.5">
                    {datos.talles.map((t) => {
                      const k = sku(color, t)
                      const b = libre(k) - totCol(k)
                      return (
                        <div key={t} className="rounded-lg border border-line bg-surface2/40 px-1 py-1.5 text-center text-[11px] leading-snug">
                          <span className="block font-bold text-ink">{t}</span>
                          <span className="block tabular-nums text-ink">sep. {totCol(k)}</span>
                          <span className="block tabular-nums text-sky-300">stock {stock ? libre(k) : '…'}</span>
                          <span className={`block font-semibold tabular-nums ${b < 0 ? 'text-brand-400' : b > 0 ? 'text-lime-400' : 'text-emerald-400'}`}>{b < 0 ? `faltan ${-b}` : b > 0 ? `sobran ${b}` : 'justo'}</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>

              <p className="border-t border-line px-3 py-2 text-[11px] text-sub">
                Verde: le llega todo · Ámbar: parcial · Rojo: se pasa del stock · ✓: ya separado en Pedidos de venta. Tocar un número pasa a Manual.
                {!puedeMarcar && ' Para marcar hace falta el permiso «Marcar líneas separadas».'}
              </p>
            </section>

            {/* ---------- Costado ---------- */}
            <aside className="flex min-w-0 flex-col gap-3 xl:sticky xl:top-4">
              {excedidos.length > 0 && (
                <p className="rounded-xl border border-brand-600/40 bg-brand-600/10 p-2.5 text-xs text-brand-300">Se separa más de lo que hay en <b>{excedidos.join(', ')}</b>. Corregí antes de marcar.</p>
              )}
              {pedidoVer && (
                <div className="rounded-2xl border border-line bg-surface">
                  <div className="border-b border-line p-3">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-sub">Así queda en Pedidos de venta</p>
                    <p className="mt-1 font-display text-[15px] font-bold text-ink">{pedidoVer.cab.cliente_nombre || pedidoVer.cab.cliente}</p>
                    <Link to={`/mayorista/pedidos-venta?abrir=${encodeURIComponent(pedidoVer.cab.codigo)}`} className="inline-flex items-center gap-1 text-xs text-sky-300 hover:underline">
                      Pedido N° {pedidoVer.cab.numero ?? '—'} · {fechaCorta(pedidoVer.cab.fecha)} <ExternalLink size={11} />
                    </Link>
                  </div>
                  <ul className="max-h-[50vh] overflow-y-auto">
                    {[...pedidoVer.lineas.entries()]
                      .sort(([a], [b]) => { const [ca, ta] = a.split('|'), [cb, tb] = b.split('|'); return ca.localeCompare(cb) || compararTalles(ta, tb) })
                      .map(([k, l]) => {
                        const [c, t] = k.split('|')
                        const nuevo = asig(pedidoVer.cab.codigo, k)
                        const full = l.sep >= l.pedido
                        const cls = full ? 'bg-emerald-500/15 text-emerald-300' : l.sep > 0 ? 'bg-amber-500/10 text-amber-300' : 'text-sub'
                        return (
                          <li key={k} className={`flex items-center justify-between gap-2 border-b border-line/60 px-3 py-1.5 text-xs last:border-0 ${cls}`}>
                            <span className="min-w-0 truncate text-ink">{datos.colores.find((x) => x.id === c)?.nombre ?? c} · {t}</span>
                            <span className="shrink-0 font-bold tabular-nums">
                              {full ? '✓ ' : ''}{l.sep}/{l.pedido}
                              {nuevo > 0 && <span className="ml-1 font-semibold text-sky-300">+{nuevo}</span>}
                            </span>
                          </li>
                        )
                      })}
                  </ul>
                  <p className="border-t border-line px-3 py-2 text-[11px] text-sub">Separadas / pedidas. En celeste lo que se suma al marcar.</p>
                </div>
              )}
              <div className="rounded-2xl border border-line bg-surface p-3">
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-sub">Por cliente (todos los colores)</p>
                <ul className="space-y-1.5">
                  {datos.pedidos.map((p) => {
                    const pc = [...p.lineas.keys()].reduce((s, k) => s + pend(p, k), 0)
                    const sc = [...p.lineas.keys()].reduce((s, k) => s + asig(p.cab.codigo, k), 0)
                    const pct = pc ? Math.round((sc * 100) / pc) : 100
                    return (
                      <li key={p.cab.codigo}>
                        <button onClick={() => setVer(p.cab.codigo)} className={`w-full rounded-lg px-2 py-1.5 text-left transition hover:bg-surface2 ${pedidoVer?.cab.codigo === p.cab.codigo ? 'bg-sky-500/10 ring-1 ring-sky-400/30' : ''} ${fuera.has(p.cab.codigo) ? 'opacity-40' : ''}`}>
                          <span className="flex justify-between gap-2 text-xs">
                            <b className="truncate text-ink">{p.cab.cliente_nombre || p.cab.cliente}{deshacer[p.cab.codigo] && <span className="ml-1 text-emerald-400">✓</span>}</b>
                            <span className="shrink-0 font-bold tabular-nums text-ink">{sc} / {pc} u.</span>
                          </span>
                          <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface2">
                            <span className={`block h-full rounded-full ${pct >= 100 ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${pct}%` }} />
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </div>
              {cargandoArt && <p className="flex items-center gap-2 text-xs text-sub"><Loader2 size={13} className="animate-spin" /> Trayendo stock y separados…</p>}
            </aside>
          </div>
        </>
      )}
    </Layout>
  )
}
