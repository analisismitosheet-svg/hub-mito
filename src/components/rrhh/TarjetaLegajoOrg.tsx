import { useEffect, useState } from 'react'
import { Check, Plus, Trash2, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'

/* ------------------------------------------------------------------ */
/*  Tarjeta del legajo del Organigrama empresarial (RR. HH.).           */
/*  Se abre al tocar una persona del árbol: todos los datos del legajo  */
/*  (de empleados: los ve quien tiene rrhh.empleados.view) y todas sus  */
/*  tareas, en una lista con su origen:                                 */
/*    Propia (rrhh_org_tareas) · Área (rrhh_org_areas.tareas de cada    */
/*    área a cargo) · Puesto (rrhh_org_puestos.tareas).                 */
/*  Áreas y tareas propias las cambian admin y rol rr_hh.              */
/* ------------------------------------------------------------------ */

export interface AreaOrg { nombre: string; color: string; tareas: string[] }
export interface TareaOrg { id: number; legajo: string; texto: string; frecuencia: string; hecha: boolean }
export interface PersonaOrg { legajo: string; nombre: string; horas: number | null; plan: boolean }
export interface Equipo { legajo: string; nombre: string; puesto: string; color: string }

interface Props {
  persona: PersonaOrg
  lugar: string
  puesto: { nombre: string; color: string; tareas: string[] }
  jefe: { puesto: string; nombre: string | null } | null
  equipo: Equipo[]
  areasCatalogo: AreaOrg[]
  areas: string[]
  tareas: TareaOrg[]
  puedeEditar: boolean
  /** puestos a los que se puede mover (no en Locales) */
  puestos?: { id: number; nombre: string }[]
  puestoId?: number
  onCambio: () => void
  onIr: (legajo: string) => void
  onMover?: (destino: number) => void
  onSacar?: () => void
  onClose: () => void
}

interface Ficha {
  dni: string | null; cuil: string | null; fecha_nacimiento: string | null; sexo: string | null
  telefono: string | null; email: string | null; domicilio: string | null
  fecha_ingreso: string | null; convenio: string | null; categoria: string | null; tipo_contrato: string | null
  obra_social: string | null; prepaga: string | null; entrega_remeras: string | null
  contacto_emergencia: string | null; parentesco: string | null; telefono_emergencia: string | null
  estado_legajo: string | null
}
const CAMPOS = 'dni,cuil,fecha_nacimiento,sexo,telefono,email,domicilio,fecha_ingreso,convenio,categoria,tipo_contrato,obra_social,prepaga,entrega_remeras,contacto_emergencia,parentesco,telefono_emergencia,estado_legajo'
const FRECUENCIAS = ['Diaria', 'Semanal', 'Mensual', 'Única']

const fechaLinda = (v: string | null) => {
  const m = String(v ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : v || ''
}
function mesesDesde(iso: string | null): number {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return 0
  const d = new Date(iso.slice(0, 10) + 'T00:00:00'), hoy = new Date()
  let m = (hoy.getFullYear() - d.getFullYear()) * 12 + (hoy.getMonth() - d.getMonth())
  if (hoy.getDate() < d.getDate()) m--
  return Math.max(0, m)
}
function antiguedad(iso: string | null): string {
  const m = mesesDesde(iso), a = Math.floor(m / 12)
  if (m <= 0) return ''
  return a >= 1 ? `${a} año${a > 1 ? 's' : ''}` : `${m} mes${m > 1 ? 'es' : ''}`
}
function vacaciones(iso: string | null): string {
  if (!iso) return ''
  const m = mesesDesde(iso), a = Math.floor(m / 12)
  return `${a >= 10 ? 28 : a >= 5 ? 21 : a >= 1 ? 14 : Math.round((14 * m) / 12)} días`
}
/** Nombre de la nómina: «APELLIDO NOMBRE» (a veces «Apellido, Nombre») → nombre y apellido */
function partes(n: string): { ap: string; nom: string } {
  if (n.includes(',')) { const [ap, nom] = n.split(','); return { ap: ap.trim(), nom: (nom ?? '').trim() } }
  const [ap = '', ...resto] = n.trim().split(/\s+/)
  return { ap, nom: resto.join(' ') }
}
export const iniciales = (n: string) => {
  const { ap, nom } = partes(n)
  return ((nom[0] ?? '') + (ap[0] ?? '')).toUpperCase() || '?'
}
const nombrePila = (n: string) => {
  const p = partes(n).nom.split(/\s+/)[0] || n
  return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()
}

export default function TarjetaLegajoOrg(p: Props) {
  const { persona, puesto } = p
  const [ficha, setFicha] = useState<Ficha | null>(null)
  const [fichaLista, setFichaLista] = useState(false)
  const [foto, setFoto] = useState<string | null>(null)
  const [nueva, setNueva] = useState('')
  const [frec, setFrec] = useState('Diaria')
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [mover, setMover] = useState<number | ''>(p.puestoId ?? '')

  useEffect(() => {
    const sb = supabase
    if (!sb) return
    setFicha(null); setFichaLista(false); setFoto(null); setMover(p.puestoId ?? '')
    void sb.from('empleados').select(CAMPOS).eq('legajo', persona.legajo).limit(1).then(({ data }) => {
      setFicha(((data as Ficha[] | null) ?? [])[0] ?? null)
      setFichaLista(true)
    })
    void sb.storage.from('legajos-fotos').createSignedUrl(`${persona.legajo}.jpg`, 3600).then(({ data }) => setFoto(data?.signedUrl ?? null))
  }, [persona.legajo, p.puestoId])

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') p.onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [p])

  async function correr(fn: () => PromiseLike<{ error: { message: string } | null }>) {
    setOcupado(true); setError(null)
    const { error: e } = await fn()
    setOcupado(false)
    if (e) setError(e.message)
    else p.onCambio()
  }
  const sb = supabase!
  const sumarArea = (area: string) => correr(() => sb.from('rrhh_org_legajo_areas').insert({ legajo: persona.legajo, area }))
  const quitarArea = (area: string) => correr(() => sb.from('rrhh_org_legajo_areas').delete().eq('legajo', persona.legajo).eq('area', area))
  const tildar = (t: TareaOrg) => correr(() => sb.from('rrhh_org_tareas').update({ hecha: !t.hecha, hecha_at: t.hecha ? null : new Date().toISOString() }).eq('id', t.id))
  const quitarTarea = (t: TareaOrg) => { if (confirm(`¿Quitar la tarea «${t.texto}»?`)) void correr(() => sb.from('rrhh_org_tareas').delete().eq('id', t.id)) }
  async function sumarTarea() {
    const texto = nueva.trim()
    if (!texto) return
    await correr(() => sb.from('rrhh_org_tareas').insert({ legajo: persona.legajo, texto, frecuencia: frec }))
    setNueva('')
  }

  const colorArea = (a: string) => p.areasCatalogo.find((x) => x.nombre === a)?.color ?? '#64748b'
  const tArea = p.areas.flatMap((a) => (p.areasCatalogo.find((x) => x.nombre === a)?.tareas ?? []).map((t) => ({ t, a })))
  const total = p.tareas.length + tArea.length + puesto.tareas.length
  const hechas = p.tareas.filter((t) => t.hecha).length
  const ant = antiguedad(ficha?.fecha_ingreso ?? null)
  const dato = (k: string, v: string | null | undefined, ancho = false) => (
    <div className={`min-w-0 rounded-lg bg-surface2 px-2.5 py-1.5 ${ancho ? 'col-span-2' : ''}`}>
      <span className="block text-[10px] uppercase tracking-wider text-sub">{k}</span>
      <b className="break-words text-[13px] font-semibold text-ink">{v || '—'}</b>
    </div>
  )
  const titulo = (t: string) => (
    <h3 className="mb-1.5 mt-4 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-sub">{t}<span className="h-px flex-1 bg-line" /></h3>
  )
  const origen = (txt: string, color: string) => (
    <span className="whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: `${color}2e`, color }}>{txt}</span>
  )

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3" onClick={(e) => { if (e.target === e.currentTarget) p.onClose() }}>
      <div className="relative max-h-[92vh] w-full max-w-5xl overflow-auto rounded-2xl border border-line bg-surface shadow-2xl" role="dialog" aria-label={`Legajo ${persona.nombre}`}>
        <div className="h-1.5" style={{ background: puesto.color }} />
        <button onClick={p.onClose} className="absolute right-3 top-4 rounded-lg border border-line bg-surface2 p-1.5 text-ink hover:border-sky-500" aria-label="Cerrar"><X size={18} /></button>

        <div className="flex items-center gap-4 border-b border-line py-4 pl-5 pr-14">
          {foto
            ? <img src={foto} alt="" onError={() => setFoto(null)} className="h-16 w-16 flex-none rounded-full object-cover" />
            : <span className="grid h-16 w-16 flex-none place-items-center rounded-full text-xl font-extrabold" style={{ background: `${puesto.color}40`, color: puesto.color }}>{iniciales(persona.nombre)}</span>}
          <div className="min-w-0">
            <h2 className="font-display text-xl font-semibold text-ink">{persona.nombre}</h2>
            <p className="text-sm text-sub">
              Legajo {persona.legajo} · {p.lugar}
              {p.jefe && <> · responde a <b className="text-ink">{p.jefe.puesto}</b>{p.jefe.nombre ? ` (${p.jefe.nombre})` : ''}</>}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
              <span className="rounded-md border px-2 py-0.5 font-bold" style={{ color: puesto.color, borderColor: `${puesto.color}70`, background: `${puesto.color}22` }}>{puesto.nombre}</span>
              {persona.horas != null && <span className="rounded-md border border-line bg-surface2 px-2 py-0.5 text-sub">{persona.horas} h/semana</span>}
              {ant && <span className="rounded-md border border-line bg-surface2 px-2 py-0.5 text-sub">{ant} en la empresa</span>}
              {persona.plan && <span className="rounded-md border border-line bg-surface2 px-2 py-0.5 text-sub">Plan</span>}
              {ficha?.estado_legajo && <span className="rounded-md border border-line bg-surface2 px-2 py-0.5 text-sub">{ficha.estado_legajo.toLowerCase()}</span>}
            </div>
          </div>
        </div>

        {error && <p role="alert" className="mx-5 mt-3 text-sm text-red-400">{error}</p>}

        <div className="grid md:grid-cols-[1fr_1.15fr]">
          <div className="px-5 pb-5">
            {fichaLista && !ficha ? (
              <p className="mt-4 rounded-xl border border-line bg-surface2 p-3 text-sm text-sub">No tenés permiso para ver los datos personales del legajo (se ven con acceso a RR. HH. → Empleados).</p>
            ) : (
              <>
                {titulo('Datos personales')}
                <div className="grid grid-cols-2 gap-1.5">
                  {dato('DNI', ficha?.dni)}{dato('CUIL', ficha?.cuil)}
                  {dato('Nacimiento', fechaLinda(ficha?.fecha_nacimiento ?? null))}{dato('Sexo', ficha?.sexo)}
                  {dato('Teléfono', ficha?.telefono)}{dato('Email', ficha?.email)}
                  {dato('Domicilio', ficha?.domicilio, true)}
                </div>
                {titulo('Datos laborales')}
                <div className="grid grid-cols-2 gap-1.5">
                  {dato('Ingreso', fechaLinda(ficha?.fecha_ingreso ?? null))}{dato('Antigüedad', ant)}
                  {dato('Convenio', ficha?.convenio)}{dato('Categoría', ficha?.categoria)}
                  {dato('Contrato', ficha?.tipo_contrato)}{dato('Vacaciones', vacaciones(ficha?.fecha_ingreso ?? null))}
                  {dato('Obra social', ficha?.obra_social)}{dato('Prepaga', ficha?.prepaga)}
                  {dato('Entrega remeras', fechaLinda(ficha?.entrega_remeras ?? null))}
                </div>
                {titulo('Contacto de emergencia')}
                <div className="grid grid-cols-2 gap-1.5">
                  {dato('Contacto', [ficha?.contacto_emergencia, ficha?.parentesco && `(${ficha.parentesco})`].filter(Boolean).join(' '))}
                  {dato('Teléfono', ficha?.telefono_emergencia)}
                </div>
              </>
            )}
            {p.equipo.length > 0 && (
              <>
                {titulo(`Tiene a cargo (${p.equipo.length})`)}
                <div className="flex flex-wrap gap-1.5">
                  {p.equipo.map((g) => (
                    <button key={g.legajo} onClick={() => p.onIr(g.legajo)} className="flex items-center gap-2 rounded-lg border border-transparent bg-surface2 px-2 py-1 text-left hover:border-line2">
                      <span className="grid h-6 w-6 place-items-center rounded-full text-[10px] font-extrabold" style={{ background: `${g.color}40`, color: g.color }}>{iniciales(g.nombre)}</span>
                      <span className="text-xs font-bold leading-tight text-ink">{g.nombre}<small className="block font-normal text-sub">{g.puesto}</small></span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="border-t border-line px-5 pb-5 md:border-l md:border-t-0">
            <div className="mt-4 grid grid-cols-4 gap-1.5 text-center">
              {[[total, 'tareas en total'], [p.areas.length, 'áreas a cargo'], [`${hechas}/${p.tareas.length}`, 'propias hechas'], [p.equipo.length, 'personas a cargo']].map(([n, t]) => (
                <div key={String(t)} className="rounded-lg bg-surface2 px-1 py-2"><b className="block text-lg text-sky-500">{n}</b><span className="text-[10.5px] text-sub">{t}</span></div>
              ))}
            </div>

            {titulo('Áreas a cargo')}
            <div className="flex flex-wrap gap-1.5">
              {p.areas.length ? p.areas.map((a) => (
                <span key={a} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold" style={{ color: colorArea(a), borderColor: `${colorArea(a)}66`, background: `${colorArea(a)}22` }}>
                  {a}
                  {p.puedeEditar && <button disabled={ocupado} onClick={() => void quitarArea(a)} className="opacity-60 hover:opacity-100" aria-label={`Quitar ${a}`}><X size={12} /></button>}
                </span>
              )) : <span className="text-sm text-sub">Sin áreas a cargo</span>}
            </div>
            {p.puedeEditar && (
              <select value="" disabled={ocupado} onChange={(e) => e.target.value && void sumarArea(e.target.value)} className="mt-2 h-9 w-full rounded-lg border border-line bg-surface2 px-2 text-sm text-ink">
                <option value="">＋ Sumar área…</option>
                {p.areasCatalogo.filter((a) => !p.areas.includes(a.nombre)).map((a) => <option key={a.nombre}>{a.nombre}</option>)}
              </select>
            )}

            {titulo(`Todas sus tareas (${total})`)}
            <div className="space-y-1.5">
              {p.tareas.map((t) => (
                <div key={t.id} className="flex items-start gap-2 rounded-lg bg-surface2 px-2.5 py-2">
                  <button disabled={!p.puedeEditar || ocupado} onClick={() => void tildar(t)} aria-label={t.hecha ? 'Marcar sin hacer' : 'Marcar hecha'}
                    className={`mt-0.5 grid h-4 w-4 flex-none place-items-center rounded border ${t.hecha ? 'border-sky-500 bg-sky-500 text-white' : 'border-line2'}`}>
                    {t.hecha && <Check size={12} strokeWidth={3} />}
                  </button>
                  <span className={`flex-1 text-sm ${t.hecha ? 'text-sub line-through' : 'text-ink'}`}>{t.texto}<small className="block text-[11px] text-sub no-underline">asignada a {nombrePila(persona.nombre)}</small></span>
                  <span className="whitespace-nowrap rounded-md bg-surface px-1.5 py-0.5 text-[10px] text-sub">{t.frecuencia}</span>
                  {origen('Propia', '#0ea5e9')}
                  {p.puedeEditar && <button disabled={ocupado} onClick={() => quitarTarea(t)} className="text-sub hover:text-red-400" aria-label="Quitar tarea"><Trash2 size={13} /></button>}
                </div>
              ))}
              {tArea.map(({ t, a }, i) => (
                <div key={`a${i}`} className="flex items-start gap-2 rounded-lg bg-surface2 px-2.5 py-2">
                  <span className="flex-1 text-sm text-ink">{t}<small className="block text-[11px] text-sub">por tener a cargo {a}</small></span>
                  {origen(a, colorArea(a))}
                </div>
              ))}
              {puesto.tareas.map((t, i) => (
                <div key={`p${i}`} className="flex items-start gap-2 rounded-lg bg-surface2 px-2.5 py-2">
                  <span className="flex-1 text-sm text-ink">{t}<small className="block text-[11px] text-sub">por ser {puesto.nombre}</small></span>
                  {origen('Puesto', puesto.color)}
                </div>
              ))}
              {!total && <p className="text-sm text-sub">Todavía no tiene tareas.</p>}
            </div>
            {p.puedeEditar && (
              <form onSubmit={(e) => { e.preventDefault(); void sumarTarea() }} className="mt-2 flex gap-1.5">
                <input value={nueva} onChange={(e) => setNueva(e.target.value)} placeholder={`Nueva tarea para ${nombrePila(persona.nombre)}…`} className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface2 px-2 text-sm text-ink" />
                <select value={frec} onChange={(e) => setFrec(e.target.value)} className="h-9 rounded-lg border border-line bg-surface2 px-1.5 text-sm text-ink">
                  {FRECUENCIAS.map((f) => <option key={f}>{f}</option>)}
                </select>
                <button disabled={ocupado || !nueva.trim()} className="btn-press grid h-9 w-9 place-items-center rounded-lg bg-sky-500 text-white disabled:opacity-50" aria-label="Sumar tarea"><Plus size={16} /></button>
              </form>
            )}
            <p className="mt-2 text-[11px] text-sub"><b>Propia</b>: solo de esta persona · <b>Área</b>: la trae cada área a cargo · <b>Puesto</b>: la tiene todo el que ocupa el puesto.</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
          {p.puestos && p.puedeEditar ? (
            <>
              <select value={mover} onChange={(e) => setMover(Number(e.target.value))} className="h-9 rounded-lg border border-line bg-surface2 px-2 text-sm text-ink">
                {p.puestos.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
              </select>
              <button disabled={mover === '' || mover === p.puestoId} onClick={() => mover !== '' && p.onMover?.(mover)} className="btn-press h-9 rounded-lg border border-line bg-surface2 px-3 text-sm text-ink disabled:opacity-50">Mover de puesto</button>
              <button onClick={p.onSacar} className="btn-press mr-auto h-9 rounded-lg border border-line bg-surface2 px-3 text-sm text-red-400">Sacar del puesto</button>
            </>
          ) : <span className="mr-auto text-xs text-sub">{p.puestos ? '' : 'El cargo en el local se cambia en RR. HH. → Carga horaria'}</span>}
          <button onClick={p.onClose} className="btn-press h-9 rounded-lg bg-sky-500 px-4 text-sm font-semibold text-white">Listo</button>
        </div>
      </div>
    </div>
  )
}
