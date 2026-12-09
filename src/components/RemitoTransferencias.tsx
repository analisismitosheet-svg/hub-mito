import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Camera, CheckCircle2, Loader2, RefreshCw, ScanBarcode, Undo2, XCircle, Zap } from 'lucide-react'
import EscanerZxing from '@/components/EscanerZxing'
import { NOMBRES } from '@/lib/replicas'
import { buscarArticulo, generarRemito, nombreRemito, type Articulo, type DatosRemito, type ResultadoRemito } from '@/lib/facturaLocal'
import {
  cerrarTransferencias, clienteDragon, esUrgente, moverPicking, obsDeLote, pendientesRemito, type ItemPendiente,
} from '@/lib/remitoTransferencias'

/* ------------------------------------------------------------------ */
/*  Remitir mercadería desde transferencias: el local elige el destino */
/*  y las transferencias pendientes, escanea lo que pone en la caja    */
/*  (cruce contra lo pedido) y emite el remito R. Al cerrar, las       */
/*  transferencias quedan ✓ hecho / ✕ faltante.                        */
/*  Maqueta: mockups/locales-remitir-transferencias.html               */
/* ------------------------------------------------------------------ */

interface Fila {
  key: string
  art: string
  des: string
  color: string
  talle: string
  items: ItemPendiente[]
  ped: number
  pk: number
  lotes: string[]
}
type Lectura = { n: number; tipo: 'ok' | 'warn' | 'mal'; art: string; var: string; msg: string; itemId?: string; hora: string; deshecha?: boolean }
type Ultima = { tipo: 'ok' | 'warn' | 'mal'; tit: string; sub: string; det?: string } | null

