import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Loader2, RefreshCw, Save, Undo2, Trash2, ArrowLeftRight, CheckCircle2, AlertTriangle, Crosshair, LayoutGrid, X, ZoomIn, ZoomOut, ScanFace, Upload, Pencil, Check } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import { supabase } from '@/lib/supabase'
import { ErrorVideo, pedirPase, urlCanal, urlFoto } from '@/lib/videoContador'

/**
 * Editor de calibración de una cámara del contador (IA Cámaras → Calibrar).
 * Se dibuja sobre una foto LIMPIA que da la PC contadora (pase temporal con permiso de gestión)
 * (contador-camaras/vista.py, /foto?limpia=1). Al guardar va a
 * contador_config; la PC la recibe con su próximo envío y la aplica sin reiniciar.
 * Coordenadas normalizadas 0..1 (las mismas que usa contador.py / calibrar.py).
 * Zoom: recuadro [x1,y1,x2,y2] sobre la imagen ENTERA del DVR; las zonas son relativas a ese recuadro
 * (la PC recorta antes de detectar). Por eso la foto se pide entera y el recorte se hace acá con CSS.
 */

type Punto = [number, number]
type Capa = 'zona_exterior' | 'zona_interior' | 'zona_a' | 'zona_b' | 'linea'
type Herramienta = Capa | 'credencial' | 'zoom'
interface Ventana { x0: number; y0: number; w: number; h: number }
const ENTERA: Ventana = { x0: 0, y0: 0, w: 1, h: 1 }
const CAPAS_PUNTOS: Capa[] = ['zona_exterior', 'zona_interior', 'zona_a', 'zona_b', 'linea']

interface Empleados { activo: boolean; hsv_min: number[]; hsv_max: number[]; frac_min?: number }
interface Calibracion {
  modo: 'zonas' | 'linea' | null
  zona_exterior: Punto[] | null
  zona_interior: Punto[] | null
  zona_a: Punto[] | null
  zona_b: Punto[] | null
  linea: Punto[] | null
  invertir: boolean
  punto: 'pie' | 'centro'
  empleados: Empleados | null
  canal?: number | null
  stream?: 'principal' | 'secundario'
  zoom?: number[] | null
  fps?: number | null
  deteccion?: 'precisa' | 'rapida' | null
}
interface CamEstado { nombre: string; ok: boolean; fps?: number; error: string | null; vista_base?: string | null; calibracion?: Partial<Calibracion>; config_version?: string | null; canales?: number; kbps?: number | null; resolucion?: string }


const CAPAS: { id: Capa; label: string; color: string; ayuda: string }[] = [
  { id: 'zona_exterior', label: 'Afuera (roja)', color: '#ef4444', ayuda: 'Pasillo / vereda justo antes de la puerta.' },
  { id: 'zona_interior', label: 'Adentro (azul)', color: '#3b82f6', ayuda: 'Piso del local pasando la puerta. Dejá una franja libre entre las dos zonas (la puerta).' },
  { id: 'zona_a', label: 'Transeúntes A', color: '#f59e0b', ayuda: 'Vereda/pasillo, de un lado de la puerta.' },
  { id: 'zona_b', label: 'Transeúntes B', color: '#22d3ee', ayuda: 'Vereda/pasillo, del otro lado de la puerta.' },
  { id: 'linea', label: 'Línea', color: '#facc15', ayuda: 'Dos clics sobre el piso, de un marco de la puerta al otro. La flecha verde apunta hacia ADENTRO.' },
]
const VACIA: Calibracion = {
  modo: 'zonas', zona_exterior: null, zona_interior: null, zona_a: null, zona_b: null, linea: null,
  invertir: false, punto: 'pie', empleados: null,
}

const k = (v: unknown) => v !== undefined

/** Zoom guardado -> ventana (mismas reglas que contador.py: menos de 10% se ignora). */
function ventanaZoom(z: number[] | null | undefined): Ventana {
  if (!z || z.length !== 4) return ENTERA
  const c = (v: number) => Math.min(1, Math.max(0, v))
  const [x0, x1] = [c(z[0]), c(z[2])].sort((a, b) => a - b), [y0, y1] = [c(z[1]), c(z[3])].sort((a, b) => a - b)
  return x1 - x0 < 0.1 || y1 - y0 < 0.1 ? ENTERA : { x0, y0, w: x1 - x0, h: y1 - y0 }
}
/** Punto relativo a la ventana `de` -> relativo a la ventana `a`. */
const pasar = ([x, y]: Punto, de: Ventana, a: Ventana, recortar = false): Punto => {
  let nx = (de.x0 + x * de.w - a.x0) / a.w, ny = (de.y0 + y * de.h - a.y0) / a.h
  if (recortar) { nx = Math.min(1, Math.max(0, nx)); ny = Math.min(1, Math.max(0, ny)) }
  return [Math.round(nx * 10000) / 10000, Math.round(ny * 10000) / 10000]
}

function sb() {
  if (!supabase) throw new Error('Supabase no está configurado.')
  return supabase
}

/** RGB -> HSV con la misma escala que OpenCV (H 0-179, S y V 0-255). */
function hsvOpenCv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  let h = 0
  if (d) {
    if (max === r) h = 60 * (((g - b) / d) % 6)
    else if (max === g) h = 60 * ((b - r) / d + 2)
    else h = 60 * ((r - g) / d + 4)
  }
  if (h < 0) h += 360
  return [Math.round(h / 2), max ? Math.round((255 * d) / max) : 0, max]
}

const percentil = (v: number[], p: number) => {
  const o = [...v].sort((a, b) => a - b)
  return o[Math.min(o.length - 1, Math.max(0, Math.round((p / 100) * (o.length - 1))))]
}

