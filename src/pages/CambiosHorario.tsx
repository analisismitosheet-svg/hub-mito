import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowRight, Check, ChevronLeft, ChevronRight, Loader2, Plus, Repeat, Trash2, X } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'
import { ddmm, dow, horarioCorto, iso, localDe, localPlanilla, parsearTramos } from '@/lib/horarios'

/* ------------------------------------------------------------------ */
/*  RR. HH. / Locales → Planilla de cambios de horario (28/11/2026).    */
/*  El local carga los cambios de su local (quién cubre a quién,        */
/*  intercambio, cambio de horario, hora extra) y si «arreglan» entre   */
/*  ellos o hay que pagar. RR. HH. (y el admin) los aprueba o rechaza:  */
/*  al aprobar se actualiza la carga horaria de ese día                 */
/*  (rpc rrhh_resolver_cambio). Ver todo: cambios_horario.view (rr_hh); */
/*  cargar los de su local: cambios_horario.cargar (rol locales).       */
/*  SQL: sql/rrhh_cambios_horario.sql.                                   */
/* ------------------------------------------------------------------ */

type Tipo = 'cubre' | 'intercambio' | 'cambio' | 'extra'
type Compensacion = 'arreglan' | 'pagar' | 'no_aplica'
type Estado = 'pendiente' | 'aprobado' | 'rechazado'
interface Cambio {
  id: number; local: string; fecha: string; tipo: Tipo; legajo: string; horario: string | null; horas: number
  horario_antes: string | null; legajo_cubierto: string | null; horario_cubierto: string | null; horas_cubierto: number
  horario_cubierto_antes: string | null; compensacion: Compensacion; observacion: string | null; estado: Estado
  motivo_rechazo: string | null; cargado_at: string
}
interface Leg { legajo: string; nombre: string; local: string }
interface Asig { legajo: string; local: string; desde: string; hasta: string | null }

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
const DIA = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const TIPOS: { v: Tipo; t: string; ayuda: string }[] = [
  { v: 'cubre', t: 'Cubre a otro', ayuda: 'Una persona hace el turno (o parte) de otra.' },
  { v: 'intercambio', t: 'Intercambio', ayuda: 'Dos personas se cambian el horario ese día.' },
  { v: 'cambio', t: 'Cambio de horario', ayuda: 'Una persona trabaja en otro horario ese día.' },
  { v: 'extra', t: 'Hora extra', ayuda: 'Una persona trabaja de más ese día.' },
]
const COMP: { v: Compensacion; t: string }[] = [
  { v: 'arreglan', t: 'Arreglan entre ellos' },
  { v: 'pagar', t: 'Pagar horas' },
  { v: 'no_aplica', t: 'No aplica' },
]
const ESTILO_ESTADO: Record<Estado, string> = {
  pendiente: 'bg-amber-500/15 text-amber-500',
  aprobado: 'bg-emerald-500/15 text-emerald-500',
  rechazado: 'bg-red-500/15 text-red-400',
}
const ESTILO_TIPO: Record<Tipo, string> = {
  cubre: 'text-sky-500', intercambio: 'text-violet-500', cambio: 'text-teal-500', extra: 'text-orange-500',
}
const hoyIso = () => { const d = new Date(); return iso(d.getFullYear(), d.getMonth(), d.getDate()) }

