import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { ArrowRightLeft, Check, ChevronLeft, ChevronRight, Copy, GripVertical, Loader2, Pencil, Search, Store, Trash2, User, UserPlus, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import FichaLegajo from '@/components/rrhh/FichaLegajo'
import SugeridosLocal from '@/components/rrhh/SugeridosLocal'
import {
  CARGOS, cargoDe, calcularRank, colorPct, colorPuntaje, detalleRank, leerDatosRank,
  grupoDe, GRUPOS, NOVEDADES, PESOS_DEF, type Cargo, type DatosRank, type Grupo, type Pesos,
} from '@/lib/rankLegajos'
import {
  dow, ddmm, duracion, hhmm, iso, localDe, lunesDe, parsearHora, sumarDias, tramosDe,
  type Apertura, type Carga, type Emp, type Marcacion,
} from '@/lib/horarios'

/* ------------------------------------------------------------------ */
/*  Planilla horaria de RR. HH. (27/11/2026), con el estilo de la       */
/*  planilla de Excel de los locales: tipo (LOCAL 1, 2… o PPP) · legajo */
/*  · lunes a domingo con entrada / salida (dos tramos si es turno      */
/*  cortado) y las horas abajo.                                          */
/*  - modo «carga»: UN horario semanal por mes (el empleado hace lo     */
/*    mismo las 4 semanas). Cada día de la semana se guarda en todas    */
/*    sus fechas del mes (rrhh_carga_horaria sigue siendo por fecha);   */
/*    si alguna semana difiere (vacaciones, cambio) se marca con «•».   */
/*    Editable solo por admin y rol rr_hh.                              */
/*  - modo «marcaciones»: por semana, lo que fichó el reloj             */
/*    (rrhh_marcaciones) contra lo planificado ese día. Solo lectura.   */
/* ------------------------------------------------------------------ */

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
const APERTURA_DEF = { dias: 'lunes a domingos', abre: '10:00', cierra: '21:00' }
const TOLERANCIA = 5 // minutos para marcar tarde / temprano
const LS_LOCAL = 'carga-horaria.local'
const LS_PESOS = 'carga-horaria.pesos-rank'
/** Lugares que no van en la planilla (los legajos siguen en la nómina, solo no se muestran) */
const LOCALES_OCULTOS = new Set(['SOCIO'])

type Guardar = (emp: Emp, fecha: string, c: Omit<Carga, 'legajo' | 'fecha' | 'local'> | null) => Promise<boolean>

/* ---------------- celda de Carga horaria (editable) ---------------- */

interface DiaCargaProps { emp: Emp; fecha: string; carga: Carga | undefined; varia?: string; enOtro?: string; apertura: Apertura; editable: boolean; r: number; d: number; onGuardar: Guardar }

function DiaCarga({ emp, fecha, carga, varia, enOtro, apertura, editable, r, d, onGuardar }: DiaCargaProps) {
  const tr = carga?.tipo === 'trabajo' ? tramosDe(carga.horario) : []
  const [e0, s0] = tr[0] ?? ['', '']
  const [e1, s1] = tr[1] ?? ['', '']
  const marca = carga?.tipo === 'vacaciones' ? 'V' : carga?.tipo === 'licencia' ? 'L' : carga?.tipo === 'falta' ? 'F' : ''
  const [ent, setEnt] = useState(marca || e0)
  const [sal, setSal] = useState(s0)
  const [ent2, setEnt2] = useState(e1)
  const [sal2, setSal2] = useState(s1)
  const [cortado, setCortado] = useState(!!e1)
  const [estado, setEstado] = useState<'ok' | 'error' | 'falta' | 'guardando'>('ok')
  const reset = useCallback(() => {
    setEnt(marca || e0); setSal(s0); setEnt2(e1); setSal2(s1); setCortado(!!e1); setEstado('ok')
  }, [marca, e0, s0, e1, s1])
  useEffect(() => { reset() }, [reset])

  async function confirmar() {
    if (!editable) return
    const e = ent.trim().toLowerCase()
    // la falta la deja la planilla de cambios de horario: si no se tocó, queda como está
    if (carga?.tipo === 'falta' && e === 'f') { setEstado('ok'); return }
    if (e === 'v' || e === 'l' || e === 'f') {
      setEstado('guardando')
      const ok = await onGuardar(emp, fecha, e === 'f' ? null : { tipo: e === 'v' ? 'vacaciones' : 'licencia', horario: null, horas: 0 })
      setEstado(ok ? 'ok' : 'error')
      return
    }
    const pares = [[parsearHora(ent), parsearHora(sal)], [parsearHora(ent2), parsearHora(sal2)]]
    if (pares.some(([a, b]) => a === 'error' || b === 'error')) { setEstado('error'); return }
    if (pares.some(([a, b]) => !!a !== !!b)) { setEstado('falta'); return }
    const validos = pares.filter(([a, b]) => a && b) as [string, string][]
    if (!validos.length) {
      if (carga) { setEstado('guardando'); setEstado((await onGuardar(emp, fecha, null)) ? 'ok' : 'error') }
      else { setCortado(false); setEstado('ok') }
      return
    }
    const horario = validos.map(([a, b]) => `${a}-${b}`).join(' ')
    if (horario === carga?.horario) { setEstado('ok'); return }
    setEstado('guardando')
    const min = validos.reduce((t, [a, b]) => t + duracion(a, b), 0)
    const ok = await onGuardar(emp, fecha, { tipo: 'trabajo', horario, horas: Math.round((min / 60) * 100) / 100 })
    setEstado(ok ? 'ok' : 'error')
  }

  function teclas(ev: KeyboardEvent<HTMLInputElement>, c: number | null) {
    const ir = (dr: number, dc: number) => {
      if (c == null) return
      const el = document.querySelector<HTMLInputElement>(`input[data-hr="${r + dr}"][data-hc="${c + dc}"]`)
      if (el) { ev.preventDefault(); el.focus(); el.select() }
    }
    const v = ev.currentTarget.value
    if (ev.key === 'Enter') ir(0, 1)
    else if (ev.key === 'Escape') reset()
    else if (ev.key === 'ArrowDown') ir(1, 0)
    else if (ev.key === 'ArrowUp') ir(-1, 0)
    else if (ev.key === 'ArrowRight' && ev.currentTarget.selectionStart === v.length) ir(0, 1)
    else if (ev.key === 'ArrowLeft' && ev.currentTarget.selectionStart === 0) ir(0, -1)
  }
  // Se guarda cuando el foco sale del día (no al pasar de un casillero a otro del mismo día)
  const salir = (ev: FocusEvent<HTMLDivElement>) => {
    if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) void confirmar()
  }

  const franco = !carga || carga.tipo === 'franco'
  const especial = carga?.tipo === 'vacaciones' || carga?.tipo === 'licencia' || carga?.tipo === 'falta'
  const fondo = especial
    ? carga!.tipo === 'vacaciones' ? 'bg-teal-500/15' : carga!.tipo === 'falta' ? 'bg-red-500/15' : 'bg-amber-500/15'
    : franco ? (enOtro ? 'bg-surface2' : emp.plan ? 'bg-emerald-500/10' : 'bg-sky-500/15') : ''
  const pie = especial
    ? carga!.tipo === 'vacaciones' ? 'Vacac.' : carga!.tipo === 'falta' ? 'Falta' : 'Licencia'
    : franco ? (estado === 'falta' ? 'falta hora' : enOtro ? `en ${enOtro}` : 'Franco') : hhmm(carga!.horas * 60)
  const ultimaSal = tr.length ? tr[tr.length - 1][1] : ''
  const rojoSal = (s: string) => !!s && s === ultimaSal && s < apertura.cierra
  const input = 'h-7 w-full min-w-0 bg-transparent text-center text-[12px] tabular-nums outline-none focus:bg-[var(--surface-solid)] focus:ring-1 focus:ring-sky-500'
  const anillo = estado === 'error' ? 'ring-1 ring-red-500' : estado === 'falta' ? 'ring-1 ring-amber-500' : ''
  const titulo = carga?.tipo === 'falta' && estado === 'ok' ? `Falta (cambio de horario aprobado). Tenía ${carga.horario ?? 'horario'}. F = franco; V / L o un horario la reemplazan.`
    : estado === 'error' ? 'Hora no válida: probá 10, 10:30 o 17 (o V / L en la entrada)' : estado === 'falta' ? 'Falta la entrada o la salida' : undefined
  const par = (a: string, b: string, setA: (v: string) => void, setB: (v: string) => void, cA: number | null, rojoA: boolean, rojoB: boolean, segundo = false) => (
    <div className={`grid grid-cols-2 divide-x divide-line ${segundo ? 'border-t border-dashed border-line' : ''}`}>
      <input
        value={a} readOnly={!editable} aria-label={`${segundo ? 'Segunda entrada' : 'Entrada'} ${emp.nombre} ${fecha}`} placeholder={editable && (franco || segundo) ? '–' : ''}
        onChange={(e) => { setA(e.target.value); setEstado('ok') }} onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => teclas(e, cA)} data-hr={cA != null ? r : undefined} data-hc={cA != null ? cA : undefined}
        className={`${input} ${rojoA ? 'font-semibold text-red-400' : 'text-ink'} placeholder:text-sub/40 ${editable ? '' : 'cursor-default'}`}
      />
      <input
        value={b} readOnly={!editable} aria-label={`${segundo ? 'Segunda salida' : 'Salida'} ${emp.nombre} ${fecha}`} placeholder={editable && (franco || segundo) ? '–' : ''}
        onChange={(e) => { setB(e.target.value); setEstado('ok') }} onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => teclas(e, cA != null ? cA + 1 : null)} data-hr={cA != null ? r : undefined} data-hc={cA != null ? cA + 1 : undefined}
        className={`${input} ${rojoB ? 'font-semibold text-red-400' : 'text-ink'} placeholder:text-sub/40 ${editable ? '' : 'cursor-default'}`}
      />
    </div>
  )

  return (
    <div onBlur={salir} className={`group/dia overflow-hidden rounded-lg border border-line ${fondo} ${anillo} ${estado === 'guardando' ? 'opacity-60' : ''}`} title={titulo}>
      {especial ? (
        <input
          value={ent} readOnly={!editable} aria-label={`${emp.nombre} ${fecha}`}
          onChange={(e) => { setEnt(e.target.value); setEstado('ok') }} onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => teclas(e, d * 2)} data-hr={r} data-hc={d * 2}
          className={`${input} font-bold ${carga!.tipo === 'vacaciones' ? 'text-teal-500' : carga!.tipo === 'falta' ? 'text-red-400' : 'text-amber-500'}`}
        />
      ) : (
        <>
          {par(ent, sal, setEnt, setSal, d * 2, !!e0 && e0 > apertura.abre, rojoSal(s0))}
          {cortado && par(ent2, sal2, setEnt2, setSal2, null, false, rojoSal(s1), true)}
        </>
      )}
      <div className={`flex items-center justify-center gap-1 border-t border-line py-0.5 text-center text-[10px] tabular-nums ${franco || especial ? 'text-sub' : emp.plan ? 'bg-emerald-500/10 text-ink' : 'bg-sky-500/10 text-ink'} ${estado === 'falta' ? 'text-amber-500' : ''}`}>
        {pie}
        {varia && <span className="font-bold text-amber-500" title={varia}>•</span>}
        {editable && !especial && !cortado && (
          <button
            type="button" onClick={() => setCortado(true)} tabIndex={-1}
            className="rounded px-0.5 leading-none text-sub opacity-0 transition hover:text-sky-500 focus:opacity-100 group-hover/dia:opacity-100"
            title="Agregar un segundo tramo (turno cortado)" aria-label="Agregar turno cortado"
          >
            +
          </button>
        )}
      </div>
    </div>
  )
}

/* ---------------- celda de Marcaciones (solo lectura) ---------------- */

