import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, Download, Loader2, Maximize2, Minimize2, Redo2, Sparkles, Undo2, X } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import GrillaReparto, { type Cambio, type MarcaRuta } from '@/components/reparto/GrillaReparto'
import GraficoStockVenta from '@/components/reparto/GraficoStockVenta'
import FiltroDesplegable, { Goma, SelectBuscable } from '@/components/reparto/FiltroDesplegable'
import FiltroArticulos from '@/components/reparto/FiltroArticulos'
import {
  BASE_TRACKING,
  FILTROS,
  esProvMito,
  pasaX,
  type FiltroX,
  esDeMito,
  esAMito,
  buscarClientesDragon,
  type ClienteDragon,
  motivosDragon,
  cargaDragon,
  estadoCargaDragon,
  type MotivoDragon,
  type CargaDragon,
  type Origen,
  OPCIONES_SUGERENCIA,
  bajarExcelGrilla,
  bajarExcelRemitos,
  calcularMovimientos,
  cargarEnTransferencias,
  cargarOpciones,
  cargarRutas,
  cargarStock,
  construirModelo,
  ordenar,
  ordenTalle,
  resumen as calcularResumen,
  sugerir,
  CORTO,
  type ClaveFiltro,
  type EstadoFoto,
  type DatosReparto,
  type Fila,
  type Opciones,
  type OpcionesSugerencia,
  type ResultadoSugerencia,
  type RutaVehiculo,
} from '@/lib/reparto'
import { bloquearActualizacion } from '@/lib/actualizarApp'

/**
 * Reposiciones / Transferencias > Reparto manual (/transferencias/reparto).
 *
 * 1) Filtrar (mismos filtros que el tablero de PBI) → 2) Armar: el Puente trae stock y venta de cada
 * local y depósito (solo lectura) y se reparte en la grilla tipo Excel (o con la Sugerencia por
 * código + color = Repo diaria + Cascada) → 3) Cargar en Transferencias como un lote más.
 * Plan y reglas: docs/borradores/reparto-transferencias.md · maqueta: mockups/reparto-transferencias.html
 */

const hoyISO = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Cordoba' })
const menosDias = (n: number) => {
  const d = new Date(`${hoyISO()}T12:00:00`)
  d.setDate(d.getDate() - n)
  return d.toISOString().slice(0, 10)
}
/** Filtro de la grilla: vacío = todos; '\u0000' = ninguno (lo arma FiltroDesplegable) */
const pasa = (s: Set<string>, v: string) => !s.size || s.has(v)
const fechaCorta = (iso: string) => iso.split('-').reverse().slice(0, 2).join('/')
const TODOS_LOCALES = ['VCPD', 'WALMARTD', 'DINOD', 'RIVERAD', 'CFRA', 'RUTA9D', 'CFR9', 'BUSTOD', 'CFD', 'CFPO', 'GRALPAZ', 'MUNOZ', '9DEJULIO', 'LIBERD', 'ESPINOD', 'NVOCED', 'CFR4', 'DEPO', 'MAYORD', 'POLO52']
const NOMBRE_LOCAL: Record<string, string> = { DEPO: 'DEPO (Indo)', MAYORD: 'MITO', POLO52: 'POLO52 (Polo)' }
const btn = 'btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink transition hover:bg-line disabled:opacity-40'
const tilde = 'flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-ink'