export default function CalibrarCamara() {
  const [params] = useSearchParams()
  const dispId = params.get('disp') ?? ''
  const camNombre = params.get('cam') ?? ''
  const esNueva = params.get('nueva') === '1'

  const [local, setLocal] = useState('')
  const [cam, setCam] = useState<CamEstado | null>(null)
  const [base, setBase] = useState<CamEstado | null>(null) // cámara del mismo DVR para pedir fotos de canales
  const [elegirCanal, setElegirCanal] = useState(false)
  const [pase, setPase] = useState<string | null>(null)
  const [caras, setCaras] = useState(false)
  const [marcando, setMarcando] = useState(false) // pase temporal (alcance gestión) para fotos de la PC contadora
  const [cal, setCal] = useState<Calibracion>(VACIA)
  const [historial, setHistorial] = useState<Calibracion[]>([])
  const [herr, setHerr] = useState<Herramienta>('zona_exterior')
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [foto, setFoto] = useState<{ n: number; estado: 'cargando' | 'ok' | 'error' }>({ n: 0, estado: 'cargando' })
  const [tam, setTam] = useState<{ w: number; h: number }>({ w: 1280, h: 720 })
  const [guardado, setGuardado] = useState<{ version: string; aplicado: boolean } | null>(null)
  const [guardando, setGuardando] = useState(false)
  const img = useRef<HTMLImageElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const arrastre = useRef<{ capa: Capa; i: number } | null>(null)
  const rect = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const [rectVis, setRectVis] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)

  const leerDispositivo = useCallback(async () => {
    const { data, error: err } = await sb().from('contador_dispositivos').select('local,estado').eq('id', dispId).maybeSingle()
    if (err || !data) throw new Error(err?.message ?? 'No se encontró la PC contadora.')
    const todas = (data.estado as { camaras?: CamEstado[] } | null)?.camaras ?? []
    const c = todas.find((x) => x.nombre === camNombre) ?? null
    return { local: data.local as string, cam: c, base: c ?? todas[0] ?? null }
  }, [dispId, camNombre])

  useEffect(() => {
    void (async () => {
      try {
        const [{ local: l, cam: c, base: b }, guardada] = await Promise.all([
          leerDispositivo(),
          sb().from('contador_config').select('config').eq('dispositivo_id', dispId).eq('camara', camNombre).maybeSingle(),
        ])
        setLocal(l)
        setCam(c)
        setBase(b)
        // lo que reporta la PC (incluye el canal real) + lo guardado en el hub encima
        const inicial = { ...(c?.calibracion ?? {}), ...((guardada.data?.config as Partial<Calibracion> | undefined) ?? {}) }
        setCal({ ...VACIA, ...Object.fromEntries(Object.entries(inicial).filter(([, v]) => v !== undefined && k(v))) } as Calibracion)
        if (!b) setError('La PC de este local todavía no informó al hub. Revisá que el contador esté corriendo.')
        else if (!c && !esNueva) setError('Esta cámara todavía no informó al hub. Revisá que el contador esté corriendo en la PC contadora.')
        if (esNueva && !c) setElegirCanal(true)
      } catch (e) {
        setError((e as Error).message)
      } finally {
        setCargando(false)
      }
    })()
  }, [leerDispositivo, dispId, camNombre, esNueva])

  useEffect(() => {
    if (!base?.vista_base) return
    pedirPase(base.vista_base, base.nombre, 'gestion')
      .then(setPase)
      .catch((e: unknown) => setError(e instanceof ErrorVideo ? e.message : 'No se pudo conectar con la PC contadora.'))
  }, [base?.vista_base, base?.nombre])

  // Después de guardar: esperar a que la PC informe que aplicó esta versión
  useEffect(() => {
    if (!guardado || guardado.aplicado) return
    const t = setInterval(async () => {
      try {
        const { cam: c } = await leerDispositivo()
        if (c && !cam) setCam(c)
        if (c?.config_version && new Date(c.config_version).getTime() === new Date(guardado.version).getTime()) {
          setGuardado({ ...guardado, aplicado: true })
        }
      } catch { /* reintenta */ }
    }, 3000)
    return () => clearInterval(t)
  }, [guardado, leerDispositivo])

  const cambiar = (nueva: Calibracion) => {
    setHistorial((h) => [...h.slice(-40), cal])
    setCal(nueva)
    setGuardado(null)
  }
  const deshacer = () => setHistorial((h) => {
    if (!h.length) return h
    setCal(h[h.length - 1])
    return h.slice(0, -1)
  })

  const coords = (e: { clientX: number; clientY: number }): Punto => {
    const r = svg.current!.getBoundingClientRect()
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
    return [Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000]
  }

  const alPresionar = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return
    const p = coords(e)
    if (herr === 'credencial' || herr === 'zoom') {
      rect.current = { x0: p[0], y0: p[1], x1: p[0], y1: p[1] }
      setRectVis(rect.current)
      svg.current?.setPointerCapture(e.pointerId)
      return
    }
    const actual = cal[herr] ?? []
    const nuevos = herr === 'linea' && actual.length >= 2 ? [p] : [...actual, p]
    cambiar({ ...cal, [herr]: nuevos, modo: herr === 'linea' ? 'linea' : herr === 'zona_exterior' || herr === 'zona_interior' ? 'zonas' : cal.modo })
  }
  const alMover = (e: React.PointerEvent<SVGSVGElement>) => {
    const p = coords(e)
    if (arrastre.current) {
      const { capa, i } = arrastre.current
      setCal((c) => ({ ...c, [capa]: (c[capa] ?? []).map((q, k) => (k === i ? p : q)) }))
    } else if (rect.current) {
      rect.current = { ...rect.current, x1: p[0], y1: p[1] }
      setRectVis(rect.current)
    }
  }
  const alSoltar = () => {
    if (arrastre.current) {
      arrastre.current = null
      setGuardado(null)
    }
    if (rect.current) {
      if (herr === 'zoom') aplicarZoom(rect.current)
      else medirCredencial(rect.current)
      rect.current = null
      setRectVis(null)
    }
  }

  const medirCredencial = (r: { x0: number; y0: number; x1: number; y1: number }) => {
    const el = img.current
    if (!el || !el.naturalWidth) return
    // el recuadro está sobre la parte con zoom; la foto es la imagen entera
    const x = Math.round((Z.x0 + Math.min(r.x0, r.x1) * Z.w) * el.naturalWidth), y = Math.round((Z.y0 + Math.min(r.y0, r.y1) * Z.h) * el.naturalHeight)
    const w = Math.round(Math.abs(r.x1 - r.x0) * Z.w * el.naturalWidth), h = Math.round(Math.abs(r.y1 - r.y0) * Z.h * el.naturalHeight)
    if (w < 3 || h < 3) return
    try {
      const cv = document.createElement('canvas')
      cv.width = w
      cv.height = h
      const ctx = cv.getContext('2d')!
      ctx.drawImage(el, x, y, w, h, 0, 0, w, h)
      const px = ctx.getImageData(0, 0, w, h).data
      const H: number[] = [], S: number[] = [], V: number[] = []
      for (let i = 0; i < px.length; i += 4) {
        const [hh, ss, vv] = hsvOpenCv(px[i], px[i + 1], px[i + 2])
        H.push(hh); S.push(ss); V.push(vv)
      }
      const lim = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(v)))
      cambiar({
        ...cal,
        empleados: {
          activo: true,
          hsv_min: [lim(percentil(H, 5) - 8, 179), lim(percentil(S, 5) - 40, 255), lim(percentil(V, 5) - 40, 255)],
          hsv_max: [lim(percentil(H, 95) + 8, 179), lim(percentil(S, 95) + 40, 255), lim(percentil(V, 95) + 40, 255)],
          frac_min: cal.empleados?.frac_min ?? 0.04,
        },
      })
    } catch {
      setError('No se pudo leer el color de la foto (la PC tiene que tener el contador actualizado).')
    }
  }

  /** Cambia el zoom y pasa las zonas ya dibujadas al recorte nuevo (siguen sobre el mismo lugar del piso). */
  const ponerZoom = (nuevo: number[] | null) => {
    const a = ventanaZoom(nuevo)
    const pasadas = Object.fromEntries(CAPAS_PUNTOS.map((c) => [c, cal[c]?.map((q) => pasar(q, Z, a, true)) ?? null]))
    cambiar({ ...cal, ...pasadas, zoom: nuevo })
  }
  const aplicarZoom = (r: { x0: number; y0: number; x1: number; y1: number }) => {
    const x0 = Math.min(r.x0, r.x1), x1 = Math.max(r.x0, r.x1), y0 = Math.min(r.y0, r.y1), y1 = Math.max(r.y0, r.y1)
    if (x1 - x0 < 0.1 || y1 - y0 < 0.1) return setError('El recuadro del zoom es muy chico: marcá la puerta y un poco de piso de cada lado.')
    setError(null)
    ponerZoom([x0, y0, x1, y1].map((v) => Math.round(v * 10000) / 10000))
    setHerr('zona_exterior')
  }

  const problemas = useMemo(() => {
    const p: string[] = []
    if (!cal.canal) p.push('Elegí el canal (la cámara del DVR) con "Cambiar canal".')
    if (cal.modo === 'linea' && (cal.linea?.length ?? 0) !== 2) p.push('La línea necesita exactamente 2 puntos.')
    if (cal.modo !== 'linea') {
      if ((cal.zona_exterior?.length ?? 0) < 3) p.push('La zona de afuera (roja) necesita 3 puntos o más.')
      if ((cal.zona_interior?.length ?? 0) < 3) p.push('La zona de adentro (azul) necesita 3 puntos o más.')
    }
    const a = cal.zona_a?.length ?? 0, b = cal.zona_b?.length ?? 0
    if ((a > 0 && a < 3) || (b > 0 && b < 3)) p.push('Las zonas de transeúntes necesitan 3 puntos o más (o borralas).')
    if ((a >= 3) !== (b >= 3)) p.push('Para contar transeúntes hacen falta las dos zonas, A y B.')
    return p
  }, [cal])

  const guardar = async () => {
    if (problemas.length) return
    setGuardando(true)
    setError(null)
    const limpio = (v: Punto[] | null) => (v && v.length ? v : null)
    const config: Calibracion & { nueva?: boolean } = {
      ...cal, modo: cal.modo ?? 'zonas', ...(esNueva && !cam ? { nueva: true } : {}),
      zona_exterior: limpio(cal.zona_exterior), zona_interior: limpio(cal.zona_interior),
      zona_a: limpio(cal.zona_a), zona_b: limpio(cal.zona_b), linea: limpio(cal.linea),
    }
    const { data, error: err } = await sb().from('contador_config')
      .upsert({ dispositivo_id: dispId, camara: camNombre, config, actualizado: new Date().toISOString() }, { onConflict: 'dispositivo_id,camara' })
      .select('actualizado').single()
    setGuardando(false)
    if (err) return setError(err.message)
    setGuardado({ version: data.actualizado as string, aplicado: false })
  }

  const Z = ventanaZoom(cal.zoom)               // parte de la imagen que usa el contador
  const D = herr === 'zoom' ? ENTERA : Z        // parte que se muestra ahora
  const W = tam.w * D.w, H = tam.h * D.h
  const flecha = useMemo(() => {
    if (cal.linea?.length !== 2) return null
    const [[ax, ay], [bx, by]] = cal.linea
    const dx = (bx - ax) * W, dy = (by - ay) * H
    const largo = Math.hypot(dx, dy) || 1
    let nx = -dy / largo, ny = dx / largo
    if (cal.invertir) { nx = -nx; ny = -ny }
    const mx = ((ax + bx) / 2) * W, my = ((ay + by) / 2) * H, k = Math.min(W, H) * 0.08
    return { x1: mx - nx * k * 0.6, y1: my - ny * k * 0.6, x2: mx + nx * k, y2: my + ny * k }
  }, [cal.linea, cal.invertir, W, H])

  const canalActual = cam?.calibracion?.canal ?? null
  const fotoUrl = !base?.vista_base || !pase || !cal.canal ? null
    : cam && cal.canal === canalActual
      ? `${urlFoto(base.vista_base, cam.nombre, pase, true, true)}&r=${foto.n}`
      : `${urlCanal(base.vista_base, base.nombre, cal.canal, pase)}&r=${foto.n}`
  const nCanales = base?.canales || 16
  const elegir = (n: number) => {
    const hayDibujo = [cal.zona_exterior, cal.zona_interior, cal.zona_a, cal.zona_b, cal.linea].some((v) => v?.length)
    if (n !== cal.canal && hayDibujo && !window.confirm('Cambiar de canal borra las zonas dibujadas (son de otra imagen). ¿Seguimos?')) return
    cambiar(n === cal.canal ? cal : { ...cal, canal: n, zona_exterior: null, zona_interior: null, zona_a: null, zona_b: null, linea: null, zoom: null })
    setFoto({ n: foto.n + 1, estado: 'cargando' })
    setElegirCanal(false)
  }
  const btn = 'btn-press inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-surface2 px-2.5 text-xs font-medium text-ink hover:bg-line disabled:opacity-50'
  const capasVisibles = CAPAS.filter((c) => (cal.modo === 'linea' ? c.id !== 'zona_exterior' && c.id !== 'zona_interior' : c.id !== 'linea'))

  return (
    <Layout>
      <BackButton />
      <header className="mb-3 mt-2 flex flex-wrap items-center gap-2">
        <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
          <Crosshair size={22} className="text-cyan-500" aria-hidden /> Calibrar cámara
        </h1>
        <span className="text-sm text-sub">{local} · {camNombre}{esNueva && !cam ? ' (nueva)' : ''} · canal {cal.canal ?? '—'}</span>
        <button onClick={() => setElegirCanal(true)} disabled={!base?.vista_base || !pase}
          className="btn-press inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-surface2 px-2.5 text-xs font-medium text-ink hover:bg-line disabled:opacity-50">
          <LayoutGrid size={13} aria-hidden /> Cambiar canal
        </button>
        <Link to="/ia-camaras?tab=pcs" className="ml-auto text-xs text-brand-400 hover:underline">Volver a PCs y cámaras</Link>
      </header>

      {error && <p role="alert" className="mb-3 rounded-xl border border-brand-600/30 bg-brand-600/10 p-3 text-sm text-brand-400">{error}</p>}

      {cargando ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sub"><Loader2 size={18} className="animate-spin" aria-hidden /> Cargando…</div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]">
          {/* Foto + dibujo */}
          <div className="rounded-2xl border border-line bg-surface p-3">
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              {(['zonas', 'linea'] as const).map((m) => (
                <button key={m} onClick={() => { cambiar({ ...cal, modo: m }); setHerr(m === 'linea' ? 'linea' : 'zona_exterior') }}
                  className={'h-8 rounded-lg px-3 text-xs font-medium ' + (cal.modo === m ? 'bg-brand-600 text-white' : 'border border-line bg-surface2 text-sub')}>
                  {m === 'zonas' ? 'Contar por zonas' : 'Contar por línea'}
                </button>
              ))}
              <span className="mx-1 h-5 w-px bg-line" />
              <button onClick={deshacer} disabled={!historial.length} className={btn}><Undo2 size={13} aria-hidden /> Deshacer</button>
              {herr !== 'credencial' && herr !== 'zoom' && (
                <button onClick={() => cambiar({ ...cal, [herr]: null })} className={btn}><Trash2 size={13} aria-hidden /> Borrar {CAPAS.find((c) => c.id === herr)?.label}</button>
              )}
              {cal.modo === 'linea' && (
                <button onClick={() => cambiar({ ...cal, invertir: !cal.invertir })} className={btn}><ArrowLeftRight size={13} aria-hidden /> Invertir flecha</button>
              )}
              <button onClick={() => setFoto({ n: foto.n + 1, estado: 'cargando' })} className={btn + ' ml-auto'}><RefreshCw size={13} aria-hidden /> Otra foto</button>
            </div>

            {!fotoUrl ? (
              <div className="flex aspect-video items-center justify-center rounded-xl bg-black/40 p-4 text-center text-sm text-sub">
                {!cal.canal ? 'Elegí el canal de la cámara con "Cambiar canal".' : !base ? 'La PC contadora no informó al hub todavía.' : !base.vista_base ? 'La PC contadora no publica el video (falta url_publica en su configuración).' : 'Pidiendo permiso a la PC contadora…'}
              </div>
            ) : (
              <div className="relative mx-auto max-w-full select-none overflow-hidden rounded-xl bg-black"
                style={{ aspectRatio: `${W} / ${H}`, width: `min(100%, calc(65vh * ${W / H}))` }}>
                <img ref={img} src={fotoUrl} crossOrigin="anonymous" alt="Foto de la cámara para calibrar" className="absolute block max-w-none"
                  style={{ width: `${100 / D.w}%`, height: `${100 / D.h}%`, left: `${(-D.x0 / D.w) * 100}%`, top: `${(-D.y0 / D.h) * 100}%` }}
                  onLoad={(e) => { setTam({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight }); setFoto((f) => ({ ...f, estado: 'ok' })) }}
                  onError={() => setFoto((f) => ({ ...f, estado: 'error' }))} />
                {foto.estado !== 'ok' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 p-4 text-center text-sm text-white/80">
                    {foto.estado === 'cargando' ? <><Loader2 size={22} className="animate-spin" aria-hidden /> Pidiendo una foto a la cámara…</> : (
                      <>
                        <AlertTriangle size={22} aria-hidden />
                        {cam && !cam.ok ? `La cámara no responde: ${cam.error ?? 'sin imagen'}.` : 'No se pudo traer la foto de la PC contadora (apagada, sin internet o la cámara sin imagen).'}
                        <button onClick={() => setFoto({ n: foto.n + 1, estado: 'cargando' })} className="rounded-lg border border-white/30 px-2 py-1 text-xs">Reintentar</button>
                      </>
                    )}
                  </div>
                )}
                {foto.estado === 'ok' && (
                  <svg ref={svg} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={'absolute inset-0 h-full w-full ' + (herr === 'credencial' || herr === 'zoom' ? 'cursor-crosshair' : 'cursor-copy')}
                    onPointerDown={alPresionar} onPointerMove={alMover} onPointerUp={alSoltar} onPointerLeave={alSoltar}
                    onContextMenu={(e) => e.preventDefault()}>
                    {CAPAS.map((c) => {
                      const pts = (cal[c.id] ?? []).map((q) => (D === Z ? q : pasar(q, Z, D)))
                      if (!pts.length || (cal.modo === 'linea' && (c.id === 'zona_exterior' || c.id === 'zona_interior')) || (cal.modo !== 'linea' && c.id === 'linea')) return null
                      const pix = pts.map(([x, y]) => `${x * W},${y * H}`).join(' ')
                      const activa = herr === c.id
                      return (
                        <g key={c.id}>
                          {c.id === 'linea' || pts.length < 3
                            ? <polyline points={pix} fill="none" stroke={c.color} strokeWidth={activa ? 4 : 2.5} vectorEffect="non-scaling-stroke" />
                            : <polygon points={pix} fill={c.color} fillOpacity={activa ? 0.22 : 0.12} stroke={c.color} strokeWidth={activa ? 3 : 2} vectorEffect="non-scaling-stroke" />}
                          {pts.map(([x, y], i) => (
                            <circle key={i} cx={x * W} cy={y * H} r={Math.max(W, H) * 0.007} fill={c.color} stroke="#000" strokeWidth={1} vectorEffect="non-scaling-stroke"
                              className={activa ? 'cursor-move' : ''}
                              onPointerDown={(e) => {
                                if (!activa) return
                                e.stopPropagation()
                                if (e.button === 2) { cambiar({ ...cal, [c.id]: pts.filter((_, k) => k !== i) }); return }
                                setHistorial((h) => [...h.slice(-40), cal])
                                arrastre.current = { capa: c.id, i }
                                svg.current?.setPointerCapture(e.pointerId)
                              }} />
                          ))}
                        </g>
                      )
                    })}
                    {herr === 'zoom' && Z !== ENTERA && (
                      <rect x={Z.x0 * W} y={Z.y0 * H} width={Z.w * W} height={Z.h * H}
                        fill="none" stroke="#a3e635" strokeWidth={3} strokeDasharray="10 6" vectorEffect="non-scaling-stroke" />
                    )}
                    {cal.modo === 'linea' && flecha && herr !== 'zoom' && (
                      <line x1={flecha.x1} y1={flecha.y1} x2={flecha.x2} y2={flecha.y2} stroke="#22c55e" strokeWidth={5} markerEnd="url(#punta)" vectorEffect="non-scaling-stroke" />
                    )}
                    <defs>
                      <marker id="punta" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
                        <path d="M 0 0 L 10 5 L 0 10 z" fill="#22c55e" />
                      </marker>
                    </defs>
                    {rectVis && (
                      <rect x={Math.min(rectVis.x0, rectVis.x1) * W} y={Math.min(rectVis.y0, rectVis.y1) * H}
                        width={Math.abs(rectVis.x1 - rectVis.x0) * W} height={Math.abs(rectVis.y1 - rectVis.y0) * H}
                        fill="none" stroke="#d946ef" strokeWidth={2} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
                    )}
                  </svg>
                )}
              </div>
            )}
            <p className="mt-2 text-[11px] text-sub/70">
              {herr === 'zoom'
                ? 'Arrastrá un recuadro alrededor de la puerta (con un poco de piso de cada lado). El contador va a mirar solo esa parte, más grande.'
                : 'Clic: agregar punto · arrastrar un punto: moverlo · clic derecho sobre un punto: borrarlo. Las zonas se dibujan en el PISO (se cuenta por los pies).'}
            </p>
          </div>

          {/* Panel */}
          <div className="flex flex-col gap-3">
            <div className="rounded-2xl border border-line bg-surface p-3">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-sub/70">Qué dibujar</div>
              <div className="flex flex-col gap-1.5">
                {capasVisibles.map((c) => (
                  <button key={c.id} onClick={() => setHerr(c.id)}
                    className={'flex items-start gap-2 rounded-xl border p-2 text-left text-xs ' + (herr === c.id ? 'border-brand-600 bg-brand-600/10' : 'border-line bg-surface2/60')}>
                    <span className="mt-0.5 inline-block h-3 w-3 shrink-0 rounded-sm" style={{ background: c.color }} />
                    <span>
                      <span className="font-semibold text-ink">{c.label}</span> <span className="text-sub">({cal[c.id]?.length ?? 0} puntos)</span>
                      <span className="block text-sub/80">{c.ayuda}</span>
                    </span>
                  </button>
                ))}
                <button onClick={() => setHerr('zoom')}
                  className={'flex items-start gap-2 rounded-xl border p-2 text-left text-xs ' + (herr === 'zoom' ? 'border-brand-600 bg-brand-600/10' : 'border-line bg-surface2/60')}>
                  <ZoomIn size={14} className="mt-0.5 shrink-0 text-lime-400" aria-hidden />
                  <span>
                    <span className="font-semibold text-ink">Zoom {Z !== ENTERA ? `(${Math.round(Z.w * 100)}% del ancho)` : ''}</span>
                    <span className="block text-sub/80">Acercá la imagen a la puerta: la IA ve a la gente más grande y cuenta mejor. Las zonas se mantienen en su lugar.</span>
                  </span>
                </button>
                {Z !== ENTERA && (
                  <button onClick={() => ponerZoom(null)} className="flex items-center gap-2 rounded-xl border border-line p-2 text-left text-[11px] text-sub hover:bg-surface2">
                    <ZoomOut size={13} aria-hidden /> Quitar zoom (ver la imagen entera)
                  </button>
                )}
                <button onClick={() => setHerr('credencial')}
                  className={'flex items-start gap-2 rounded-xl border p-2 text-left text-xs ' + (herr === 'credencial' ? 'border-brand-600 bg-brand-600/10' : 'border-line bg-surface2/60')}>
                  <span className="mt-0.5 inline-block h-3 w-3 shrink-0 rounded-sm bg-fuchsia-500" />
                  <span>
                    <span className="font-semibold text-ink">Credencial del personal</span>
                    <span className="block text-sub/80">Arrastrá un recuadro SOLO sobre la credencial/cordón de un empleado. El personal no suma entradas.</span>
                  </span>
                </button>
                <button onClick={() => setMarcando(true)} disabled={!base?.vista_base || !pase}
                  className="flex items-start gap-2 rounded-xl border border-line bg-surface2/60 p-2 text-left text-xs disabled:opacity-50">
                  <span className="mt-0.5 inline-block h-3 w-3 shrink-0 rounded-sm bg-emerald-500" />
                  <span>
                    <span className="font-semibold text-ink">Marcar empleado (uniforme)</span>
                    <span className="block text-sub/80">Tocá en la foto a alguien del personal con la remera de la empresa. Sirve para todos los locales.</span>
                  </span>
                </button>
                <button onClick={() => setCaras(true)} disabled={!base?.vista_base || !pase}
                  className="flex items-start gap-2 rounded-xl border border-line bg-surface2/60 p-2 text-left text-xs disabled:opacity-50">
                  <ScanFace size={13} className="mt-0.5 shrink-0 text-lime-500" aria-hidden />
                  <span>
                    <span className="font-semibold text-ink">Caras del personal</span>
                    <span className="block text-sub/80">Cargá la cara de cada empleado (fotos o desde la cámara): no cuenta al entrar ni al salir.</span>
                  </span>
                </button>
                {cal.empleados?.activo && (
                  <div className="flex items-center gap-2 rounded-xl border border-line p-2 text-[11px] text-sub">
                    HSV {cal.empleados.hsv_min.join(',')} → {cal.empleados.hsv_max.join(',')}
                    <button onClick={() => cambiar({ ...cal, empleados: null })} className="ml-auto text-brand-400 hover:underline">Quitar</button>
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-line bg-surface p-3 text-xs">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-sub/70">Calidad del video</div>
              <div className="grid grid-cols-2 gap-1.5">
                {([['principal', 'Alta', 'más precisa, más internet'], ['secundario', 'Liviana', '~5 veces menos internet']] as const).map(([v, titulo, sub]) => (
                  <button key={v} onClick={() => cambiar({ ...cal, stream: v })}
                    className={'rounded-xl border p-2 text-left ' + ((cal.stream ?? 'principal') === v ? 'border-brand-600 bg-brand-600/10' : 'border-line bg-surface2/60')}>
                    <span className="block font-semibold text-ink">{titulo}</span>
                    <span className="text-sub/80">{sub}</span>
                  </button>
                ))}
              </div>
              {cam?.resolucion && (
                <p className="mt-2 text-[11px] text-sub">
                  Ahora: {(cam.calibracion?.stream ?? 'principal') === 'secundario' ? 'Liviana' : 'Alta'} · {cam.resolucion}
                  {cam.kbps ? ` · ${cam.kbps >= 1000 ? (cam.kbps / 1000).toFixed(1) + ' Mbps' : cam.kbps + ' kbps'} de internet` : ''}
                </p>
              )}
              {(cal.stream ?? 'principal') === 'secundario' && (
                <p className="mt-1 text-[11px] text-amber-300">
                  En muchos DVR la liviana es 352×288: si la puerta queda lejos de la cámara, la gente se ve muy chica y se pueden perder entradas. Probala y mirá el video en vivo.
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-line bg-surface p-3 text-xs">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-sub/70">Modelo de detección</div>
              <div className="mb-3 grid grid-cols-2 gap-1.5">
                {([['precisa', 'Precisa', 've mejor a la gente lejos o chica'], ['rapida', 'Rápida', 'mitad de placa: casi el doble de FPS']] as const).map(([v, titulo, sub]) => (
                  <button key={v} onClick={() => cambiar({ ...cal, deteccion: v === 'precisa' ? null : v })}
                    className={'rounded-xl border p-2 text-left ' + ((cal.deteccion ?? 'precisa') === v ? 'border-brand-600 bg-brand-600/10' : 'border-line bg-surface2/60')}>
                    <span className="block font-semibold text-ink">{titulo}</span>
                    <span className="text-sub/80">{sub}</span>
                  </button>
                ))}
              </div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-sub/70">Cuadros por segundo (FPS)</div>
              <div className="grid grid-cols-5 gap-1.5">
                {([null, 2, 4, 6, 8] as const).map((v) => (
                  <button key={String(v)} onClick={() => cambiar({ ...cal, fps: v })}
                    className={'h-8 rounded-lg border text-xs font-semibold ' + ((cal.fps ?? null) === v ? 'border-brand-600 bg-brand-600/10 text-ink' : 'border-line bg-surface2/60 text-sub')}>
                    {v ?? 'Auto'}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-sub">
                Cuántas veces por segundo la IA mira la puerta. Más FPS = no se le escapa la gente que pasa rápido.
                La placa de video es una sola para todas las cámaras. En <b className="text-ink">Auto</b> se reparte sola:
                si se apaga o desactiva alguna cámara, las demás suben; un número fijo le da prioridad a esta cámara.
                {cam?.fps != null && <> Ahora: <b className="text-ink">{cam.fps} FPS</b>.</>}
              </p>
            </div>

            <div className="rounded-2xl border border-line bg-surface p-3 text-xs">
              <label className="flex items-center justify-between gap-2">
                <span className="text-sub">Contar por</span>
                <select value={cal.punto} onChange={(e) => cambiar({ ...cal, punto: e.target.value as Calibracion['punto'] })}
                  className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs">
                  <option value="pie">los pies (cámara en diagonal)</option>
                  <option value="centro">el centro del cuerpo (cámara desde arriba)</option>
                </select>
              </label>
            </div>

            {problemas.length > 0 && (
              <ul className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300">
                {problemas.map((p) => <li key={p}>• {p}</li>)}
              </ul>
            )}

            <button onClick={() => void guardar()} disabled={guardando || problemas.length > 0 || !base}
              className="btn-press inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-brand-600 text-sm font-semibold text-white disabled:opacity-50">
              {guardando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Save size={16} aria-hidden />} Guardar y aplicar
            </button>
            {guardado && (
              <p className={'flex items-center gap-2 rounded-xl border p-3 text-xs ' + (guardado.aplicado ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-line bg-surface2 text-sub')}>
                {guardado.aplicado
                  ? <><CheckCircle2 size={15} aria-hidden /> La PC contadora ya está contando con esta calibración.</>
                  : <><Loader2 size={15} className="animate-spin" aria-hidden /> Guardado. Esperando que la PC contadora lo aplique (unos segundos)…</>}
              </p>
            )}
            {guardado?.aplicado && (
              <Link to={`/tasa-conversion?local=${encodeURIComponent(local)}`} className="text-center text-xs text-brand-400 hover:underline">
                Ver el conteo en vivo con las zonas nuevas
              </Link>
            )}
          </div>
        </div>
      )}
      {marcando && base?.vista_base && pase && (
        <MarcarEmpleado base={base.vista_base} camara={base.nombre} pase={pase} onCerrar={() => setMarcando(false)} />
      )}
      {caras && base?.vista_base && pase && (
        <CarasPersonal base={base.vista_base} camara={base.nombre} pase={pase} localCam={local} onCerrar={() => setCaras(false)} />
      )}
      {elegirCanal && base?.vista_base && pase && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
          <div className="max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-line bg-surface p-4">
            <div className="mb-3 flex items-center gap-2">
              <LayoutGrid size={16} className="text-cyan-500" aria-hidden />
              <h2 className="text-sm font-semibold text-ink">Elegí la cámara de la puerta ({local})</h2>
              <span className="text-xs text-sub">Las fotos tardan unos segundos: se piden al DVR por la VPN.</span>
              <button onClick={() => setElegirCanal(false)} className="ml-auto rounded-lg p-1 text-sub hover:bg-surface2" aria-label="Cerrar"><X size={16} /></button>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: nCanales }, (_, i) => i + 1).map((n) => (
                <button key={n} onClick={() => elegir(n)}
                  className={'group relative overflow-hidden rounded-xl border text-left ' + (cal.canal === n ? 'border-brand-500 ring-2 ring-brand-500/50' : 'border-line hover:border-brand-500/60')}>
                  <CanalFoto url={urlCanal(base.vista_base!, base.nombre, n, pase)} />
                  <span className="absolute left-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[11px] font-bold text-yellow-300">CANAL {n}</span>
                  {cal.canal === n && <span className="absolute right-1.5 top-1.5 rounded bg-brand-600 px-1.5 py-0.5 text-[10px] font-bold text-white">ELEGIDO</span>}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </Layout>
  )
}

function MarcarEmpleado({ base, camara, pase, onCerrar }: { base: string; camara: string; pase: string; onCerrar: () => void }) {
  const [datos, setDatos] = useState<{ foto: string | null; cajas: number[][]; referencias: number; aviso?: string } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const raiz = base.replace(/\/$/, '')
  const cargar = useCallback(async () => {
    setDatos(null)
    try {
      const r = await fetch(`${raiz}/personas/${encodeURIComponent(camara)}?k=${encodeURIComponent(pase)}`)
      setDatos(await r.json())
    } catch {
      setMsg('No se pudo pedir la foto a la PC contadora.')
    }
  }, [raiz, camara, pase])
  useEffect(() => { void cargar() }, [cargar])

  const marcar = async (i: number) => {
    setEnviando(true)
    setMsg(null)
    try {
      const r = await fetch(`${raiz}/empleado?k=${encodeURIComponent(pase)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ camara, indice: i }),
      })
      const j = (await r.json()) as { ok?: boolean; referencias?: number; error?: string }
      setMsg(j.ok ? `Guardado ✓ — ahora hay ${j.referencias} referencia(s) del uniforme. Conviene marcar 3 a 5 personas distintas (de frente y de costado).` : j.error ?? 'No se pudo guardar.')
      if (j.ok && datos) setDatos({ ...datos, referencias: j.referencias ?? datos.referencias })
    } catch {
      setMsg('No se pudo guardar.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
      <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-line bg-surface p-4">
        <div className="mb-2 flex items-center gap-2">
          <h2 className="text-sm font-semibold text-ink">Marcar empleado con el uniforme</h2>
          {datos && <span className="text-xs text-sub">{datos.referencias} referencia(s) guardadas</span>}
          <button onClick={() => void cargar()} className="ml-auto inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-surface2 px-2.5 text-xs text-ink"><RefreshCw size={13} aria-hidden /> Otra foto</button>
          <button onClick={onCerrar} className="rounded-lg p-1 text-sub hover:bg-surface2" aria-label="Cerrar"><X size={16} /></button>
        </div>
        <p className="mb-2 text-xs text-sub">Tocá el recuadro de una persona del personal que tenga puesta la remera de la empresa. Elegí a alguien que se vea entero y cerca. Si no hay nadie del personal, tocá "Otra foto" cuando pase alguno.</p>
        {!datos ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sub"><Loader2 size={18} className="animate-spin" aria-hidden /> Pidiendo la foto…</div>
        ) : !datos.foto ? (
          <p className="py-8 text-center text-sm text-sub">{datos.aviso ?? 'No hay personas en cámara ahora.'}</p>
        ) : (
          <div className="relative mx-auto w-fit max-w-full overflow-hidden rounded-xl bg-black">
            <img src={`data:image/jpeg;base64,${datos.foto}`} alt="Foto con las personas detectadas" className="block h-auto max-h-[65vh] w-auto max-w-full" />
            {datos.cajas.map(([x1, y1, x2, y2], i) => (
              <button key={i} disabled={enviando} onClick={() => void marcar(i)} title="Es del personal"
                className="absolute rounded border-2 border-emerald-400 bg-emerald-400/10 hover:bg-emerald-400/30"
                style={{ left: `${x1 * 100}%`, top: `${y1 * 100}%`, width: `${(x2 - x1) * 100}%`, height: `${(y2 - y1) * 100}%` }} />
            ))}
          </div>
        )}
        {msg && <p className="mt-2 rounded-xl border border-line bg-surface2 p-2 text-xs text-ink">{msg}</p>}
      </div>
    </div>
  )
}

interface Empleado { id: string; nombre: string; local: string; legajo?: string; vectores: number; alta?: string; fotos?: (string | null)[] }
/** Legajo activo de RR. HH. (función contador_legajos_activos: solo legajo, nombre y lugar). */
interface Legajo { legajo: string | null; nombre: string; lugar: string | null }
const sinTildes = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Achica la foto en el navegador (las de celular pesan varios MB) y la devuelve en base64 JPEG. */
async function fotoBase64(archivo: File): Promise<string> {
  const bmp = await createImageBitmap(archivo)
  const f = Math.min(1, 1280 / Math.max(bmp.width, bmp.height))
  const lienzo = document.createElement('canvas')
  lienzo.width = Math.round(bmp.width * f)
  lienzo.height = Math.round(bmp.height * f)
  lienzo.getContext('2d')!.drawImage(bmp, 0, 0, lienzo.width, lienzo.height)
  return lienzo.toDataURL('image/jpeg', 0.9).split(',')[1]
}

/**
 * Caras del personal (contador-camaras/caras.py): quien coincide no suma entradas ni salidas.
 * La PC contadora guarda el vector de cada cara y una miniatura de 112x112 de la cara (nunca la foto
 * entera), para ver qué quedó cargado y quitar una cara mal tomada. El empleado se elige de los
 * legajos activos. Se cargan subiendo fotos de frente o tocando a la persona en la foto de la cámara.
 */
function CarasPersonal({ base, camara, pase, localCam, onCerrar }: { base: string; camara: string; pase: string; localCam: string; onCerrar: () => void }) {
  const raiz = base.replace(/\/$/, '')
  const k = encodeURIComponent(pase)
  const [personal, setPersonal] = useState<Empleado[] | null>(null)
  const [disponible, setDisponible] = useState(true)
  const [legajos, setLegajos] = useState<Legajo[] | null>(null)
  const [elegido, setElegido] = useState<Legajo | null>(null)
  const [editando, setEditando] = useState<{ id: string; legajo: Legajo | null; local: string } | null>(null)
  const [quitarCara, setQuitarCara] = useState<{ id: string; i: number } | null>(null)
  const [verCara, setVerCara] = useState<{ foto: string; titulo: string } | null>(null)
  const nombre = elegido?.nombre ?? ''
  const [local, setLocal] = useState(localCam)
  const [msg, setMsg] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [foto, setFoto] = useState<{ foto: string | null; cajas: number[][]; aviso?: string } | null>(null)
  const [borrar, setBorrar] = useState<Empleado | null>(null)

  const cargar = useCallback(async () => {
    try {
      const r = await fetch(`${raiz}/personal/${encodeURIComponent(camara)}?k=${k}`)
      if (!r.ok) throw new Error()
      const j = (await r.json()) as { personal: Empleado[]; disponible: boolean }
      setPersonal(j.personal)
      setDisponible(j.disponible)
    } catch {
      setMsg('No se pudo leer el personal de la PC contadora (¿está actualizada y en línea?).')
      setPersonal([])
    }
  }, [raiz, camara, k])
  useEffect(() => { void cargar() }, [cargar])

  useEffect(() => {
    if (!supabase) { setLegajos([]); return }
    void supabase.rpc('contador_legajos_activos').then(({ data, error }) => {
      if (error) setMsg('No se pudo leer la lista de legajos activos.')
      setLegajos((data as Legajo[] | null) ?? [])
    })
  }, [])

  /** El legajo de una persona ya cargada (por legajo o, si no tiene, por nombre). */
  const legajoDe = (e: Empleado): Legajo =>
    legajos?.find((x) => (e.legajo ? x.legajo === e.legajo : sinTildes(x.nombre) === sinTildes(e.nombre)))
    ?? { legajo: e.legajo || null, nombre: e.nombre, lugar: null }
  /** Tocar a alguien de la tabla: se lo vuelve a elegir para sumarle otra foto. */
  const elegirDeLaTabla = (e: Empleado) => { setElegido(legajoDe(e)); setLocal(e.local) }

  const guardarEdicion = async () => {
    if (!editando?.legajo) return setMsg('Elegí el legajo de la persona.')
    const { id, legajo: l, local: loc } = editando
    const j = await enviar('/personal/editar', { id, nombre: l.nombre, legajo: l.legajo ?? '', local: loc })
    if (j.ok) { setEditando(null); setMsg(`Datos de ${l.nombre} guardados.`) }
    else setMsg(j.error ?? 'No se pudo guardar (¿la PC contadora está actualizada?).')
  }

  const enviar = async (ruta: string, cuerpo: Record<string, unknown>) => {
    setEnviando(true)
    try {
      const r = await fetch(`${raiz}${ruta}?k=${k}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ camara, ...cuerpo }),
      })
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; personal?: Empleado[]; empleado?: Empleado }
      if (j.personal) setPersonal(j.personal)
      return j
    } catch {
      return { ok: false, error: 'No se pudo conectar con la PC contadora.' }
    } finally {
      setEnviando(false)
    }
  }

  const subirFotos = async (archivos: FileList | null) => {
    if (!archivos?.length) return
    if (!elegido) return setMsg('Primero elegí al empleado de la lista.')
    setMsg(null)
    let ok = 0
    const errores: string[] = []
    for (const a of Array.from(archivos)) {
      const j = await enviar('/personal/foto', { nombre: nombre.trim(), legajo: elegido.legajo ?? '', local, imagen: await fotoBase64(a) })
      if (j.ok) ok++
      else errores.push(`${a.name}: ${j.error ?? 'error'}`)
    }
    setMsg([ok ? `Guardada${ok > 1 ? 's' : ''} ${ok} cara${ok > 1 ? 's' : ''} de ${nombre.trim()}.` : '', ...errores].filter(Boolean).join(' '))
  }

  const pedirFoto = async () => {
    if (!elegido) return setMsg('Primero elegí al empleado de la lista.')
    setMsg(null)
    setFoto(null)
    try {
      const r = await fetch(`${raiz}/personas/${encodeURIComponent(camara)}?k=${k}`)
      setFoto(await r.json())
    } catch {
      setMsg('No se pudo pedir la foto a la PC contadora.')
    }
  }

  const marcar = async (i: number) => {
    const j = await enviar('/personal/marcar', { indice: i, nombre: nombre.trim(), legajo: elegido?.legajo ?? '', local })
    setMsg(j.ok ? `Cara de ${nombre.trim()} guardada desde la cámara.` : j.error ?? 'No se pudo guardar.')
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
      <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-line bg-surface p-4">
        <div className="mb-2 flex items-center gap-2">
          <ScanFace size={16} className="text-lime-500" aria-hidden />
          <h2 className="text-sm font-semibold text-ink">Caras del personal</h2>
          {personal && <span className="text-xs text-sub">{personal.length} persona(s)</span>}
          <button onClick={onCerrar} className="ml-auto rounded-lg p-1 text-sub hover:bg-surface2" aria-label="Cerrar"><X size={16} /></button>
        </div>
        <p className="mb-3 text-xs text-sub">
          Si la cámara reconoce la cara de alguien de esta lista, sus entradas y salidas no cuentan como clientes (igual que el uniforme).
          Sirve para todas las cámaras de la PC contadora. Se guarda una huella numérica y una miniatura de la cara (nunca la foto entera).
          Conviene cargar 2 o 3 fotos de frente por persona, con buena luz.
        </p>
        {!disponible && (
          <p className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-300">
            La PC contadora no tiene los modelos de caras (modelos/face_detection_yunet_2023mar.onnx y face_recognition_sface_2021dec.onnx).
          </p>
        )}

        <div className="mb-3 flex flex-wrap items-end gap-2 rounded-xl border border-line bg-surface2/60 p-3">
          <div className="block">
            <span className="mb-0.5 block text-[11px] font-medium text-sub">Empleado (legajos activos)</span>
            <SelectorLegajo legajos={legajos} valor={elegido} onCambio={(l) => { setElegido(l); setMsg(null) }} />
          </div>
          <label className="block">
            <span className="mb-0.5 block text-[11px] font-medium text-sub">Local</span>
            <input value={local} onChange={(e) => setLocal(e.target.value.toUpperCase())} maxLength={20}
              className="h-8 w-28 rounded-lg border border-line bg-surface px-2 text-xs" />
          </label>
          <label className={'inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg bg-brand-600 px-3 text-xs font-medium text-white ' + (enviando ? 'opacity-50' : '')}>
            <Upload size={13} aria-hidden /> Subir fotos
            <input type="file" accept="image/*" multiple className="hidden" disabled={enviando}
              onChange={(e) => { void subirFotos(e.target.files); e.target.value = '' }} />
          </label>
          <button onClick={() => void pedirFoto()} disabled={enviando}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink disabled:opacity-50">
            <Crosshair size={13} aria-hidden /> Marcar en la cámara
          </button>
          {enviando && <Loader2 size={15} className="animate-spin text-sub" aria-hidden />}
        </div>

        {msg && <p className="mb-3 rounded-xl border border-line bg-surface2 p-2 text-xs text-ink">{msg}</p>}

        {foto && (
          <div className="mb-3">
            <div className="mb-1 flex items-center gap-2 text-xs text-sub">
              Tocá a {nombre.trim() || 'la persona'} en la foto (tiene que verse la cara de frente).
              <button onClick={() => void pedirFoto()} className="ml-auto inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink"><RefreshCw size={12} aria-hidden /> Otra foto</button>
            </div>
            {!foto.foto ? (
              <p className="py-6 text-center text-sm text-sub">{foto.aviso ?? 'No hay personas en cámara ahora.'}</p>
            ) : (
              <div className="relative mx-auto w-fit max-w-full overflow-hidden rounded-xl bg-black">
                <img src={`data:image/jpeg;base64,${foto.foto}`} alt="Foto con las personas detectadas" className="block h-auto max-h-[55vh] w-auto max-w-full" />
                {foto.cajas.map(([x1, y1, x2, y2], i) => (
                  <button key={i} disabled={enviando} onClick={() => void marcar(i)} title={`Es ${nombre.trim()}`}
                    className="absolute rounded border-2 border-lime-400 bg-lime-400/10 hover:bg-lime-400/30"
                    style={{ left: `${x1 * 100}%`, top: `${y1 * 100}%`, width: `${(x2 - x1) * 100}%`, height: `${(y2 - y1) * 100}%` }} />
                ))}
              </div>
            )}
          </div>
        )}

        {!personal ? (
          <div className="flex items-center justify-center gap-2 py-6 text-sub"><Loader2 size={16} className="animate-spin" aria-hidden /> Cargando…</div>
        ) : personal.length === 0 ? (
          <p className="py-4 text-center text-sm text-sub">Todavía no hay personal cargado.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wider text-sub/70">
              <tr><th className="py-1.5 pr-3">Nombre</th><th className="py-1.5 pr-3">Local</th><th className="py-1.5 pr-3">Caras cargadas</th><th className="py-1.5" /></tr>
            </thead>
            <tbody>
              {personal.map((e) => {
                const ed = editando?.id === e.id ? editando : null
                return (
                <Fragment key={e.id}>
                <tr className={'border-t border-line align-top ' + (ed ? 'bg-surface2/60' : '')}>
                  <td className="py-1.5 pr-3 font-medium text-ink">
                    <button onClick={() => elegirDeLaTabla(e)} className="hover:underline" title="Sumarle otra foto">{e.nombre}</button>
                    {e.legajo ? <span className="ml-1 text-[11px] font-normal text-sub">leg. {e.legajo}</span>
                      : <span className="ml-1 text-[11px] font-normal text-amber-400">sin legajo</span>}
                  </td>
                  <td className="py-1.5 pr-3 text-sub">{e.local || '—'}</td>
                  <td className="py-1.5 pr-3">
                    <div className="flex flex-wrap gap-1">
                      {(e.fotos ?? Array<string | null>(e.vectores).fill(null)).map((f, i) => (
                        <div key={i} className="group relative">
                          {f ? (
                            <button onClick={() => setVerCara({ foto: f, titulo: `${e.nombre} · cara ${i + 1}` })} title="Ver en grande"
                              className="block overflow-hidden rounded-md border border-line">
                              <img src={`data:image/jpeg;base64,${f}`} alt={`Cara ${i + 1} de ${e.nombre}`} className="h-11 w-11 object-cover" />
                            </button>
                          ) : (
                            <div className="flex h-11 w-11 items-center justify-center rounded-md border border-dashed border-line text-center text-[9px] leading-tight text-sub" title="Cargada antes de que se guardaran las miniaturas">sin<br />foto</div>
                          )}
                          <button onClick={() => setQuitarCara({ id: e.id, i })} aria-label={`Quitar la cara ${i + 1}`}
                            className={'absolute -right-1 -top-1 rounded-full bg-red-600 p-0.5 text-white group-hover:opacity-100 focus:opacity-100 ' + (ed ? 'opacity-100' : 'opacity-0')}><X size={10} /></button>
                        </div>
                      ))}
                    </div>
                  </td>
                  <td className="whitespace-nowrap py-1.5 text-right">
                    {!ed && (
                      <div className="inline-flex gap-3">
                        <button onClick={() => setEditando({ id: e.id, legajo: e.legajo || legajos?.some((x) => sinTildes(x.nombre) === sinTildes(e.nombre)) ? legajoDe(e) : null, local: e.local })}
                          className="inline-flex items-center gap-1 text-xs text-sub hover:text-ink"><Pencil size={12} aria-hidden /> Editar</button>
                        <button onClick={() => setBorrar(e)} className="inline-flex items-center gap-1 text-xs text-sub hover:text-red-400"><Trash2 size={12} aria-hidden /> Quitar</button>
                      </div>
                    )}
                  </td>
                </tr>
                {ed && (
                  <tr className="bg-surface2/60">
                    <td colSpan={4} className="px-2 pb-3 pt-1">
                      <div className="flex flex-wrap items-end gap-2">
                        <div>
                          <span className="mb-0.5 block text-[11px] font-medium text-sub">Legajo</span>
                          <SelectorLegajo legajos={legajos} valor={ed.legajo} onCambio={(l) => setEditando({ ...ed, legajo: l })} />
                        </div>
                        <label className="block">
                          <span className="mb-0.5 block text-[11px] font-medium text-sub">Local</span>
                          <input value={ed.local} onChange={(ev) => setEditando({ ...ed, local: ev.target.value.toUpperCase() })} maxLength={20}
                            className="h-8 w-28 rounded-lg border border-line bg-surface px-2 text-xs" />
                        </label>
                        <button onClick={() => void guardarEdicion()} disabled={enviando || !ed.legajo}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-600 px-3 text-xs font-medium text-white disabled:opacity-50"><Check size={13} aria-hidden /> Guardar</button>
                        <button onClick={() => setEditando(null)} className="h-8 rounded-lg border border-line px-3 text-xs text-ink">Cancelar</button>
                      </div>
                      <p className="mt-1.5 text-[11px] text-sub">Con la ✕ roja quitás una cara mal tomada (de costado, de espalda o de otra persona).</p>
                    </td>
                  </tr>
                )}
                </Fragment>
                )
              })}
            </tbody>
          </table>
        )}
        {quitarCara && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-2 text-xs text-ink">
            ¿Quitar esa cara? Si era la única, la persona sale de la lista.
            <button onClick={() => { const q = quitarCara; setQuitarCara(null); void enviar('/personal/quitar', { id: q.id, cara: q.i }) }}
              className="ml-auto rounded-lg bg-red-600 px-2.5 py-1 font-medium text-white">Quitar</button>
            <button onClick={() => setQuitarCara(null)} className="rounded-lg border border-line px-2.5 py-1">Cancelar</button>
          </div>
        )}
        {verCara && (
          <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 p-4" onClick={() => setVerCara(null)} role="dialog" aria-modal="true">
            <figure className="rounded-2xl border border-line bg-surface p-3" onClick={(ev) => ev.stopPropagation()}>
              <img src={`data:image/jpeg;base64,${verCara.foto}`} alt={verCara.titulo} className="h-72 w-72 rounded-xl object-cover" />
              <figcaption className="mt-2 flex items-center gap-2 text-xs text-sub">
                {verCara.titulo}
                <button onClick={() => setVerCara(null)} className="ml-auto rounded-lg border border-line px-2 py-1 text-ink">Cerrar</button>
              </figcaption>
            </figure>
          </div>
        )}
        {borrar && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-2 text-xs text-ink">
            ¿Quitar a {borrar.nombre}? Se borran sus caras y vuelve a contar como cliente.
            <button onClick={() => { const id = borrar.id; setBorrar(null); void enviar('/personal/quitar', { id }) }}
              className="ml-auto rounded-lg bg-red-600 px-2.5 py-1 font-medium text-white">Quitar</button>
            <button onClick={() => setBorrar(null)} className="rounded-lg border border-line px-2.5 py-1">Cancelar</button>
          </div>
        )}
      </div>
    </div>
  )
}

/** Buscador de legajos activos: escribís nombre, legajo o lugar y elegís de la lista. */
function SelectorLegajo({ legajos, valor, onCambio, ancho = 'w-80' }: {
  legajos: Legajo[] | null; valor: Legajo | null; onCambio: (l: Legajo | null) => void; ancho?: string
}) {
  const [busca, setBusca] = useState('')
  const [abierta, setAbierta] = useState(false)
  const filtrados = useMemo(() => {
    if (!legajos) return []
    const t = sinTildes(busca.trim())
    return (t ? legajos.filter((l) => sinTildes(`${l.nombre} ${l.legajo ?? ''} ${l.lugar ?? ''}`).includes(t)) : legajos).slice(0, 40)
  }, [legajos, busca])
  const detalle = (l: Legajo) => [l.legajo && `leg. ${l.legajo}`, l.lugar].filter(Boolean).join(' · ')

  return (
    <div className="relative">
      {valor ? (
        <div className={`flex h-8 ${ancho} max-w-full items-center gap-1 rounded-lg border border-lime-500/50 bg-lime-500/10 px-2 text-xs text-ink`}>
          <span className="truncate font-medium">{valor.nombre}</span>
          <span className="shrink-0 text-sub">{detalle(valor)}</span>
          <button onClick={() => { onCambio(null); setAbierta(true) }} className="ml-auto shrink-0 rounded p-0.5 text-sub hover:text-ink" aria-label="Elegir otro empleado"><X size={12} /></button>
        </div>
      ) : (
        <input value={busca} onChange={(e) => { setBusca(e.target.value); setAbierta(true) }} onFocus={() => setAbierta(true)}
          onBlur={() => setTimeout(() => setAbierta(false), 150)}
          placeholder={legajos ? 'Buscá por nombre, legajo o lugar' : 'Cargando legajos…'} disabled={!legajos}
          className={`h-8 ${ancho} max-w-full rounded-lg border border-line bg-surface px-2 text-xs`} role="combobox" aria-expanded={abierta} />
      )}
      {abierta && !valor && legajos && (
        <ul className="absolute left-0 top-full z-10 mt-1 max-h-64 w-80 overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-xl" role="listbox">
          {filtrados.length === 0 ? (
            <li className="px-2 py-2 text-xs text-sub">Nadie coincide con “{busca}”.</li>
          ) : filtrados.map((l, i) => (
            <li key={`${l.legajo ?? ''}-${l.nombre}-${i}`}>
              <button onMouseDown={(e) => e.preventDefault()} onClick={() => { onCambio(l); setBusca(''); setAbierta(false) }} role="option" aria-selected={false}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-surface2">
                <span className="truncate font-medium text-ink">{l.nombre}</span>
                <span className="ml-auto shrink-0 text-sub">{detalle(l)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function CanalFoto({ url }: { url: string }) {
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando')
  return (
    <div className="relative aspect-video bg-black">
      <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" onLoad={() => setEstado('ok')} onError={() => setEstado('error')} />
      {estado !== 'ok' && (
        <div className="absolute inset-0 flex items-center justify-center text-[11px] text-white/60">
          {estado === 'cargando' ? <Loader2 size={16} className="animate-spin" aria-hidden /> : 'sin imagen'}
        </div>
      )}
    </div>
  )
}
