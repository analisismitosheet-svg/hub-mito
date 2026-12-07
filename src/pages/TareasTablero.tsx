import { useCallback, useEffect, useMemo, useState, type DragEvent } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, AtSign, CircleCheck, Clock, KanbanSquare, Lightbulb, Play, Plus, Trash2, X } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import PermissionRoute from '@/components/PermissionRoute'
import TextoConMenciones, { ConMenciones } from '@/components/TextoConMenciones'
import { getArea } from '@/config/areas'
import { avisarMenciones, mencionadosEn, usuariosMencionables, type UsuarioMencionable } from '@/lib/menciones'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'

/* ------------------------------------------------------------------ */
/*  Organizador de tareas tipo Trello.                                  */
/*  Tres columnas: Ideas → En marcha → Hechas. Al mover una tarjeta se  */
/*  ponen solas las fechas (inicio al arrancar, fin al terminar) y se   */
/*  pueden corregir tocando la tarjeta. El tablero de cada área es     */
/*  compartido: el que entra al área ve todas sus tarjetas (selector    */
/*  «De quién»); editar/mover/borrar es del dueño y del admin           */
/*  (sql/tareas_tablero_area_compartida.sql). Tabla tareas_tablero     */
/*  (sql/tareas_tablero.sql). Uno por área en /tareas/<area>           */
/*  (sql/tareas_tablero_por_area.sql): WEB pide tareas.view, el resto   */
/*  el permiso de entrar al área (area_<id>.view).                      */
/*  Menciones (sql/menciones.sql): con @ en el título o la nota se      */
/*  nombra a alguien; esa persona ve la tarjeta (en cualquier tablero   */
/*  suyo, solo lectura) y le llega a la campana y por push.             */
/* ------------------------------------------------------------------ */

type Estado = 'idea' | 'marcha' | 'hecha'
interface Tarea {
  id: number
  usuario_id: string
  titulo: string
  nota: string | null
  etiqueta: string
  estado: Estado
  fecha_idea: string
  fecha_inicio: string | null
  fecha_fin: string | null
  area: string
  mencionados: string[]
}
const COLS = 'id,usuario_id,titulo,nota,etiqueta,estado,fecha_idea,fecha_inicio,fecha_fin,area,mencionados'

const COLUMNAS: { k: Estado; n: string; icon: typeof Lightbulb; color: string; boton: string }[] = [
  { k: 'idea', n: 'Ideas', icon: Lightbulb, color: '#8b5cf6', boton: 'Arrancar' },
  { k: 'marcha', n: 'En marcha', icon: Play, color: '#f59e0b', boton: 'Terminar' },
  { k: 'hecha', n: 'Hechas', icon: CircleCheck, color: '#10b981', boton: '' },
]
const ETIQUETAS: Record<string, string> = {
  General: 'border-slate-400/40 bg-slate-400/15 text-slate-500',
  Local: 'border-sky-500/40 bg-sky-500/15 text-sky-500',
  Depósito: 'border-pink-500/40 bg-pink-500/15 text-pink-500',
  Marketing: 'border-orange-500/40 bg-orange-500/15 text-orange-500',
  Compras: 'border-lime-500/40 bg-lime-500/15 text-lime-600',
  Sistemas: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-500',
  RR_HH: 'border-violet-500/40 bg-violet-500/15 text-violet-500',
}
const nombreEtiqueta = (e: string) => e.replace('_', '. ') + (e === 'RR_HH' ? '.' : '')

type Filtro = 'todo' | 'semana' | 'atrasadas'

/** Hoy en Córdoba, como 'aaaa-mm-dd' */
function hoyIso() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Cordoba' }).format(new Date())
}
const ddmm = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`
const dias = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5)
function lunesIso(hoy: string) {
  const d = new Date(`${hoy}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

/** Ruta /tareas/:areaId: valida el área y el permiso antes de mostrar el tablero */
export default function TareasTableroRuta() {
  const { areaId = '' } = useParams()
  const area = getArea(areaId)
  if (!area) {
    return (
      <Layout>
        <BackButton />
        <p className="mt-4 text-sub">Área no encontrada.</p>
      </Layout>
    )
  }
  return (
    <PermissionRoute permiso={area.id === 'web' ? 'tareas.view' : `area_${area.id}.view`}>
      <TareasTablero key={area.id} area={area.id} nombreArea={area.name} />
    </PermissionRoute>
  )
}