const MAX_OBS = 200
const CLAVE_VENDEDOR = 'facturacion.vendedor'
const MOTIVOS_FALTA = ['Sin stock', 'No lo encontré', 'Falla', 'Va en otro remito']
const nuevaClave = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)
const titulo = (s: string) => s.toLowerCase().replace(/(^|\s)(\S)/g, (_, a: string, b: string) => a + b.toUpperCase())
const norm = (s: string) => s.trim().toUpperCase()
const sku = (a: string, c: string, t: string) => `${norm(a)}|${norm(c)}|${norm(t)}`
const hora = () => new Date().toTimeString().slice(0, 8)
const fechaHora = (iso: string) => { const d = new Date(iso); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${d.toTimeString().slice(0, 5)}` }
const inputCls = 'h-11 w-full min-w-0 rounded-xl border border-line bg-surface2 px-3 text-[15px] text-ink placeholder:text-sub/70'

let audio: AudioContext | null = null
function pitido(ok: boolean) {
  try {
    audio ??= new AudioContext()
    const o = audio.createOscillator()
    const g = audio.createGain()
    o.frequency.value = ok ? 880 : 200
    g.gain.value = 0.07
    o.connect(g)
    g.connect(audio.destination)
    o.start()
    o.stop(audio.currentTime + (ok ? 0.08 : 0.35))
  } catch { /* sin audio: queda el cartel */ }
}

function armarFilas(items: ItemPendiente[], destino: string, sel: Set<string>): Fila[] {
  const m = new Map<string, Fila>()
  for (const it of items) {
    if (it.destino !== destino || !sel.has(it.lote_id)) continue
    const k = sku(it.articulo, it.color, it.talle)
    let f = m.get(k)
    if (!f) m.set(k, (f = { key: k, art: norm(it.articulo), des: it.descripcion, color: norm(it.color), talle: norm(it.talle), items: [], ped: 0, pk: 0, lotes: [] }))
    f.items.push(it)
    f.ped += it.cantidad
    f.pk += it.pickeadas
    if (!f.lotes.includes(it.lote)) f.lotes.push(it.lote)
  }
  return [...m.values()]
}

export default function RemitoTransferencias({ local, nombreLocal, datos, email }: { local: string; nombreLocal: string; datos: DatosRemito; email: string }) {
  const [items, setItems] = useState<ItemPendiente[] | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [destino, setDestino] = useState('')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [clienteElegido, setClienteElegido] = useState<string | null>(null)
  const [motivo, setMotivo] = useState(datos.motivos[0]?.cod ?? '')
  const [vendedor, setVendedor] = useState(() => localStorage.getItem(CLAVE_VENDEDOR) ?? '')
  const [obsEditada, setObsEditada] = useState<string | null>(null)
  const [filtro, setFiltro] = useState<'todos' | 'pend' | 'parc' | 'comp'>('todos')
  const [buscar, setBuscar] = useState('')

  const [stock, setStock] = useState<Record<string, Articulo | 'cargando' | 'error'>>({})
  const stockRef = useRef(stock)
  stockRef.current = stock

  const [codigo, setCodigo] = useState('')
  const [leyendo, setLeyendo] = useState(false)
  const [ultima, setUltima] = useState<Ultima>(null)
  const [log, setLog] = useState<Lectura[]>([])
  const [camara, setCamara] = useState(false)
  const [elegir, setElegir] = useState<Fila[] | null>(null)
  const [flash, setFlash] = useState<{ key: string; ok: boolean } | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const cola = useRef(Promise.resolve())
  const nLectura = useRef(0)

  const [cruce, setCruce] = useState(false)
  const [motivosFalta, setMotivosFalta] = useState<Record<string, string>>({})
  const [revisado, setRevisado] = useState(false)
  const [clave, setClave] = useState(nuevaClave)
  const [enviando, setEnviando] = useState(false)
  const [errEnvio, setErrEnvio] = useState<{ texto: string; dudosa: boolean } | null>(null)
  const [hecho, setHecho] = useState<{ remito: Extract<ResultadoRemito, { ok: true }>; nombre: string; obs: string; marcas: Awaited<ReturnType<typeof cerrarTransferencias>> | null; errMarcas: string | null } | null>(null)

  useEffect(() => { if (vendedor) localStorage.setItem(CLAVE_VENDEDOR, vendedor) }, [vendedor])

  /* ------------------------------ carga ------------------------------ */

  const cargar = useCallback(async () => {
    setCargando(true)
    setError(null)
    try {
      setItems(await pendientesRemito(local))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setCargando(false)
    }
  }, [local])
  useEffect(() => {
    setItems(null)
    setDestino('')
    void cargar()
  }, [cargar])

  const itemsRef = useRef(items)
  itemsRef.current = items

  // Destinos con pendientes (urgentes primero, después por unidades)
  const destinos = useMemo(() => {
    const m = new Map<string, { cod: string; u: number; lotes: Set<string>; urgente: boolean }>()
    for (const it of items ?? []) {
      let d = m.get(it.destino)
      if (!d) m.set(it.destino, (d = { cod: it.destino, u: 0, lotes: new Set(), urgente: false }))
      d.u += it.cantidad
      d.lotes.add(it.lote_id)
      if (esUrgente(it.lote_obs)) d.urgente = true
    }
    return [...m.values()].sort((a, b) => Number(b.urgente) - Number(a.urgente) || b.u - a.u)
  }, [items])

  const nombreCliente = (cod: string) => datos.destinos.find((d) => d.cod === cod)?.nom
  const nombreDestino = (dest: string) => { const c = clienteDragon(dest); const n = NOMBRES[c] ?? NOMBRES[dest] ?? nombreCliente(c); return n ? titulo(n) : dest }

  const lotes = useMemo(() => {
    const m = new Map<string, { id: string; nombre: string; obs: string; creado: string; por: string; u: number; renglones: number; pickPor: Set<string> }>()
    for (const it of items ?? []) {
      if (it.destino !== destino) continue
      let l = m.get(it.lote_id)
      if (!l) m.set(it.lote_id, (l = { id: it.lote_id, nombre: it.lote, obs: it.lote_obs, creado: it.lote_creado, por: it.lote_por, u: 0, renglones: 0, pickPor: new Set() }))
      l.u += it.cantidad
      l.renglones++
      if (it.pick_por) l.pickPor.add(it.pick_por)
    }
    return [...m.values()].sort((a, b) => Number(esUrgente(b.obs)) - Number(esUrgente(a.obs)) || b.creado.localeCompare(a.creado))
  }, [items, destino])

  const elegirDestino = (d: string) => {
    setDestino(d)
    setSel(new Set((items ?? []).filter((i) => i.destino === d).map((i) => i.lote_id)))
    setClienteElegido(null)
    setObsEditada(null)
    setUltima(null)
    setLog([])
    setFiltro('todos')
  }

  const filas = useMemo(() => armarFilas(items ?? [], destino, sel), [items, destino, sel])

  // Stock de Dragon de cada artículo de lo pedido (de a 3 por vez, una sola vez por artículo)
  useEffect(() => {
    const faltan = [...new Set(filas.map((f) => f.art))].filter((a) => !stockRef.current[a])
    if (!faltan.length) return
    setStock((s) => ({ ...s, ...Object.fromEntries(faltan.map((a) => [a, 'cargando' as const])) }))
    let i = 0
    const trabajar = async () => {
      while (i < faltan.length) {
        const a = faltan[i++]
        try {
          const r = await buscarArticulo(local, a)
          setStock((s) => ({ ...s, [a]: r.encontrado ? r : 'error' }))
        } catch {
          setStock((s) => ({ ...s, [a]: 'error' }))
        }
      }
    }
    void Promise.all([trabajar(), trabajar(), trabajar()])
  }, [filas, local])

  const stockDe = (f: Fila): number | null => {
    const a = stock[f.art]
    if (!a || typeof a === 'string') return null
    return a.variantes.find((v) => norm(v.col) === f.color && norm(v.tal) === f.talle)?.stock ?? 0
  }

  /* ---------------------------- observación ---------------------------- */

  const obsAuto = useMemo(() => {
    const ls = lotes.filter((l) => sel.has(l.id)).sort((a, b) => Number(esUrgente(b.obs)) - Number(esUrgente(a.obs)))
    return [...new Set(ls.map((l) => obsDeLote(l.nombre, l.obs).toUpperCase()))].join(' / ').slice(0, MAX_OBS)
  }, [lotes, sel])
  const obs = (obsEditada ?? obsAuto).slice(0, MAX_OBS)
  const firmaHub = ` · Hub · ${email}`
  const obsDragon = (obs.trim() ? obs.trim() + firmaHub : firmaHub.slice(3)).slice(0, MAX_OBS)

  /* ------------------------------ picking ------------------------------ */

  const anotar = (l: Omit<Lectura, 'n' | 'hora'>) => setLog((x) => [{ ...l, n: ++nLectura.current, hora: hora() }, ...x].slice(0, 300))
  const mal = (tit: string, sub: string, art = '', varTxt = '', det = 'Sacala de la caja. No se suma.') => {
    pitido(false)
    setUltima({ tipo: 'mal', tit, sub, det })
    anotar({ tipo: 'mal', art, var: varTxt, msg: sub })
  }

  const ponerPickeadas = (id: string, n: number, mio: boolean) => {
    const upd = (xs: ItemPendiente[] | null) => xs && xs.map((x) => (x.id === id ? { ...x, pickeadas: n, ...(mio ? { pick_por: email, pick_at: new Date().toISOString() } : {}) } : x))
    itemsRef.current = upd(itemsRef.current) // la próxima lectura de la fila ya lo ve
    setItems(upd)
  }

  const sumar = async (f0: Fila, a: Articulo | null) => {
    const f = armarFilas(itemsRef.current ?? [], destino, sel).find((x) => x.key === f0.key) ?? f0
    if (f.pk >= f.ped) {
      pitido(false)
      setUltima({ tipo: 'warn', tit: 'De más: sacala de la caja', sub: `${f.art} · ${f.color} · ${f.talle}: pidieron ${f.ped} y ya están.`, det: 'No se suma al remito.' })
      anotar({ tipo: 'warn', art: f.art, var: `${f.color} · ${f.talle}`, msg: `De más: pidieron ${f.ped} y ya están` })
      return
    }
    const variante = `${f.color} · ${f.talle}`
    const st = a ? (a.variantes.find((v) => norm(v.col) === f.color && norm(v.tal) === f.talle)?.stock ?? 0) : stockDe(f)
    if (st !== null && f.pk + 1 > st) {
      pitido(false)
      const m = `Dragon dice que hay ${st} en ${nombreLocal} y ya pickeaste ${f.pk}.`
      setUltima({ tipo: 'warn', tit: 'Sin stock en Dragon', sub: `${f.art} · ${variante}: ${m}`, det: 'No se suma. Avisá para corregir el stock.' })
      anotar({ tipo: 'warn', art: f.art, var: variante, msg: m })
      return
    }
    // Primero los renglones de transferencias urgentes, después los más viejos
    const it = [...f.items]
      .filter((x) => x.pickeadas < x.cantidad)
      .sort((x, y) => Number(esUrgente(y.lote_obs)) - Number(esUrgente(x.lote_obs)) || x.lote_creado.localeCompare(y.lote_creado))[0]
    if (!it) return
    try {
      const n = await moverPicking(local, it.id, 1)
      ponerPickeadas(it.id, n, true)
      const pk = f.pk + 1
      const resta = f.ped - pk
      pitido(true)
      setFlash({ key: f.key, ok: true })
      setUltima({ tipo: 'ok', tit: `${f.art} · ${variante}`, sub: resta ? `Van ${pk} de ${f.ped}. Faltan ${resta}.` : `Renglón completo (${f.ped} de ${f.ped}).`, det: f.des })
      anotar({ tipo: 'ok', art: f.art, var: variante, msg: resta ? `${pk} de ${f.ped} · faltan ${resta}` : `${f.ped} de ${f.ped} · renglón completo`, itemId: it.id })
    } catch (e) {
      mal('No se pudo sumar', (e as Error).message, f.art, variante, 'Actualizá la lista y probá de nuevo.')
      void cargar()
    }
  }

  const leerAhora = async (texto: string) => {
    const t = texto.trim()
    if (!t) return
    setLeyendo(true)
    try {
      const a = await buscarArticulo(local, t)
      if (!a.encontrado) return mal('No lo encontré', `«${t}» no está en Dragon de ${nombreLocal}.`, t)
      setStock((s) => ({ ...s, [norm(a.art)]: a }))
      const art = norm(a.art)
      const col = a.color ? norm(a.color) : null
      const tal = a.talle ? norm(a.talle) : null
      const varTxt = [col, tal].filter(Boolean).join(' · ')
      const fs = armarFilas(itemsRef.current ?? [], destino, sel)
      const cands = fs.filter((f) => f.art === art && (!col || f.color === col) && (!tal || f.talle === tal))
      if (!cands.length) {
        const otros = (itemsRef.current ?? []).filter((i) => norm(i.articulo) === art && (!col || norm(i.color) === col) && (!tal || norm(i.talle) === tal))
        const mismoDest = otros.find((i) => i.destino === destino)
        if (mismoDest) return mal('No va en este remito', `${art} ${varTxt}: está en «${mismoDest.lote}», que no tildaste.`, art, varTxt)
        if (otros.length) return mal('No va en este remito', `${art} ${varTxt}: va a ${nombreDestino(otros[0].destino)}, no a ${nombreDestino(destino)}.`, art, varTxt)
        return mal('No va en este remito', `${art} ${varTxt}: no está en las transferencias tildadas.`, art, varTxt)
      }
      const conLugar = cands.filter((f) => f.pk < f.ped)
      if (!conLugar.length) {
        pitido(false)
        const f = cands[0]
        const m = `pidieron ${f.ped} y ya pickeaste ${f.pk}`
        setFlash({ key: f.key, ok: false })
        setUltima({ tipo: 'warn', tit: 'De más: sacala de la caja', sub: `${f.art} · ${f.color} · ${f.talle}: ${m}.`, det: 'No se suma al remito.' })
        anotar({ tipo: 'warn', art: f.art, var: `${f.color} · ${f.talle}`, msg: `De más: ${m}` })
        return
      }
      if (conLugar.length > 1) {
        setElegir(conLugar)
        return
      }
      await sumar(conLugar[0], a)
    } catch (e) {
      mal('No se pudo leer', (e as Error).message, t)
    } finally {
      setLeyendo(false)
      setCodigo('')
      setTimeout(() => inputRef.current?.focus(), 30)
    }
  }
  // Las lecturas van en fila: el lector dispara rápido y cada una depende de la anterior
  const leer = (texto: string) => { cola.current = cola.current.then(() => leerAhora(texto)) }

  const deshacer = async (l: Lectura) => {
    if (!l.itemId || l.deshecha) return
    try {
      const n = await moverPicking(local, l.itemId, -1)
      ponerPickeadas(l.itemId, n, false)
      setLog((xs) => xs.map((x) => (x.n === l.n ? { ...x, deshecha: true } : x)))
    } catch (e) {
      setUltima({ tipo: 'mal', tit: 'No se pudo deshacer', sub: (e as Error).message })
    }
  }

  useEffect(() => {
    if (!flash) return
    const id = setTimeout(() => setFlash(null), 1200)
    return () => clearTimeout(id)
  }, [flash])

  /* ------------------------------- totales ------------------------------- */

  const ped = filas.reduce((s, f) => s + f.ped, 0)
  const pk = filas.reduce((s, f) => s + f.pk, 0)
  const completos = filas.filter((f) => f.pk >= f.ped).length
  const rechazos = log.filter((l) => l.tipo !== 'ok').length
  const pct = ped ? Math.round((pk / ped) * 100) : 0
  const estado = (f: Fila) => (f.pk >= f.ped ? 'comp' : f.pk > 0 ? 'parc' : 'pend')
  const cortos = filas.filter((f) => { const s = stockDe(f); return s !== null && s < f.ped })
  const cargandoStock = filas.some((f) => stock[f.art] === 'cargando')

  const clienteAuto = destino ? clienteDragon(destino) : ''
  const cliente = clienteElegido ?? clienteAuto
  const clienteOk = datos.destinos.some((d) => d.cod === cliente)

  const faltas: string[] = []
  if (!destino) faltas.push('Elegí el local destino.')
  if (destino && !clienteOk) faltas.push('Elegí el cliente de Dragon del destino.')
  if (!motivo) faltas.push('Elegí el motivo.')
  if (!vendedor) faltas.push('Elegí quién remite.')
  if (!pk) faltas.push('Escaneá al menos una prenda.')
  const listo = faltas.length === 0

  const cnt = { todos: filas.length, pend: 0, parc: 0, comp: 0 }
  filas.forEach((f) => cnt[estado(f)]++)
  const q = buscar.trim().toUpperCase()
  const orden = { pend: 0, parc: 1, comp: 2 }
  const visibles = filas
    .filter((f) => (filtro === 'todos' || estado(f) === filtro) && (!q || `${f.art} ${f.des}`.toUpperCase().includes(q)))
    .sort((a, b) => orden[estado(a)] - orden[estado(b)] || a.art.localeCompare(b.art) || a.color.localeCompare(b.color) || a.talle.localeCompare(b.talle, 'es', { numeric: true }))

  /* -------------------------------- cierre -------------------------------- */

  const abrirCruce = () => {
    const m: Record<string, string> = {}
    for (const f of filas) if (f.pk < f.ped) { const s = stockDe(f); m[f.key] = motivosFalta[f.key] ?? (s !== null && s < f.ped ? 'Sin stock' : 'No lo encontré') }
    setMotivosFalta(m)
    setRevisado(false)
    setErrEnvio(null)
    setCruce(true)
  }

  const marcar = async (nombre: string, obsTxt: string) => {
    const lista = filas.flatMap((f) => f.items.map((it) => ({ id: it.id, enviado: it.pickeadas, motivo: it.pickeadas < it.cantidad ? motivosFalta[f.key] : undefined })))
    return cerrarTransferencias(local, nombre, destino, obsTxt, lista)
  }

  const enviar = async () => {
    setEnviando(true)
    setErrEnvio(null)
    try {
      const r = await generarRemito(local, clave, {
        destino: cliente,
        motivo,
        vendedor,
        obs: obsDragon,
        items: filas.filter((f) => f.pk > 0).map((f) => ({ articulo: f.art, color: f.color, talle: f.talle, cantidad: f.pk })),
      })
      if (!r.ok) {
        setErrEnvio({ texto: r.error, dudosa: r.dudosa === true })
        if (!r.dudosa) setClave(nuevaClave())
        return
      }
      const nombre = nombreRemito(r.puntoDeVenta, r.numero).replace(/^Remito /, '')
      let marcas = null
      let errMarcas = null
      try {
        marcas = await marcar(nombre, obs)
      } catch (e) {
        errMarcas = (e as Error).message
      }
      setHecho({ remito: r, nombre, obs: obsDragon, marcas, errMarcas })
      setCruce(false)
    } catch (e) {
      const dudosa = (e as { dudosa?: boolean }).dudosa === true
      setErrEnvio({ texto: (e as Error).message, dudosa })
      if (!dudosa) setClave(nuevaClave())
    } finally {
      setEnviando(false)
    }
  }

  const reintentarMarcas = async () => {
    if (!hecho) return
    try {
      const marcas = await marcar(hecho.nombre, obs)
      setHecho({ ...hecho, marcas, errMarcas: null })
    } catch (e) {
      setHecho({ ...hecho, errMarcas: (e as Error).message })
    }
  }

  const nuevo = () => {
    setHecho(null)
    setClave(nuevaClave())
    setLog([])
    setUltima(null)
    setDestino('')
    setObsEditada(null)
    void cargar()
  }

  /* -------------------------------- vista -------------------------------- */

  if (hecho) {
    const m = hecho.marcas
    return (
      <section className="rounded-2xl border border-emerald-500/40 bg-surface p-6 text-center">
        <CheckCircle2 className="mx-auto text-emerald-500" size={44} aria-hidden />
        <h2 className="mt-2 font-display text-2xl font-semibold text-ink">{hecho.nombre}</h2>
        <p className="mt-1 text-sm text-sub">{nombreLocal} → {nombreDestino(destino)} · {hecho.remito.unidades} unid.</p>
        <p className="mx-auto mt-2 inline-block rounded-lg bg-surface2 px-3 py-1 text-xs font-semibold text-ink">Obs.: {hecho.obs}</p>
        {hecho.remito.avisoPv && <p className="mx-auto mt-3 max-w-md rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-left text-xs text-red-600">{hecho.remito.avisoPv}</p>}
        {m && (
          <p className="mx-auto mt-3 max-w-md text-sm text-sub">
            Transferencias marcadas: <b className="text-emerald-600">✓ {m.hechos + m.partidos} hechos</b>
            {m.faltantes + m.partidos > 0 && <> · <b className="text-amber-600">✕ {m.faltantes + m.partidos} con faltante</b></>}
            {m.salteados > 0 && <> · {m.salteados} ya estaban marcados</>}
          </p>
        )}
        {hecho.errMarcas && (
          <div className="mx-auto mt-3 max-w-md rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-left text-sm text-red-600">
            El remito salió, pero no se pudieron marcar las transferencias: {hecho.errMarcas}
            <button type="button" onClick={reintentarMarcas} className="btn-press mt-2 block w-full rounded-lg bg-red-600 py-2 font-semibold text-white">Reintentar marcar</button>
          </div>
        )}
        <button type="button" onClick={nuevo} disabled={!!hecho.errMarcas} className="btn-press mx-auto mt-5 block h-12 w-full max-w-sm rounded-xl bg-orange-600 font-semibold text-white disabled:opacity-40">Nuevo remito</button>
      </section>
    )
  }

  return (
    <div className="space-y-3 pb-28">
      {/* 1 · Destino y transferencias */}
      <section className="rounded-2xl border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold text-ink"><span className="mr-2 rounded-md bg-orange-500/15 px-2 py-0.5 text-orange-700 dark:text-orange-300">1</span>¿A qué local y qué transferencias?</p>
          <button type="button" onClick={() => void cargar()} className="btn-press flex h-9 items-center gap-1.5 rounded-xl border border-line bg-surface2 px-3 text-sm text-ink">
            <RefreshCw size={14} className={cargando ? 'animate-spin' : ''} /> Actualizar
          </button>
        </div>
        {error && <p className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-600">{error}</p>}
        {!items && !error && <p className="mt-3 flex items-center gap-2 text-sm text-sub"><Loader2 size={16} className="animate-spin" /> Buscando transferencias pendientes…</p>}
        {items && !destinos.length && <p className="mt-3 rounded-xl bg-surface2 px-3 py-4 text-center text-sm text-sub">No hay transferencias pendientes que salgan de {nombreLocal} (últimos 30 días).</p>}

        {destinos.length > 0 && (
          <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(260px,340px)_1fr]">
            <div className="space-y-2">
              <select value={destino} onChange={(e) => elegirDestino(e.target.value)} aria-label="Local destino" className={`${inputCls} font-semibold`}>
                <option value="">¿A qué local va?</option>
                {destinos.map((d) => (
                  <option key={d.cod} value={d.cod}>{d.urgente ? '⚡ ' : ''}{nombreDestino(d.cod)} ({d.cod}) — {d.lotes.size} transf. · {d.u} u.</option>
                ))}
              </select>
              <p className="text-xs text-sub">Solo aparecen los locales con transferencias pendientes que salen de {nombreLocal}.</p>
              {destino && (
                <label className="block text-xs text-sub">
                  Cliente del remito en Dragon
                  <select value={cliente} onChange={(e) => setClienteElegido(e.target.value)}
                    className={`${inputCls} mt-1 ${clienteOk ? '' : 'border-amber-500 text-amber-700 dark:text-amber-300'}`}>
                    {!clienteOk && <option value={cliente}>{cliente} (no está en Dragon: elegí uno)</option>}
                    {datos.destinos.map((d) => <option key={d.cod} value={d.cod}>{d.cod} - {titulo(d.nom)}</option>)}
                  </select>
                </label>
              )}
              {destino && (
                <div className="grid grid-cols-2 gap-2">
                  <select value={motivo} onChange={(e) => setMotivo(e.target.value)} aria-label="Motivo" className={inputCls}>
                    <option value="">Motivo…</option>
                    {datos.motivos.map((m) => <option key={m.cod} value={m.cod}>{m.cod} - {titulo(m.nom)}</option>)}
                  </select>
                  <select value={vendedor} onChange={(e) => setVendedor(e.target.value)} aria-label="Quién remite" className={inputCls}>
                    <option value="">¿Quién remite?</option>
                    {datos.vendedores.map((v) => <option key={v.cod} value={v.cod}>{v.cod} · {titulo(v.nom)}</option>)}
                  </select>
                </div>
              )}
            </div>

            {destino && (
              <div>
                <p className="mb-1 text-xs text-sub">Transferencias pendientes a {nombreDestino(destino)} (tildá las que mandás juntas)</p>
                <div className="grid gap-2 sm:grid-cols-2 2xl:grid-cols-4">
                  {lotes.map((l) => {
                    const on = sel.has(l.id)
                    const o = obsDeLote(l.nombre, l.obs)
                    const urg = esUrgente(l.obs)
                    return (
                      <button key={l.id} type="button"
                        onClick={() => setSel((s) => { const n = new Set(s); if (n.has(l.id)) n.delete(l.id); else n.add(l.id); return n })}
                        className={`btn-press rounded-xl border p-3 text-left ${on ? 'border-orange-500 bg-orange-500/10' : 'border-line bg-surface2 opacity-70 hover:opacity-100'}`}>
                        <span className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-ink">{l.nombre}</span>
                          <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border text-xs ${on ? 'border-orange-500 bg-orange-500 text-white' : 'border-line'}`}>{on ? '✓' : ''}</span>
                        </span>
                        <span className="mt-0.5 block text-[11px] text-sub">{fechaHora(l.creado)}{l.por ? ` · ${l.por}` : ''}</span>
                        <span className={`mt-1.5 block rounded-md px-2 py-1 text-[11px] font-semibold ${urg ? 'bg-red-500/15 text-red-700 dark:text-red-300' : 'bg-surface text-ink'}`}>
                          {urg && <Zap size={11} className="mr-1 inline" aria-hidden />}{o}
                        </span>
                        <span className="mt-1 block text-xs text-ink"><b>{l.u}</b> unid. · {l.renglones} renglones</span>
                        {l.pickPor.size > 0 && <span className="mt-1 block text-[11px] text-blue-600 dark:text-blue-300">Pickeando: {[...l.pickPor].join(', ')}</span>}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {destino && (
          <div className={`mt-3 rounded-xl border p-3 ${esUrgente(obs) ? 'border-red-500/50 bg-red-500/10' : 'border-line bg-surface2'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-ink">
                Observación del remito en Dragon <span className="font-normal text-sub">· sale de la transferencia</span>
                {esUrgente(obs) && <span className="ml-2 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-black text-white">URGENTE · CLIENTE</span>}
              </span>
              <span className="flex items-center gap-3">
                {obsEditada !== null && <button type="button" onClick={() => setObsEditada(null)} className="text-orange-600 hover:underline">Volver a la de la transferencia</button>}
                <span className="text-sub">{obs.length}/{MAX_OBS}</span>
              </span>
            </div>
            <input value={obs} onChange={(e) => setObsEditada(e.target.value.toUpperCase().slice(0, MAX_OBS))} aria-label="Observación del remito"
              className="mt-1.5 h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm font-bold uppercase tracking-wide text-ink" />
            <p className="mt-1 text-[11px] text-sub">Va primero en la observación del remito; al final se agrega «Hub · {email}». Si tildás varias transferencias se juntan con « / » (las urgentes primero).</p>
          </div>
        )}
      </section>

      {destino && (<>
        {/* 2 · Lo que pidieron */}
        <section className="overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-3">
            <p className="font-semibold text-ink">
              <span className="mr-2 rounded-md bg-orange-500/15 px-2 py-0.5 text-orange-700 dark:text-orange-300">2</span>Lo que pidieron
              <span className="ml-1 text-sm font-normal text-sub">· {filas.length} renglones · {ped} unid.{cargandoStock ? ' · leyendo stock…' : ''}</span>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl border border-line bg-surface2 p-0.5 text-xs font-semibold">
                {([['todos', 'Todos'], ['pend', 'Pendientes'], ['parc', 'A medias'], ['comp', 'Completos']] as const).map(([k, t]) => (
                  <button key={k} type="button" onClick={() => setFiltro(k)} className={`rounded-lg px-3 py-1.5 ${filtro === k ? 'bg-surface text-ink shadow-sm' : 'text-sub'}`}>{t} <span className="opacity-60">{cnt[k]}</span></button>
                ))}
              </div>
              <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar artículo…" className="h-9 rounded-xl border border-line bg-surface2 px-3 text-sm text-ink md:w-56" />
            </div>
          </div>
          {cortos.length > 0 && (
            <p className="flex items-start gap-2 border-b border-line bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />
              <span><b>{cortos.length} renglón(es) piden más de lo que hay en stock</b> ({cortos.slice(0, 4).map((f) => `${f.art} ${f.color} ${f.talle}: piden ${f.ped}, hay ${stockDe(f)}`).join(' · ')}{cortos.length > 4 ? '…' : ''}). Lo que no alcance queda como faltante.</span>
            </p>
          )}
          <div className="max-h-[46vh] overflow-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="sticky top-0 z-[1] bg-surface2 text-left text-[11px] uppercase tracking-wide text-sub">
                <tr>
                  <th className="px-3 py-2">Artículo</th><th className="px-2 py-2">Color</th><th className="px-2 py-2">Talle</th><th className="px-2 py-2">Transferencia</th>
                  <th className="px-2 py-2 text-right">Stock {nombreLocal}</th><th className="px-2 py-2 text-right">Pedido</th><th className="px-2 py-2 text-right">Pickeado</th><th className="px-2 py-2 text-right">Falta</th>
                  <th className="w-48 px-3 py-2">Estado</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((f) => {
                  const e = estado(f)
                  const s = stockDe(f)
                  const fl = flash?.key === f.key ? (flash.ok ? 'bg-emerald-500/20' : 'bg-red-500/20') : ''
                  return (
                    <tr key={f.key} className={`border-t border-line transition-colors duration-700 ${fl} ${e === 'comp' ? 'opacity-60' : ''}`}>
                      <td className="px-3 py-2"><p className="font-semibold text-ink">{f.art}</p><p className="max-w-[320px] truncate text-[11px] text-sub">{f.des}</p></td>
                      <td className="px-2 py-2 text-xs text-ink">{f.color}</td>
                      <td className="px-2 py-2 text-xs font-bold text-ink">{f.talle}</td>
                      <td className="px-2 py-2">{f.lotes.map((l) => <span key={l} className="mr-1 inline-block rounded bg-surface2 px-1 py-0.5 text-[10px] text-sub">{l.replace(/^\d{6} - /, '')}</span>)}</td>
                      <td className={`px-2 py-2 text-right text-xs ${s !== null && s < f.ped ? 'font-bold text-amber-600' : 'text-sub'}`}>
                        {stock[f.art] === 'cargando' ? <Loader2 size={12} className="ml-auto animate-spin" /> : s === null ? '—' : `${s}${s < f.ped ? ' ⚠' : ''}`}
                      </td>
                      <td className="px-2 py-2 text-right font-semibold text-ink">{f.ped}</td>
                      <td className={`px-2 py-2 text-right font-bold ${e === 'comp' ? 'text-emerald-600' : e === 'parc' ? 'text-amber-600' : 'text-sub'}`}>{f.pk}</td>
                      <td className="px-2 py-2 text-right text-ink">{f.ped - f.pk || '—'}</td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold ${e === 'comp' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : e === 'parc' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-surface2 text-sub'}`}>
                            {e === 'comp' ? '✓ Completo' : e === 'parc' ? 'A medias' : 'Pendiente'}
                          </span>
                          <div className="h-1.5 grow overflow-hidden rounded-full bg-surface2"><div className={`h-full ${e === 'comp' ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${Math.min(100, (f.pk / f.ped) * 100)}%` }} /></div>
                        </div>
                      </td>
                    </tr>
                  )
                })}
                {!visibles.length && <tr><td colSpan={9} className="p-6 text-center text-sm text-sub">{filas.length ? 'Nada con ese filtro.' : 'Tildá al menos una transferencia.'}</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        {/* 3 · Picking */}
        <section className="grid gap-3 xl:grid-cols-[1.3fr_1fr]">
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="font-semibold text-ink"><span className="mr-2 rounded-md bg-orange-500/15 px-2 py-0.5 text-orange-700 dark:text-orange-300">3</span>Picking · escaneá cada prenda que ponés en la caja</p>
            <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); const t = codigo; setCodigo(''); leer(t) }}>
              <div className="relative min-w-0 flex-1">
                <ScanBarcode size={20} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sub" aria-hidden />
                <input ref={inputRef} value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Escaneá (o escribí el código y Enter)…" autoCapitalize="characters" autoFocus
                  className="h-12 w-full rounded-xl border border-line bg-surface2 pl-11 pr-3 text-base text-ink focus:outline-none focus:ring-2 focus:ring-orange-500/50" enterKeyHint="go" disabled={!filas.length} />
              </div>
              <button type="button" onClick={() => setCamara(true)} disabled={!filas.length} aria-label="Escanear con la cámara" className="btn-press grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-blue-600 text-white disabled:opacity-40">
                {leyendo ? <Loader2 size={18} className="animate-spin" /> : <Camera size={20} />}
              </button>
            </form>

            {ultima ? (
              <div className={`mt-3 flex items-center gap-4 rounded-2xl border p-4 ${ultima.tipo === 'ok' ? 'border-emerald-500/40 bg-emerald-500/10' : ultima.tipo === 'warn' ? 'border-amber-500/50 bg-amber-500/10' : 'border-red-500/50 bg-red-500/15'}`}>
                <span className={`grid h-14 w-14 shrink-0 place-items-center rounded-full text-white ${ultima.tipo === 'ok' ? 'bg-emerald-500' : ultima.tipo === 'warn' ? 'bg-amber-500' : 'bg-red-500'}`}>
                  {ultima.tipo === 'ok' ? <CheckCircle2 size={30} /> : ultima.tipo === 'warn' ? <AlertTriangle size={28} /> : <XCircle size={30} />}
                </span>
                <div className="min-w-0">
                  <p className="text-lg font-black text-ink">{ultima.tit}</p>
                  <p className="text-sm text-ink">{ultima.sub}</p>
                  {ultima.det && <p className="mt-0.5 truncate text-xs text-sub">{ultima.det}</p>}
                </div>
              </div>
            ) : (
              <p className="mt-3 rounded-2xl border border-line bg-surface2 p-4 text-center text-sm text-sub">Todavía no escaneaste nada.</p>
            )}

            <div className="mt-4">
              <div className="flex items-end justify-between text-xs text-sub"><span>Avance del picking</span><b className="text-lg text-ink">{pct} %</b></div>
              <div className="mt-1 h-3 overflow-hidden rounded-full bg-surface2"><div className="h-full rounded-full bg-gradient-to-r from-orange-500 to-emerald-500 transition-all duration-300" style={{ width: `${pct}%` }} /></div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                <div className="rounded-xl bg-surface2 p-2"><p className="text-2xl font-black text-ink">{pk}</p><p className="text-[10px] text-sub">pickeadas de {ped}</p></div>
                <div className="rounded-xl bg-emerald-500/10 p-2"><p className="text-2xl font-black text-emerald-600">{completos}/{filas.length}</p><p className="text-[10px] text-sub">renglones completos</p></div>
                <div className="rounded-xl bg-amber-500/10 p-2"><p className="text-2xl font-black text-amber-600">{ped - pk}</p><p className="text-[10px] text-sub">unidades faltan</p></div>
                <div className="rounded-xl bg-red-500/10 p-2"><p className="text-2xl font-black text-red-600">{rechazos}</p><p className="text-[10px] text-sub">rechazadas</p></div>
              </div>
              <p className="mt-2 text-[11px] text-sub">El picking se guarda con cada lectura: si se corta, se sigue desde cualquier equipo.</p>
            </div>
          </div>

          <div className="flex flex-col overflow-hidden rounded-2xl border border-line bg-surface">
            <p className="border-b border-line p-3 font-semibold text-ink">Lo que fuiste escaneando</p>
            <ul className="max-h-[360px] flex-1 divide-y divide-line overflow-y-auto text-sm">
              {!log.length && <li className="p-6 text-center text-sub">Acá va quedando cada lectura, la última arriba.</li>}
              {log.map((l) => (
                <li key={l.n} className={`flex items-center gap-3 px-3 py-2 ${l.deshecha ? 'opacity-40 line-through' : ''}`}>
                  <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-black ${l.tipo === 'ok' ? 'bg-emerald-500/15 text-emerald-600' : l.tipo === 'warn' ? 'bg-amber-500/15 text-amber-600' : 'bg-red-500/15 text-red-600'}`}>
                    {l.tipo === 'ok' ? '✓' : l.tipo === 'warn' ? '!' : '✕'}
                  </span>
                  <div className="min-w-0 grow">
                    <p className="truncate font-semibold text-ink">{l.art} <span className="text-xs font-normal text-sub">{l.var}</span></p>
                    <p className={`truncate text-[11px] ${l.tipo === 'ok' ? 'text-sub' : 'text-red-600'}`}>{l.msg}</p>
                  </div>
                  <span className="text-[11px] text-sub">{l.hora}</span>
                  {l.tipo === 'ok' && !l.deshecha && (
                    <button type="button" onClick={() => void deshacer(l)} className="btn-press flex items-center gap-1 text-[11px] text-sub hover:text-red-600"><Undo2 size={12} /> Deshacer</button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </>)}

      {/* Pie fijo */}
      {destino && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur">
          <div className="flex flex-wrap items-center gap-3 py-3 pl-4 pr-20 lg:pl-6">
            <div className="min-w-0 grow">
              <p className="truncate text-xs text-sub">
                {nombreLocal} → {nombreDestino(destino)} · {sel.size} transferencia(s)
                {obs && <> · <span className={esUrgente(obs) ? 'font-bold text-red-600' : ''}>{obs}</span></>}
              </p>
              <p className="text-lg font-bold text-ink">{pk} unid. pickeadas <span className={`ml-1 text-sm font-semibold ${pk === ped && ped ? 'text-emerald-600' : 'text-amber-600'}`}>{ped ? (pk === ped ? '✓ completo' : `faltan ${ped - pk}`) : ''}</span></p>
            </div>
            <button type="button" onClick={abrirCruce} disabled={!listo} title={faltas.join(' ')}
              className="btn-press h-12 rounded-xl bg-orange-600 px-6 font-semibold text-white disabled:opacity-40">
              Cerrar picking y remitir
            </button>
          </div>
          {!listo && pk > 0 && <p className="px-4 pb-2 text-xs text-amber-600 lg:px-6">{faltas.join(' ')}</p>}
        </div>
      )}

      {/* Elegir variante (el código no trae color/talle y hay varias pedidas) */}
      {elegir && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center" onClick={() => setElegir(null)}>
          <div className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-surface p-4 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <p className="font-semibold text-ink">{elegir[0].art} · {elegir[0].des}</p>
            <p className="text-sm text-sub">¿Qué color y talle pusiste en la caja?</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {elegir.map((f) => (
                <button key={f.key} type="button" onClick={() => { setElegir(null); cola.current = cola.current.then(() => sumar(f, null)) }}
                  className="btn-press rounded-xl border border-line bg-surface2 px-3 py-2 text-left text-sm text-ink">
                  <b>{f.color}</b> · {f.talle}
                  <span className="block text-xs text-sub">Van {f.pk} de {f.ped}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Cruce antes de remitir */}
      {cruce && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center" onClick={() => !enviando && setCruce(false)}>
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-surface p-5 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="font-display text-lg font-semibold text-ink">Cruce antes de remitir</h2>
            <p className="text-sm text-sub">{nombreLocal} → <b className="text-ink">{nombreDestino(destino)}</b> · cliente {cliente}</p>
            <div className={`mt-3 rounded-xl border px-3 py-2 ${esUrgente(obs) ? 'border-red-500/50 bg-red-500/10' : 'border-line bg-surface2'}`}>
              <p className="text-[10px] uppercase tracking-wide text-sub">Observación en Dragon</p>
              <p className="text-sm font-bold text-ink">{obsDragon}</p>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-surface2 p-3"><p className="text-2xl font-black text-ink">{ped}</p><p className="text-[11px] text-sub">pedidas</p></div>
              <div className="rounded-xl bg-emerald-500/10 p-3"><p className="text-2xl font-black text-emerald-600">{pk}</p><p className="text-[11px] text-sub">van en el remito</p></div>
              <div className="rounded-xl bg-amber-500/10 p-3"><p className="text-2xl font-black text-amber-600">{ped - pk}</p><p className="text-[11px] text-sub">quedan como faltante</p></div>
            </div>
            {filas.some((f) => f.pk < f.ped) ? (<>
              <p className="mt-4 text-xs font-semibold text-ink">Faltantes (se marcan ✕ en la transferencia)</p>
              <div className="mt-1 max-h-56 overflow-y-auto rounded-xl border border-line">
                <table className="w-full text-xs">
                  <tbody>
                    {filas.filter((f) => f.pk < f.ped).map((f) => (
                      <tr key={f.key} className="border-t border-line first:border-0">
                        <td className="px-3 py-1.5 font-semibold text-ink">{f.art}</td>
                        <td className="px-2 text-ink">{f.color} · {f.talle}</td>
                        <td className="px-2 text-right text-ink">{f.pk}/{f.ped}</td>
                        <td className="px-3 py-1">
                          <select value={motivosFalta[f.key] ?? ''} onChange={(e) => setMotivosFalta((m) => ({ ...m, [f.key]: e.target.value }))} aria-label="Motivo del faltante"
                            className="h-8 rounded-lg border border-line bg-surface2 px-1 text-xs text-ink">
                            {MOTIVOS_FALTA.map((m) => <option key={m}>{m}</option>)}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>) : <p className="mt-4 rounded-xl bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">✓ Está todo lo pedido.</p>}
            {rechazos > 0 && <p className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-600">Hubo {rechazos} lectura(s) rechazada(s). Fijate que esas prendas no hayan quedado en la caja.</p>}
            <label className="mt-3 flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" checked={revisado} onChange={(e) => setRevisado(e.target.checked)} className="h-4 w-4 accent-orange-600" /> Revisé la caja: solo va lo que escaneé.
            </label>
            <p className="mt-2 text-xs text-sub">El remito descuenta el stock de {nombreLocal} en Dragon apenas se genera.</p>
            {errEnvio && (
              <p className={`mt-3 rounded-xl border px-3 py-2 text-sm ${errEnvio.dudosa ? 'border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'border-red-500/40 bg-red-500/10 text-red-600'}`}>{errEnvio.texto}</p>
            )}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setCruce(false)} disabled={enviando} className="btn-press h-12 rounded-xl border border-line bg-surface2 font-semibold text-ink">Seguir pickeando</button>
              <button type="button" onClick={enviar} disabled={!revisado || enviando || errEnvio?.dudosa === true}
                className="btn-press flex h-12 items-center justify-center gap-2 rounded-xl bg-orange-600 font-semibold text-white disabled:opacity-40">
                {enviando ? <><Loader2 size={18} className="animate-spin" /> Generando…</> : `Generar remito por ${pk} unid.`}
              </button>
            </div>
          </div>
        </div>
      )}

      {camara && <EscanerZxing onLectura={(t) => { setCamara(false); leer(t) }} onCerrar={() => setCamara(false)} />}
    </div>
  )
}