function DiaMarcas({ emp, marca, carga, pasado }: { emp: Emp; marca: Marcacion | undefined; carga: Carga | undefined; pasado: boolean }) {
  const plan = carga?.tipo === 'trabajo' ? tramosDe(carga.horario) : []
  const tr = tramosDe(marca?.horario)
  const fichadas = (marca?.marcas ?? '').split(' ').filter(Boolean)
  // «22:00M» = fichada cargada a mano en el reloj
  const manuales = new Set(fichadas.filter((m) => m.endsWith('M')).map((m) => m.slice(0, -1)))
  const sueltas = marca?.incompleta ? fichadas.map((m) => m.replace(/M$/, '')).slice(tr.length * 2) : []
  const conM = (h: string) => (manuales.has(h)
    ? <>{h}<sup className="ml-px text-[8px] font-bold text-violet-400" title="Fichada cargada a mano en el reloj">M</sup></>
    : h)
  const planTxt = carga
    ? carga.tipo === 'trabajo' ? `Planificado: ${carga.horario ?? `${carga.horas} h`}` : carga.tipo === 'falta' ? `Falta avisada (tenía ${carga.horario ?? 'horario'})` : `Planificado: ${carga.tipo}`
    : 'Sin horario planificado'
  const tarde = !!(plan.length && tr.length && aMinSeguro(tr[0][0]) > aMinSeguro(plan[0][0]) + TOLERANCIA)
  const temprano = !!(plan.length && tr.length && aMinSeguro(tr[tr.length - 1][1]) < aMinSeguro(plan[plan.length - 1][1]) - TOLERANCIA)
  const ausente = pasado && plan.length > 0 && !marca
  const sinPlan = !!marca && !plan.length
  const fondo = ausente || carga?.tipo === 'falta' ? 'bg-red-500/15' : carga?.tipo === 'vacaciones' ? 'bg-teal-500/15' : carga?.tipo === 'licencia' ? 'bg-amber-500/15'
    : !marca ? (emp.plan ? 'bg-emerald-500/10' : 'bg-sky-500/15') : sinPlan ? 'bg-violet-500/10' : ''
  const celda = 'h-7 text-center text-[12px] leading-7 tabular-nums'
  const pie = marca ? hhmm(marca.horas * 60)
    : ausente ? 'Ausente' : carga?.tipo === 'falta' ? 'Falta avisada' : carga?.tipo === 'vacaciones' ? 'Vacac.' : carga?.tipo === 'licencia' ? 'Licencia' : plan.length ? plan.map(([a, b]) => `${a}-${b}`.replace(/:00/g, '')).join(' ') : 'Franco'
  const detalle = [planTxt, marca?.marcas ? `Fichadas: ${fichadas.map((m) => (m.endsWith('M') ? `${m.slice(0, -1)} (manual)` : m)).join(' ')}` : null, marca?.incompleta ? 'Falta una fichada' : null, tarde ? 'Entró tarde' : null, temprano ? 'Salió temprano' : null]
    .filter(Boolean).join(' · ')

  return (
    <div className={`overflow-hidden rounded-lg border ${marca?.incompleta ? 'border-amber-500/70' : 'border-line'} ${fondo}`} title={detalle}>
      {tr.length || sueltas.length ? (
        [...tr, ...sueltas.map((s) => [s, '?'] as [string, string])].map(([a, b], i) => (
          <div key={i} className={`grid grid-cols-2 divide-x divide-line ${i ? 'border-t border-dashed border-line' : ''}`}>
            <span className={`${celda} ${i === 0 && tarde ? 'font-semibold text-red-400' : 'text-ink'}`}>{conM(a)}</span>
            <span className={`${celda} ${b === '?' ? 'font-bold text-amber-500' : i === tr.length - 1 && temprano ? 'font-semibold text-red-400' : 'text-ink'}`}>{b === '?' ? b : conM(b)}</span>
          </div>
        ))
      ) : (
        <div className={`${celda} text-sub/50`}>–</div>
      )}
      <div className={`border-t border-line py-0.5 text-center text-[10px] tabular-nums ${ausente ? 'font-semibold text-red-400' : marca ? (emp.plan ? 'bg-emerald-500/10 text-ink' : 'bg-sky-500/10 text-ink') : 'text-sub'}`}>
        {pie}
      </div>
    </div>
  )
}
const aMinSeguro = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5))

/* ------------------------------------------------------------------ */

interface Props {
  modo: 'carga' | 'marcaciones'
  /** Admin o rol rr_hh: puede modificar la carga horaria */
  puedeEditar: boolean
  /** Algo extra a la derecha de la barra (p. ej. «Subir Excel») */
  acciones?: ReactNode
  /** Cambia para volver a leer los datos (después de subir marcaciones) */
  recargar?: number
  /** Para el import de marcaciones: la lista de empleados */
  onEmpleados?: (emps: Emp[]) => void
}

/** Una columna de la planilla: en Carga horaria un día de la semana (todas sus fechas del mes); en Marcaciones una fecha. */
interface Columna { key: string; titulo: string; sub: string; fechas: string[]; fecha?: string; fuera?: boolean }

interface Asig { id: number; legajo: string; local: string; desde: string; hasta: string | null }
const DESDE_SIEMPRE = '2000-01-01'

const DIAS_SEMANA = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
/** El mes de RR. HH. va del 26 del mes anterior al 25 (noviembre = 26/10 al 25/11) */
export function periodoMes(anio: number, mes: number): { desde: string; hasta: string } {
  const a = new Date(anio, mes - 1, 26)
  return { desde: iso(a.getFullYear(), a.getMonth(), 26), hasta: iso(anio, mes, 25) }
}
/** Mes al que pertenece una fecha: del 26 en adelante ya es el mes siguiente */
function mesDe(d: Date): { anio: number; mes: number } {
  const x = d.getDate() >= 26 ? new Date(d.getFullYear(), d.getMonth() + 1, 1) : d
  return { anio: x.getFullYear(), mes: x.getMonth() }
}

const ordenCargo = (c: Cargo) => CARGOS.findIndex((x) => x.k === c)

const firma = (c: Carga | undefined) =>(c ? `${c.tipo}|${c.horario ?? ''}|${c.horas}` : '')