function TareasTablero({ area, nombreArea }: { area: string; nombreArea: string }) {
  const { isAdmin, user } = useAuth()
  const [tareas, setTareas] = useState<Tarea[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filtro, setFiltro] = useState<Filtro>('todo')
  const [duenos, setDuenos] = useState<{ id: string; nombre: string }[]>([])
  // todos arrancan viendo las tarjetas de todos los del área (la RLS ya filtra por área)
  const [dueno, setDueno] = useState<string>('todos')
  const [arrastrando, setArrastrando] = useState<number | null>(null)
  const [sobre, setSobre] = useState<Estado | null>(null)
  const [nueva, setNueva] = useState('')
  const [etiquetaNueva, setEtiquetaNueva] = useState('General')
  const [errNueva, setErrNueva] = useState(false)
  const [editando, setEditando] = useState<Tarea | null>(null)
  const [usuarios, setUsuarios] = useState<UsuarioMencionable[]>([])
  const [params, setParams] = useSearchParams()
  const hoy = hoyIso()

  useEffect(() => { void usuariosMencionables().then(setUsuarios) }, [])
  // ?tarjeta=ID (lo usa la bandeja de menciones): abre esa tarjeta
  const tarjetaUrl = params.get('tarjeta')
  useEffect(() => {
    if (!tarjetaUrl || cargando) return
    const t = tareas.find((x) => String(x.id) === tarjetaUrl)
    if (t) setEditando(t)
    setParams((p) => { p.delete('tarjeta'); return p }, { replace: true })
  }, [tarjetaUrl, cargando, tareas, setParams])

  const cargar = useCallback(async () => {
    if (!supabase) return
    const { data, error: e } = await supabase
      .from('tareas_tablero')
      .select(COLS)
      // las de esta área + las de cualquier área donde me mencionaron
      .or(user?.id ? `area.eq.${area},mencionados.cs.{${user.id}}` : `area.eq.${area}`)
      .order('fecha_idea', { ascending: false })
      .order('id', { ascending: false })
      .limit(1000)
    if (e) setError(e.message)
    setTareas((data as Tarea[] | null) ?? [])
    setCargando(false)
  }, [area, user?.id])
  useEffect(() => { void cargar() }, [cargar])
  useEffect(() => {
    if (supabase) void supabase.rpc('tareas_tablero_duenos', { p_area: area }).then(({ data }) => setDuenos((data as { id: string; nombre: string }[] | null) ?? []))
  }, [tareas.length, area])

  const lunes = lunesIso(hoy)
  const visibles = useMemo(() => tareas.filter((t) => {
    if (dueno === 'yo' && t.usuario_id !== user?.id) return false
    if (dueno !== 'yo' && dueno !== 'todos' && t.usuario_id !== dueno) return false
    if (filtro === 'semana') return [t.fecha_idea, t.fecha_inicio, t.fecha_fin].some((f) => f && f >= lunes)
    if (filtro === 'atrasadas') return t.estado !== 'hecha' && dias(t.fecha_idea, hoy) > 7
    return true
  }), [tareas, dueno, filtro, lunes, hoy, user?.id])

  const nombreDueno = useCallback((id: string) => duenos.find((d) => d.id === id)?.nombre ?? usuarios.find((u) => u.id === id)?.nombre ?? '', [duenos, usuarios])
  const esMia = (t: Tarea) => t.usuario_id === user?.id || isAdmin
  const meMenciono = (t: Tarea) => !!user?.id && t.usuario_id !== user.id && t.mencionados.includes(user.id)

  /** Avisa a los mencionados de la tarjeta (la base no repite a los que ya estaban) */
  function avisar(t: Pick<Tarea, 'id' | 'titulo' | 'nota' | 'area' | 'mencionados'>) {
    if (!t.mencionados.length) return
    void avisarMenciones({
      para: t.mencionados,
      modulo: 'tareas',
      ref: String(t.id),
      ruta: `/tareas/${t.area}?tarjeta=${t.id}`,
      titulo: `Organizador de tareas · ${getArea(t.area)?.name ?? t.area}`,
      extracto: [t.titulo, t.nota].filter(Boolean).join(' — '),
    })
  }

  async function guardar(id: number, cambios: Partial<Tarea>) {
    if (!supabase) return
    const previa = tareas.find((t) => t.id === id)
    if (previa && ('titulo' in cambios || 'nota' in cambios)) {
      const titulo = cambios.titulo ?? previa.titulo
      const nota = 'nota' in cambios ? cambios.nota ?? null : previa.nota
      const mencionados = mencionadosEn([titulo, nota], usuarios).filter((u) => u !== previa.usuario_id)
      cambios = { ...cambios, mencionados }
      avisar({ ...previa, titulo, nota, mencionados })
    }
    setTareas((ts) => ts.map((t) => (t.id === id ? { ...t, ...cambios } : t)))
    const { error: e } = await supabase.from('tareas_tablero').update(cambios).eq('id', id)
    if (e) { setError(e.message); void cargar() }
  }

  function mover(t: Tarea, estado: Estado) {
    if (t.estado === estado) return
    const c: Partial<Tarea> = { estado }
    if (estado === 'idea') { c.fecha_inicio = null; c.fecha_fin = null }
    if (estado === 'marcha') { c.fecha_inicio = t.fecha_inicio ?? hoy; c.fecha_fin = null }
    if (estado === 'hecha') { c.fecha_inicio = t.fecha_inicio ?? hoy; c.fecha_fin = hoy }
    void guardar(t.id, c)
  }

  async function agregar() {
    if (!supabase) return
    const titulo = nueva.trim()
    if (!titulo) { setErrNueva(true); return }
    const mencionados = mencionadosEn([titulo], usuarios).filter((u) => u !== user?.id)
    const { data, error: e } = await supabase
      .from('tareas_tablero')
      .insert({ titulo, etiqueta: etiquetaNueva, fecha_idea: hoy, area, mencionados })
      .select(COLS)
      .single()
    if (e) { setError(e.message); return }
    setTareas((ts) => [data as Tarea, ...ts])
    avisar(data as Tarea)
    setNueva('')
  }

  async function borrar(id: number) {
    if (!supabase || !window.confirm('¿Borrar esta tarjeta?')) return
    const { error: e } = await supabase.from('tareas_tablero').delete().eq('id', id)
    if (e) { setError(e.message); return }
    setTareas((ts) => ts.filter((t) => t.id !== id))
    setEditando(null)
  }

  function soltar(ev: DragEvent, estado: Estado) {
    ev.preventDefault()
    setSobre(null)
    const t = tareas.find((x) => x.id === arrastrando)
    if (t && esMia(t)) mover(t, estado)
    setArrastrando(null)
  }

  const hechas = visibles.filter((t) => t.estado === 'hecha' && t.fecha_fin)
  const promedio = hechas.length ? Math.round(hechas.reduce((a, t) => a + dias(t.fecha_idea, t.fecha_fin!), 0) / hechas.length) : 0
  const verDueno = dueno === 'todos'

  return (
    <Layout>
      <BackButton />
      <header className="mb-4 mt-2">
        <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
          <KanbanSquare size={22} className="text-violet-500" aria-hidden /> Organizador de tareas
          <span className="text-base font-normal text-sub">· {nombreArea}</span>
        </h1>
        <p className="mt-1 text-sm text-sub">Arrastrá las tarjetas de una columna a otra. Las fechas se ponen solas; tocá una tarjeta para corregirlas.</p>
      </header>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {([['todo', 'Todo'], ['semana', 'Esta semana'], ['atrasadas', 'Atrasadas +7 días']] as [Filtro, string][]).map(([k, n]) => (
          <button key={k} type="button" onClick={() => setFiltro(k)} aria-pressed={filtro === k}
            className={`btn-press rounded-lg border px-2.5 py-1 text-xs transition ${filtro === k ? 'border-violet-500/60 bg-violet-500/15 font-semibold text-violet-500' : 'border-line bg-surface text-sub hover:text-ink'}`}>
            {n}
          </button>
        ))}
        {duenos.length > 1 && (
          <select value={dueno} onChange={(e) => setDueno(e.target.value)} aria-label="De quién"
            className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink">
            <option value="todos">Todas las personas</option>
            <option value="yo">Mis tarjetas</option>
            {duenos.filter((d) => d.id !== user?.id).map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
          </select>
        )}
        <span className="ml-auto text-xs text-sub">
          {hechas.length} hechas{hechas.length ? ` · promedio ${promedio} días de idea a terminada` : ''}
        </span>
      </div>

      {error && <p className="mb-3 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-500">{error}</p>}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {COLUMNAS.map((col, ix) => {
          const lista = visibles.filter((t) => t.estado === col.k)
          const Icono = col.icon
          return (
            <section key={col.k}
              onDragOver={(e) => { e.preventDefault(); setSobre(col.k) }}
              onDragLeave={() => setSobre((s) => (s === col.k ? null : s))}
              onDrop={(e) => soltar(e, col.k)}
              className={`flex min-h-[240px] flex-col gap-2 rounded-2xl border-2 border-dashed bg-surface p-3 transition ${sobre === col.k ? 'border-violet-500/60' : 'border-transparent'}`}>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Icono size={18} style={{ color: col.color }} aria-hidden /> {col.n}
                <span className="ml-auto rounded-full bg-surface2 px-2 text-xs font-normal text-sub">{lista.length}</span>
              </h2>

              {col.k === 'idea' && (
                <div className="rounded-xl border border-line bg-surface2 p-2">
                  <div className="flex gap-2">
                    <TextoConMenciones value={nueva} onChange={(v) => { setNueva(v); setErrNueva(false) }}
                      onKeyDown={(e) => { if (e.key === 'Enter') void agregar() }}
                      placeholder="Escribí la idea y Enter · @ para nombrar a alguien" aria-label="Nueva idea"
                      className="h-9 w-full rounded-lg border border-line bg-surface px-2 text-sm text-ink" />
                    <button type="button" onClick={() => void agregar()} aria-label="Agregar idea"
                      className="btn-press flex h-9 w-9 items-center justify-center rounded-lg bg-violet-500 text-white"><Plus size={18} /></button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {Object.keys(ETIQUETAS).map((e) => (
                      <button key={e} type="button" onClick={() => setEtiquetaNueva(e)} aria-pressed={etiquetaNueva === e}
                        className={`rounded-md border px-1.5 py-0.5 text-[11px] transition ${etiquetaNueva === e ? ETIQUETAS[e] + ' font-semibold' : 'border-line text-sub'}`}>
                        {nombreEtiqueta(e)}
                      </button>
                    ))}
                  </div>
                  {errNueva && <p className="mt-1 text-xs text-red-500">Escribí algo primero</p>}
                </div>
              )}

              {cargando && <p className="text-xs text-sub">Cargando…</p>}
              {!cargando && !lista.length && <p className="py-4 text-center text-xs text-sub/70">Sin tarjetas</p>}

              {lista.map((t) => {
                const atraso = t.estado !== 'hecha' ? dias(t.fecha_idea, hoy) : 0
                const mia = esMia(t)
                const otraArea = t.area !== area
                return (
                  <article key={t.id} draggable={mia}
                    onDragStart={() => setArrastrando(t.id)} onDragEnd={() => { setArrastrando(null); setSobre(null) }}
                    onClick={() => setEditando(t)}
                    className={`rounded-xl border bg-surface2 p-2.5 text-sm text-ink transition hover:border-violet-500/40 ${mia ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'} ${meMenciono(t) ? 'border-violet-500/40' : 'border-line'} ${arrastrando === t.id ? 'opacity-40' : ''}`}>
                    <div className="mb-1 flex items-center gap-1.5">
                      <span className={`rounded-md border px-1.5 text-[11px] ${ETIQUETAS[t.etiqueta] ?? ETIQUETAS.General}`}>{nombreEtiqueta(t.etiqueta)}</span>
                      {(verDueno || !mia) && <span className="truncate text-[11px] text-sub">{nombreDueno(t.usuario_id)}</span>}
                      {otraArea && <span className="truncate text-[11px] text-sub">· {getArea(t.area)?.name ?? t.area}</span>}
                      {meMenciono(t) && <span className="ml-auto flex shrink-0 items-center gap-0.5 rounded-md bg-violet-500/15 px-1.5 text-[11px] font-semibold text-violet-500"><AtSign size={11} aria-hidden /> te mencionó</span>}
                    </div>
                    <p className={t.estado === 'hecha' ? 'text-sub' : ''}><ConMenciones texto={t.titulo} usuarios={usuarios} /></p>
                    {t.nota && <p className="mt-0.5 line-clamp-2 text-xs text-sub"><ConMenciones texto={t.nota} usuarios={usuarios} /></p>}
                    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-sub">
                      <span className="flex items-center gap-1"><Lightbulb size={12} style={{ color: COLUMNAS[0].color }} /> {ddmm(t.fecha_idea)}</span>
                      {t.fecha_inicio && <span className="flex items-center gap-1"><Play size={12} style={{ color: COLUMNAS[1].color }} /> {ddmm(t.fecha_inicio)}</span>}
                      {t.fecha_fin
                        ? <span className="flex items-center gap-1"><CircleCheck size={12} style={{ color: COLUMNAS[2].color }} /> {ddmm(t.fecha_fin)} · {dias(t.fecha_idea, t.fecha_fin)} días</span>
                        : <span className={`flex items-center gap-1 ${atraso > 7 ? 'font-semibold text-red-500' : ''}`}><Clock size={12} /> hace {atraso} días</span>}
                    </div>
                    {mia && <div className="mt-2 flex gap-1.5" onClick={(e) => e.stopPropagation()}>
                      {ix > 0 && (
                        <button type="button" onClick={() => mover(t, COLUMNAS[ix - 1].k)} aria-label="Volver a la columna anterior"
                          className="btn-press flex h-7 items-center rounded-md border border-line px-2 text-sub hover:text-ink"><ArrowLeft size={14} /></button>
                      )}
                      {col.boton && (
                        <button type="button" onClick={() => mover(t, COLUMNAS[ix + 1].k)}
                          className="btn-press flex h-7 items-center gap-1 rounded-md border border-line px-2 text-xs text-ink hover:border-violet-500/40">
                          {col.boton} <ArrowRight size={14} />
                        </button>
                      )}
                    </div>}
                  </article>
                )
              })}
            </section>
          )
        })}
      </div>

      {editando && (
        <Editor tarea={editando} soloLectura={!esMia(editando)} mencion={meMenciono(editando)} usuarios={usuarios}
          nombreDueno={nombreDueno(editando.usuario_id)} onCerrar={() => setEditando(null)} onBorrar={() => void borrar(editando.id)}
          onGuardar={(c) => { void guardar(editando.id, c); setEditando(null) }} />
      )}
    </Layout>
  )
}

function Editor({ tarea, soloLectura, mencion, usuarios, nombreDueno, onCerrar, onGuardar, onBorrar }: {
  tarea: Tarea
  soloLectura: boolean
  mencion: boolean
  usuarios: UsuarioMencionable[]
  nombreDueno: string
  onCerrar: () => void
  onGuardar: (c: Partial<Tarea>) => void
  onBorrar: () => void
}) {
  const [titulo, setTitulo] = useState(tarea.titulo)
  const [nota, setNota] = useState(tarea.nota ?? '')
  const [etiqueta, setEtiqueta] = useState(tarea.etiqueta)
  const [fIdea, setFIdea] = useState(tarea.fecha_idea)
  const [fIni, setFIni] = useState(tarea.fecha_inicio ?? '')
  const [fFin, setFFin] = useState(tarea.fecha_fin ?? '')
  const [err, setErr] = useState<string | null>(null)

  function aceptar() {
    if (!titulo.trim()) { setErr('El título no puede quedar vacío'); return }
    if (!fIdea) { setErr('Falta la fecha de la idea'); return }
    if (fIni && fIni < fIdea) { setErr('El inicio no puede ser antes de la idea'); return }
    if (fFin && fFin < (fIni || fIdea)) { setErr('El fin no puede ser antes del inicio'); return }
    const estado: Estado = fFin ? 'hecha' : fIni ? 'marcha' : 'idea'
    onGuardar({
      titulo: titulo.trim(), nota: nota.trim() || null, etiqueta, estado,
      fecha_idea: fIdea, fecha_inicio: fIni || (fFin ? fIdea : null), fecha_fin: fFin || null,
    })
  }

  const campo = 'h-9 w-full rounded-lg border border-line bg-surface2 px-2 text-sm text-ink'
  if (soloLectura) {
    return (
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center" onClick={onCerrar}>
        <div className="w-full max-w-md rounded-2xl border border-line bg-[var(--surface-solid)] p-4" onClick={(e) => e.stopPropagation()}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-base font-semibold text-ink">
              {mencion
                ? <><AtSign size={17} className="text-violet-500" aria-hidden /> Te mencionó {nombreDueno || 'alguien'}</>
                : <><KanbanSquare size={17} className="text-violet-500" aria-hidden /> Tarjeta de {nombreDueno || 'otra persona'}</>}
            </h2>
            <button type="button" onClick={onCerrar} aria-label="Cerrar" className="text-sub hover:text-ink"><X size={20} /></button>
          </div>
          <p className="text-[11px] text-sub">{getArea(tarea.area)?.name ?? tarea.area} · {nombreEtiqueta(tarea.etiqueta)} · {COLUMNAS.find((c) => c.k === tarea.estado)?.n}</p>
          <p className="mt-2 text-sm font-medium text-ink"><ConMenciones texto={tarea.titulo} usuarios={usuarios} /></p>
          {tarea.nota && <p className="mt-2 whitespace-pre-wrap text-sm text-sub"><ConMenciones texto={tarea.nota} usuarios={usuarios} /></p>}
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-sub">
            <span>Idea {ddmm(tarea.fecha_idea)}</span>
            {tarea.fecha_inicio && <span>Arrancó {ddmm(tarea.fecha_inicio)}</span>}
            {tarea.fecha_fin && <span>Terminada {ddmm(tarea.fecha_fin)}</span>}
          </div>
          <p className="mt-3 text-[11px] text-sub/70">Solo la puede cambiar quien la creó.</p>
          <div className="mt-4 flex justify-end">
            <button type="button" onClick={onCerrar} className="btn-press rounded-lg border border-line px-3 py-1.5 text-sm text-sub">Cerrar</button>
          </div>
        </div>
      </div>
    )
  }
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center" onClick={onCerrar}>
      <div className="w-full max-w-md rounded-2xl border border-line bg-[var(--surface-solid)] p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink">Editar tarjeta</h2>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="text-sub hover:text-ink"><X size={20} /></button>
        </div>
        <label className="mb-1 block text-xs text-sub">Título</label>
        <TextoConMenciones value={titulo} onChange={(v) => { setTitulo(v); setErr(null) }} className={campo} aria-label="Título" />
        <label className="mb-1 mt-3 block text-xs text-sub">Nota <span className="text-sub/70">· @ para nombrar a alguien</span></label>
        <TextoConMenciones multiline rows={3} value={nota} onChange={setNota} aria-label="Nota"
          className="w-full rounded-lg border border-line bg-surface2 px-2 py-1.5 text-sm text-ink" />
        <p className="mb-1 mt-3 text-xs text-sub">Etiqueta</p>
        <div className="flex flex-wrap gap-1">
          {Object.keys(ETIQUETAS).map((e) => (
            <button key={e} type="button" onClick={() => setEtiqueta(e)} aria-pressed={etiqueta === e}
              className={`rounded-md border px-1.5 py-0.5 text-xs ${etiqueta === e ? ETIQUETAS[e] + ' font-semibold' : 'border-line text-sub'}`}>
              {nombreEtiqueta(e)}
            </button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <div><label className="mb-1 block text-xs text-sub">Idea</label>
            <input type="date" value={fIdea} onChange={(e) => { setFIdea(e.target.value); setErr(null) }} className={campo} /></div>
          <div><label className="mb-1 block text-xs text-sub">Arrancó</label>
            <input type="date" value={fIni} onChange={(e) => { setFIni(e.target.value); setErr(null) }} className={campo} /></div>
          <div><label className="mb-1 block text-xs text-sub">Terminada</label>
            <input type="date" value={fFin} onChange={(e) => { setFFin(e.target.value); setErr(null) }} className={campo} /></div>
        </div>
        <p className="mt-1 text-[11px] text-sub/70">Sin fechas de inicio ni fin queda en Ideas; con inicio, En marcha; con fin, Hechas.</p>
        {err && <p className="mt-2 text-xs text-red-500">{err}</p>}
        <div className="mt-4 flex items-center gap-2">
          <button type="button" onClick={onBorrar} className="btn-press flex items-center gap-1 rounded-lg border border-red-500/40 px-3 py-1.5 text-sm text-red-500">
            <Trash2 size={15} /> Borrar
          </button>
          <button type="button" onClick={onCerrar} className="btn-press ml-auto rounded-lg border border-line px-3 py-1.5 text-sm text-sub">Cancelar</button>
          <button type="button" onClick={aceptar} className="btn-press rounded-lg bg-violet-500 px-3 py-1.5 text-sm font-semibold text-white">Guardar</button>
        </div>
      </div>
    </div>
  )
}