export default function CambiosHorario() {
  const { isAdmin, perfil, can } = useAuth()
  const esRRHH = isAdmin || (perfil?.roles ?? []).includes('rr_hh')
  const verTodo = esRRHH || can('cambios_horario.view')
  const miLocal = localPlanilla(perfil?.local)
  const puedeCargar = esRRHH || (can('cambios_horario.cargar') && !!miLocal)

  const hoy = new Date()
  const [anio, setAnio] = useState(hoy.getFullYear())
  const [mes, setMes] = useState(hoy.getMonth())
  const [localSel, setLocalSel] = useState<string>(verTodo ? '' : miLocal ?? '')
  const [estadoSel, setEstadoSel] = useState<Estado | ''>(esRRHH ? 'pendiente' : '')
  const [cambios, setCambios] = useState<Cambio[]>([])
  const [legs, setLegs] = useState<Leg[]>([])
  const [asig, setAsig] = useState<Asig[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [rechazando, setRechazando] = useState<{ id: number; motivo: string } | null>(null)
  const [ocupado, setOcupado] = useState<number | null>(null)

  // formulario
  const [abierto, setAbierto] = useState(false)
  const [fLocal, setFLocal] = useState(miLocal ?? '')
  const [fFecha, setFFecha] = useState(hoyIso())
  const [fTipo, setFTipo] = useState<Tipo>('cubre')
  const [fLegajo, setFLegajo] = useState('')
  const [fHorario, setFHorario] = useState('')
  const [fCubierto, setFCubierto] = useState('')
  const [fHorarioCub, setFHorarioCub] = useState('')
  const [fComp, setFComp] = useState<Compensacion>('arreglan')
  const [fObs, setFObs] = useState('')
  const [antes, setAntes] = useState<{ legajo: string | null; cubierto: string | null }>({ legajo: null, cubierto: null })
  const [guardando, setGuardando] = useState(false)

  const desde = iso(anio, mes, 1)
  const hasta = iso(anio, mes, new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate())

  useEffect(() => {
    if (!supabase) return
    void supabase.rpc('rrhh_legajos_activos').then(({ data, error: e }) => {
      if (e) { setError(e.message); return }
      type F = { legajo: string; nombre: string; lugar: string | null; area_sector: string | null }
      setLegs(((data as F[] | null) ?? []).map((f) => ({ legajo: String(f.legajo).trim(), nombre: f.nombre, local: localDe(f.lugar, f.area_sector) }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre)))
    })
    void supabase.from('rrhh_planilla_locales').select('legajo,local,desde,hasta').then(({ data }) => setAsig((data as Asig[] | null) ?? []))
  }, [])

  const cargar = useCallback(async () => {
    if (!supabase) { setCargando(false); return }
    setCargando(true)
    let q = supabase.from('rrhh_cambios_horario').select('*').gte('fecha', desde).lte('fecha', hasta).order('fecha', { ascending: false }).order('id', { ascending: false })
    if (localSel) q = q.eq('local', localSel)
    if (estadoSel) q = q.eq('estado', estadoSel)
    const { data, error: e } = await q
    if (e) setError(e.message)
    setCambios(((data as Cambio[] | null) ?? []).map((c) => ({ ...c, horas: Number(c.horas), horas_cubierto: Number(c.horas_cubierto) })))
    setCargando(false)
  }, [desde, hasta, localSel, estadoSel])
  useEffect(() => { void cargar() }, [cargar])

  const nombre = useCallback((leg: string | null) => legs.find((l) => l.legajo === leg)?.nombre ?? leg ?? '', [legs])

  /** Locales del legajo en el mes de la fecha (Carga horaria → agregar / mover legajos) */
  const localesDe = useCallback((l: Leg, fecha: string): string[] => {
    const mes1 = `${fecha.slice(0, 8)}01`
    const rs = asig.filter((a) => a.legajo === l.legajo)
    if (!rs.length) return [l.local]
    return rs.filter((a) => a.desde <= mes1 && (!a.hasta || a.hasta >= mes1)).map((a) => a.local)
  }, [asig])
  const locales = useMemo(() => [...new Set(legs.map((l) => l.local))].sort(), [legs])
  const delLocal = useMemo(() => legs.filter((l) => fLocal && localesDe(l, fFecha).includes(fLocal)), [legs, fLocal, fFecha, localesDe])
  const otros = useMemo(() => legs.filter((l) => !delLocal.includes(l)), [legs, delLocal])

  // Horario planificado ese día (para mostrar «tenía» y guardarlo como foto)
  useEffect(() => {
    if (!supabase || !fFecha || (!fLegajo && !fCubierto)) { setAntes({ legajo: null, cubierto: null }); return }
    const ls = [fLegajo, fCubierto].filter(Boolean)
    void supabase.from('rrhh_carga_horaria').select('legajo,horario,tipo').eq('fecha', fFecha).in('legajo', ls).then(({ data }) => {
      const m = new Map(((data as { legajo: string; horario: string | null; tipo: string }[] | null) ?? []).map((r) => [r.legajo, r.tipo === 'trabajo' ? r.horario : r.tipo]))
      const a = { legajo: m.get(fLegajo) ?? null, cubierto: fCubierto ? m.get(fCubierto) ?? null : null }
      setAntes(a)
      // intercambio: cada uno hace lo del otro
      if (fTipo === 'intercambio') {
        if (!fHorario && a.cubierto && a.cubierto.includes('-')) setFHorario(horarioCorto(a.cubierto))
        if (!fHorarioCub && a.legajo && a.legajo.includes('-')) setFHorarioCub(horarioCorto(a.legajo))
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fFecha, fLegajo, fCubierto, fTipo])

  function limpiar() {
    setFLegajo(''); setFHorario(''); setFCubierto(''); setFHorarioCub(''); setFObs(''); setFComp('arreglan'); setFTipo('cubre')
  }

  const conCubierto = fTipo === 'cubre' || fTipo === 'intercambio'
  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!supabase) return
    setError(null); setAviso(null)
    if (!fLocal || !fFecha || !fLegajo) { setError('Completá local, fecha y quién.'); return }
    const h = parsearTramos(fHorario)
    if (h === 'error' || (!h.horario && fTipo !== 'cambio')) { setError('El horario no se entiende: probá «10 a 21» o «10-14 17-21».'); return }
    let hc: { horario: string | null; horas: number } = { horario: null, horas: 0 }
    if (conCubierto) {
      if (!fCubierto) { setError(fTipo === 'cubre' ? 'Elegí a quién cubre.' : 'Elegí con quién intercambia.'); return }
      if (fCubierto === fLegajo) { setError('Tiene que ser otra persona.'); return }
      const p = parsearTramos(fHorarioCub)
      if (p === 'error') { setError(`El horario de ${nombre(fCubierto)} no se entiende.`); return }
      hc = p
    }
    setGuardando(true)
    const { error: er } = await supabase.from('rrhh_cambios_horario').insert({
      local: fLocal, fecha: fFecha, tipo: fTipo, legajo: fLegajo, horario: h.horario, horas: h.horas, horario_antes: antes.legajo,
      legajo_cubierto: conCubierto ? fCubierto : null, horario_cubierto: conCubierto ? hc.horario : null, horas_cubierto: hc.horas,
      horario_cubierto_antes: conCubierto ? antes.cubierto : null, compensacion: fComp, observacion: fObs.trim() || null,
    })
    setGuardando(false)
    if (er) { setError(er.message); return }
    setAviso(esRRHH ? 'Cambio cargado. Aprobalo para que pase a la carga horaria.' : 'Cambio cargado. Queda pendiente hasta que RR. HH. lo apruebe.')
    limpiar()
    await cargar()
  }

  async function resolver(c: Cambio, aprobar: boolean, motivo?: string) {
    if (!supabase) return
    setOcupado(c.id); setError(null); setAviso(null)
    const { error: er } = await supabase.rpc('rrhh_resolver_cambio', { p_id: c.id, p_aprobar: aprobar, p_motivo: motivo ?? null })
    setOcupado(null)
    if (er) { setError(er.message); return }
    setRechazando(null)
    setAviso(aprobar ? `Aprobado: la carga horaria del ${ddmm(c.fecha)} quedó actualizada.` : 'Cambio rechazado.')
    await cargar()
  }

  async function borrar(c: Cambio) {
    if (!supabase) return
    setOcupado(c.id)
    const { error: er } = await supabase.from('rrhh_cambios_horario').delete().eq('id', c.id)
    setOcupado(null)
    if (er) { setError(er.message); return }
    await cargar()
  }

  function mover(d: number) {
    const x = new Date(anio, mes + d, 1)
    setAnio(x.getFullYear()); setMes(x.getMonth())
  }

  const pendientes = cambios.filter((c) => c.estado === 'pendiente').length
  const opcion = (l: Leg) => <option key={l.legajo} value={l.legajo}>{l.nombre} · {l.legajo}</option>
  const selectLegajo = (valor: string, set: (v: string) => void, etiqueta: string) => (
    <select value={valor} onChange={(e) => set(e.target.value)} aria-label={etiqueta} className="h-9 w-full rounded-lg border border-line bg-surface2 px-2 text-sm text-ink">
      <option value="">{etiqueta}…</option>
      {delLocal.length > 0 && <optgroup label={`De ${fLocal}`}>{delLocal.map(opcion)}</optgroup>}
      <optgroup label="De otro local">{otros.map(opcion)}</optgroup>
    </select>
  )
  const campo = 'h-9 w-full rounded-lg border border-line bg-surface2 px-2 text-sm text-ink'
  const etq = 'mb-1 block text-[11px] uppercase tracking-wider text-sub/70'

  return (
    <Layout>
      <BackButton />
      <header className="mb-4 mt-2">
        <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
          <Repeat size={22} className="text-violet-500" aria-hidden /> Planilla de cambios de horario
        </h1>
        <p className="mt-1 text-sm text-sub">
          {verTodo
            ? 'Cambios que cargan los locales: quién cubre a quién, intercambios, cambios de horario y horas extra. Al aprobarlos se actualiza la carga horaria de ese día.'
            : `Cargá los cambios de horario de ${miLocal ?? 'tu local'}. RR. HH. los aprueba y pasan a la carga horaria.`}
        </p>
      </header>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-xl border border-line bg-surface p-1">
          <button onClick={() => mover(-1)} className="btn-press rounded-lg p-1.5 text-sub hover:text-ink" aria-label="Mes anterior"><ChevronLeft size={18} /></button>
          <span className="min-w-[9.5rem] text-center text-sm font-semibold text-ink">{MESES[mes]} {anio}</span>
          <button onClick={() => mover(1)} className="btn-press rounded-lg p-1.5 text-sub hover:text-ink" aria-label="Mes siguiente"><ChevronRight size={18} /></button>
        </div>
        {verTodo && (
          <select value={localSel} onChange={(e) => setLocalSel(e.target.value)} aria-label="Local" className="h-10 rounded-xl border border-line bg-surface px-2 text-sm text-ink">
            <option value="">Todos los locales</option>
            {locales.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        )}
        <div className="inline-flex rounded-xl border border-line bg-surface p-1">
          {([['', 'Todos'], ['pendiente', 'Pendientes'], ['aprobado', 'Aprobados'], ['rechazado', 'Rechazados']] as const).map(([v, t]) => (
            <button
              key={v} onClick={() => setEstadoSel(v)} aria-pressed={estadoSel === v}
              className={`btn-press rounded-lg px-3 py-1.5 text-xs transition ${estadoSel === v ? 'bg-violet-500 font-semibold text-white' : 'text-sub hover:text-ink'}`}
            >
              {t}{v === 'pendiente' && estadoSel !== 'pendiente' && pendientes > 0 ? ` · ${pendientes}` : ''}
            </button>
          ))}
        </div>
        {puedeCargar && (
          <button
            onClick={() => { setAbierto((v) => !v); setAviso(null); if (!fLocal && localSel) setFLocal(localSel) }}
            className="btn-press ml-auto flex items-center gap-1.5 rounded-xl bg-violet-600 px-3 py-2 text-sm font-semibold text-white"
          >
            {abierto ? <X size={15} /> : <Plus size={15} />} {abierto ? 'Cerrar' : 'Nuevo cambio'}
          </button>
        )}
      </div>

      {error && <p role="alert" className="mb-3 text-sm text-red-400">{error}</p>}
      {aviso && <p className="mb-3 text-sm text-emerald-500">{aviso}</p>}

      {abierto && puedeCargar && (
        <form onSubmit={(e) => void guardar(e)} className="mb-4 rounded-2xl border border-violet-500/40 bg-violet-500/5 p-4">
          <div className="mb-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Tipo de cambio">
            {TIPOS.map((t) => (
              <button
                key={t.v} type="button" role="radio" aria-checked={fTipo === t.v} onClick={() => { setFTipo(t.v); setFHorario(''); setFHorarioCub('') }} title={t.ayuda}
                className={`btn-press rounded-lg border px-3 py-1.5 text-xs transition ${fTipo === t.v ? 'border-violet-500/60 bg-violet-500/15 font-semibold text-violet-400' : 'border-line bg-surface text-sub hover:text-ink'}`}
              >
                {t.t}
              </button>
            ))}
            <span className="self-center text-xs text-sub">{TIPOS.find((t) => t.v === fTipo)?.ayuda}</span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label>
              <span className={etq}>Local</span>
              {esRRHH ? (
                <select value={fLocal} onChange={(e) => setFLocal(e.target.value)} className={campo} aria-label="Local del cambio">
                  <option value="">Elegí el local…</option>
                  {locales.map((l) => <option key={l} value={l}>{l}</option>)}
                </select>
              ) : <div className={`${campo} flex items-center font-semibold`}>{fLocal}</div>}
            </label>
            <label>
              <span className={etq}>Fecha</span>
              <input type="date" value={fFecha} onChange={(e) => setFFecha(e.target.value)} className={campo} required />
            </label>
            <label className="lg:col-span-2">
              <span className={etq}>{fTipo === 'cubre' ? 'Quién cubre' : fTipo === 'intercambio' ? 'Una de las personas' : 'Quién'}</span>
              {selectLegajo(fLegajo, setFLegajo, 'Elegí el legajo')}
            </label>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-line bg-surface p-3">
              <p className="text-sm font-semibold text-ink">{fLegajo ? nombre(fLegajo) : 'Quién'}</p>
              <p className="mb-2 text-xs text-sub">Tenía: <b className="text-ink">{fLegajo ? horarioCorto(antes.legajo) : '—'}</b></p>
              <label>
                <span className={etq}>{fTipo === 'extra' ? 'Horario ese día (con la extra)' : 'Horario nuevo ese día'}</span>
                <input value={fHorario} onChange={(e) => setFHorario(e.target.value)} placeholder={fTipo === 'cambio' ? '10 a 21 (vacío = franco)' : '10 a 21  ·  10-14 17-21'} className={campo} />
              </label>
            </div>
            {conCubierto && (
              <div className="rounded-xl border border-line bg-surface p-3">
                <label>
                  <span className={etq}>{fTipo === 'cubre' ? 'A quién cubre' : 'Con quién intercambia'}</span>
                  {selectLegajo(fCubierto, setFCubierto, 'Elegí el legajo')}
                </label>
                <p className="mb-2 mt-1 text-xs text-sub">Tenía: <b className="text-ink">{fCubierto ? horarioCorto(antes.cubierto) : '—'}</b></p>
                <label>
                  <span className={etq}>Horario nuevo de {fCubierto ? nombre(fCubierto).split(' ')[0] : 'esa persona'}</span>
                  <input value={fHorarioCub} onChange={(e) => setFHorarioCub(e.target.value)} placeholder="Vacío = no trabaja ese día" className={campo} />
                </label>
              </div>
            )}
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-[auto_1fr_auto] sm:items-end">
            <div>
              <span className={etq}>Compensación</span>
              <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
                {COMP.map((c) => (
                  <button
                    key={c.v} type="button" onClick={() => setFComp(c.v)} aria-pressed={fComp === c.v}
                    className={`rounded-md px-2.5 py-1.5 text-xs ${fComp === c.v ? 'bg-violet-500 font-semibold text-white' : 'text-sub hover:text-ink'}`}
                  >
                    {c.t}
                  </button>
                ))}
              </div>
            </div>
            <label>
              <span className={etq}>Observación</span>
              <input value={fObs} onChange={(e) => setFObs(e.target.value)} placeholder="Ej.: se lo devuelve el sábado 10/10" className={campo} />
            </label>
            <button type="submit" disabled={guardando} className="btn-press flex h-9 items-center justify-center gap-1.5 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white disabled:opacity-50">
              {guardando && <Loader2 size={14} className="animate-spin" />} Guardar cambio
            </button>
          </div>
        </form>
      )}

      <div className="rounded-2xl border border-line bg-surface p-3">
        {cargando && !cambios.length ? (
          <p className="flex items-center gap-2 py-6 text-sm text-sub"><Loader2 size={16} className="animate-spin" /> Cargando…</p>
        ) : !cambios.length ? (
          <p className="py-6 text-center text-sm text-sub">No hay cambios de horario {estadoSel ? `${estadoSel === 'pendiente' ? 'pendientes' : estadoSel === 'aprobado' ? 'aprobados' : 'rechazados'} ` : ''}en {MESES[mes].toLowerCase()}.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem] text-sm">
              <thead className="text-left text-[11px] uppercase tracking-wider text-sub/70">
                <tr>
                  <th className="py-1.5 pr-3">Fecha</th>
                  {verTodo && !localSel && <th className="py-1.5 pr-3">Local</th>}
                  <th className="py-1.5 pr-3">Cambio</th>
                  <th className="py-1.5 pr-3">Horarios</th>
                  <th className="py-1.5 pr-3">Compensación</th>
                  <th className="py-1.5 pr-3">Estado</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {cambios.map((c) => (
                  <tr key={c.id} className="border-t border-line align-top">
                    <td className="whitespace-nowrap py-2 pr-3 tabular-nums text-ink">{DIA[dow(c.fecha)]} {ddmm(c.fecha)}</td>
                    {verTodo && !localSel && <td className="py-2 pr-3 text-xs text-sub">{c.local}</td>}
                    <td className="py-2 pr-3">
                      <span className={`text-xs font-semibold ${ESTILO_TIPO[c.tipo]}`}>{TIPOS.find((t) => t.v === c.tipo)?.t}</span>
                      <p className="text-ink">
                        {nombre(c.legajo)}
                        {c.legajo_cubierto && <> <span className="text-sub">{c.tipo === 'cubre' ? 'cubre a' : 'con'}</span> {nombre(c.legajo_cubierto)}</>}
                      </p>
                      {c.observacion && <p className="text-xs text-sub">{c.observacion}</p>}
                      {c.estado === 'rechazado' && c.motivo_rechazo && <p className="text-xs text-red-400">Rechazado: {c.motivo_rechazo}</p>}
                    </td>
                    <td className="py-2 pr-3 text-xs tabular-nums">
                      <p className="flex flex-wrap items-center gap-1">
                        <span className="text-sub">{nombre(c.legajo).split(' ')[0]}:</span>
                        <span className="text-sub line-through decoration-sub/50">{horarioCorto(c.horario_antes)}</span>
                        <ArrowRight size={11} className="text-sub" aria-hidden />
                        <b className="text-ink">{horarioCorto(c.horario)}</b>
                      </p>
                      {c.legajo_cubierto && (
                        <p className="flex flex-wrap items-center gap-1">
                          <span className="text-sub">{nombre(c.legajo_cubierto).split(' ')[0]}:</span>
                          <span className="text-sub line-through decoration-sub/50">{horarioCorto(c.horario_cubierto_antes)}</span>
                          <ArrowRight size={11} className="text-sub" aria-hidden />
                          <b className="text-ink">{horarioCorto(c.horario_cubierto)}</b>
                        </p>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-xs">
                      <span className={c.compensacion === 'pagar' ? 'font-semibold text-orange-500' : 'text-sub'}>{COMP.find((x) => x.v === c.compensacion)?.t}</span>
                    </td>
                    <td className="py-2 pr-3">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ESTILO_ESTADO[c.estado]}`}>
                        {c.estado === 'pendiente' ? 'Pendiente' : c.estado === 'aprobado' ? 'Aprobado' : 'Rechazado'}
                      </span>
                    </td>
                    <td className="py-1.5 text-right">
                      {c.estado === 'pendiente' && esRRHH && (
                        rechazando?.id === c.id ? (
                          <div className="flex items-center justify-end gap-1">
                            <input
                              autoFocus value={rechazando.motivo} onChange={(e) => setRechazando({ id: c.id, motivo: e.target.value })}
                              placeholder="Motivo (opcional)" className="h-8 w-40 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink"
                            />
                            <button disabled={ocupado === c.id} onClick={() => void resolver(c, false, rechazando.motivo)} className="rounded-lg bg-red-500 px-2 py-1 text-xs font-semibold text-white disabled:opacity-50">Rechazar</button>
                            <button onClick={() => setRechazando(null)} className="rounded-lg p-1 text-sub hover:text-ink" aria-label="Cancelar"><X size={14} /></button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-end gap-1">
                            <button disabled={ocupado === c.id} onClick={() => void resolver(c, true)} className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-xs font-semibold text-white disabled:opacity-50">
                              {ocupado === c.id ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Aprobar
                            </button>
                            <button onClick={() => setRechazando({ id: c.id, motivo: '' })} className="rounded-lg border border-line px-2 py-1 text-xs text-red-400 hover:bg-red-500/10">Rechazar</button>
                          </div>
                        )
                      )}
                      {c.estado === 'pendiente' && (esRRHH || puedeCargar) && rechazando?.id !== c.id && (
                        <button onClick={() => void borrar(c)} disabled={ocupado === c.id} className="ml-1 rounded-lg p-1 text-sub hover:bg-red-500/10 hover:text-red-400" title="Borrar" aria-label="Borrar cambio">
                          <Trash2 size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Layout>
  )
}