export default function RepartoTransferencias() {
  /* ---------- paso 1: filtros ---------- */
  const [opciones, setOpciones] = useState<Opciones | null>(null)
  const [errOpciones, setErrOpciones] = useState<string | null>(null)
  const [foto, setFoto] = useState<EstadoFoto | null>(null)
  const [fotoNueva, setFotoNueva] = useState(false)
  const [sel, setSel] = useState<Record<ClaveFiltro, Set<string>>>(() =>
    Object.fromEntries(FILTROS.map((f) => [f.k, new Set<string>()])) as Record<ClaveFiltro, Set<string>>,
  )
  const [locSel, setLocSel] = useState<Set<string>>(new Set())
  const [origen, setOrigen] = useState<Origen>('')
  const [conX, setConX] = useState<FiltroX>('')
  const [dias, setDias] = useState(14)
  const [desde, setDesde] = useState(() => menosDias(14))
  const [hasta, setHasta] = useState(() => menosDias(1))

  /* ---------- paso 2: datos y grilla ---------- */
  const [datos, setDatos] = useState<DatosReparto | null>(null)
  const [locales, setLocales] = useState<string[]>([])
  const modelo = useRef<Fila[]>([])
  const [version, setVersion] = useState(0)
  const historial = useRef<Cambio[][]>([])
  const futuro = useRef<Cambio[][]>([])
  const [armando, setArmando] = useState(false)
  const [esperando, setEsperando] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const cancelado = useRef(false)

  const [orden, setOrden] = useState<'venta' | 'codigo'>('venta')
  const [buscar, setBuscar] = useState('')
  const [fColor, setFColor] = useState<Set<string>>(new Set())
  const [fTalle, setFTalle] = useState<Set<string>>(new Set())
  const [fGrupo, setFGrupo] = useState<Set<string>>(new Set())
  // filtros de la grilla (también en pantalla completa): uno o varios de cada uno
  const [gLinea, setGLinea] = useState<Set<string>>(new Set())
  const [gFlia, setGFlia] = useState<Set<string>>(new Set())
  const [gProv, setGProv] = useState<Set<string>>(new Set())
  const [gArts, setGArts] = useState<string[]>([])
  const [gX, setGX] = useState<FiltroX>('')

  const [verTransporte, setVerTransporte] = useState(false)
  const [rutas, setRutas] = useState<RutaVehiculo[]>([])
  const [semaforo, setSemaforo] = useState({ on: false, verde: 15, amarillo: 45, colores: { v: true, a: true, r: true } })
  const [opSug, setOpSug] = useState<OpcionesSugerencia>(OPCIONES_SUGERENCIA)
  const [artSel, setArtSel] = useState<{ art: string; col: string } | null>(null)
  const [sugerencia, setSugerencia] = useState<(ResultadoSugerencia & { art: string; col: string }) | null>(null)
  const [grafico, setGrafico] = useState<{ art: string; col: string } | null>(null)
  const [completa, setCompleta] = useState(false)
  const zona = useRef<HTMLDivElement>(null)

  /* ---------- paso 3: cargar ---------- */
  const [nombreLote, setNombreLote] = useState('')
  const [obs, setObs] = useState('')
  const [resultado, setResultado] = useState<string | null>(null)
  // lo que da MITO -> pedidos de venta en Dragon
  const [motivos, setMotivos] = useState<MotivoDragon[] | null>(null)
  const [motivo, setMotivo] = useState('RPC') // RPC = REPOSICION CLIENTES en Dragon
  const [obsDragon, setObsDragon] = useState('')
  const [estDragon, setEstDragon] = useState<CargaDragon | null>(null)
  const [errDragon, setErrDragon] = useState<string | null>(null)
  // lo que los locales le dan a MITO: ¿queda en MITO depósito o va a un cliente?
  const [destinoMito, setDestinoMito] = useState<'' | 'depo' | 'cli'>('')
  const [clienteSel, setClienteSel] = useState<ClienteDragon | null>(null)
  const [busqCli, setBusqCli] = useState('')
  const [resCli, setResCli] = useState<ClienteDragon[]>([])
  const [buscandoCli, setBuscandoCli] = useState(false)
  const [listaCliAbierta, setListaCliAbierta] = useState(false)
  const [motivoCli, setMotivoCli] = useState('RPC')
  const [obsCli, setObsCli] = useState('')
  const obsCliEditada = useRef(false)
  const obsLoteEditada = useRef(false)
  // «Cargar todo»: lote + pedidos MITO -> locales + pedido MITO -> cliente
  const [cargandoTodo, setCargandoTodo] = useState(false)
  const [pasoLote, setPasoLote] = useState<{ estado: 'run' | 'ok' | 'error'; txt: string } | null>(null)

  // Mientras está abierta esta pantalla la app no se actualiza sola (se perdería lo repartido);
  // y si hay algo movido, avisa antes de recargar o cerrar la pestaña a mano.
  useEffect(() => bloquearActualizacion(), [])
  useEffect(() => {
    const alSalir = (e: BeforeUnloadEvent) => {
      if (!historial.current.length) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', alSalir)
    return () => window.removeEventListener('beforeunload', alSalir)
  }, [])

  // Filtros del paso 1. Si el Puente no contesta (se estaba reiniciando, 504 de Vercel) reintenta
  // solo 3 veces antes de mostrar el error con el botón «Reintentar».
  const [leyendoOpciones, setLeyendoOpciones] = useState(false)
  const leerOpciones = useCallback(async () => {
    setErrOpciones(null)
    setLeyendoOpciones(true)
    let ultimo: Error | null = null
    for (let intento = 0; intento < 3; intento++) {
      if (intento) await new Promise((r) => setTimeout(r, 4000))
      try {
        const r = await cargarOpciones()
        setOpciones(r.opciones)
        setFoto(r.foto)
        setLeyendoOpciones(false)
        return
      } catch (e) {
        ultimo = e as Error
      }
    }
    setErrOpciones(ultimo?.message ?? 'sin respuesta')
    setLeyendoOpciones(false)
  }, [])
  useEffect(() => { void leerOpciones() }, [leerOpciones])

  // Ruta de la Master y la Mercedes (se relee cada 60 s con la pestaña visible)
  useEffect(() => {
    if (!datos || !verTransporte) return // apagado: no se consulta el Tracking
    let vivo = true
    const leer = () => cargarRutas().then((r) => vivo && setRutas(r)).catch((e) => console.warn('[reparto] tracking:', e))
    leer() // la primera vez siempre; después cada 60 s solo con la pestaña visible, y al volver a ella
    const t = setInterval(() => document.visibilityState === 'visible' && leer(), 60_000)
    const alVolver = () => document.visibilityState === 'visible' && leer()
    document.addEventListener('visibilitychange', alVolver)
    return () => { vivo = false; clearInterval(t); document.removeEventListener('visibilitychange', alVolver) }
  }, [datos, verTransporte])

  // Con MITO o Marcas elegido, el desplegable de proveedor muestra solo los de ese lado
  const provDelOrigen = (cod: string) => !origen || (origen === 'MITO') === esProvMito(cod)
  const opcionesDe = (k: ClaveFiltro) =>
    (opciones?.[k] ?? [])
      .filter((o) => k !== 'prov' || provDelOrigen(o.cod))
      .map((o) => ({ id: o.cod, label: o.nom ? `${o.cod} ${o.nom}` : o.cod }))
  const elegirOrigen = (o: Origen) => {
    setOrigen(o)
    // si ya había proveedores elegidos del otro lado, se sacan
    setSel((p) => ({ ...p, prov: new Set([...p.prov].filter((c) => c === '\u0000' || !o || (o === 'MITO') === esProvMito(c))) }))
  }
  const hayNinguno = Object.values(sel).some((s) => s.has('\u0000')) || locSel.has('\u0000')
  const hayFiltroArt = FILTROS.some((f) => sel[f.k].size > 0) || origen !== '' || conX !== ''
  const localesElegidos = locSel.size ? TODOS_LOCALES.filter((l) => locSel.has(l)) : TODOS_LOCALES
  const motivoNoArmar = hayNinguno
    ? 'Hay un filtro en «Ninguno»: elegí algo o volvé a «Seleccionar todo».'
    : !hayFiltroArt
      ? 'Elegí al menos un filtro de artículo (MITO o marcas, proveedor, material, temporada, año, línea, familia, género, grupo o línea con X).'
      : localesElegidos.length < 2
        ? 'Elegí al menos 2 locales.'
        : desde > hasta
          ? '«Desde» es posterior a «hasta».'
          : ''

  /* ---------- Armar ---------- */
  async function armar() {
    setError(null)
    setArmando(true)
    setEsperando(0)
    cancelado.current = false
    try {
      const filtros = Object.fromEntries(FILTROS.map((f) => [f.k, [...sel[f.k]]])) as Record<ClaveFiltro, string[]>
      const r = await cargarStock({ ...filtros, art: '', origen, x: conX }, desde, hasta, setEsperando, () => cancelado.current, fotoNueva)
      if (r.estado === 'demasiados') {
        setError(
          r.motivo === 'peso'
            ? `El filtro trae ${r.articulos.toLocaleString('es-AR')} artículos y son demasiados datos para mandar de una vez. Achicalo con más filtros (por ejemplo línea, grupo o temporada).`
            : `El filtro trae ${r.articulos.toLocaleString('es-AR')} artículos (máximo ${r.max.toLocaleString('es-AR')}). Achicalo con más filtros.`,
        )
        return
      }
      // Solo las columnas de los locales elegidos
      const idx = localesElegidos.map((l) => r.locales.indexOf(l)).filter((i) => i >= 0)
      const proy: DatosReparto = {
        ...r,
        locales: idx.map((i) => r.locales[i]),
        filas: r.filas.map((f) => ({ ...f, s: idx.map((i) => f.s[i]), v: idx.map((i) => f.v[i]), tr: idx.map((i) => f.tr[i]), u: idx.map((i) => f.u[i]) })),
      }
      modelo.current = construirModelo(proy)
      historial.current = []
      futuro.current = []
      setLocales(proy.locales)
      setDatos(proy)
      setFotoNueva(false)
      if (r.foto_en) setFoto((f) => ({ en: r.foto_en!, leyendo: false, segundos: f?.segundos ?? null, error: null }))
      setGLinea(new Set()); setGFlia(new Set()); setGProv(new Set()); setGArts([]); setGX('')
      setArtSel(null)
      setSugerencia(null)
      setResultado(null)
      setNombreLote(`${hoyISO().slice(2).replace(/-/g, '')} - REPARTO`)
      setVersion((v) => v + 1)
    } catch (e) {
      if ((e as Error).message !== 'cancelado') setError((e as Error).message)
    } finally {
      setArmando(false)
    }
  }

  /* ---------- edición / historial ---------- */
  const aplicar = useCallback((cambios: Cambio[], usarDespues: boolean) => {
    for (const c of cambios) c.fila.cur[c.i] = usarDespues ? c.despues : c.antes
    setVersion((v) => v + 1)
  }, [])
  const onCambios = useCallback((c: Cambio[]) => {
    aplicar(c, true)
    historial.current.push(c)
    futuro.current = []
    setResultado(null)
  }, [aplicar])
  const deshacer = useCallback(() => {
    const a = historial.current.pop()
    if (!a) return
    aplicar(a, false)
    futuro.current.push(a)
  }, [aplicar])
  const rehacer = useCallback(() => {
    const a = futuro.current.pop()
    if (!a) return
    aplicar(a, true)
    historial.current.push(a)
  }, [aplicar])

  /* ---------- vista ---------- */
  // Desplegables de la grilla: solo lo que hay en lo armado, con el nombre de las opciones del paso 1
  const opcionesGrilla = useMemo(() => {
    const nombre = (k: ClaveFiltro) => new Map((opciones?.[k] ?? []).map((o) => [o.cod, o.nom]))
    const de = (k: 'linea' | 'flia' | 'prov') => {
      const nom = nombre(k)
      return [...new Set(modelo.current.map((f) => f[k]).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
        .map((c) => ({ id: c, label: nom.get(c) ? `${c} ${nom.get(c)}` : c }))
    }
    const vistos = new Map<string, string>()
    for (const f of modelo.current) if (!vistos.has(f.articulo)) vistos.set(f.articulo, f.nombre)
    return {
      linea: de('linea'), flia: de('flia'), prov: de('prov'),
      arts: [...vistos].sort((a, b) => a[0].localeCompare(b[0])).map(([c, n]) => ({ id: c, label: n && n !== c ? `${c} ${n}` : c })),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, opciones])
  const visibles = useMemo(() => {
    const q = buscar.trim().toLowerCase()
    const f = modelo.current.filter(
      (x) =>
        pasa(fColor, x.color) && pasa(fTalle, x.talle) && pasa(fGrupo, x.grupo) &&
        pasa(gLinea, x.linea) && pasa(gFlia, x.flia) && pasa(gProv, x.prov) &&
        (!gArts.length || gArts.some((a) => x.articulo.startsWith(a))) && pasaX(gX, x.linea) &&
        (!q || x.articulo.toLowerCase().includes(q) || x.desc.toLowerCase().includes(q)),
    )
    return ordenar(f, orden)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, buscar, fColor, fTalle, fGrupo, gLinea, gFlia, gProv, gArts, gX, orden])
  const res = useMemo(() => calcularResumen(visibles, locales), [visibles, locales, version])
  const movimientos = useMemo(() => calcularMovimientos(modelo.current, locales, historial.current), [locales, version])
  // lo que sale de MITO va a Dragon como pedido de venta; el resto es el lote de Transferencias
  const movsLote = useMemo(() => movimientos.filter((m) => !esDeMito(m)), [movimientos])
  const movsMito = useMemo(() => movimientos.filter(esDeMito), [movimientos])
  // lo que un local le da a MITO: va en el lote (el local lo despacha a MITO) y, si es para un cliente, como pedido de venta
  const movsAMito = useMemo(() => movimientos.filter(esAMito), [movimientos])
  const aMitoPorLocal = useMemo(() => {
    const m = new Map<string, number>()
    for (const x of movsAMito) m.set(x.desde, (m.get(x.desde) ?? 0) + x.cantidad)
    return [...m]
  }, [movsAMito])
  const mitoPorLocal = useMemo(() => {
    const m = new Map<string, number>()
    for (const x of movsMito) m.set(x.hacia, (m.get(x.hacia) ?? 0) + x.cantidad)
    return [...m]
  }, [movsMito])
  // si cambia lo que se reparte, el resultado de la carga anterior ya no vale
  useEffect(() => { setEstDragon(null); setPasoLote(null) }, [movimientos])
  useEffect(() => {
    if (movsMito.length && !obsDragon) setObsDragon(`REPARTO MANUAL ${nombreLote}`.trim())
  }, [movsMito.length, obsDragon, nombreLote])
  useEffect(() => {
    if ((movsMito.length || movsAMito.length) && !motivos) motivosDragon().then(setMotivos).catch((e: Error) => setErrDragon(`No se pudieron leer los motivos de Dragon: ${e.message}`))
  }, [movsMito.length, movsAMito.length, motivos])
  // observación del pedido al cliente: «VIENE DE LOCALES: CFRA 7, PATIO 7 - <lote>» (hasta que la edite)
  useEffect(() => {
    if (obsCliEditada.current) return
    const t = aMitoPorLocal.length ? `VIENE DE LOCALES: ${aMitoPorLocal.map(([l, u]) => `${CORTO[l] ?? l} ${u}`).join(', ')}${nombreLote.trim() ? ` - ${nombreLote.trim()}` : ''}` : ''
    setObsCli(t.slice(0, 250))
  }, [aMitoPorLocal, nombreLote])
  // observación del lote (la ven los locales y la copian en el remito): a qué cliente va (hasta que la edite)
  const obsLoteAuto = destinoMito === 'cli' && clienteSel && movsAMito.length ? `MERCADERIA URGENTE PARA CLIENTE ${clienteSel.codigo} ${clienteSel.nombre}`.toUpperCase().slice(0, 300) : ''
  useEffect(() => {
    if (!obsLoteEditada.current) setObs(obsLoteAuto)
  }, [obsLoteAuto])
  // buscador de clientes de Dragon
  useEffect(() => {
    const q = busqCli.trim()
    if (q.length < 2) { setResCli([]); return }
    let vale = true
    setBuscandoCli(true)
    const t = setTimeout(() => {
      buscarClientesDragon(q)
        .then((r) => { if (vale) setResCli(r) })
        .catch((e: Error) => { if (vale) setErrDragon(`No se pudieron buscar clientes en Dragon: ${e.message}`) })
        .finally(() => { if (vale) setBuscandoCli(false) })
    }, 300)
    return () => { vale = false; clearTimeout(t) }
  }, [busqCli])
  const obsPedido = obsDragon.replace(/\s+/g, ' ').trim().slice(0, 250)
  const negativos = useMemo(
    () => modelo.current.filter((f) => f.cur.reduce((a, b) => a + b, 0) > f.base.reduce((a, b) => a + b, 0)).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version],
  )
  const valores = (k: 'color' | 'talle' | 'grupo') => {
    const s = [...new Set(modelo.current.map((f) => f[k]).filter(Boolean))]
    return k === 'talle' ? s.sort(ordenTalle) : s.sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
  }
  // Nombre de cada color y grupo (de las opciones del paso 1): «04 - AZUL», «H51 - REMERAS MC»
  const nombresGrilla = useMemo(() => {
    const m = (l?: { cod: string; nom: string }[]) => new Map((l ?? []).filter((o) => o.nom).map((o) => [o.cod.toUpperCase(), o.nom]))
    return { color: m(opciones?.color), grupo: m(opciones?.grupo) }
  }, [opciones])
  const conNombre = (k: 'color' | 'talle' | 'grupo', v: string) => {
    const n = k === 'talle' ? '' : nombresGrilla[k].get(v.toUpperCase())
    return n ? `${v} - ${n}` : v
  }

  // Marcas de la ruta: local → [{vehículo, clase, hora}] (Master m1, Mercedes m2)
  const faltaPasar = useMemo(() => {
    if (!verTransporte) return null
    const out: Record<string, MarcaRuta[]> = {}
    rutas.forEach((r, i) => {
      const clase = /mercedes/i.test(r.vehiculo) ? 'm2' : /master/i.test(r.vehiculo) ? 'm1' : i === 0 ? 'm1' : 'm2'
      for (const p of r.pendientes) {
        const loc = BASE_TRACKING[p.base_id] ?? p.base_id
        ;(out[loc] ??= []).push({ vehiculo: r.vehiculo.replace(/\s*TRANSPORTE\s*/i, ''), clase, hora: p.hora_limite })
      }
    })
    return out
  }, [rutas, verTransporte])

  /* ---------- sugerencia ---------- */
  function hacerSugerencia() {
    if (!artSel) return
    const r = sugerir(modelo.current, visibles, locales, artSel.art, artSel.col, opSug)
    if (r.cambios.length) onCambios(r.cambios)
    setSugerencia({ ...r, art: artSel.art, col: artSel.col })
  }

  /* ---------- pantalla completa ---------- */
  function pantallaCompleta(on: boolean) {
    setCompleta(on)
    if (on && zona.current?.requestFullscreen && !document.fullscreenElement) zona.current.requestFullscreen().catch(() => {})
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {})
  }
  useEffect(() => {
    const salir = () => { if (!document.fullscreenElement) setCompleta(false) }
    document.addEventListener('fullscreenchange', salir)
    return () => document.removeEventListener('fullscreenchange', salir)
  }, [])

  /* ---------- cargar todo: lote + pedidos de venta en Dragon ---------- */
  const obsCliLimpia = obsCli.replace(/\s+/g, ' ').trim().slice(0, 250)
  const vaPedidoCliente = destinoMito === 'cli' && movsAMito.length > 0
  const faltaCargar: string[] = []
  if (!movimientos.length) faltaCargar.push('Todavía no moviste nada.')
  if (negativos > 0) faltaCargar.push(`${negativos} SKU con Rem. negativo: corregilo antes de cargar.`)
  if (movsLote.length && !nombreLote.trim()) faltaCargar.push('Falta el nombre del lote.')
  if (movsMito.length && obsPedido.length < 3) faltaCargar.push('Falta la observación de los pedidos de MITO a los locales.')
  if (movsAMito.length && !destinoMito) faltaCargar.push('Elegí si lo que los locales le dan a MITO va a MITO depósito o a un cliente.')
  if (vaPedidoCliente && !motivoCli) faltaCargar.push('Falta el motivo del pedido al cliente.')
  if (vaPedidoCliente && !clienteSel) faltaCargar.push('Falta elegir el cliente.')
  if (vaPedidoCliente && obsCliLimpia.length < 3) faltaCargar.push('Falta la observación del pedido al cliente.')

  async function cargarTodo() {
    setCargandoTodo(true)
    setErrDragon(null)
    setEstDragon(null)
    setPasoLote(null)
    setResultado(null)
    try {
      // 1) lote en Transferencias (incluye lo que los locales le mandan a MITO). No se repite: mismo nombre en 7 días.
      if (movsLote.length) {
        setPasoLote({ estado: 'run', txt: 'Cargando…' })
        try {
          const r = await cargarEnTransferencias(nombreLote.trim(), obs.trim(), movsLote)
          setPasoLote({ estado: 'ok', txt: r.repetido ? `Ya estaba (${r.renglones} renglones): no se repite` : `✓ ${r.renglones} renglones · ${r.unidades} unid.` })
        } catch (e) {
          setPasoLote({ estado: 'error', txt: `✕ ${(e as Error).message}` })
          return
        }
      }
      // 2 y 3) pedidos de venta en DRAGONFISH_MITO (los que ya están con esa observación se saltean)
      const cli = vaPedidoCliente && clienteSel ? { codigo: clienteSel.codigo, motivo: motivoCli, obs: obsCliLimpia } : null
      if (!movsMito.length && !cli) return
      let c: CargaDragon | null = await cargaDragon('revisar', motivo, obsPedido, movimientos, cli)
      setEstDragon(c)
      if (!c.locales.some((l) => l.estado === 'pendiente')) return
      c = await cargaDragon('cargar', motivo, obsPedido, movimientos, cli, c.confirmacion ?? c.obs)
      setEstDragon(c)
      // carga por detrás en el Puente: se pregunta el avance
      for (let i = 0; c?.en_curso && i < 150; i++) {
        await new Promise((ok) => setTimeout(ok, 2000))
        c = await estadoCargaDragon()
        setEstDragon(c)
      }
    } catch (e) {
      setErrDragon((e as Error).message)
    } finally {
      setCargandoTodo(false)
    }
  }

  const paso = datos ? 2 : 1
  const resumenFiltro = (origen ? [origen === 'MITO' ? 'Artículos MITO' : 'Marcas'] : [])
    .concat(FILTROS.filter((f) => sel[f.k].size)
      .map((f) => `${f.titulo.replace('ID proveedor descripción', 'Proveedor')}: ${[...sel[f.k]].join(', ')}`))
    .concat(conX ? [conX === 'CON' ? 'Línea con X' : 'Línea sin X'] : [])
    .join(' · ')

  return (
    <Layout>
      <BackButton />
      <header className="mb-3 mt-2">
        <h1 className="font-display text-2xl font-semibold text-ink">Reparto manual</h1>
        <p className="text-sm text-sub">Elegí qué querés repartir, tocá Armar y el hub trae el stock y la venta de cada local y del depósito.</p>
      </header>

      <ol className="mb-4 flex flex-wrap items-center gap-2 text-[13px] font-semibold">
        {['Filtrar', 'Armar y repartir', 'Lote'].map((t, i) => (
          <li key={t} className={`flex items-center gap-1.5 ${paso === i + 1 ? 'text-ink' : 'text-sub'}`}>
            <span className={`grid h-6 w-6 place-items-center rounded-full border text-xs ${paso > i + 1 ? 'border-lime-400/50 bg-lime-400/15 text-lime-300' : paso === i + 1 ? 'border-orange-500 bg-orange-500 text-white' : 'border-line2'}`}>{i + 1}</span>
            {t}
            {i < 2 && <span className="mx-1 h-px w-8 bg-line2" />}
          </li>
        ))}
      </ol>

      {error && <p role="alert" className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}

      {/* ===================== PASO 1 ===================== */}
      {!datos && (
        <section className="rounded-2xl border border-line bg-surface p-4">
          <h2 className="text-[15px] font-bold text-ink">¿Qué querés repartir?</h2>
          <p className="text-xs text-sub">Los mismos filtros del tablero. Tenés que elegir al menos un filtro de artículo.</p>
          {errOpciones && (
            <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-red-300">
              No se pudieron leer los filtros: {errOpciones}
              <button type="button" disabled={leyendoOpciones} onClick={() => void leerOpciones()} className={btn}>
                {leyendoOpciones ? <Loader2 size={13} className="animate-spin" aria-hidden /> : null} Reintentar
              </button>
            </p>
          )}
          {!opciones && !errOpciones && leyendoOpciones && (
            <p className="mt-2 inline-flex items-center gap-2 text-xs text-sub"><Loader2 size={13} className="animate-spin" aria-hidden /> Leyendo los filtros…</p>
          )}

          <p className="mb-1 mt-4 text-[11px] font-medium uppercase tracking-wider text-sub/80">Venta a mirar</p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-[11px] text-sub">Desde<input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="mt-0.5 block h-9 rounded-lg border border-line bg-surface2 px-2 text-sm text-ink [color-scheme:dark]" /></label>
            <label className="text-[11px] text-sub">Hasta<input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className="mt-0.5 block h-9 rounded-lg border border-line bg-surface2 px-2 text-sm text-ink [color-scheme:dark]" /></label>
            {[7, 14, 30].map((d) => (
              <button key={d} type="button" onClick={() => { setDias(d); setDesde(menosDias(d)); setHasta(menosDias(1)) }} className={`h-9 rounded-lg border px-3 text-xs ${dias === d ? 'border-orange-500/60 bg-orange-500/15 font-semibold text-orange-300' : 'border-line text-sub hover:text-ink'}`}>
                {d === 7 ? 'Últimos 7 días' : d}
              </button>
            ))}
          </div>

          <p className="mb-1 mt-4 text-[11px] font-medium uppercase tracking-wider text-sub/80">Artículos</p>
          <div className="flex flex-wrap items-end gap-3">
            <div className="inline-flex overflow-hidden rounded-lg border border-line" role="radiogroup" aria-label="Artículos MITO o marcas">
            {([['', 'Todos'], ['MITO', 'MITO'], ['MARCAS', 'Marcas']] as [Origen, string][]).map(([v, t]) => (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={origen === v}
                onClick={() => elegirOrigen(v)}
                title={v === 'MITO' ? 'Proveedores que empiezan con MO' : v === 'MARCAS' ? 'Todos los proveedores que no empiezan con MO' : undefined}
                className={`h-9 px-4 text-xs ${origen === v ? 'bg-orange-500/15 font-semibold text-orange-300' : 'text-sub hover:text-ink'} ${v ? 'border-l border-line' : ''}`}
              >
                {t}
              </button>
            ))}
          </div>
            <SelectorX valor={conX} onChange={setConX} sinTitulo />
          </div>

          <div className="mt-3 grid gap-x-5 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            <FiltroDesplegable titulo="Locales" todos="Todos" opciones={TODOS_LOCALES.map((l) => ({ id: l, label: NOMBRE_LOCAL[l] ?? l }))} valor={locSel} onChange={setLocSel} />
            {FILTROS.map((f) => (
              <FiltroDesplegable key={f.k} titulo={f.titulo} opciones={opcionesDe(f.k)} valor={sel[f.k]} onChange={(s) => setSel((p) => ({ ...p, [f.k]: s }))} />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <button type="button" className="h-9 text-xs text-sky-400" onClick={() => { setSel(Object.fromEntries(FILTROS.map((f) => [f.k, new Set<string>()])) as Record<ClaveFiltro, Set<string>>); setLocSel(new Set()); setOrigen(''); setConX('') }}>
              Limpiar todos los filtros
            </button>
          </div>

          {foto && (
            <p className="mt-4 flex flex-wrap items-center gap-2 text-xs text-sub">
              <span className="rounded-full bg-sky-500/15 px-2 py-0.5 font-bold text-sky-300">
                {foto.en ? `Foto del stock ${new Date(foto.en).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}` : foto.leyendo ? 'Sacando la foto del stock…' : 'Sin foto del stock todavía'}
              </span>
              {foto.en ? 'Se renueva sola cada 15 minutos mientras se usa el reparto.' : foto.leyendo ? 'Tarda 1 o 2 minutos; mientras, elegí los filtros.' : 'La primera vez tarda 1 o 2 minutos.'}
              {foto.en && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-ink" title="Vuelve a leer el stock de todos los locales antes de armar (1 o 2 minutos)">
                  <input type="checkbox" className="h-3.5 w-3.5 accent-orange-500" checked={fotoNueva} onChange={(e) => setFotoNueva(e.target.checked)} /> Sacar una foto nueva al armar
                </label>
              )}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className={`text-xs ${motivoNoArmar ? 'text-red-300' : 'text-sub'}`}>
              {armando ? (
                <span className="inline-flex items-center gap-2 text-sky-300"><Loader2 size={14} className="animate-spin" aria-hidden /> Sacando la foto del stock y la venta de todos los locales… {esperando ? `${esperando} s` : ''} (1 o 2 minutos; después cada armado sale en segundos)</span>
              ) : (
                motivoNoArmar || `${localesElegidos.length} locales · venta del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`
              )}
            </p>
            <div className="flex gap-2">
              {armando && <button type="button" className={btn} onClick={() => { cancelado.current = true }}>Cancelar</button>}
              <button type="button" disabled={!!motivoNoArmar || armando || !opciones} onClick={() => void armar()} className="btn-press h-10 rounded-lg bg-orange-500 px-7 text-[15px] font-bold text-white transition hover:bg-orange-400 disabled:opacity-40">
                Armar
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ===================== PASO 2 ===================== */}
      {datos && (
        <>
          <p className="mb-2 flex flex-wrap items-center gap-2 text-xs text-sub">
            <span className="rounded-full bg-sky-500/15 px-2 py-0.5 font-bold text-sky-300">Foto {new Date(datos.foto_en ?? Date.now()).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</span>
            {resumenFiltro} · {modelo.current.length.toLocaleString('es-AR')} SKU · {locales.length} locales · venta del {fechaCorta(datos.desde)} al {fechaCorta(datos.hasta)}
          </p>
          <div className="mb-2 flex flex-wrap items-end gap-2">
            <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar artículo o descripción…" className="h-8 w-60 rounded-lg border border-line bg-surface2 px-2.5 text-xs text-ink" />
            {(['color', 'talle', 'grupo'] as const).map((k) => (
              <div key={k} className="w-40">
                <FiltroDesplegable
                  titulo={k[0].toUpperCase() + k.slice(1)}
                  todos="Todos"
                  opciones={valores(k).map((v) => ({ id: v, label: conNombre(k, v) }))}
                  valor={k === 'color' ? fColor : k === 'talle' ? fTalle : fGrupo}
                  onChange={k === 'color' ? setFColor : k === 'talle' ? setFTalle : setFGrupo}
                />
              </div>
            ))}
            <div className="inline-flex overflow-hidden rounded-lg border border-line2">
              {(['venta', 'codigo'] as const).map((o) => (
                <button key={o} type="button" onClick={() => setOrden(o)} className={`h-8 px-2.5 text-xs font-semibold ${orden === o ? 'bg-surface2 text-ink' : 'text-sub'}`}>{o === 'venta' ? 'Por venta' : 'Por código'}</button>
              ))}
            </div>
            <button type="button" className={btn} onClick={() => { if (historial.current.length) { const todo = historial.current.flat().reverse(); aplicar(todo, false); historial.current = []; futuro.current = [] } }}>Descartar cambios</button>
            <button type="button" className={btn} onClick={() => { if (!historial.current.length || confirm('Vas a perder lo que repartiste. ¿Seguro?')) { setDatos(null); setCompleta(false) } }}>
              <ArrowLeft size={13} aria-hidden /> Cambiar filtros
            </button>
          </div>
          <p className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-sub">
            <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-red-400/40 align-[-1px]" />vendió en el período</span>
            <span><b className="text-sky-400">🚚3</b> = le llegan 3 en tránsito (en 0: no es hueco, ya le llega; con stock va en la esquina)</span>
            <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-violet-400/50 align-[-1px]" />cambiada (<b className="text-green-300">+1</b> recibe · <b className="text-red-300">−2</b> dona)</span>
            <span>· tipeá el número · flechas / Enter / Tab · Shift+flechas = rango · Ctrl+C / Ctrl+V · Supr · Ctrl+Z · tocar el código = sugerencia · doble clic en el color = gráfico</span>
          </p>

          <div ref={zona} className={completa ? 'fixed inset-0 z-40 flex flex-col overflow-hidden p-3' : ''} style={completa ? { background: 'var(--paper)' } : undefined}>
            {completa && <p className="mb-2 text-[13px] font-bold text-ink">{resumenFiltro} · {modelo.current.length} SKU · venta del {fechaCorta(datos.desde)} al {fechaCorta(datos.hasta)}</p>}
            <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <label className={tilde}><input type="checkbox" className="h-4 w-4 accent-orange-500" checked={verTransporte} onChange={(e) => setVerTransporte(e.target.checked)} /> 🚚 Ver transporte</label>
              <label className={tilde}><input type="checkbox" className="h-4 w-4 accent-orange-500" checked={semaforo.on} onChange={(e) => setSemaforo((s) => ({ ...s, on: e.target.checked }))} /> 🚦 Días sin venta</label>
              {semaforo.on && (
                <span className="inline-flex flex-wrap items-center gap-1.5 text-sub">
                  {([['v', 'Verde', 'bg-green-600'], ['a', 'Amarillo', 'bg-amber-500'], ['r', 'Rojo', 'bg-red-600']] as const).map(([k, t, c]) => (
                    <label key={k} className="ml-1 inline-flex cursor-pointer items-center gap-1 font-semibold text-ink">
                      <input type="checkbox" className="h-3.5 w-3.5 accent-orange-500" checked={semaforo.colores[k]} onChange={(e) => setSemaforo((s) => ({ ...s, colores: { ...s.colores, [k]: e.target.checked } }))} />
                      <i className={`inline-block h-2.5 w-2.5 rounded-full ${c}`} />{t}
                      {k === 'v' && <> hasta <input type="number" min={1} value={semaforo.verde} onChange={(e) => setSemaforo((s) => ({ ...s, verde: Math.max(1, +e.target.value || 1) }))} className="h-6 w-12 rounded border border-line bg-surface2 px-1 text-ink" /> días</>}
                      {k === 'a' && <> hasta <input type="number" min={2} value={semaforo.amarillo} onChange={(e) => setSemaforo((s) => ({ ...s, amarillo: Math.max(2, +e.target.value || 2) }))} className="h-6 w-12 rounded border border-line bg-surface2 px-1 text-ink" /> días</>}
                      {k === 'r' && <span className="font-normal text-sub">más o nunca</span>}
                    </label>
                  ))}
                </span>
              )}
              <span className="ml-auto inline-flex overflow-hidden rounded-lg border border-line2" title="Ctrl+Z / Ctrl+Y">
                <button type="button" className="inline-flex h-8 items-center gap-1 px-2.5 font-semibold text-ink disabled:opacity-40" disabled={!historial.current.length} onClick={deshacer}><Undo2 size={13} aria-hidden /> Volver</button>
                <button type="button" className="inline-flex h-8 items-center gap-1 px-2.5 font-semibold text-ink disabled:opacity-40" disabled={!futuro.current.length} onClick={rehacer}><Redo2 size={13} aria-hidden /> Adelante</button>
              </span>
              <button type="button" disabled={!visibles.length} className={btn} onClick={() => void bajarExcelGrilla(visibles, locales, res)} title="Baja la tabla como se ve (filtros y orden) con el stock repartido, Rem. y la venta del período">
                <Download size={13} aria-hidden /> Exportar a Excel
              </button>
              <button type="button" className={btn} onClick={() => pantallaCompleta(!completa)}>
                {completa ? <><Minimize2 size={13} aria-hidden /> Salir de pantalla completa</> : <><Maximize2 size={13} aria-hidden /> Pantalla completa</>}
              </button>
            </div>

            {/* Filtros de la grilla (uno o varios de cada uno; la goma borra ese solo) */}
            <div className="mb-2 grid gap-x-3 gap-y-2 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_1.4fr_auto_auto] xl:items-end">
              <FiltroDesplegable titulo="Línea" opciones={opcionesGrilla.linea} valor={gLinea} onChange={setGLinea} />
              <FiltroDesplegable titulo="Familia" opciones={opcionesGrilla.flia} valor={gFlia} onChange={setGFlia} />
              <FiltroDesplegable titulo="Proveedor" opciones={opcionesGrilla.prov} valor={gProv} onChange={setGProv} todos="Todos" />
              <FiltroArticulos titulo="Artículos" valor={gArts} onChange={setGArts} sugerencias={opcionesGrilla.arts} placeholder="Buscar y elegir uno o varios" ancho="w-full" />
              <SelectorX valor={gX} onChange={setGX} />
              {(gLinea.size > 0 || gFlia.size > 0 || gProv.size > 0 || gArts.length > 0 || gX !== '') && (
                <button type="button" className="h-9 text-xs text-sky-400" onClick={() => { setGLinea(new Set()); setGFlia(new Set()); setGProv(new Set()); setGArts([]); setGX('') }}>
                  Limpiar
                </button>
              )}
            </div>

            {/* Sugerencia */}
            <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <label className={tilde} title="El stock ideal ordena: recibe primero el que más lejos está de su ideal y dona primero el que más le sobra.">
                <input type="checkbox" className="h-4 w-4 accent-orange-500" checked={opSug.segunIdeal} onChange={(e) => setOpSug((o) => ({ ...o, segunIdeal: e.target.checked }))} /> Según stock ideal
              </label>
              <span className="inline-flex items-center gap-2 rounded-lg border border-line px-2 py-1 text-sub">Donan:
                {([['donaMito', 'MITO'], ['donaIndo', 'Indo'], ['donaPolo', 'Polo']] as const).map(([k, t]) => (
                  <label key={k} className={tilde}><input type="checkbox" className="h-4 w-4 accent-orange-500" checked={opSug[k]} onChange={(e) => setOpSug((o) => ({ ...o, [k]: e.target.checked }))} /> {t}</label>
                ))}
              </span>
              <label className={tilde} title="Cada par local donante → local receptor tiene que sumar al menos esto (regla de la Cascada; MITO, Indo y Polo no cuentan). 1 = sin mínimo.">
                Mín. por envío <input type="number" min={1} max={10} value={opSug.minEnvio} onChange={(e) => setOpSug((o) => ({ ...o, minEnvio: Math.max(1, +e.target.value || 1) }))} className="h-7 w-12 rounded border border-line bg-surface2 px-1 text-ink" />
              </label>
              <label className={tilde} title="Apagado (como la Cascada): solo tapa huecos de talles que se vendieron en el período.">
                <input type="checkbox" className="h-4 w-4 accent-orange-500" checked={opSug.huecosSinVenta} onChange={(e) => setOpSug((o) => ({ ...o, huecosSinVenta: e.target.checked }))} /> Tapar huecos de talles sin venta
              </label>
              <label className={tilde} title="Si el local no tiene ningún talle de ese color, le manda la curva (1 por talle).">
                <input type="checkbox" className="h-4 w-4 accent-orange-500" checked={opSug.abrirColores} onChange={(e) => setOpSug((o) => ({ ...o, abrirColores: e.target.checked }))} /> Abrir colores que el local no tiene
              </label>
              <button type="button" disabled={!artSel} onClick={hacerSugerencia} className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-br from-orange-500 to-purple-500 px-3 font-bold text-white disabled:from-slate-600 disabled:to-slate-600 disabled:opacity-50" title={artSel ? `Repartir ${artSel.art} color ${artSel.col} cubriendo venta y huecos` : 'Tocá un código para habilitarlo'}>
                <Sparkles size={13} aria-hidden /> Sugerencia{artSel ? ` ${artSel.art} · color ${artSel.col}` : ''}
              </button>
            </div>

            {sugerencia && <CartelSugerencia s={sugerencia} op={opSug} onCerrar={() => setSugerencia(null)} />}

            {verTransporte && (
              <div className="mb-2 rounded-xl border border-line bg-surface px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <b className="text-ink">Locales por los que todavía tienen que pasar hoy</b>
                  <span className="inline-flex items-center gap-1 text-sub"><i className="inline-block h-3 w-3 rounded-sm bg-yellow-500/60" />Master</span>
                  <span className="inline-flex items-center gap-1 text-sub"><i className="inline-block h-3 w-3 rounded-sm bg-pink-500/60" />Mercedes</span>
                  <span className="inline-flex items-center gap-1 text-sub"><i className="inline-block h-3 w-3 rounded-sm" style={{ background: 'linear-gradient(135deg,#eab308 50%,#ec4899 50%)' }} />los dos</span>
                  <span className="text-sub/70">· se marcan en la línea donde está el mouse</span>
                </div>
                {!rutas.length && <p className="mt-1 text-sub">Sin datos del Tracking de hoy.</p>}
                {rutas.map((r) => {
                  const merc = /mercedes/i.test(r.vehiculo)
                  const min = r.ultima_at ? Math.round((Date.now() - new Date(r.ultima_at).getTime()) / 60000) : null
                  return (
                    <div key={r.vehiculo} className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex min-w-[150px] items-center gap-1.5 font-bold text-ink">
                        <i className={`inline-block h-3 w-3 rounded-sm ${merc ? 'bg-pink-500/60' : 'bg-yellow-500/60'}`} />
                        {r.vehiculo.replace(/\s*TRANSPORTE\s*/i, '')}
                        <span className="rounded-full bg-sky-500/15 px-1.5 py-0.5 text-[10.5px] text-sky-300">{min == null ? 'sin señal hoy' : min <= 15 ? `señal hace ${min} min` : `sin señal hace ${min >= 60 ? Math.round(min / 60) + ' h' : min + ' min'}`}</span>
                      </span>
                      {r.pendientes.length ? r.pendientes.map((p, i) => (
                        <span key={p.base_id} className="inline-flex items-center gap-1">
                          {i > 0 && <span className="text-sub">›</span>}
                          <span className={`rounded-full border px-2 py-0.5 font-semibold text-white ${merc ? 'border-pink-500 bg-pink-500/50' : 'border-yellow-500 bg-yellow-500/50'}`}>
                            {BASE_TRACKING[p.base_id] ?? p.base_id}
                            {p.hora_limite && <small className="ml-1 font-normal opacity-80">{p.hora_limite}</small>}
                            {!locales.includes(BASE_TRACKING[p.base_id] ?? p.base_id) && <small className="ml-1 font-normal opacity-80">(no está en el reparto)</small>}
                          </span>
                        </span>
                      )) : <span className="text-sub">ya pasó por todos los locales de hoy</span>}
                    </div>
                  )
                })}
              </div>
            )}

            <GrillaReparto
              filas={visibles}
              locales={locales}
              resumen={res}
              version={version}
              onCambios={onCambios}
              onDeshacer={deshacer}
              onRehacer={rehacer}
              faltaPasar={faltaPasar}
              semaforo={semaforo}
              artSel={artSel}
              onElegirArt={(a, c) => setArtSel((s) => (s && s.art === a && s.col === c ? null : { art: a, col: c }))}
              onGrafico={(a, c) => setGrafico({ art: a, col: c })}
              completa={completa}
            />
            {grafico && <GraficoStockVenta {...grafico} filas={modelo.current} locales={locales} desde={datos.desde} hasta={datos.hasta} onCerrar={() => setGrafico(null)} />}
          </div>

          {/* ===================== PASO 3 ===================== */}
          <div className="mt-4 grid gap-4 pb-8 xl:grid-cols-[1.2fr_.8fr]">
            <div className="space-y-4">
              <section className="rounded-2xl border border-line bg-surface p-4">
                <h2 className="text-[15px] font-bold text-ink">Movimientos que salen del reparto</h2>
                <p className="text-xs text-sub">Lo que bajó en un local va a donde subió. Lo que sale de MITO va a Dragon como pedido de venta al local. Lo que un local le da a MITO va en el lote y, si es para un cliente, también como pedido de venta de MITO a ese cliente.</p>
                <div className="my-3 flex flex-wrap gap-2">
                  {[
                    [movimientos.length, 'renglones'],
                    [movimientos.reduce((a, m) => a + m.cantidad, 0), 'unidades'],
                    [movsMito.reduce((a, m) => a + m.cantidad, 0), 'unid. MITO → locales'],
                    [movsAMito.reduce((a, m) => a + m.cantidad, 0), 'unid. locales → MITO'],
                  ].map(([v, t]) => (
                    <div key={t as string} className="min-w-[110px] rounded-xl border border-line px-3 py-2">
                      <b className="block font-display text-xl text-ink">{v}</b>
                      <span className="text-[11.5px] text-sub">{t}</span>
                    </div>
                  ))}
                </div>
                {negativos > 0 && <p className="mb-2 rounded-lg border border-red-500/40 bg-red-500/10 p-2 text-xs text-red-200">⚠ {negativos} SKU con Rem. negativo (repartiste más de lo que hay). No se puede cargar hasta corregirlo.</p>}
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="text-left text-[10.5px] uppercase tracking-wider text-sub/70">
                      <tr><th className="py-1">Artículo</th><th>Color</th><th>Talle</th><th>Origen → destino</th><th className="text-right">Unid.</th></tr>
                    </thead>
                    <tbody>
                      {movimientos.slice(0, 400).map((m, i) => (
                        <tr key={i} className="border-t border-line text-ink">
                          <td className="py-1">{m.articulo}</td><td>{m.color}</td><td>{m.talle}</td>
                          <td>
                            <b>{CORTO[m.desde] ?? m.desde}</b> <span className="text-sub">→</span> <b>{CORTO[m.hacia] ?? m.hacia}</b>
                            {esDeMito(m) && <span className="ml-1.5 rounded bg-sky-500/15 px-1 text-[10px] font-semibold text-sky-300">pedido de venta</span>}
                            {esAMito(m) && (
                              <span className="ml-1.5 rounded bg-violet-500/15 px-1 text-[10px] font-semibold text-violet-300">
                                {destinoMito === 'depo' ? 'lote · a MITO depósito' : destinoMito === 'cli' ? `lote · para ${clienteSel?.codigo ?? 'cliente'}` : 'lote · elegí destino'}
                              </span>
                            )}
                          </td>
                          <td className="text-right">{m.cantidad}</td>
                        </tr>
                      ))}
                      {!movimientos.length && <tr><td colSpan={5} className="py-2 text-sub">Todavía no moviste nada. Bajá el número en un local y subilo en otro, o usá la Sugerencia.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* lo que los locales le dan a MITO */}
              <section className="rounded-2xl border border-violet-400/40 bg-surface p-4">
                <h2 className="text-[15px] font-bold text-ink">Lo que los locales le dan a MITO</h2>
                <p className="text-xs text-sub">Los locales lo despachan a MITO en el lote. Decí para qué es: si es para un cliente, se carga además un pedido de venta de MITO a ese cliente.</p>
                {!movsAMito.length ? (
                  <p className="mt-2 rounded-lg border border-line bg-surface2 p-2 text-xs text-sub">Ningún local le da nada a MITO en este reparto. Para eso, bajá unidades en un local y subilas en la columna MITO.</p>
                ) : (
                  <>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {aMitoPorLocal.map(([l, u]) => (
                        <span key={l} className="rounded-lg border border-line px-2.5 py-1 text-xs text-ink">desde <b>{CORTO[l] ?? l}</b> <span className="text-sub">{u} unid.</span></span>
                      ))}
                    </div>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {([
                        ['depo', '🏬 A MITO depósito', 'Queda en el stock de MITO. Solo va en el lote, sin ningún pedido de venta en Dragon.'],
                        ['cli', '🧾 A un cliente', 'MITO lo recibe y se lo vende a un cliente: se carga un pedido de venta en MITO.'],
                      ] as const).map(([v, t, d]) => (
                        <label key={v} className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 ${destinoMito === v ? 'border-violet-400/70 bg-violet-500/10' : 'border-line'}`}>
                          <input type="radio" name="destino-mito" checked={destinoMito === v} onChange={() => setDestinoMito(v)} className="mt-1 accent-violet-400" />
                          <span><b className="block text-sm text-ink">{t}</b><span className="text-xs text-sub">{d}</span></span>
                        </label>
                      ))}
                    </div>
                    {destinoMito === 'cli' && (
                      <div className="mt-3 space-y-3">
                        <div className="flex flex-wrap items-end gap-3">
                          <label className="text-[11px] font-medium uppercase tracking-wider text-sub/80">
                            Motivo <span className="normal-case tracking-normal">(de Dragon)</span>
                            <SelectBuscable valor={motivoCli} onChange={setMotivoCli} vacio="— elegir —" opciones={(motivos ?? []).map((m) => m.cod)} />
                          </label>
                          {!clienteSel && (
                            <div className="relative min-w-[260px] flex-1">
                              <span className="text-[11px] font-medium uppercase tracking-wider text-sub/80">Cliente <span className="normal-case tracking-normal">(uno solo)</span></span>
                              <input
                                value={busqCli}
                                onChange={(e) => { setBusqCli(e.target.value); setListaCliAbierta(true) }}
                                onFocus={() => setListaCliAbierta(true)}
                                onBlur={() => setTimeout(() => setListaCliAbierta(false), 150)}
                                placeholder="Buscar cliente de Dragon por código o nombre…"
                                className="mt-1 block h-9 w-full rounded-lg border border-line bg-surface2 px-2.5 text-sm text-ink"
                              />
                              {listaCliAbierta && busqCli.trim().length >= 2 && (
                                <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-lg border border-line bg-[#14141c] shadow-2xl">
                                  {buscandoCli && !resCli.length && <p className="px-3 py-2 text-xs text-sub">Buscando…</p>}
                                  {!buscandoCli && !resCli.length && <p className="px-3 py-2 text-xs text-sub">Sin resultados</p>}
                                  {resCli.map((c) => (
                                    <button
                                      key={c.codigo}
                                      type="button"
                                      onMouseDown={(e) => { e.preventDefault(); setClienteSel(c); setBusqCli(''); setListaCliAbierta(false) }}
                                      className="block w-full border-t border-line px-3 py-2 text-left text-sm text-ink first:border-t-0 hover:bg-violet-500/15"
                                    >
                                      <b className="mr-1.5 text-violet-300">{c.codigo}</b>{c.nombre}
                                      <span className="ml-2 text-xs text-sub">{c.lista || 'sin lista'}</span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                        {clienteSel && (
                          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-xl border border-violet-400/45 bg-violet-500/10 px-3 py-2 text-[13px]">
                            <b className="text-ink">{clienteSel.codigo} · {clienteSel.nombre}</b>
                            <span className="text-sub">Lista <b className="text-ink">{clienteSel.lista || '— (usa la de su último pedido, si no LISTA2)'}</b></span>
                            {clienteSel.cuit && <span className="text-sub">CUIT <b className="text-ink">{clienteSel.cuit}</b></span>}
                            {clienteSel.cond && <span className="text-sub">Condición <b className="text-ink">{clienteSel.cond}</b></span>}
                            <button type="button" onClick={() => setClienteSel(null)} className={btn + ' ml-auto h-7'}>Cambiar</button>
                            <span className="w-full text-xs text-sub">Datos del cliente en Dragon: el pedido toma su lista de precios.</span>
                          </div>
                        )}
                        <label className="block text-[11px] font-medium uppercase tracking-wider text-sub/80">
                          Observación del pedido de venta <span className="normal-case tracking-normal">(la ve Dragon · no se carga dos veces la misma)</span>
                          <input value={obsCli} maxLength={250} onChange={(e) => { obsCliEditada.current = true; setObsCli(e.target.value) }} className="mt-1 block h-9 w-full rounded-lg border border-line bg-surface2 px-2.5 text-sm normal-case tracking-normal text-ink" />
                        </label>
                      </div>
                    )}
                  </>
                )}
              </section>

              {/* lo que MITO le da a los locales */}
              <section className="rounded-2xl border border-sky-500/30 bg-surface p-4">
                <h2 className="text-[15px] font-bold text-ink">Pedidos de venta de MITO a los locales</h2>
                <p className="text-xs text-sub">
                  Lo que MITO le da a cada local se carga en Dragon como un pedido de venta por local, como la Repo diaria (cliente = el del local, lista = la de su último pedido VTD, el precio lo pone Dragon).
                </p>
                {!movsMito.length ? (
                  <p className="mt-2 rounded-lg border border-line bg-surface2 p-2 text-xs text-sub">Todavía no hay nada que salga de MITO. Subí unidades en un local tomándolas de MITO y acá se arma un pedido de venta por local.</p>
                ) : (
                  <>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {mitoPorLocal.map(([l, u]) => (
                        <span key={l} className="rounded-lg border border-line px-2.5 py-1 text-xs text-ink"><b>{l}</b> <span className="text-sub">{u} unid.</span></span>
                      ))}
                    </div>
                    <div className="mt-3 flex flex-wrap items-end gap-3">
                      <label className="text-[11px] font-medium uppercase tracking-wider text-sub/80">
                        Motivo
                        <SelectBuscable valor={motivo} onChange={setMotivo} opciones={(motivos ?? [{ cod: 'RPC', pedidos: 0 }]).map((m) => m.cod)} />
                      </label>
                      <label className="min-w-[260px] flex-1 text-[11px] font-medium uppercase tracking-wider text-sub/80">
                        Observación del pedido <span className="normal-case tracking-normal">(la ve Dragon · no se carga dos veces la misma)</span>
                        <input value={obsDragon} maxLength={250} onChange={(e) => setObsDragon(e.target.value)} className="mt-1 block h-9 w-full rounded-lg border border-line bg-surface2 px-2.5 text-sm normal-case tracking-normal text-ink" />
                      </label>
                    </div>
                  </>
                )}
              </section>
            </div>

            <section className="h-fit rounded-2xl border border-lime-400/40 bg-surface p-4">
              <h2 className="text-[15px] font-bold text-ink">Cargar</h2>
              <label className="mt-2 block text-[11px] font-medium uppercase tracking-wider text-sub/80">
                Nombre del lote
                <input value={nombreLote} onChange={(e) => setNombreLote(e.target.value)} className="mt-1 block h-9 w-full rounded-lg border border-line bg-surface2 px-2.5 text-sm normal-case tracking-normal text-ink" />
              </label>
              <label className="mt-3 block text-[11px] font-medium uppercase tracking-wider text-sub/80">
                Observación del lote <span className="normal-case tracking-normal">(opcional · la ven los locales y la copian en el remito)</span>
                <textarea
                  value={obs}
                  maxLength={300}
                  rows={3}
                  onChange={(e) => { obsLoteEditada.current = true; setObs(e.target.value) }}
                  placeholder="Ej.: buzos W26 para reforzar locales del centro antes del finde"
                  className={`mt-1 block w-full rounded-lg border bg-surface2 px-2.5 py-2 text-sm normal-case tracking-normal text-ink ${obsLoteAuto && obs === obsLoteAuto ? 'border-violet-400/60' : 'border-line'}`}
                />
              </label>
              <p className="flex justify-between text-[11px] text-sub">
                <span>{obsLoteEditada.current ? 'La editaste a mano: ya no se completa sola.' : 'Si es para un cliente, se completa sola.'}</span>
                <span>{obs.length}/300</span>
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={faltaCargar.length > 0 || cargandoTodo}
                  onClick={() => void cargarTodo()}
                  className="btn-press inline-flex h-11 items-center gap-2 rounded-lg border border-lime-400/60 bg-lime-400/20 px-4 text-[15px] font-semibold text-lime-100 disabled:opacity-40"
                >
                  {cargandoTodo ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Check size={16} aria-hidden />} Cargar todo
                </button>
                <button type="button" disabled={!movimientos.length} onClick={() => void bajarExcelRemitos(movimientos, locales)} className={btn + ' h-11'}>
                  <Download size={13} aria-hidden /> Excel de remitos
                </button>
              </div>
              {movimientos.length > 0 && faltaCargar.map((f) => <p key={f} className="mt-2 rounded-lg border border-amber-400/40 bg-amber-400/10 p-2 text-xs text-amber-200">{f}</p>)}
              {resultado && <p className="mt-3 rounded-lg border border-amber-400/40 bg-amber-400/10 p-2 text-sm text-amber-200">{resultado}</p>}

              {/* qué hace y cómo va */}
              <ul className="mt-3 space-y-1.5">
                {(() => {
                  const dl = estDragon?.locales ?? []
                  const loc = dl.filter((l) => l.tipo !== 'cliente')
                  const cl = dl.find((l) => l.tipo === 'cliente')
                  const txtEstado = (l: (typeof dl)[number]) =>
                    ({ pendiente: 'Se carga', ya_estaba: `Ya estaba (N° ${l.numero})`, cargando: 'Cargando…', cargado: `✓ N° ${l.numero}`, en_seco: '✓ Armado (en seco)', error: `✕ ${l.error}` })[l.estado]
                  const filas: { t: string; d: string; va: boolean; res: string; est: string }[] = [
                    {
                      t: 'Lote en Transferencias',
                      d: movsLote.length ? `${movsLote.length} renglones · ${movsLote.reduce((a, m) => a + m.cantidad, 0)} unid.${movsAMito.length ? ' (incluye locales → MITO)' : ''}` : 'No hay nada entre locales',
                      va: movsLote.length > 0,
                      res: pasoLote?.txt ?? (movsLote.length ? 'Se carga' : '—'),
                      est: pasoLote?.estado ?? '',
                    },
                    {
                      t: 'Pedidos de venta MITO → locales',
                      d: movsMito.length ? `${mitoPorLocal.length} pedido${mitoPorLocal.length === 1 ? '' : 's'} · ${movsMito.reduce((a, m) => a + m.cantidad, 0)} unid.` : 'No sale nada de MITO',
                      va: movsMito.length > 0,
                      res: loc.length ? loc.map((l) => `${l.local}: ${txtEstado(l)}`).join(' · ') : movsMito.length ? 'Se carga' : '—',
                      est: loc.some((l) => l.estado === 'error') ? 'error' : loc.some((l) => l.estado === 'cargando' || l.estado === 'pendiente') && estDragon?.en_curso ? 'run' : loc.length && loc.every((l) => ['cargado', 'en_seco', 'ya_estaba'].includes(l.estado)) ? 'ok' : '',
                    },
                    {
                      t: 'Pedido de venta MITO → cliente',
                      d: vaPedidoCliente
                        ? `${clienteSel ? `${clienteSel.codigo} ${clienteSel.nombre}` : 'cliente sin elegir'} · ${movsAMito.reduce((a, m) => a + m.cantidad, 0)} unid.`
                        : destinoMito === 'depo' && movsAMito.length ? 'No se genera ningún pedido de venta: queda en MITO depósito' : 'Ningún local le da nada a un cliente',
                      va: vaPedidoCliente,
                      res: cl ? `${txtEstado(cl)}${cl.lista ? ` · ${cl.lista}` : ''}` : vaPedidoCliente ? 'Se carga' : '—',
                      est: !cl ? '' : cl.estado === 'error' ? 'error' : cl.estado === 'cargando' || (cl.estado === 'pendiente' && estDragon?.en_curso) ? 'run' : ['cargado', 'en_seco', 'ya_estaba'].includes(cl.estado) ? 'ok' : '',
                    },
                  ]
                  return filas.map((f, i) => (
                    <li key={f.t} className={`flex items-start gap-2.5 rounded-lg border border-line px-2.5 py-2 text-[13px] ${f.va ? '' : 'opacity-50'}`}>
                      <span className={`grid h-5 w-5 flex-none place-items-center rounded-full text-[11px] font-bold ${f.est === 'ok' ? 'bg-lime-400/20 text-lime-300' : f.est === 'error' ? 'bg-red-500/20 text-red-300' : f.est === 'run' ? 'bg-sky-400/20 text-sky-300' : 'bg-surface2 text-sub'}`}>
                        {f.est === 'ok' ? <Check size={12} aria-hidden /> : f.est === 'error' ? <X size={12} aria-hidden /> : f.est === 'run' ? <Loader2 size={12} className="animate-spin" aria-hidden /> : i + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <b className="block text-ink">{f.t}</b>
                        <span className="text-xs text-sub">{f.d}</span>
                        {f.va && <span className={`block text-xs ${f.est === 'ok' ? 'text-lime-300' : f.est === 'error' ? 'text-red-300' : 'text-sub'}`}>{f.res}</span>}
                      </span>
                    </li>
                  ))
                })()}
              </ul>
              {estDragon?.en_seco && <p className="mt-2 rounded bg-amber-500/20 px-2 py-1 text-xs text-amber-200">EN SECO: no llama a Dragon</p>}
              {errDragon && <p className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 p-2 text-sm text-red-200">✕ {errDragon}</p>}
              <ol className="ml-4 mt-3 list-decimal space-y-1 text-xs text-sub">
                <li>El lote: origen = el que bajó, destino = el que subió (los locales le mandan a MITO). A los locales origen les suena la campana; si sale o llega a DEPO, avisa a Depósito Indo.</li>
                <li>No se repite nada: el mismo nombre de lote en 7 días no crea otro, y en Dragon no se carga dos veces un pedido con la misma observación. Si algo falla, tocá de nuevo «Cargar todo» y sigue con lo que faltó.</li>
              </ol>
            </section>
          </div>
        </>
      )}
    </Layout>
  )
}

/** Línea del artículo con X o sin X (uno a la vez); «Todos» = sin filtro. */
function SelectorX({ valor, onChange, sinTitulo }: { valor: FiltroX; onChange: (v: FiltroX) => void; sinTitulo?: boolean }) {
  return (
    <div>
      {!sinTitulo && (
        <div className="mb-1 flex h-4 items-center justify-between gap-2">
          <p className="text-[11px] font-medium uppercase tracking-wider text-sub/80">Línea</p>
          {valor && <Goma titulo="Línea con X" onClick={() => onChange('')} />}
        </div>
      )}
      <div className="inline-flex overflow-hidden rounded-lg border border-line" role="radiogroup" aria-label="Línea del artículo con X o sin X">
        {sinTitulo && <span className="inline-flex h-9 items-center border-r border-line px-2.5 text-[11px] text-sub">Línea</span>}
        {([['', 'Todos'], ['CON', 'Con X'], ['SIN', 'Sin X']] as [FiltroX, string][]).map(([v, t], i) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={valor === v}
            onClick={() => onChange(v)}
            title={v === 'CON' ? 'Solo los artículos cuya línea tiene una X (X, XG, XU60, W50OFF-XG…)' : v === 'SIN' ? 'Solo los artículos cuya línea no tiene X' : undefined}
            className={`h-9 px-3.5 text-xs ${valor === v ? 'bg-orange-500/15 font-semibold text-orange-300' : 'text-sub hover:text-ink'} ${i ? 'border-l border-line' : ''}`}
          >
            {t}
          </button>
        ))}
      </div>
    </div>
  )
}

function CartelSugerencia({ s, op, onCerrar }: { s: ResultadoSugerencia & { art: string; col: string }; op: OpcionesSugerencia; onCerrar: () => void }) {
  const sinCub = s.sinCubrir.restriccion + s.sinCubrir.sin_donante
  const apagado = (on: boolean, n: number) => (on ? n : 'apagado')
  return (
    <div className="mb-2 rounded-xl border border-purple-500/40 bg-purple-500/10 px-3 py-2 text-[12.5px] text-ink">
      {s.total ? (
        <>
          <p>✨ <b className="text-purple-200">Sugerencia {s.art} · color {s.col}</b>: {s.total} unidades.{s.yaCubre ? <span className="text-sub"> ({s.yaCubre} de la venta ya la cubre el stock o el tránsito de cada local: no se mandan)</span> : null}</p>
          <p>
            <b>Repo MITO</b> {s.usaMito ? s.repo + (s.deMito ? '' : ' (no es de MOCF/MOZH/MOFR: MITO no repone)') : 'apagado'} · <b>Cascada</b>: Indo {apagado(s.principales.includes('DEPO'), s.indo)} · Polo {apagado(s.principales.includes('POLO52'), s.polo)} · locales {s.locales} · huecos {s.huecos}{s.abre ? ` · abrir colores ${s.abre}` : ''}.
          </p>
        </>
      ) : (
        <p>
          ✨ <b className="text-purple-200">{s.art} · color {s.col}</b>: no se mandó nada.{' '}
          {s.descartadas ? (
            <span className="text-amber-200">Había {s.descartadas} unidades pero salían de locales con menos de {op.minEnvio} por envío y se descartaron: bajá «Mín. por envío» a 1{!s.usaMito && !s.principales.length ? ' o prendé MITO / Indo / Polo' : ''}.</span>
          ) : s.huecosPendientes || sinCub ? (
            <span className="text-amber-200">Hay {s.huecosPendientes ? `${s.huecosPendientes} huecos` : ''}{s.huecosPendientes && sinCub ? ' y ' : ''}{sinCub ? `${sinCub} de venta` : ''} sin tapar porque nadie tiene de sobra de esos talles{!s.usaMito && !s.principales.length ? ' (MITO, Indo y Polo están apagados)' : ''}.</span>
          ) : (
            'No queda venta sin cubrir ni huecos para tapar.'
          )}
        </p>
      )}
      {s.total > 0 && s.descartadas > 0 && <p className="text-amber-200">Descartadas {s.descartadas} por el mínimo de {op.minEnvio} por envío entre locales (bajalo a 1 para mandarlas).</p>}
      {s.total > 0 && sinCub > 0 && <p className="text-red-300">Venta sin cubrir {sinCub}: restricción de proveedor {s.sinCubrir.restriccion} · sin stock de dónde sacar {s.sinCubrir.sin_donante}.</p>}
      {op.segunIdeal && s.total > 0 && <p className="text-sub">Según stock ideal: recibe primero el que más le falta; dona primero el que más le sobra (se queda con lo que vendió, mínimo 1).</p>}
      {Object.keys(s.noRecibenHuecos).length > 0 && <p className="text-sub">{Object.entries(s.noRecibenHuecos).map(([l, t]) => `${l} no recibe huecos (regla de la Cascada): quedó sin ${t.join(', ')}`).join(' · ')}.</p>}
      {s.huecosSinVentaPosibles > 0 && <p className="text-amber-200">Quedan {s.huecosSinVentaPosibles} huecos en talles que nadie vendió en el período ({s.tallesSinVenta.join(', ')}): prendé «Tapar huecos de talles sin venta» para completarlos.</p>}
      <p className="text-sub">
        {s.total ? 'Revisalo en la grilla (celdas en violeta); «Volver» la deshace entera. ' : ''}
        <button type="button" onClick={onCerrar} className="text-sky-400">Ocultar</button>
      </p>
    </div>
  )
}