export default function PlanillaMensual({ modo, puedeEditar, acciones, recargar = 0, onEmpleados }: Props) {
  const hoy = new Date()
  const hoyIso = iso(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())
  const [anio, setAnio] = useState(() => mesDe(hoy).anio)
  const [mes, setMes] = useState(() => mesDe(hoy).mes)
  const [vista, setVista] = useState<'local' | 'legajo'>('local')
  const [emps, setEmps] = useState<Emp[]>([])
  const [cargas, setCargas] = useState<Map<string, Carga>>(new Map())
  const [marcas, setMarcas] = useState<Map<string, Marcacion>>(new Map())
  const [feriados, setFeriados] = useState<Map<string, string>>(new Map())
  const [aperturas, setAperturas] = useState<Map<string, Apertura>>(new Map())
  const [local, setLocal] = useState<string>(() => { try { return localStorage.getItem(LS_LOCAL) ?? '' } catch { return '' } })
  const [legajo, setLegajo] = useState('')
  const [busca, setBusca] = useState('')
  const [editAp, setEditAp] = useState<Apertura | null>(null)
  const [cargando, setCargando] = useState(true)
  const [copiando, setCopiando] = useState(false)
  const [asig, setAsig] = useState<Asig[]>([])
  const [agregando, setAgregando] = useState(false)
  const [buscaAlta, setBuscaAlta] = useState('')
  const [eleccion, setEleccion] = useState<{ emp: Emp; otros: string[]; cargo?: Cargo } | null>(null)
  const [grupoSug, setGrupoSug] = useState<Grupo | ''>('venta')
  const [verSug, setVerSug] = useState(true)
  const [accion, setAccion] = useState<{ legajo: string; tipo: 'mover' | 'quitar'; destino?: string } | null>(null)
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  /** Cargo de cada legajo en cada local (`legajo|local`); sin fila = vendedor o PPP si es plan */
  const [cargos, setCargos] = useState<Map<string, { cargo: Cargo; orden: number }>>(new Map())
  const [cargoAlta, setCargoAlta] = useState<Cargo | null>(null)
  const [datosRank, setDatosRank] = useState<DatosRank | null>(null)
  const [errorRank, setErrorRank] = useState<string | null>(null)
  const [arrastre, setArrastre] = useState<{ legajo: string; nombre: string; x: number; y: number; sobre: string | null } | null>(null)
  /** Pesos del rank (editables, se guardan en este navegador) */
  const [pesos, setPesos] = useState<Pesos>(() => {
    try { const p = JSON.parse(localStorage.getItem(LS_PESOS) ?? 'null') as Pesos | null; if (p?.nov?.length === PESOS_DEF.nov.length) return p } catch { /* sin storage */ }
    return PESOS_DEF
  })
  useEffect(() => { try { localStorage.setItem(LS_PESOS, JSON.stringify(pesos)) } catch { /* sin storage */ } }, [pesos])
  /** Aviso de abajo con «Deshacer» (cambio de lugar, de cargo o de local) */
  const [toast, setToast] = useState<{ texto: string; deshacer?: () => void } | null>(null)
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 9000); return () => clearTimeout(t) }, [toast])
  /** Menú «⇄ Local» abierto en la tarjeta de este legajo */
  const [menuLocal, setMenuLocal] = useState<string | null>(null)
  /** Filas que se iluminan un momento después de moverse */
  const [resaltar, setResaltar] = useState<string[]>([])
  useEffect(() => { if (!resaltar.length) return; const t = setTimeout(() => setResaltar([]), 1600); return () => clearTimeout(t) }, [resaltar])

  const esCarga = modo === 'carga'
  const editable = esCarga && puedeEditar
  // El mes de RR. HH.: del 26 del mes anterior al 25
  const { desde, hasta } = periodoMes(anio, mes)

  // Carga horaria: un lunes a domingo con todas las fechas de cada día en el mes
  const columnas: Columna[] = useMemo(() => {
    const fechasDe = (i: number) => {
      const out: string[] = []
      for (let f = desde; f <= hasta; f = sumarDias(f, 1)) if ((dow(f) + 6) % 7 === i) out.push(f)
      return out
    }
    return DIAS_SEMANA.map((t, i) => { const fs = fechasDe(i); return { key: t, titulo: t, sub: `×${fs.length}`, fechas: fs } })
  }, [desde, hasta])
  // Marcaciones: las semanas del mes, una debajo de la otra (los días fuera del 26–25 quedan vacíos)
  const semanas: Columna[][] = useMemo(() => {
    const out: Columna[][] = []
    for (let l = lunesDe(desde); l <= hasta; l = sumarDias(l, 7)) {
      out.push(DIAS_SEMANA.map((t, i) => {
        const f = sumarDias(l, i)
        const fuera = f < desde || f > hasta
        return { key: f, titulo: t, sub: ddmm(f), fechas: fuera ? [] : [f], fecha: f, fuera }
      }))
    }
    return out
  }, [desde, hasta])

  // Empleados activos con legajo; puesto = LOCAL 1, 2… (por horas y nombre) o PPP si es plan
  useEffect(() => {
    if (!supabase) return
    void supabase
      .from('empleados')
      .select('legajo,nombre,lugar,area_sector,horas,estado_legajo')
      .not('legajo', 'is', null)
      .or('estado_legajo.in.("NOMINA ACTIVA","PLANES ACTIVOS"),estado_legajo.is.null')
      .order('nombre')
      .range(0, 1999)
      .then(({ data, error: e }) => {
        if (e) { setError(e.message); return }
        type Fila = { legajo: string; nombre: string; lugar: string | null; area_sector: string | null; horas: number | string | null; estado_legajo: string | null }
        const base: Emp[] = ((data as Fila[] | null) ?? []).map((f) => ({
          legajo: String(f.legajo).trim(),
          nombre: f.nombre,
          local: localDe(f.lugar, f.area_sector),
          horasSem: f.horas == null || f.horas === '' ? null : Number(f.horas),
          plan: (f.estado_legajo || '').toUpperCase() === 'PLANES ACTIVOS',
          puesto: '',
        }))
        setEmps(base)
        onEmpleados?.(base)
      })
    void leerAsig()
    void supabase.from('rrhh_locales_apertura').select('local,dias,abre,cierra').then(({ data }) => {
      setAperturas(new Map(((data as Apertura[] | null) ?? []).map((a) => [a.local, a])))
    })
  }, [onEmpleados])

  async function leerAsig() {
    if (!supabase) return
    const [{ data, error: e }, { data: cs, error: e2 }] = await Promise.all([
      supabase.from('rrhh_planilla_locales').select('id,legajo,local,desde,hasta').order('id'),
      supabase.from('rrhh_planilla_cargos').select('legajo,local,cargo,orden'),
    ])
    if (e || e2) { setError((e ?? e2)!.message); return }
    setAsig((data as Asig[] | null) ?? [])
    setCargos(new Map(((cs as { legajo: string; local: string; cargo: Cargo; orden: number }[] | null) ?? []).map((c) => [`${c.legajo}|${c.local}`, { cargo: c.cargo, orden: c.orden }])))
  }

  // Rank (novedades + tickets por hora): solo para quien puede cambiar la planilla
  useEffect(() => {
    if (!esCarga || !puedeEditar) return
    leerDatosRank().then(setDatosRank, (e: unknown) => setErrorRank(e instanceof Error ? e.message : String(e)))
  }, [esCarga, puedeEditar])

  async function leerTabla<T>(tabla: string, campos: string, ini: string, fin: string): Promise<T[]> {
    const out: T[] = []
    if (!supabase) return out
    for (let p = 0; ; p += 1000) {
      const { data, error: e } = await supabase.from(tabla).select(campos).gte('fecha', ini).lte('fecha', fin).order('id').range(p, p + 999)
      if (e) { setError(e.message); break }
      const filas = (data as T[] | null) ?? []
      out.push(...filas)
      if (filas.length < 1000) break
    }
    return out
  }

  // Al cambiar de mes rápido, una respuesta vieja que llega tarde no tiene que pisar la del mes que se ve
  const pedido = useRef(0)
  const cargar = useCallback(async () => {
    const sb = supabase
    if (!sb) { setCargando(false); return }
    const yo = ++pedido.current
    setCargando(true)
    setError(null)
    const [cs, ms] = await Promise.all([
      leerTabla<Carga>('rrhh_carga_horaria', 'legajo,fecha,local,horario,horas,tipo', desde, hasta),
      esCarga ? Promise.resolve([] as Marcacion[]) : leerTabla<Marcacion>('rrhh_marcaciones', 'legajo,fecha,local,marcas,horario,horas,incompleta', desde, hasta),
    ])
    if (yo !== pedido.current) return
    setCargas(new Map(cs.map((c) => [`${c.legajo}|${c.fecha}`, { ...c, horas: Number(c.horas) }])))
    setMarcas(new Map(ms.map((m) => [`${m.legajo}|${m.fecha}`, { ...m, horas: Number(m.horas) }])))
    const { data: fer } = await sb.from('objetivos_feriados').select('fecha,motivo').is('local', null).gte('fecha', desde).lte('fecha', hasta)
    if (yo !== pedido.current) return
    setFeriados(new Map(((fer as { fecha: string; motivo: string | null }[] | null) ?? []).map((f) => [f.fecha, f.motivo || 'Feriado'])))
    setCargando(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desde, hasta, esCarga])
  useEffect(() => { void cargar() }, [cargar, recargar])

  // Mes que manda para saber en qué local está cada legajo (en Marcaciones, el del lunes de la semana)
  const mesIni = iso(anio, mes, 1)
  const asigPorLegajo = useMemo(() => {
    const m = new Map<string, Asig[]>()
    for (const a of asig) m.set(a.legajo, [...(m.get(a.legajo) ?? []), a])
    return m
  }, [asig])
  /** Locales del legajo ese mes: los de rrhh_planilla_locales vigentes, o el de su legajo si nunca se tocó */
  const localesDe = useCallback((e: Emp): string[] => {
    const rs = asigPorLegajo.get(e.legajo)
    if (!rs) return [e.local]
    return [...new Set(rs.filter((a) => a.desde <= mesIni && (!a.hasta || a.hasta >= mesIni)).map((a) => a.local))]
  }, [asigPorLegajo, mesIni])
  /** Cargo del legajo en un local: el guardado o, si no hay, vendedor (PPP si es plan) */
  const cargoEn = useCallback((legajo: string, loc: string, plan: boolean): Cargo => cargos.get(`${legajo}|${loc}`)?.cargo ?? (plan ? 'ppp' : 'ven'), [cargos])
  /** Una fila por legajo y local (puede estar en dos), agrupadas por cargo: encargado → sub → cajeros → vendedores → PPP */
  const filas = useMemo(() => {
    const out: (Emp & { cargo: Cargo })[] = []
    for (const e of emps) for (const l of localesDe(e)) if (!LOCALES_OCULTOS.has(l)) out.push({ ...e, local: l, cargo: cargoEn(e.legajo, l, e.plan) })
    const orden = (e: Emp) => cargos.get(`${e.legajo}|${e.local}`)?.orden ?? 999
    out.sort((a, b) => a.local.localeCompare(b.local) || ordenCargo(a.cargo) - ordenCargo(b.cargo) || orden(a) - orden(b)
      || (b.horasSem ?? 0) - (a.horasSem ?? 0) || a.nombre.localeCompare(b.nombre))
    for (const e of out) e.puesto = cargoDe(e.cargo).n
    return out
  }, [emps, localesDe, cargoEn, cargos])

  /** Rank de todos los legajos (con el cargo de su primer local) */
  const rank = useMemo(() => {
    if (!datosRank) return null
    const visto = new Set<string>()
    const lista = filas.filter((e) => !visto.has(e.legajo) && visto.add(e.legajo)).map((e) => ({ legajo: e.legajo, cargo: e.cargo, horasSem: e.horasSem }))
    for (const e of emps) if (!visto.has(e.legajo)) lista.push({ legajo: e.legajo, cargo: e.plan ? 'ppp' : 'ven', horasSem: e.horasSem })
    return calcularRank(datosRank, lista, pesos)
  }, [datosRank, filas, emps, pesos])

  const locales = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of filas) m.set(e.local, (m.get(e.local) ?? 0) + 1)
    if (local && !m.has(local) && emps.length && !LOCALES_OCULTOS.has(local)) m.set(local, 0)
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [filas, local, emps.length])
  useEffect(() => {
    if (locales.length && (!local || LOCALES_OCULTOS.has(local))) setLocal(locales[0][0])
  }, [locales, local])
  useEffect(() => { try { if (local) localStorage.setItem(LS_LOCAL, local) } catch { /* sin storage */ } }, [local])

  const empLegajo = useMemo(() => filas.find((e) => e.legajo === legajo) ?? emps.find((e) => e.legajo === legajo), [filas, emps, legajo])
  const personas = useMemo(
    () => (vista === 'local' ? filas.filter((e) => e.local === local) : filas.filter((e) => e.legajo === legajo)),
    [vista, filas, local, legajo],
  )
  const localVista = vista === 'local' ? local : empLegajo?.local ?? ''
  const apertura: Apertura = aperturas.get(localVista) ?? { local: localVista, ...APERTURA_DEF }

  /** Horario del mes para un día de la semana: el que más se repite entre sus fechas (y las que difieren) */
  const plantilla = useCallback((emp: Emp, col: Columna): { carga: Carga | undefined; varia: string | undefined; enOtro?: string } => {
    const leg = emp.legajo
    const deOtro = (c: Carga | undefined) => !!c?.local && c.local !== emp.local
    const clave = (c: Carga | undefined) => (deOtro(c) ? `otro:${c!.local}` : firma(c))
    const cuenta = new Map<string, { n: number; c: Carga | undefined }>()
    for (const f of col.fechas) {
      const c = cargas.get(`${leg}|${f}`)
      const k = clave(c)
      const x = cuenta.get(k) ?? { n: 0, c }
      x.n++
      cuenta.set(k, x)
    }
    const top = [...cuenta.entries()].sort((a, b) => b[1].n - a[1].n || (a[0] ? -1 : 1))[0]
    if (!top) return { carga: undefined, varia: undefined }
    const otras = col.fechas.filter((f) => clave(cargas.get(`${leg}|${f}`)) !== top[0])
    const varia = otras.length
      ? `Distinto en ${otras.map((f) => { const c = cargas.get(`${leg}|${f}`); return `${ddmm(f)} (${c ? (deOtro(c) ? `en ${c.local}` : c.tipo === 'trabajo' ? c.horario : c.tipo) : 'franco'})` }).join(', ')}. Si lo cambiás, se pisa en todas las semanas.`
      : undefined
    if (top[0].startsWith('otro:')) return { carga: undefined, varia, enOtro: top[0].slice(5) }
    return { carga: top[1].c, varia }
  }, [cargas])

  /** Guarda el horario de un día de la semana en todas sus fechas del mes */
  const guardarColumna = useCallback(async (emp: Emp, todas: string[], c: Omit<Carga, 'legajo' | 'fecha' | 'local'> | null): Promise<boolean> => {
    // las faltas (cambio de horario aprobado) no se pisan al cambiar la semana tipo; solo si todas las fechas son falta
    const sinFalta = todas.filter((f) => cargas.get(`${emp.legajo}|${f}`)?.tipo !== 'falta')
    const fechas = sinFalta.length ? sinFalta : todas
    if (!supabase || !fechas.length) return false
    const { error: e } = c
      ? await supabase.from('rrhh_carga_horaria').upsert(
        fechas.map((fecha) => ({ legajo: emp.legajo, fecha, local: emp.local, ...c, actualizado_at: new Date().toISOString() })),
        { onConflict: 'legajo,fecha' },
      )
      : await supabase.from('rrhh_carga_horaria').delete().eq('legajo', emp.legajo).in('fecha', fechas)
    if (e) { setError(e.message); return false }
    setCargas((prev) => {
      const n = new Map(prev)
      for (const fecha of fechas) {
        const k = `${emp.legajo}|${fecha}`
        if (c) n.set(k, { legajo: emp.legajo, fecha, local: emp.local, ...c })
        else n.delete(k)
      }
      return n
    })
    return true
  }, [cargas])

  /** Copia el horario semanal del mes anterior a las personas que este mes no tienen nada cargado */
  async function copiarMesAnterior() {
    if (!supabase) return
    setAviso(null); setCopiando(true)
    const d0 = new Date(anio, mes - 1, 1)
    const pm = d0.getMonth()
    const ant = periodoMes(d0.getFullYear(), pm)
    const previas = await leerTabla<Carga>('rrhh_carga_horaria', 'legajo,fecha,local,horario,horas,tipo', ant.desde, ant.hasta)
    // horario más repetido por legajo y día de la semana (sin vacaciones ni licencias puntuales)
    const cuenta = new Map<string, Map<string, { n: number; c: Carga }>>()
    for (const c of previas) {
      if (c.tipo !== 'trabajo') continue
      const k = `${c.legajo}|${(dow(c.fecha) + 6) % 7}`
      const m = cuenta.get(k) ?? new Map()
      const f = firma(c)
      m.set(f, { n: (m.get(f)?.n ?? 0) + 1, c })
      cuenta.set(k, m)
    }
    const filas = []
    for (const emp of personas) {
      if (columnas.some((col) => col.fechas.some((f) => cargas.has(`${emp.legajo}|${f}`)))) continue
      for (let i = 0; i < 7; i++) {
        const m = cuenta.get(`${emp.legajo}|${i}`)
        if (!m) continue
        const top = [...m.values()].sort((a, b) => b.n - a.n)[0].c
        for (const fecha of columnas[i].fechas) {
          filas.push({ legajo: emp.legajo, fecha, local: emp.local, horario: top.horario, horas: Number(top.horas), tipo: top.tipo, actualizado_at: new Date().toISOString() })
        }
      }
    }
    if (!filas.length) { setCopiando(false); setAviso('No había nada para copiar (el mes anterior está vacío o este mes ya tiene horarios).'); return }
    const { error: e } = await supabase.from('rrhh_carga_horaria').upsert(filas, { onConflict: 'legajo,fecha' })
    setCopiando(false)
    if (e) { setError(e.message); return }
    setAviso(`Se copió el horario de ${MESES[pm].toLowerCase()} a ${new Set(filas.map((f) => f.legajo)).size} personas.`)
    await cargar()
  }

  const diaAntes = (f: string) => sumarDias(f, -1)

  /** Si el legajo nunca se tocó, deja escrito que está en el local de su legajo desde siempre */
  async function asegurarBase(e: Emp): Promise<Asig[] | null> {
    const ya = asigPorLegajo.get(e.legajo)
    if (ya) return ya
    const { data, error: er } = await supabase!.from('rrhh_planilla_locales')
      .insert({ legajo: e.legajo, local: emps.find((x) => x.legajo === e.legajo)?.local ?? e.local, desde: DESDE_SIEMPRE }).select('id,legajo,local,desde,hasta')
    if (er) { setError(er.message); return null }
    return (data as Asig[]) ?? []
  }

  /** Saca el legajo del local desde este mes (las filas que empiezan este mes o después se borran) */
  async function cerrar(rs: Asig[], loc: string): Promise<boolean> {
    for (const a of rs.filter((x) => x.local === loc && (!x.hasta || x.hasta >= mesIni))) {
      const { error: er } = a.desde >= mesIni
        ? await supabase!.from('rrhh_planilla_locales').delete().eq('id', a.id)
        : await supabase!.from('rrhh_planilla_locales').update({ hasta: diaAntes(mesIni) }).eq('id', a.id)
      if (er) { setError(er.message); return false }
    }
    return true
  }

  async function agregarA(e: Emp, destino: string, mover: string[] = [], cargoElegido?: Cargo) {
    if (!supabase) return
    setTrabajando(true); setError(null); setAviso(null)
    try {
      const rs = await asegurarBase(e)
      if (!rs) return
      for (const o of mover) {
        if (!(await cerrar(rs, o))) return
        // el horario cargado en el local viejo pasa al nuevo desde este mes
        const { error: er } = await supabase.from('rrhh_carga_horaria').update({ local: destino }).eq('legajo', e.legajo).eq('local', o).gte('fecha', mesIni)
        if (er) { setError(er.message); return }
      }
      const { error: er } = await supabase.from('rrhh_planilla_locales').insert({ legajo: e.legajo, local: destino, desde: mesIni })
      if (er) { setError(er.message); return }
      // el cargo: el elegido al agregar o el que tenía en el local de donde viene; encargado hay uno solo (sub, cajeros, vendedores y PPP pueden ser varios)
      let cargo: Cargo | undefined = cargoElegido ?? cargoAlta ?? (mover.length ? cargos.get(`${e.legajo}|${mover[0]}`)?.cargo : undefined)
      let nota = ''
      if (cargo && cargoDe(cargo).max && filas.some((x) => x.local === destino && x.cargo === cargo && x.legajo !== e.legajo)) {
        nota = ` En ${destino} ya hay ${cargoDe(cargo).n.toLowerCase()}: entra como vendedor.`
        cargo = 'ven'
      }
      if (cargo) {
        const { error: ec } = await supabase.from('rrhh_planilla_cargos').upsert({ legajo: e.legajo, local: destino, cargo, orden: 999, actualizado_at: new Date().toISOString() }, { onConflict: 'legajo,local' })
        if (ec) { setError(ec.message); return }
      }
      const comoCargo = cargo ? ` como ${cargoDe(cargo).n.toLowerCase()}` : ''
      const origen = mover.length === 1 && mover[0] !== 'SIN LOCAL' ? mover[0] : null
      const cargoAntes = origen ? cargos.get(`${e.legajo}|${origen}`)?.cargo : undefined
      setToast({
        texto: (mover.length
          ? `${e.nombre} pasó de ${mover.join(' y ')} a ${destino}${comoCargo} desde ${MESES[Number(mesIni.slice(5, 7)) - 1].toLowerCase()}.`
          : `${e.nombre} se agregó a ${destino}${comoCargo} desde ${MESES[Number(mesIni.slice(5, 7)) - 1].toLowerCase()}.`) + nota,
        // deshacer: vuelve a su local (con su horario y su cargo) o se quita del local al que se agregó
        deshacer: origen ? () => void agregarA(e, origen, [destino], cargoAntes) : mover.length ? undefined : () => void quitarDe(e, destino),
      })
      setResaltar([e.legajo])
      setEleccion(null); setAgregando(false); setBuscaAlta(''); setAccion(null); setCargoAlta(null)
      await leerAsig(); await cargar()
    } finally { setTrabajando(false) }
  }

  async function quitarDe(e: Emp, loc: string) {
    if (!supabase) return
    setTrabajando(true); setError(null); setAviso(null)
    try {
      const rs = await asegurarBase(e)
      if (!rs || !(await cerrar(rs, loc))) return
      const { error: er } = await supabase.from('rrhh_carga_horaria').delete().eq('legajo', e.legajo).eq('local', loc).gte('fecha', mesIni)
      if (er) { setError(er.message); return }
      setAviso(`${e.nombre} ya no está en ${loc} desde ${MESES[Number(mesIni.slice(5, 7)) - 1].toLowerCase()} (se borró su horario en ese local).`)
      setAccion(null)
      await leerAsig(); await cargar()
    } finally { setTrabajando(false) }
  }

  /** Las grabaciones van en fila (una detrás de otra) para que dos movimientos seguidos no se pisen */
  const cola = useRef<Promise<unknown>>(Promise.resolve())
  const enCola = (fn: () => Promise<void>) => { cola.current = cola.current.then(fn, fn) }

  /** Antes de reacomodar filas: dónde estaba cada una (para animar el movimiento, como en la maqueta) */
  const flipAntes = useRef<Map<string, number> | null>(null)
  const recordarPosiciones = () => {
    const m = new Map<string, number>()
    document.querySelectorAll<HTMLElement>('tr[data-fila-leg]').forEach((tr) => m.set(tr.dataset.filaLeg!, tr.getBoundingClientRect().top))
    flipAntes.current = m
  }

  /** Cargo y orden de todas las personas del local tal como quedan: se ve al instante y se graba por detrás.
   *  Si la base da error, vuelve a como estaba. */
  function guardarCargos(lista: { legajo: string; cargo: Cargo }[], loc: string, alFallar?: () => void) {
    const previo = cargos
    recordarPosiciones()
    setCargos((prev) => {
      const n = new Map(prev)
      lista.forEach((p, i) => n.set(`${p.legajo}|${loc}`, { cargo: p.cargo, orden: i }))
      return n
    })
    enCola(async () => {
      if (!supabase) return
      const ahora = new Date().toISOString()
      const { error: e } = await supabase.from('rrhh_planilla_cargos').upsert(
        lista.map((p, i) => ({ legajo: p.legajo, local: loc, cargo: p.cargo, orden: i, actualizado_at: ahora })),
        { onConflict: 'legajo,local' },
      )
      if (e) { setError(`No se pudo guardar el cargo: ${e.message}. Quedó como estaba.`); setCargos(previo); setToast(null); alFallar?.() }
    })
  }

  /** Cambia el cargo; si es encargado o sub y ya hay otro, ese otro toma el cargo que tenía este */
  function cambiarCargo(e: Emp & { cargo: Cargo }, nuevo: Cargo) {
    if (nuevo === e.cargo) return
    setError(null); setAviso(null)
    const ocupante = cargoDe(nuevo).max ? personas.find((x) => x.cargo === nuevo && x.legajo !== e.legajo) : undefined
    const antes = personas.map((p) => ({ legajo: p.legajo, cargo: p.cargo }))
    const lista = personas.map((p) => ({ legajo: p.legajo, cargo: p.legajo === e.legajo ? nuevo : p.legajo === ocupante?.legajo ? e.cargo : p.cargo }))
    guardarCargos(lista, e.local)
    setResaltar(ocupante ? [e.legajo, ocupante.legajo] : [e.legajo])
    setToast({
      texto: ocupante
        ? `${e.nombre} pasa a ${cargoDe(nuevo).n.toLowerCase()} y ${ocupante.nombre} a ${cargoDe(e.cargo).n.toLowerCase()}.`
        : `${e.nombre} ahora es ${cargoDe(nuevo).n.toLowerCase()} en ${e.local}.`,
      deshacer: () => { guardarCargos(antes, e.local); setResaltar(ocupante ? [e.legajo, ocupante.legajo] : [e.legajo]) },
    })
  }

  /** Arrastrar un legajo sobre otro: se cambian de lugar (cada uno toma el cargo y el horario del mes del otro).
   *  Como en la maqueta: se ve al instante (sin recargar) y se graba por detrás. */
  function intercambiar(a: Emp & { cargo: Cargo }, b: Emp & { cargo: Cargo }) {
    if (!supabase || a.local !== b.local) return
    const loc = a.local
    setError(null); setAviso(null)
    // 1) horario del mes en este local (las faltas aprobadas y lo cargado en otro local no se tocan)
    const fechas = columnas.flatMap((c) => c.fechas)
    const movible = (leg: string, f: string) => { const c = cargas.get(`${leg}|${f}`); return c && c.tipo !== 'falta' && (!c.local || c.local === loc) ? c : undefined }
    const libre = (leg: string, f: string) => { const c = cargas.get(`${leg}|${f}`); return !c || !!movible(leg, f) }
    const borrarA = fechas.filter((f) => movible(a.legajo, f)), borrarB = fechas.filter((f) => movible(b.legajo, f))
    const pasar = (de: string, para: string, fs: string[]) => fs.filter((f) => libre(para, f)).map((f) => { const c = movible(de, f)!; return { legajo: para, fecha: f, local: loc, horario: c.horario, horas: c.horas, tipo: c.tipo } })
    const nuevas = [...pasar(b.legajo, a.legajo, borrarB), ...pasar(a.legajo, b.legajo, borrarA)]
    const cargasAntes = cargas
    setCargas((prev) => {
      const n = new Map(prev)
      for (const f of borrarA) n.delete(`${a.legajo}|${f}`)
      for (const f of borrarB) n.delete(`${b.legajo}|${f}`)
      for (const c of nuevas) n.set(`${c.legajo}|${c.fecha}`, c)
      return n
    })
    // 2) cargo y lugar en la lista
    const lista = personas.map((p) => ({ legajo: p.legajo, cargo: p.cargo }))
    const ia = lista.findIndex((p) => p.legajo === a.legajo), ib = lista.findIndex((p) => p.legajo === b.legajo)
    ;[lista[ia], lista[ib]] = [{ legajo: a.legajo, cargo: b.cargo }, { legajo: b.legajo, cargo: a.cargo }]
    guardarCargos(lista, loc, () => setCargas(cargasAntes))
    setResaltar([a.legajo, b.legajo])
    setToast({
      texto: `${a.nombre} pasa a ${cargoDe(b.cargo).n.toLowerCase()} con el horario de ${b.nombre}, y ${b.nombre} a ${cargoDe(a.cargo).n.toLowerCase()} con el de ${a.nombre} (${periodo}).`,
      // deshacer = volver a cambiarlos de lugar
      deshacer: () => soltarRef.current(a.legajo, b.legajo),
    })
    // 3) el horario se graba por detrás, después del cargo
    enCola(async () => {
      const ahora = new Date().toISOString()
      const fallo = (msg: string) => { setError(`No se pudo guardar el horario: ${msg}. Recargá la página para ver cómo quedó.`); setCargas(cargasAntes) }
      for (const [leg, fs] of [[a.legajo, borrarA], [b.legajo, borrarB]] as const) {
        if (!fs.length) continue
        const { error: e } = await supabase!.from('rrhh_carga_horaria').delete().eq('legajo', leg).in('fecha', fs)
        if (e) { fallo(e.message); return }
      }
      if (nuevas.length) {
        const { error: e } = await supabase!.from('rrhh_carga_horaria').upsert(nuevas.map((c) => ({ ...c, actualizado_at: ahora })), { onConflict: 'legajo,fecha' })
        if (e) { fallo(e.message); return }
      }
    })
  }

  // Animación: cada fila arranca donde estaba y se desliza a su nuevo lugar
  useLayoutEffect(() => {
    const antes = flipAntes.current
    if (!antes) return
    flipAntes.current = null
    document.querySelectorAll<HTMLElement>('tr[data-fila-leg]').forEach((tr) => {
      const y0 = antes.get(tr.dataset.filaLeg!)
      if (y0 == null) return
      const dy = y0 - tr.getBoundingClientRect().top
      if (Math.abs(dy) < 1) return
      tr.style.transition = 'none'
      tr.style.transform = `translateY(${dy}px)`
      requestAnimationFrame(() => requestAnimationFrame(() => {
        tr.style.transition = 'transform .45s cubic-bezier(.2,.8,.2,1)'
        tr.style.transform = ''
        setTimeout(() => { tr.style.transition = '' }, 500)
      }))
    })
  }, [personas])

  // Arrastre con el mouse o el dedo (desde el ⠿ de la tarjeta)
  const arrRef = useRef(arrastre)
  arrRef.current = arrastre
  const soltarRef = useRef<(de: string, a: string) => void>(() => {})
  soltarRef.current = (de, sobre) => {
    const a = personas.find((p) => p.legajo === de), b = personas.find((p) => p.legajo === sobre)
    if (a && b) void intercambiar(a, b)
  }
  const arrastrando = arrastre?.legajo ?? null
  /** Al soltar sobre la misma tarjeta no tiene que abrir la ficha del legajo */
  const recienArrastro = useRef(0)
  useEffect(() => {
    if (!arrastrando) return
    const mov = (ev: PointerEvent) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-fila-leg]')
      const s = el?.dataset.filaLeg ?? null
      setArrastre((x) => (x ? { ...x, x: ev.clientX, y: ev.clientY, sobre: s && s !== x.legajo ? s : null } : x))
    }
    const fin = () => {
      const x = arrRef.current
      recienArrastro.current = Date.now()
      setArrastre(null)
      if (x?.sobre) soltarRef.current(x.legajo, x.sobre)
    }
    const cancelar = () => setArrastre(null)
    // con el dedo: mientras se arrastra, la página no scrollea
    const sinScroll = (ev: TouchEvent) => ev.preventDefault()
    window.addEventListener('pointermove', mov)
    window.addEventListener('pointerup', fin)
    window.addEventListener('pointercancel', cancelar)
    window.addEventListener('touchmove', sinScroll, { passive: false })
    return () => {
      window.removeEventListener('pointermove', mov); window.removeEventListener('pointerup', fin)
      window.removeEventListener('pointercancel', cancelar); window.removeEventListener('touchmove', sinScroll)
    }
  }, [arrastrando])

  /** Arrastrar desde toda la tarjeta: con el mouse arranca al moverse 6 px; con el dedo, manteniendo apretado medio segundo */
  function empezarArrastre(ev: ReactPointerEvent<HTMLElement>, e: Emp) {
    if (trabajando || (ev.pointerType === 'mouse' && ev.button !== 0)) return
    if ((ev.target as HTMLElement).closest('select, input, [data-sin-arrastre]')) return
    const x0 = ev.clientX, y0 = ev.clientY
    let ultimo = { x: x0, y: y0 }
    let timer: ReturnType<typeof setTimeout> | undefined
    const arrancar = () => { quitar(); try { navigator.vibrate?.(30) } catch { /* sin vibración */ } setArrastre({ legajo: e.legajo, nombre: e.nombre, x: ultimo.x, y: ultimo.y, sobre: null }) }
    const mov = (m: PointerEvent) => {
      ultimo = { x: m.clientX, y: m.clientY }
      const lejos = Math.hypot(m.clientX - x0, m.clientY - y0) > (ev.pointerType === 'mouse' ? 6 : 10)
      if (!lejos) return
      if (ev.pointerType === 'mouse') arrancar()
      else quitar() // con el dedo, moverse antes del medio segundo es scrollear
    }
    const quitar = () => {
      clearTimeout(timer)
      window.removeEventListener('pointermove', mov); window.removeEventListener('pointerup', quitar); window.removeEventListener('pointercancel', quitar)
    }
    if (ev.pointerType !== 'mouse') timer = setTimeout(arrancar, 450)
    window.addEventListener('pointermove', mov)
    window.addEventListener('pointerup', quitar)
    window.addEventListener('pointercancel', quitar)
  }

  /** Elegir un legajo para el local: si ya está en otro, pregunta mover o agregar */
  function elegirAlta(e: Emp, cargo?: Cargo) {
    const actuales = localesDe(e).filter((l) => l !== 'SIN LOCAL')
    if (actuales.includes(local)) { setAviso(`${e.nombre} ya está en ${local}.`); return }
    if (!actuales.length) { void agregarA(e, local, localesDe(e), cargo); return }
    setEleccion({ emp: e, otros: actuales, cargo })
  }

  /* --- Sugeridos: los mejores por rank que no están en este local --- */
  const cuantosEn = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of filas) m.set(e.local, (m.get(e.local) ?? 0) + 1)
    return m
  }, [filas])
  const ventaPorLegajo = useCallback((l: string) => {
    const v = datosRank?.ventaLocal.get(l)
    return v == null ? null : v / Math.max(1, cuantosEn.get(l) ?? 0)
  }, [datosRank, cuantosEn])
  const candidatosBase = useMemo(() => emps.map((e) => {
    const ls = localesDe(e).filter((l) => l !== 'SIN LOCAL')
    return { emp: e, locales: ls, cargo: ls.length ? cargoEn(e.legajo, ls[0], e.plan) : (e.plan ? 'ppp' : 'ven') as Cargo }
  }).filter((c) => !c.locales.includes(local) && !c.locales.some((l) => LOCALES_OCULTOS.has(l))), [emps, localesDe, cargoEn, local])
  const vDest = ventaPorLegajo(local)
  /** Solo los locales que venden en Dragon reciben sugeridos (Fábrica, Polo 52, depósitos… no) */
  const localDeVenta = !datosRank || datosRank.ventaLocal.has(local)
  /** Para el local que se ve: sin local, o de locales que venden menos por persona */
  const candidatosSug = useMemo(() => candidatosBase.filter((c) => (!grupoSug || grupoDe(c.cargo) === grupoSug)
    && (!c.locales.length || vDest == null || c.locales.every((l) => { const v = ventaPorLegajo(l); return v != null && v < vDest }))),
  [candidatosBase, grupoSug, vDest, ventaPorLegajo])
  const candidatosAlta = useMemo(() => {
    const q = buscaAlta.trim().toLowerCase()
    if (!q) return []
    return emps.filter((e) => e.nombre.toLowerCase().includes(q) || e.legajo.toLowerCase().includes(q)).slice(0, 10)
  }, [buscaAlta, emps])

  async function guardarApertura() {
    if (!supabase || !editAp) return
    const abre = parsearHora(editAp.abre), cierra = parsearHora(editAp.cierra)
    if (!abre || !cierra || abre === 'error' || cierra === 'error') { setError('Horario de apertura no válido (ej.: 10 y 21).'); return }
    const fila = { local: editAp.local, dias: editAp.dias.trim() || APERTURA_DEF.dias, abre, cierra, actualizado_at: new Date().toISOString() }
    const { error: e } = await supabase.from('rrhh_locales_apertura').upsert(fila, { onConflict: 'local' })
    if (e) { setError(e.message); return }
    setAperturas((prev) => new Map(prev).set(fila.local, fila))
    setEditAp(null)
  }

  function mover(delta: number) {
    setAviso(null)
    const d = new Date(anio, mes + delta, 1)
    setAnio(d.getFullYear()); setMes(d.getMonth())
  }
  const actual = mesDe(hoy)
  const enActual = anio === actual.anio && mes === actual.mes
  const irActual = () => { setAnio(actual.anio); setMes(actual.mes) }

  // Horas: Carga = semana tipo del mes contra el contrato semanal. Marcaciones = la semana planificada contra lo marcado.
  const horasSemanaTipo = (e: Emp) => columnas.reduce((s, col) => s + (plantilla(e, col).carga?.horas ?? 0), 0)
  const horasCarga = (leg: string, cols: Columna[] = columnas) => cols.reduce((s, col) => s + col.fechas.reduce((t, f) => t + (cargas.get(`${leg}|${f}`)?.horas ?? 0), 0), 0)
  const horasMarcas = (leg: string, cols: Columna[]) => cols.reduce((s, col) => s + (col.fuera ? 0 : marcas.get(`${leg}|${col.fecha}`)?.horas ?? 0), 0)
  // «Ausente» solo hasta el último día que trajo el reloj (antes de subir el Excel no hay nada que comparar)
  const hastaMarcado = useMemo(() => [...marcas.values()].reduce((m, x) => (x.fecha > m ? x.fecha : m), ''), [marcas])
  const enHora = (col: Columna, h: string) => personas.filter((e) => {
    const tr = esCarga ? tramosDe(plantilla(e, col).carga?.horario) : tramosDe(marcas.get(`${e.legajo}|${col.fecha}`)?.horario)
    return tr.some(([a, b]) => a <= h && (b >= h || b < a))
  }).length

  const legajosFiltrados = useMemo(() => {
    const q = busca.trim().toLowerCase()
    if (!q) return []
    return emps.filter((e) => e.nombre.toLowerCase().includes(q) || e.legajo.toLowerCase().includes(q)).slice(0, 12)
  }, [busca, emps])

  const hora = (h: string) => (h.endsWith(':00') ? String(Number(h.slice(0, 2))) : h)
  const contratoTotal = personas.reduce((s, e) => s + (e.horasSem ?? 0), 0)
  const totalSemanaTipo = personas.reduce((s, e) => s + horasSemanaTipo(e), 0)
  const totalPlan = personas.reduce((s, e) => s + horasCarga(e.legajo), 0)
  const totalMarcado = personas.reduce((s, e) => s + semanas.reduce((t, cols) => t + horasMarcas(e.legajo, cols), 0), 0)
  const periodo = `${MESES[mes]} ${anio}`

  /** La grilla (en Marcaciones se repite por semana) */
  const tabla = (cols: Columna[]) => (
            <div className="overflow-x-auto pb-1">
              <table className="w-full min-w-[60rem] border-separate border-spacing-1 text-xs">
                <thead>
                  <tr className="text-[11px]">
                    <th className="sticky left-0 z-20 w-[15.5rem] bg-[var(--surface-solid)] px-2 py-1.5 text-left font-medium text-sub">
                      <div className="flex items-end justify-between gap-2">
                        <span className="uppercase tracking-wider">Legajo</span>
                        <span className="w-[4.5rem] text-center text-[9px] font-normal normal-case leading-tight">horas semana<br />{esCarga ? 'contrato / cargadas' : 'planif. / marcadas'}</span>
                      </div>
                    </th>
                    {cols.map((col) => {
                      const fer = col.fecha ? feriados.get(col.fecha) : undefined
                      const esHoy = col.fecha === hoyIso
                      return (
                        <th
                          key={col.key} title={fer}
                          className={`min-w-[6rem] rounded-lg px-1 py-1 font-semibold ${col.fuera ? 'opacity-30 ' : ''}${esHoy ? 'bg-sky-500/20 text-sky-500' : fer ? 'bg-orange-500/20 text-orange-500' : 'bg-rose-500/15 text-rose-400'}`}
                        >
                          {col.titulo} <span className="font-normal opacity-70">{col.sub}</span>
                          <div className="grid grid-cols-2 text-[9px] font-normal opacity-70"><span>entrada</span><span>salida</span></div>
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody>
                  {personas.map((e, r) => {
                    const arriba = esCarga ? e.horasSem : horasCarga(e.legajo, cols)
                    const abajo = esCarga ? horasSemanaTipo(e) : horasMarcas(e.legajo, cols)
                    const ok = arriba != null && Math.abs(abajo - arriba) < 0.5
                    // Carga horaria: color según lo cargado contra el contrato (< 80 % · le faltan · justo · se pasa)
                    const colorHoras = arriba == null ? 'text-sub'
                      : ok ? 'bg-emerald-500/20 text-emerald-500'
                      : !esCarga ? 'bg-red-500/20 text-red-400'
                      : abajo < arriba * 0.8 ? 'bg-red-500/20 text-red-400'
                      : abajo < arriba ? 'bg-amber-500/20 text-amber-500' : 'bg-orange-500/20 text-orange-500'
                    const tituloHoras = arriba == null || !esCarga ? undefined
                      : ok ? 'Justo el contrato' : abajo < arriba * 0.8 ? 'Muy por debajo del contrato (menos del 80 %)' : abajo < arriba ? 'Le faltan horas' : 'Se pasa del contrato'
                    const c = cargoDe(e.cargo)
                    const nuevoGrupo = vista === 'local' && (r === 0 || personas[r - 1].cargo !== e.cargo)
                    const enGrupo = personas.filter((p) => p.cargo === e.cargo).length
                    const rk = rank?.get(e.legajo)
                    const puedeArrastrar = editable && vista === 'local'
                    return (
                      <Fragment key={`${e.legajo}|${e.local}`}>
                      {nuevoGrupo && (
                        <tr>
                          <td colSpan={cols.length + 1} className="px-1 pt-2">
                            <div className="sticky left-0 flex w-max items-center gap-2 text-[11px] font-bold uppercase tracking-wider" style={{ color: c.color }}>
                              <span aria-hidden>{c.ic}</span> {enGrupo > 1 ? c.plural : c.n} <span className="font-normal normal-case text-sub">· {enGrupo}</span>
                              {c.max && enGrupo > c.max && <span className="font-normal normal-case text-red-400">· tiene que haber uno solo</span>}
                            </div>
                          </td>
                        </tr>
                      )}
                      <tr
                        data-fila-leg={puedeArrastrar ? e.legajo : undefined}
                        className={`transition-colors duration-500 ${arrastre?.sobre === e.legajo ? 'bg-sky-500/15 outline outline-2 outline-sky-500' : ''} ${arrastre?.legajo === e.legajo ? 'opacity-40' : ''} ${resaltar.includes(e.legajo) ? 'bg-sky-500/20' : ''}`}
                      >
                        <td className="sticky left-0 z-10 bg-[var(--surface-solid)] px-1 align-top">
                          <div className="flex gap-1">
                            {puedeArrastrar && (
                              <button
                                type="button" disabled={trabajando}
                                onPointerDown={(ev) => { ev.preventDefault(); setArrastre({ legajo: e.legajo, nombre: e.nombre, x: ev.clientX, y: ev.clientY, sobre: null }) }}
                                className="flex w-4 shrink-0 cursor-grab touch-none items-center justify-center rounded text-sub hover:bg-surface2 hover:text-ink active:cursor-grabbing disabled:opacity-40"
                                title="Arrastrá sobre otro legajo para cambiarlos de lugar (cargo y horario del mes)" aria-label={`Arrastrar ${e.nombre}`}
                              >
                                <GripVertical size={14} />
                              </button>
                            )}
                            <div
                              onPointerDown={puedeArrastrar ? (ev) => empezarArrastre(ev, e) : undefined}
                              className={`relative min-w-0 flex-1 overflow-hidden rounded-lg bg-orange-500/10 py-1.5 pl-3 pr-2 leading-tight ${puedeArrastrar ? 'cursor-grab select-none active:cursor-grabbing' : ''}`}
                              title={puedeArrastrar ? 'Arrastrá la tarjeta sobre otro legajo para cambiarlos de lugar (en el celular: mantené apretado y arrastrá)' : undefined}
                            >
                              <i className="absolute inset-y-0 left-0 w-1" style={{ background: c.color }} aria-hidden />
                              {puedeArrastrar && (
                                <button
                                  type="button" data-sin-arrastre onClick={() => setMenuLocal(menuLocal === e.legajo ? null : e.legajo)}
                                  className={`absolute right-1 top-1 rounded-md border px-1.5 text-[10px] leading-4 transition ${menuLocal === e.legajo ? 'border-pink-400 text-pink-400' : 'border-line bg-[var(--surface-solid)] text-sub hover:border-pink-400 hover:text-pink-400'}`}
                                  title="Pasar a otro local" aria-label={`Pasar ${e.nombre} a otro local`}
                                >
                                  ⇄ Local
                                </button>
                              )}
                              {editable && vista === 'local' ? (
                                // el texto se ve como etiqueta y el select va invisible encima (en el celular los select van a 16 px)
                                <span className="relative inline-flex items-center gap-0.5 rounded text-[10px] font-bold uppercase hover:bg-surface2" style={{ color: c.color }} title="Cambiar el cargo">
                                  <span aria-hidden>{c.ic}</span> {e.puesto} <ChevronRight size={10} className="rotate-90" aria-hidden />
                                  <select
                                    value={e.cargo} onChange={(ev) => void cambiarCargo(e, ev.target.value as Cargo)} disabled={trabajando}
                                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label={`Cargo de ${e.nombre}`}
                                  >
                                    {CARGOS.map((o) => <option key={o.k} value={o.k}>{o.n}</option>)}
                                  </select>
                                </span>
                              ) : (
                                <span className="block text-[10px] font-bold uppercase" style={{ color: c.color }}>{e.puesto}</span>
                              )}
                              <button
                                onClick={() => { if (Date.now() - recienArrastro.current < 400) return; setLegajo(e.legajo); setVista('legajo'); setAviso(null); window.scrollTo({ top: 0, behavior: 'smooth' }) }}
                                className={`block w-full text-left text-[12px] font-semibold text-ink hover:underline ${puedeArrastrar ? 'pr-12' : ''}`}
                                title="Ver el mes completo de esta persona (pestaña Por legajo)"
                              >
                                {e.nombre}
                              </button>
                              <span className="flex flex-wrap items-center gap-1 text-[10px] tabular-nums text-sub">
                                {e.legajo}
                                {rk && (
                                  <>
                                    <span className={`cursor-help rounded px-1 font-bold ${colorPuntaje(rk.puntaje)}`} title={detalleRank(rk, e.cargo, pesos)}>#{rk.puesto} · {rk.puntaje} pts</span>
                                    <span className={`cursor-help rounded px-1 font-bold ${colorPct(rk.pct)}`} title={detalleRank(rk, e.cargo, pesos)}>tk/h {rk.pct == null ? '—' : `${rk.pct} %`}</span>
                                  </>
                                )}
                              </span>
                            </div>
                            {editable && vista === 'local' && (
                              <div className="flex shrink-0 flex-col gap-0.5 self-start">
                                <button onClick={() => setAccion({ legajo: e.legajo, tipo: 'quitar' })} className="rounded p-1 text-sub hover:bg-red-500/10 hover:text-red-400" title={`Quitar de ${e.local}`} aria-label={`Quitar ${e.nombre} de ${e.local}`}><Trash2 size={13} /></button>
                              </div>
                            )}
                            <div className="w-[4.5rem] shrink-0 self-start overflow-hidden rounded-lg border border-line text-center tabular-nums">
                              <div className="py-1 text-[12px] text-ink" title={esCarga ? 'Horas semanales del contrato' : 'Horas planificadas en la semana'}>
                                {arriba == null ? '—' : esCarga ? String(arriba).replace('.', ',') : hhmm(arriba * 60)}
                              </div>
                              <div
                                className={`border-t border-line py-0.5 text-[11px] font-bold ${colorHoras}`}
                                title={esCarga ? `Horas cargadas en la semana${tituloHoras ? ` · ${tituloHoras}` : ''}` : 'Horas marcadas en la semana'}
                              >
                                {hhmm(abajo * 60)}
                              </div>
                              {esCarga && arriba != null && arriba > 0 && (
                                <div className="h-1 bg-surface2" aria-hidden>
                                  <i className={`block h-full ${ok ? 'bg-emerald-500' : abajo < arriba * 0.8 ? 'bg-red-500' : abajo < arriba ? 'bg-amber-500' : 'bg-orange-500'}`} style={{ width: `${Math.min(100, (abajo / arriba) * 100)}%` }} />
                                </div>
                              )}
                            </div>
                          </div>
                          {menuLocal === e.legajo && (() => {
                            const vOrig = ventaPorLegajo(e.local)
                            const bueno = (rk?.puntaje ?? 0) >= 85
                            const otros = locales.map(([l]) => l).filter((l) => l !== e.local && l !== 'SIN LOCAL')
                              .sort((x, y) => (ventaPorLegajo(y) ?? -1) - (ventaPorLegajo(x) ?? -1))
                            return (
                              <div className="mt-1 max-h-72 overflow-y-auto rounded-lg border border-line bg-[var(--surface-solid)] p-1 text-[12px] shadow-lg">
                                <p className="px-2 py-1 text-[11px] text-sub">Pasar a {e.nombre}{rk ? ` (${rk.puntaje} pts)` : ''} a… <span className="opacity-70">(desde {MESES[Number(mesIni.slice(5, 7)) - 1].toLowerCase()}, con su horario)</span></p>
                                {otros.map((l) => {
                                  const v = ventaPorLegajo(l)
                                  const sug = bueno && v != null && vOrig != null && v > vOrig
                                  return (
                                    <button
                                      key={l} disabled={trabajando} onClick={() => { setMenuLocal(null); void agregarA(e, l, [e.local]) }}
                                      className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-ink hover:bg-surface2 disabled:opacity-50"
                                    >
                                      <span>{sug && <b className="text-emerald-500">★ </b>}{l}</span>
                                      <span className="text-[10px] text-sub">
                                        {v != null ? `$ ${(v / 1e6).toFixed(1).replace('.', ',')} M/legajo` : `${cuantosEn.get(l) ?? 0} legajos`}
                                        {sug && <b className="text-emerald-500"> · sugerido</b>}
                                      </span>
                                    </button>
                                  )
                                })}
                                <button onClick={() => setMenuLocal(null)} className="mt-1 w-full rounded-md px-2 py-1 text-center text-[11px] text-sub hover:text-ink">Cancelar</button>
                              </div>
                            )
                          })()}
                          {accion?.legajo === e.legajo && (
                            <div className="mt-1 rounded-lg border border-line bg-surface2 p-1.5 text-[11px] text-ink">
                              {accion.tipo === 'quitar' ? (
                                <>
                                  <p>¿Quitar de {e.local} desde {MESES[Number(mesIni.slice(5, 7)) - 1].toLowerCase()}? Se borra su horario en este local.</p>
                                  <div className="mt-1 flex gap-1.5">
                                    <button disabled={trabajando} onClick={() => void quitarDe(e, e.local)} className="rounded bg-red-500 px-2 py-0.5 font-semibold text-white disabled:opacity-50">Quitar</button>
                                    <button onClick={() => setAccion(null)} className="rounded px-2 py-0.5 text-sub hover:text-ink">Cancelar</button>
                                  </div>
                                </>
                              ) : (
                                <>
                                  <select
                                    value={accion.destino ?? ''} onChange={(ev) => setAccion({ ...accion, destino: ev.target.value })}
                                    className="h-7 w-full rounded border border-line bg-surface px-1 text-[11px] text-ink" aria-label="Local de destino"
                                  >
                                    <option value="">Mover a…</option>
                                    {locales.filter(([l]) => l !== e.local).map(([l]) => <option key={l} value={l}>{l}</option>)}
                                  </select>
                                  <div className="mt-1 flex gap-1.5">
                                    <button disabled={trabajando || !accion.destino} onClick={() => void agregarA(e, accion.destino!, [e.local])} className="rounded bg-sky-500 px-2 py-0.5 font-semibold text-white disabled:opacity-50">Mover</button>
                                    <button onClick={() => setAccion(null)} className="rounded px-2 py-0.5 text-sub hover:text-ink">Cancelar</button>
                                  </div>
                                </>
                              )}
                            </div>
                          )}
                        </td>
                        {cols.map((col, d) => {
                          if (esCarga) {
                            const { carga, varia, enOtro } = plantilla(e, col)
                            return (
                              <td key={col.key} className="align-top">
                                <DiaCarga
                                  emp={e} fecha={col.titulo} carga={carga} varia={varia} enOtro={enOtro} apertura={apertura} editable={editable} r={r} d={d}
                                  onGuardar={(emp, _f, c) => guardarColumna(emp, col.fechas, c)}
                                />
                              </td>
                            )
                          }
                          if (col.fuera) return <td key={col.key} />
                          return (
                            <td key={col.key} className="align-top">
                              <DiaMarcas emp={e} marca={marcas.get(`${e.legajo}|${col.fecha}`)} carga={cargas.get(`${e.legajo}|${col.fecha}`)} pasado={!!col.fecha && col.fecha <= hastaMarcado && !feriados.has(col.fecha)} />
                            </td>
                          )
                        })}
                      </tr>
                      </Fragment>
                    )
                  })}
                </tbody>
                {vista === 'local' && personas.length > 0 && (
                  <tfoot>
                    <tr className="text-[11px] text-sub">
                      <td className="sticky left-0 z-10 bg-[var(--surface-solid)] px-2 py-1">Personas al abrir / al cerrar</td>
                      {cols.map((col) => {
                        if (col.fuera) return <td key={col.key} />
                        const a = enHora(col, apertura.abre), c = enHora(col, apertura.cierra)
                        return <td key={col.key} className={`rounded-lg bg-surface2 py-1 text-center tabular-nums ${!a || !c ? 'font-bold text-red-400' : ''}`}>{a} / {c}</td>
                      })}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
  )

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl border border-line bg-surface p-1" role="tablist">
          {([['local', 'Por local', Store], ['legajo', 'Por legajo', User]] as const).map(([v, t, Icono]) => (
            <button
              key={v} role="tab" aria-selected={vista === v}
              onClick={() => { setVista(v); setAviso(null) }}
              className={`btn-press flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition ${vista === v ? 'bg-sky-500 font-semibold text-white' : 'text-sub hover:text-ink'}`}
            >
              <Icono size={15} aria-hidden /> {t}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 rounded-xl border border-line bg-surface p-1">
          <button onClick={() => mover(-1)} className="btn-press rounded-lg p-1.5 text-sub hover:text-ink" aria-label="Mes anterior"><ChevronLeft size={18} /></button>
          <span className="min-w-[11.5rem] px-1 text-center leading-tight">
            <span className="block text-sm font-semibold text-ink">{periodo}</span>
            <span className="block text-[11px] tabular-nums text-sub">del {ddmm(desde)} al {ddmm(hasta)}</span>
          </span>
          <button onClick={() => mover(1)} className="btn-press rounded-lg p-1.5 text-sub hover:text-ink" aria-label="Mes siguiente"><ChevronRight size={18} /></button>
        </div>
        {!enActual && <button onClick={irActual} className="text-xs text-sky-500 hover:underline">Ir a este mes</button>}
        {editable && personas.length > 0 && (
          <button
            onClick={() => void copiarMesAnterior()} disabled={copiando}
            className="btn-press flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink hover:border-violet-500/50 disabled:opacity-50"
            title="A las personas que este mes no tienen horario les copia el del mes anterior"
          >
            {copiando ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} className="text-violet-500" aria-hidden />} Copiar mes anterior
          </button>
        )}
        {editable && vista === 'local' && (
          <button
            onClick={() => { setAgregando((v) => !v); setEleccion(null); setBuscaAlta(''); setCargoAlta(null) }}
            className={`btn-press flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs transition ${agregando ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-500' : 'border-line bg-surface text-ink hover:border-emerald-500/50'}`}
          >
            <UserPlus size={14} className="text-emerald-500" aria-hidden /> Agregar legajo
          </button>
        )}
        {acciones}
      </div>

      {vista === 'local' ? (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {locales.map(([l, n]) => (
            <button
              key={l} onClick={() => { setLocal(l); setAviso(null) }} aria-pressed={local === l}
              className={`btn-press rounded-lg border px-2.5 py-1 text-xs transition ${local === l ? 'border-sky-500/60 bg-sky-500/15 font-semibold text-sky-500' : 'border-line bg-surface text-sub hover:text-ink'}`}
            >
              {l} <span className="opacity-60">· {n}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="relative mb-3 max-w-md">
          <Search size={15} className="pointer-events-none absolute left-2.5 top-2.5 text-sub" aria-hidden />
          <input
            value={busca} onChange={(e) => setBusca(e.target.value)}
            placeholder={empLegajo ? `${empLegajo.legajo} · ${empLegajo.nombre}` : 'Buscar por nombre o legajo'}
            aria-label="Buscar empleado"
            className="h-9 w-full rounded-lg border border-line bg-surface2 pl-8 pr-2 text-sm text-ink"
          />
          {legajosFiltrados.length > 0 && (
            <ul className="absolute z-30 mt-1 w-full overflow-hidden rounded-xl border border-line bg-[var(--surface-solid)] shadow-lg">
              {legajosFiltrados.map((e) => (
                <li key={e.legajo}>
                  <button onClick={() => { setLegajo(e.legajo); setBusca(''); setAviso(null) }} className="flex w-full justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-sky-500/10">
                    <span><span className="tabular-nums text-sub">{e.legajo}</span> <span className="text-ink">{e.nombre}</span></span>
                    <span className="text-xs text-sub">{e.local}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {error && <p role="alert" className="mb-3 text-sm text-red-400">{error}</p>}
      {aviso && <p className="mb-3 text-sm text-emerald-500">{aviso}</p>}
      {editable && agregando && vista === 'local' && (
        <div className="mb-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3">
          <p className="mb-2 text-sm text-ink">Agregar un legajo a <b>{local}</b> desde {MESES[Number(mesIni.slice(5, 7)) - 1].toLowerCase()}</p>
          {!eleccion && (
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-sub">1) Categoría:</span>
              {CARGOS.map((c) => {
                const n = personas.filter((p) => p.cargo === c.k).length
                return (
                  <button
                    key={c.k} onClick={() => setCargoAlta(cargoAlta === c.k ? null : c.k)} aria-pressed={cargoAlta === c.k}
                    className={`btn-press rounded-lg border px-2.5 py-1 text-xs transition ${cargoAlta === c.k ? 'font-bold' : 'border-line bg-surface text-ink'}`}
                    style={cargoAlta === c.k ? { color: c.color, borderColor: c.color, background: `${c.color}22` } : undefined}
                  >
                    {c.n} <span className="font-normal text-sub">· hay {n}{c.max && n >= c.max ? ' (cubierto)' : ''}</span>
                  </button>
                )
              })}
            </div>
          )}
          {!eleccion && cargoAlta && !localDeVenta && (
            <p className="mb-3 text-xs text-sub">{local} no es un local de venta: no hay sugeridos. Buscá el legajo abajo por nombre o número.</p>
          )}
          {!eleccion && cargoAlta && localDeVenta && (() => {
            const mismos = candidatosBase.filter((c) => c.cargo === cargoAlta)
            // si todavía nadie tiene ese cargo cargado, los mejores de su grupo (encargados/sub/cajeros o vendedores/PPP)
            const grupo = candidatosBase.filter((c) => grupoDe(c.cargo) === grupoDe(cargoAlta))
            const lista = mismos.length ? mismos : grupo.length ? grupo : candidatosBase
            return (
            <div className="mb-3">
              <p className="mb-1.5 text-xs text-sub">
                2) Los mejores <b style={{ color: cargoDe(cargoAlta).color }}>{cargoDe(cargoAlta).plural.toLowerCase()}</b> por rank (conducta + tickets por hora), sin local o de otros locales. O buscá a cualquiera abajo.
                {!mismos.length && <span className="text-amber-500"> Todavía nadie tiene ese cargo cargado en otro local: se muestran los mejores de {grupo.length ? GRUPOS[grupoDe(cargoAlta)] : 'todos'}.</span>}
              </p>
              {rank ? (
                <SugeridosLocal
                  candidatos={lista} rank={rank} ventaPorLegajo={ventaPorLegajo} deshabilitado={trabajando}
                  textoBoton={() => `Sumar como ${cargoDe(cargoAlta).n.toLowerCase()}`} onSumar={(c) => elegirAlta(c.emp, cargoAlta)}
                  vacio="No hay legajos de esa categoría para sugerir." cuantos={6}
                />
              ) : (
                <p className="flex items-center gap-2 text-xs text-sub">{errorRank ? `No se pudo armar el rank: ${errorRank}` : <><Loader2 size={13} className="animate-spin" /> Armando el rank…</>}</p>
              )}
            </div>
            )
          })()}
          {eleccion ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-ink">
                <b>{eleccion.emp.legajo} · {eleccion.emp.nombre}</b> está en <b className="text-amber-500">{eleccion.otros.join(' y ')}</b>.
              </span>
              <button disabled={trabajando} onClick={() => void agregarA(eleccion.emp, local, eleccion.otros, eleccion.cargo)} className="btn-press flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                <ArrowRightLeft size={13} /> Mover a {local}
              </button>
              <button disabled={trabajando} onClick={() => void agregarA(eleccion.emp, local, [], eleccion.cargo)} className="btn-press flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                <UserPlus size={13} /> Agregar (queda en los dos)
              </button>
              <button onClick={() => setEleccion(null)} className="text-xs text-sub hover:text-ink">Cancelar</button>
              {trabajando && <Loader2 size={14} className="animate-spin text-sub" />}
            </div>
          ) : (
            <div className="relative max-w-md">
              <Search size={15} className="pointer-events-none absolute left-2.5 top-2.5 text-sub" aria-hidden />
              <input
                autoFocus value={buscaAlta} onChange={(e) => setBuscaAlta(e.target.value)} placeholder="Buscar por nombre o legajo"
                aria-label="Buscar legajo para agregar" className="h-9 w-full rounded-lg border border-line bg-surface2 pl-8 pr-2 text-sm text-ink"
              />
              {candidatosAlta.length > 0 && (
                <ul className="absolute z-30 mt-1 w-full overflow-hidden rounded-xl border border-line bg-[var(--surface-solid)] shadow-lg">
                  {candidatosAlta.map((e) => {
                    const ls = localesDe(e)
                    return (
                      <li key={e.legajo}>
                        <button onClick={() => elegirAlta(e)} className="flex w-full justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-emerald-500/10">
                          <span><span className="tabular-nums text-sub">{e.legajo}</span> <span className="text-ink">{e.nombre}</span></span>
                          <span className={`text-xs ${ls.includes(local) ? 'text-emerald-500' : 'text-sub'}`}>{ls.length ? ls.join(' · ') : 'sin local'}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
      {editable && vista === 'local' && local && localDeVenta && (
        <div className="mb-3 rounded-2xl border border-indigo-500/30 bg-surface p-3">
          <button onClick={() => setVerSug((v) => !v)} className="flex w-full items-center justify-between gap-2 text-left" aria-expanded={verSug}>
            <span className="text-sm font-semibold text-ink">✨ Sugeridos para sumar a {local}</span>
            <ChevronRight size={16} className={`text-sub transition ${verSug ? 'rotate-90' : ''}`} aria-hidden />
          </button>
          {verSug && (
            <div className="mt-2">
              <p className="mb-2 text-xs text-sub">
                Los legajos con mejor rank (conducta + tickets por hora trabajada) que están sin local o en locales que venden menos por persona que {local}.
                {vDest != null && <> {local} vende <b className="text-ink">$ {((datosRank?.ventaLocal.get(local) ?? 0) / 1e6).toFixed(1).replace('.', ',')} M</b> en el mes · <b className="text-ink">$ {(vDest / 1e6).toFixed(1).replace('.', ',')} M</b> por legajo ({cuantosEn.get(local) ?? 0} legajos).</>}
              </p>
              <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-sub">Grupo:</span>
                {([['venta', 'Vendedores y PPP'], ['caja', 'Encargados, sub y cajeros'], ['', 'Todos']] as const).map(([g, t]) => (
                  <button
                    key={g || 'todos'} onClick={() => setGrupoSug(g)} aria-pressed={grupoSug === g}
                    className={`btn-press rounded-lg border px-2.5 py-1 transition ${grupoSug === g ? 'border-indigo-500/60 bg-indigo-500/15 font-semibold text-indigo-400' : 'border-line bg-surface2 text-sub hover:text-ink'}`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              {rank ? (
                <SugeridosLocal
                  candidatos={candidatosSug} rank={rank} ventaPorLegajo={ventaPorLegajo} deshabilitado={trabajando}
                  textoBoton={() => `Sumar a ${local}`}
                  onSumar={(c) => { setAgregando(true); setCargoAlta(c.cargo); elegirAlta(c.emp, c.cargo); window.scrollTo({ top: 0, behavior: 'smooth' }) }}
                  vacio={`No hay legajos sin local ni de locales que vendan menos por persona que ${local}${grupoSug ? ` (${GRUPOS[grupoSug]})` : ''}.`}
                  pesos={pesos}
                  pie={datosRank?.errorTickets && <p className="mt-2 text-[11px] text-amber-500">Tickets: {datosRank.errorTickets}. A los que no tienen dato se les toma la mediana de su grupo.</p>}
                />
              ) : (
                <p className="flex items-center gap-2 text-xs text-sub">{errorRank ? `No se pudo armar el rank: ${errorRank}` : <><Loader2 size={13} className="animate-spin" /> Armando el rank…</>}</p>
              )}
              {datosRank && (
                <div className="mt-3 border-t border-line pt-2 text-[11px] text-sub">
                  <p className="mb-1.5">
                    Rank = {100 - pesos.tickets} % conducta (100 puntos menos las novedades de los últimos 6 meses) + {pesos.tickets} % tickets por hora
                    del {ddmm(datosRank.periodo.desde)} al {ddmm(datosRank.periodo.hasta)}, en % del mejor de su grupo. Los pesos se guardan en este navegador.
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <label className="flex items-center gap-1 font-semibold text-ink">
                      Peso de tickets/h
                      <input
                        type="number" min={0} max={100} value={pesos.tickets}
                        onChange={(ev) => setPesos({ ...pesos, tickets: Math.min(100, Math.max(0, Number(ev.target.value) || 0)) })}
                        className="h-6 w-12 rounded border border-line bg-surface2 px-1 text-center text-ink"
                      /> %
                    </label>
                    <span>· Puntos que resta cada novedad:</span>
                    {NOVEDADES.map((n, i) => (
                      <label key={n.k} className="flex items-center gap-1">
                        {n.n}
                        <input
                          type="number" min={0} value={pesos.nov[i]}
                          onChange={(ev) => { const nov = [...pesos.nov]; nov[i] = Math.max(0, Number(ev.target.value) || 0); setPesos({ ...pesos, nov }) }}
                          className="h-6 w-11 rounded border border-line bg-surface2 px-1 text-center text-ink"
                        />
                      </label>
                    ))}
                    <button onClick={() => setPesos(PESOS_DEF)} className="text-sky-500 hover:underline">Volver a los de siempre</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {!esCarga && !cargando && !marcas.size && (
        <p className="mb-3 rounded-xl border border-fuchsia-500/30 bg-fuchsia-500/10 px-3 py-2 text-sm text-ink">
          Todavía no se subieron marcaciones de {MESES[mes].toLowerCase()} (del {ddmm(desde)} al {ddmm(hasta)}).
        </p>
      )}

      {/* Por legajo: el mes completo de la persona con su foto; en Carga horaria, debajo, su semana tipo para editar */}
      {vista === 'legajo' && empLegajo && (
        <FichaLegajo
          key={`${empLegajo.legajo}|${desde}`} emp={personas[0] ?? empLegajo} desde={desde} hasta={hasta} titulo={periodo}
          puedeFoto={puedeEditar} feriados={feriados}
        />
      )}
      {vista === 'legajo' && !empLegajo ? (
        <p className="rounded-2xl border border-line bg-surface p-4 text-sm text-sub">Buscá una persona, o tocá un nombre en la vista «Por local».</p>
      ) : vista === 'legajo' && !esCarga ? null : (
        <div className="rounded-2xl border border-line bg-surface p-3">
          {/* Cabecera: apertura · local y período · totales */}
          <div className="mb-3 flex flex-wrap items-stretch gap-2">
            <div className="rounded-xl border border-line bg-surface2 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wider text-sub/70">Apertura</p>
              {editAp ? (
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
                  <input value={editAp.dias} onChange={(e) => setEditAp({ ...editAp, dias: e.target.value })} aria-label="Días que abre" className="h-8 w-44 rounded-lg border border-line bg-surface px-2 text-ink" />
                  <input value={editAp.abre} onChange={(e) => setEditAp({ ...editAp, abre: e.target.value })} aria-label="Abre" className="h-8 w-16 rounded-lg border border-line bg-surface px-2 text-center text-ink" />
                  <span className="text-sub">a</span>
                  <input value={editAp.cierra} onChange={(e) => setEditAp({ ...editAp, cierra: e.target.value })} aria-label="Cierra" className="h-8 w-16 rounded-lg border border-line bg-surface px-2 text-center text-ink" />
                  <button onClick={() => void guardarApertura()} className="rounded-lg p-1.5 text-emerald-500 hover:bg-emerald-500/10" aria-label="Guardar apertura"><Check size={16} /></button>
                  <button onClick={() => setEditAp(null)} className="rounded-lg p-1.5 text-sub hover:bg-surface" aria-label="Cancelar"><X size={16} /></button>
                </div>
              ) : (
                <p className="flex items-center gap-2 text-sm text-ink">
                  {apertura.dias} · <span className="rounded-md bg-amber-500/15 px-1.5 font-semibold text-amber-500">{hora(apertura.abre)} a {hora(apertura.cierra)} hs</span>
                  {editable && (
                    <button onClick={() => setEditAp({ ...apertura })} className="rounded p-1 text-sub hover:text-ink" aria-label="Cambiar la apertura del local"><Pencil size={13} /></button>
                  )}
                </p>
              )}
            </div>
            <div className="flex min-w-[12rem] flex-1 flex-col items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-center">
              <p className="font-display text-lg font-semibold text-ink">{vista === 'local' ? localVista : `${empLegajo!.nombre} · ${localVista}`}</p>
              <p className="text-xs text-sub">{periodo} · del {ddmm(desde)} al {ddmm(hasta)}{esCarga ? ' · el mismo horario todas las semanas' : ''}</p>
            </div>
            <div className="rounded-xl border border-line bg-surface2 px-3 py-2 text-right">
              {esCarga ? (
                <>
                  <p className="text-[11px] uppercase tracking-wider text-sub/70">Carga total horaria semanal</p>
                  <p className="text-lg font-semibold tabular-nums text-ink">{hhmm(totalSemanaTipo * 60)} <span className="text-xs font-normal text-sub">de {hhmm(contratoTotal * 60)} de contrato</span></p>
                </>
              ) : (
                <>
                  <p className="text-[11px] uppercase tracking-wider text-sub/70">Horas marcadas en el mes</p>
                  <p className="text-lg font-semibold tabular-nums text-ink">{hhmm(totalMarcado * 60)} <span className="text-xs font-normal text-sub">de {hhmm(totalPlan * 60)} planificadas</span></p>
                </>
              )}
            </div>
          </div>

          {esCarga && vista === 'local' && personas.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs">
              {CARGOS.map((c) => {
                const n = personas.filter((p) => p.cargo === c.k).length
                return (
                  <span key={c.k} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface2 px-2 py-1 text-sub">
                    <i className="size-2.5 rounded-sm" style={{ background: c.color }} aria-hidden />
                    {n === 1 ? c.n : c.plural}: <b style={{ color: c.color }}>{n}</b>
                    {c.max && n > c.max && <b className="text-red-400"> (uno solo)</b>}
                  </span>
                )
              })}
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface2 px-2 py-1 text-sub">
                Fuera de contrato: <b className="text-red-400">{personas.filter((p) => p.horasSem != null && Math.abs(horasSemanaTipo(p) - p.horasSem) >= 0.5).length}</b>
              </span>
              <span className="ml-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-sub">
                <span><i className="mr-1 inline-block size-2.5 rounded-sm bg-red-500 align-[-1px]" />menos del 80 %</span>
                <span><i className="mr-1 inline-block size-2.5 rounded-sm bg-amber-500 align-[-1px]" />le faltan horas</span>
                <span><i className="mr-1 inline-block size-2.5 rounded-sm bg-emerald-500 align-[-1px]" />justo el contrato</span>
                <span><i className="mr-1 inline-block size-2.5 rounded-sm bg-orange-500 align-[-1px]" />se pasa</span>
              </span>
            </div>
          )}
          {cargando && !cargas.size && !marcas.size ? (
            <p className="flex items-center gap-2 py-6 text-sm text-sub"><Loader2 size={16} className="animate-spin" /> Cargando…</p>
          ) : (
            esCarga ? tabla(columnas) : (
              <div className="space-y-4">
                {semanas.map((cols) => (
                  <section key={cols[0].key}>
                    <p className="mb-1 px-1 text-sm font-semibold text-ink">
                      Semana del {ddmm(cols.find((c) => !c.fuera)?.fecha ?? cols[0].key)} al {ddmm([...cols].reverse().find((c) => !c.fuera)?.fecha ?? cols[6].key)}
                    </p>
                    {tabla(cols)}
                  </section>
                ))}
              </div>
            )
          )}
        </div>
      )}

      {toast && (
        <div role="status" className="fixed bottom-5 left-1/2 z-50 flex max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-xl border border-emerald-500/60 bg-[var(--surface-solid)] px-4 py-2.5 text-sm text-ink shadow-xl">
          <span>{toast.texto}</span>
          {toast.deshacer && (
            <button
              disabled={trabajando} onClick={() => { const f = toast.deshacer!; setToast(null); f() }}
              className="shrink-0 rounded-lg border border-emerald-500/60 px-2.5 py-1 text-xs font-semibold text-emerald-500 hover:bg-emerald-500/10 disabled:opacity-50"
            >
              Deshacer
            </button>
          )}
          <button onClick={() => setToast(null)} className="shrink-0 text-sub hover:text-ink" aria-label="Cerrar aviso"><X size={15} /></button>
        </div>
      )}
      {arrastre && (
        <div className="pointer-events-none fixed z-50 rounded-xl border-2 border-sky-500 bg-[var(--surface-solid)] px-3 py-1.5 text-xs font-semibold text-ink shadow-xl" style={{ left: arrastre.x + 14, top: arrastre.y + 14 }}>
          {arrastre.nombre}
          <span className="block font-normal text-sky-500">
            {arrastre.sobre ? `↔ cambiar de lugar con ${personas.find((p) => p.legajo === arrastre.sobre)?.nombre ?? ''}` : 'soltalo sobre otro legajo'}
          </span>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-sub">
        <span><i className="mr-1 inline-block size-2.5 rounded-sm bg-sky-500/40 align-[-1px]" />franco</span>
        <span><i className="mr-1 inline-block size-2.5 rounded-sm bg-teal-500/40 align-[-1px]" />vacaciones</span>
        <span><i className="mr-1 inline-block size-2.5 rounded-sm bg-amber-500/40 align-[-1px]" />licencia</span>
        <span><i className="mr-1 inline-block size-2.5 rounded-sm bg-emerald-500/40 align-[-1px]" />PPP / plan</span>
        {esCarga ? (
          <>
            <span>
              Horas: <b className="text-red-400">rojo</b> menos del 80 % del contrato · <b className="text-amber-500">amarillo</b> le faltan · <b className="text-emerald-500">verde</b> justo · <b className="text-orange-500">naranja</b> se pasa
            </span>
            {editable && <span><b className="text-ink">⠿</b>: arrastrá un legajo sobre otro para cambiarlos de lugar (cargo y horario del mes)</span>}
            <span><b className="text-red-400">hora en rojo</b>: entra después de abrir o sale antes de cerrar</span>
            <span><b className="text-amber-500">•</b>: alguna semana del mes es distinta (pasá el mouse)</span>
            {!puedeEditar && <span>Solo el admin y RR. HH. pueden modificarla.</span>}
          </>
        ) : (
          <>
            <span><i className="mr-1 inline-block size-2.5 rounded-sm bg-red-500/40 align-[-1px]" />ausente (tenía horario y no fichó)</span>
            <span><i className="mr-1 inline-block size-2.5 rounded-sm bg-violet-500/40 align-[-1px]" />fichó sin horario planificado</span>
            <span><b className="text-red-400">hora en rojo</b>: entró tarde o salió temprano (más de {TOLERANCIA} min)</span>
            <span><b className="text-amber-500">?</b>: falta una fichada</span>
            <span><b className="text-violet-400">M</b>: fichada cargada a mano en el reloj</span>
          </>
        )}
      </div>
    </>
  )
}
