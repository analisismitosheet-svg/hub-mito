import { useEffect, useMemo, useState } from 'react'
import { Loader2, Paperclip, Plus, Send, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { ddmm, dow, iso } from '@/lib/horarios'
import {
  EVENTOS, OPCIONES_COMP, aHorario, aTramos, areaDe, calcularExtra, carpetaLocal, duracionTxt, faltante, horaCorta,
  horaEscrita, largo, pesos, recortar, restar, solapa, trabajaSegun, tramosTxt, unir, type Comp, type Evento, type Tramo, type Valores,
} from '@/lib/cambiosHorario'
import type { Leg, Motivo } from './datos'

/* Carga de un cambio de horario, estilo «Nuevo requerimiento» (maqueta: mockups/cambio-horario-carga.html).
 * Se compara con la carga horaria de cada legajo ese día: el hueco que deja alguien se tiene que cubrir
 * entero (si el motivo lo pide) y no deja enviar hasta que esté cubierto, ni si el que cubre ya trabaja a esa hora. */

interface Props {
  local: string
  locales?: string[]               // RR. HH. / admin eligen el local
  onLocal?: (l: string) => void
  legs: Leg[]
  localesDe: (l: Leg, fecha: string) => string[]
  motivos: Motivo[]
  valores: Partial<Record<'fabrica' | 'locales', Valores>> | null  // null = no ve plata (local)
  onEnviado: () => void
}
interface Cubre { leg: string; de: string; a: string; comp: Comp }
interface PlanDia { horario: string | null; tipo: string; local: string | null }

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
const hoy = () => { const d = new Date(); return iso(d.getFullYear(), d.getMonth(), d.getDate()) }
const caja = 'mb-3 rounded-2xl border border-line bg-surface p-4'
const titulo = 'mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-sub/80'
const campo = 'h-10 w-full rounded-xl border border-line bg-surface2 px-3 text-sm text-ink'
const chico = 'h-10 w-20 rounded-xl border border-line bg-surface2 px-2 text-center text-sm tabular-nums text-ink'
const tag = 'inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold'
const T = { ok: 'bg-emerald-500/15 text-emerald-500', warn: 'bg-amber-500/15 text-amber-500', mal: 'bg-red-500/15 text-red-400', vio: 'bg-violet-500/15 text-violet-400' }
const Num = ({ n }: { n: number }) => <span className="grid size-5 place-items-center rounded-full bg-violet-500 text-[11px] text-white">{n}</span>

export default function CargarCambio({ local, locales, onLocal, legs, localesDe, motivos, valores, onEnviado }: Props) {
  const [cargador, setCargador] = useState('')
  const [quien, setQuien] = useState('')
  const [fecha, setFecha] = useState(hoy())
  const [evento, setEvento] = useState<Evento>('antes')
  const [ha, setHa] = useState('')
  const [hb, setHb] = useState('')
  const [motivoId, setMotivoId] = useState<number | null>(null)
  const [detalle, setDetalle] = useState('')
  const [archivo, setArchivo] = useState<File | null>(null)
  const [cubren, setCubren] = useState<Cubre[]>([{ leg: '', de: '', a: '', comp: 'pagar' }])
  const [planes, setPlanes] = useState<Map<string, PlanDia>>(new Map())
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)

  const delLocal = useMemo(() => legs.filter((l) => localesDe(l, fecha).includes(local)), [legs, local, fecha, localesDe])
  const otros = useMemo(() => legs.filter((l) => !delLocal.includes(l)), [legs, delLocal])
  const leg = (n: string) => legs.find((l) => l.legajo === n)

  // Horario de cada legajo involucrado ese día (rpc: el local también ve el de gente de otro local)
  const involucrados = useMemo(() => [...new Set([quien, ...cubren.map((c) => c.leg)].filter(Boolean))].sort().join(','), [quien, cubren])
  useEffect(() => {
    if (!supabase || !involucrados || !fecha) { setPlanes(new Map()); return }
    void supabase.rpc('rrhh_horario_dia', { p_legajos: involucrados.split(','), p_fecha: fecha }).then(({ data }) => {
      setPlanes(new Map(((data as (PlanDia & { legajo: string })[] | null) ?? []).map((r) => [r.legajo, r])))
    })
  }, [involucrados, fecha])
  const planDe = (n: string): Tramo[] => { const p = planes.get(n); return p?.tipo === 'trabajo' ? aTramos(p.horario) : [] }

  const d = dow(fecha)
  const finde = d === 0 || d === 6
  const diaTxt = `${DIAS[d]} ${ddmm(fecha)}`
  const plan = planDe(quien)
  const tipoQuien = planes.get(quien)?.tipo
  const A = horaEscrita(ha), B = horaEscrita(hb)
  const trabaja = quien ? trabajaSegun(evento, plan, A, B) : null
  const hueco: Tramo[] = trabaja && evento !== 'extra' ? restar(plan, trabaja) : []
  const extraPropia: Tramo[] = trabaja && evento === 'extra' ? restar(trabaja, plan) : []

  const disponibles = motivos.filter((m) => m.activo && m.eventos.includes(evento))
  useEffect(() => {
    if (!disponibles.some((m) => m.id === motivoId)) setMotivoId(disponibles[0]?.id ?? null)
  }, [evento, motivos]) // eslint-disable-line react-hooks/exhaustive-deps
  const mo = motivos.find((m) => m.id === motivoId)
  const compFija: Comp | null = mo && mo.comp !== 'eleccion' ? mo.comp : null
  const necesita = !!mo?.reemplazo && hueco.length > 0

  // Validación de cada uno que cubre
  const problemas: string[] = []
  const tramosOk: Tramo[] = []
  const filas = cubren.map((c) => {
    const p = leg(c.leg)
    const de = horaEscrita(c.de), a = horaEscrita(c.a)
    if (!p) return { estado: null as null | { cls: string; txt: string }, extra: null as ReturnType<typeof calcularExtra> | null, ts: [] as Tramo[], ok: false }
    if (de == null || a == null || a <= de) { problemas.push('falta el horario de alguien que cubre'); return { estado: { cls: T.warn, txt: 'poné de qué hora a qué hora' }, extra: null, ts: [], ok: false } }
    // se recorta a lo que hay que cubrir: «10 a 21» con un hueco de 10 a 14 y 17 a 21 queda en esos dos tramos
    const ts: Tramo[] = recortar([de, a], hueco)
    const suPlan = planDe(p.legajo)
    if (p.legajo === quien) { problemas.push('uno de los que cubre es la misma persona'); return { estado: { cls: T.mal, txt: 'es la misma persona' }, extra: null, ts, ok: false } }
    const suTipo = planes.get(p.legajo)?.tipo
    if (suTipo === 'vacaciones' || suTipo === 'licencia' || suTipo === 'falta') { const q = suTipo === 'falta' ? 'tiene falta' : `está de ${suTipo}`; problemas.push(`${p.nombre.split(' ')[0]} ${q} ese día`); return { estado: { cls: T.mal, txt: `${q}: no puede cubrir` }, extra: null, ts, ok: false } }
    if (!ts.length) { problemas.push('hay un horario que no cae en lo que hay que cubrir'); return { estado: { cls: T.warn, txt: `ese horario no está en lo que hay que cubrir (${tramosTxt(hueco)})` }, extra: null, ts, ok: false } }
    if (suPlan.some((x) => ts.some((t) => solapa(t, x) > 0))) { problemas.push(`${p.nombre.split(' ')[0]} ya trabaja en ese horario`); return { estado: { cls: T.mal, txt: `ya trabaja ${tramosTxt(suPlan)}: se pisa` }, extra: null, ts, ok: false } }
    tramosOk.push(...ts)
    const area = areaDe(localesDe(p, fecha)[0] ?? p.local)
    const ex = ts.map((t) => calcularExtra(t, area, finde, valores?.[area]))
      .reduce((x, y) => ({ total: x.total + y.total, diurnas: x.diurnas + y.diurnas, nocturnas: x.nocturnas + y.nocturnas, plata: x.plata + y.plata }))
    const min = largo(ts)
    const recorte = min < a - de ? ` · se toma ${tramosTxt(ts)}` : ''
    const txt = (suPlan.length ? `trabaja ${tramosTxt(suPlan)} → suma ${duracionTxt(min)}` : `${suTipo && suTipo !== 'trabajo' ? suTipo : 'estaba de franco'} → viene ${duracionTxt(min)}`) + recorte
    return { estado: { cls: T.ok, txt }, extra: ex, ts, ok: true }
  })
  const faltan = necesita ? faltante(hueco, tramosOk) : []
  const cubierto = necesita ? largo(hueco) - largo(faltan) : 0

  const falta: string[] = []
  if (!cargador) falta.push('elegí quién lo carga')
  if (!quien) falta.push('elegí quién')
  else if (!trabaja) falta.push(['antes', 'tarde', 'rato', 'falta'].includes(evento) && !plan.length
    ? `ese día no tiene horario cargado${tipoQuien && tipoQuien !== 'trabajo' ? ` (${tipoQuien})` : ''}`
    : 'completá las horas: tienen que caer dentro de su horario')
  if (!mo) falta.push('elegí el motivo')
  if (necesita && faltan.length) falta.push(`falta cubrir ${duracionTxt(largo(faltan))}: completá el horario o agregá otro legajo`)
  if (necesita) falta.push(...problemas)
  const listo = falta.length === 0

  async function enviar() {
    if (!supabase || !listo || !mo || !trabaja) return
    setEnviando(true); setError(null); setOk(null)
    try {
      let comprobante_path: string | null = null
      if (archivo) {
        const ext = (archivo.name.split('.').pop() || 'jpg').toLowerCase()
        comprobante_path = `${carpetaLocal(local)}/${crypto.randomUUID()}.${ext}`
        const { error: e } = await supabase.storage.from('cambios-comprobantes').upload(comprobante_path, archivo, { contentType: archivo.type || undefined })
        if (e) throw new Error(`No se pudo subir el comprobante: ${e.message}`)
      }
      const { data, error: e } = await supabase.from('rrhh_cambios_horario').insert({
        local, fecha, legajo: quien, evento, hora_a: A != null ? horaCorta(A) : null, hora_b: B != null ? horaCorta(B) : null,
        horario_antes: aHorario(plan), horario_nuevo: aHorario(trabaja), horas_nuevo: Math.round(largo(trabaja) / 60 * 100) / 100,
        hueco: aHorario(hueco), minutos_hueco: largo(hueco), motivo_id: mo.id, motivo_nombre: mo.nombre, motivo_color: mo.color,
        descuenta: mo.descuenta, comprobante_path, detalle: detalle.trim() || null, cargado_por_legajo: cargador,
      }).select('id').single()
      if (e) throw e
      const id = (data as { id: number }).id
      // los que cubren (y en «hace horas extra», sus horas de más)
      const cob = evento === 'extra'
        ? extraPropia.map((t) => ({ cambio_id: id, legajo: quien, local, desde: horaCorta(t[0]), hasta: horaCorta(t[1]), minutos: t[1] - t[0], comp: compFija ?? cubren[0].comp, horario_antes: aHorario(plan), horario_nuevo: aHorario(trabaja), horas_nuevo: Math.round(largo(trabaja) / 60 * 100) / 100 }))
        : necesita ? cubren.flatMap((c, i) => (filas[i].ok && leg(c.leg) ? filas[i].ts.map((t) => ({ c, t })) : [])).map(({ c, t }, _i, todas) => {
          const p = leg(c.leg)!
          // si el mismo legajo cubre en varios tramos (ej. 10 a 14 y 17 a 21), el día le queda con todos juntos:
          // al aprobar cada fila pisa la carga horaria y, si no, quedaba solo la última
          const nuevo = unir([...planDe(p.legajo), ...todas.filter((x) => x.c.leg === p.legajo).map((x) => x.t)])
          return { cambio_id: id, legajo: p.legajo, local: localesDe(p, fecha)[0] ?? p.local, desde: horaCorta(t![0]), hasta: horaCorta(t![1]), minutos: t![1] - t![0], comp: compFija ?? c.comp, horario_antes: aHorario(planDe(p.legajo)), horario_nuevo: aHorario(nuevo), horas_nuevo: Math.round(largo(nuevo) / 60 * 100) / 100 }
        }) : []
      if (cob.length) {
        const { error: e2 } = await supabase.from('rrhh_cambios_cobertura').insert(cob)
        if (e2) { await supabase.from('rrhh_cambios_horario').delete().eq('id', id); throw e2 }
      }
      setOk(`Cambio del ${diaTxt.toLowerCase()} enviado a RR. HH. Queda pendiente hasta que lo aprueben.`)
      setQuien(''); setHa(''); setHb(''); setDetalle(''); setArchivo(null); setCubren([{ leg: '', de: '', a: '', comp: 'pagar' }])
      onEnviado()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setEnviando(false)
    }
  }

  const opcion = (l: Leg) => <option key={l.legajo} value={l.legajo}>{l.legajo} · {l.nombre}</option>
  const selectLeg = (v: string, set: (x: string) => void, ph: string, conOtros = false) => (
    <select value={v} onChange={(e) => set(e.target.value)} className={campo} aria-label={ph}>
      <option value="">{ph}</option>
      {conOtros ? <><optgroup label={`De ${local}`}>{delLocal.map(opcion)}</optgroup><optgroup label="De otro local">{otros.map(opcion)}</optgroup></> : delLocal.map(opcion)}
    </select>
  )
  const linea = (nombre: string, tramos: [number, number, string][], horas: string) => {
    const ini = 8 * 60, fin = 23 * 60, pos = (m: number) => Math.max(0, Math.min(100, ((m - ini) / (fin - ini)) * 100))
    return (
      <div key={nombre} className="grid grid-cols-[9rem_1fr_3.5rem] items-center gap-2 text-xs">
        <span className="truncate text-ink">{nombre}</span>
        <div className="relative h-5 overflow-hidden rounded-md bg-white/5">
          {tramos.map(([a, b, cls], i) => <div key={i} className={`absolute inset-y-0 rounded ${cls}`} style={{ left: `${pos(a)}%`, width: `${pos(b) - pos(a)}%` }} />)}
        </div>
        <span className="text-right tabular-nums text-sub">{horas}</span>
      </div>
    )
  }
  const RAYAS = 'bg-[repeating-linear-gradient(135deg,rgba(248,113,113,.55)_0_6px,rgba(248,113,113,.18)_6px_12px)]'

  return (
    <div>
      {ok && <p role="status" className="mb-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-500">✓ {ok}</p>}

      <div className={`${caja} grid gap-3 sm:grid-cols-2`}>
        <div>
          <p className={titulo}>Local</p>
          {locales && onLocal ? (
            <select value={local} onChange={(e) => onLocal(e.target.value)} className={`${campo} font-semibold`} aria-label="Local">
              {locales.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          ) : <p className={`${campo} flex items-center font-semibold`}>{local}</p>}
        </div>
        <div>
          <p className={titulo}>¿Quién lo carga? (encargado, sub o cajero)</p>
          {selectLeg(cargador, setCargador, 'Elegí tu legajo…')}
        </div>
      </div>

      <div className={caja}>
        <p className={titulo}><Num n={1} />¿Quién y qué día?</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {selectLeg(quien, setQuien, '¿Quién?')}
          <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={campo} aria-label="Día" />
        </div>
        {quien && (
          <div className="mt-2 flex items-center gap-3 rounded-xl border border-line bg-surface2 p-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/10 text-sm font-bold text-sub">{leg(quien)?.nombre.split(' ').slice(0, 2).map((x) => x[0]).join('')}</div>
            <div className="min-w-0">
              <p className="font-semibold text-ink">{leg(quien)?.nombre}</p>
              <p className="text-xs text-sub">Legajo {quien} · {diaTxt}</p>
              <p className="mt-1">
                {plan.length
                  ? <span className={`${tag} ${T.ok}`}>según la carga horaria ese día trabaja {tramosTxt(plan)} ({duracionTxt(largo(plan))})</span>
                  : <span className={`${tag} ${T.warn}`}>ese día no tiene horario cargado{tipoQuien && tipoQuien !== 'trabajo' ? ` (${tipoQuien})` : ' (franco)'}</span>}
              </p>
            </div>
          </div>
        )}
      </div>

      <div className={caja}>
        <p className={titulo}><Num n={2} />¿Qué pasa?</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {EVENTOS.map((e) => (
            <button
              key={e.id} type="button" onClick={() => { setEvento(e.id); setHa(''); setHb('') }} aria-pressed={evento === e.id}
              className={`btn-press rounded-xl border px-3 py-2.5 text-left text-xs transition ${evento === e.id ? 'text-ink' : 'border-line bg-surface2 text-sub hover:text-ink'}`}
              style={evento === e.id ? { borderColor: e.c, backgroundColor: `${e.c}22` } : undefined}
            >
              <b className="block text-sm text-ink">{e.t}</b>{e.d}
            </button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-sub">
          {evento === 'antes' && <>Se queda hasta las <input value={ha} onChange={(e) => setHa(e.target.value)} placeholder="16" className={chico} /> hs</>}
          {evento === 'tarde' && <>Entra a las <input value={ha} onChange={(e) => setHa(e.target.value)} placeholder="16" className={chico} /> hs</>}
          {(evento === 'rato' || evento === 'cambio' || evento === 'extra') && <>
            {evento === 'rato' ? 'No está de' : evento === 'cambio' ? 'Ese día trabaja de' : 'Se queda de'}
            <input value={ha} onChange={(e) => setHa(e.target.value)} placeholder="15" className={chico} /> a
            <input value={hb} onChange={(e) => setHb(e.target.value)} placeholder="16" className={chico} /> hs
          </>}
          {evento === 'falta' && 'Falta todo el turno que tenía.'}
          {hueco.length > 0 && <span className={`${tag} ${T.mal}`}>deja {tramosTxt(hueco)} ({duracionTxt(largo(hueco))})</span>}
          {extraPropia.length > 0 && <span className={`${tag} ${T.vio}`}>{duracionTxt(largo(extraPropia))} de más</span>}
        </div>
      </div>

      <div className={caja}>
        <p className={titulo}><Num n={3} />Motivo</p>
        {disponibles.length ? (
          <div className="flex flex-wrap gap-1.5">
            {disponibles.map((m) => (
              <button key={m.id} type="button" onClick={() => setMotivoId(m.id)} aria-pressed={motivoId === m.id}
                className={`btn-press flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition ${motivoId === m.id ? 'border-violet-500/60 bg-violet-500/15 font-semibold text-ink' : 'border-line bg-surface2 text-sub hover:text-ink'}`}>
                <span className="size-2 rounded-full" style={{ background: m.color }} /> {m.nombre}
              </button>
            ))}
          </div>
        ) : <p className="text-sm text-sub">No hay motivos para este caso. RR. HH. los carga en la pestaña Motivos.</p>}
        {mo && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className={`${tag} ${mo.reemplazo ? T.vio : T.ok}`}>{mo.reemplazo ? 'hay que cubrir las horas' : 'no hace falta reemplazo'}</span>
            <span className={`${tag} ${mo.descuenta ? T.mal : T.ok}`}>{mo.descuenta ? 'se le descuentan las horas' : 'no se le descuenta'}</span>
            {mo.comprobante && <span className={`${tag} ${T.warn}`}>pide comprobante</span>}
            {compFija && <span className={`${tag} ${T.vio}`}>horas del que cubre: {OPCIONES_COMP.find((x) => x.v === compFija)?.t.toLowerCase()}</span>}
          </div>
        )}
        {mo?.comprobante && (
          <label className="mt-2 flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line p-3 text-sm text-sub hover:text-ink">
            <Paperclip size={16} aria-hidden />
            {archivo ? <span className="text-ink">{archivo.name}</span> : 'Subí la foto del certificado (o lo podés mandar después a RR. HH.)'}
            {archivo && <button type="button" onClick={(e) => { e.preventDefault(); setArchivo(null) }} className="ml-auto text-sub hover:text-red-400" aria-label="Quitar"><X size={14} /></button>}
            <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
          </label>
        )}
        <input value={detalle} onChange={(e) => setDetalle(e.target.value)} placeholder="Detalle (opcional): ej. turno médico a las 16:30" className={`${campo} mt-2`} />
      </div>

      {necesita && (
        <div className={caja}>
          <p className={titulo}><Num n={4} />¿Quién cubre esas horas?</p>
          <p className="text-xs text-sub">Hay que cubrir <b className="text-ink">{tramosTxt(hueco)}</b> ({duracionTxt(largo(hueco))}). Podés repartirlo entre varios legajos; si ponés de más, se toma solo lo que hay que cubrir.</p>
          {cubren.map((c, i) => {
            const f = filas[i]
            const set = (k: keyof Cubre, v: string) => setCubren((xs) => xs.map((x, j) => (j === i ? { ...x, [k]: v } : x)))
            return (
              <div key={i} className="mt-2">
                <div className="grid grid-cols-[1fr_auto_auto] gap-2 sm:grid-cols-[1fr_auto_auto_auto_auto]">
                  {selectLeg(c.leg, (v) => set('leg', v), 'Legajo que cubre…', true)}
                  <input value={c.de} onChange={(e) => set('de', e.target.value)} placeholder="de" className={chico} aria-label="Desde" />
                  <input value={c.a} onChange={(e) => set('a', e.target.value)} placeholder="a" className={chico} aria-label="Hasta" />
                  {compFija
                    ? <span className={`${tag} ${T.vio} self-center`}>{OPCIONES_COMP.find((x) => x.v === compFija)?.t}</span>
                    : <select value={c.comp} onChange={(e) => set('comp', e.target.value)} className="h-10 rounded-xl border border-line bg-surface2 px-2 text-sm text-ink" aria-label="Compensación">
                        {OPCIONES_COMP.map((o) => <option key={o.v} value={o.v}>{o.t}</option>)}
                      </select>}
                  <button type="button" onClick={() => setCubren((xs) => xs.length > 1 ? xs.filter((_, j) => j !== i) : [{ leg: '', de: '', a: '', comp: 'pagar' }])}
                    className="grid size-10 place-items-center rounded-xl border border-line bg-surface2 text-red-400" aria-label="Quitar"><X size={15} /></button>
                </div>
                {f.estado && (
                  <p className="mt-1 flex flex-wrap gap-1.5">
                    <span className={`${tag} ${f.estado.cls}`}>{f.estado.txt}</span>
                    {f.extra && (compFija ?? c.comp) === 'pagar' && (f.extra.total
                      ? <span className={`${tag} ${T.vio}`}>{duracionTxt(f.extra.total)} extra a pagar{f.extra.nocturnas ? ` (${duracionTxt(f.extra.nocturnas)} nocturnas)` : ''}{valores ? (valores[areaDe(localesDe(leg(c.leg)!, fecha)[0] ?? leg(c.leg)!.local)] ? ` · ${pesos(f.extra.plata)}` : ' · falta cargar el valor de la hora extra') : ''}</span>
                      : <span className={`${tag} ${T.warn}`}>{areaDe(localesDe(leg(c.leg)!, fecha)[0]) === 'locales' ? 'menos de 1 h completa: no se paga' : 'menos de 30 min: no se paga'}</span>)}
                    {f.extra && (compFija ?? c.comp) !== 'pagar' && <span className={`${tag} ${T.ok}`}>{(compFija ?? c.comp) === 'devuelve' ? 'se le devuelven otro día' : 'arreglan entre ellos'}</span>}
                  </p>
                )}
              </div>
            )
          })}
          <button type="button" onClick={() => setCubren((xs) => [...xs, { leg: '', de: '', a: '', comp: 'pagar' }])}
            className="btn-press mt-3 inline-flex h-10 items-center gap-1.5 rounded-xl border border-dashed border-violet-500/50 bg-violet-500/10 px-3 text-sm text-violet-300">
            <Plus size={15} /> Agregar otro legajo que cubra
          </button>
          <div className={`mt-3 rounded-xl border p-3 text-sm ${faltan.length ? 'border-red-500/40 bg-red-500/10 text-red-400' : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500'}`}>
            {faltan.length ? `Falta cubrir ${tramosTxt(faltan)} (${duracionTxt(largo(faltan))})` : '✓ Cubiertas todas las horas'} · {duracionTxt(cubierto)} de {duracionTxt(largo(hueco))}
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-current" style={{ width: `${(cubierto / Math.max(1, largo(hueco))) * 100}%` }} /></div>
          </div>
        </div>
      )}

      {evento === 'extra' && !compFija && extraPropia.length > 0 && (
        <div className={caja}>
          <p className={titulo}><Num n={4} />¿Cómo se compensa?</p>
          <div className="flex flex-wrap gap-1.5">
            {OPCIONES_COMP.map((o) => (
              <button key={o.v} type="button" onClick={() => setCubren((xs) => [{ ...xs[0], comp: o.v }])} aria-pressed={cubren[0].comp === o.v}
                className={`btn-press rounded-lg border px-3 py-1.5 text-xs ${cubren[0].comp === o.v ? 'border-violet-500/60 bg-violet-500/15 font-semibold text-ink' : 'border-line bg-surface2 text-sub'}`}>{o.t}</button>
            ))}
          </div>
        </div>
      )}

      {quien && trabaja && (
        <div className="mb-3 rounded-2xl border border-violet-500/40 bg-violet-500/5 p-4 text-sm">
          <p className={titulo}>Resumen para RR. HH.</p>
          <p className="text-ink">
            <b>{leg(quien)?.nombre}</b> {EVENTOS.find((e) => e.id === evento)?.t.toLowerCase()}
            {evento === 'antes' && A != null ? ` (se queda hasta las ${horaCorta(A)})` : evento === 'tarde' && A != null ? ` (entra a las ${horaCorta(A)})` : ''} el <b>{diaTxt.toLowerCase()}</b>.
          </p>
          <p className="text-sub">Motivo: <b className="text-ink">{mo?.nombre ?? '—'}</b>{detalle ? ` · ${detalle}` : ''}.{hueco.length ? ` ${mo?.descuenta ? 'Se le descuentan' : 'No se le descuentan'} ${duracionTxt(largo(hueco))}.` : ''}</p>
          {necesita && <p className="text-sub">Lo cubren: {cubren.map((c, i) => (leg(c.leg) ? `${leg(c.leg)!.nombre} ${filas[i].ts.length ? tramosTxt(filas[i].ts) : `de ${c.de || '?'} a ${c.a || '?'}`}` : null)).filter(Boolean).join(', ') || '—'}.</p>}
          <div className="mt-2 space-y-1.5">
            {linea(leg(quien)!.nombre.split(' ').slice(0, 2).join(' '), [...plan.map(([a, b]) => [a, b, 'bg-sky-500/40'] as [number, number, string]), ...hueco.map(([a, b]) => [a, b, RAYAS] as [number, number, string]), ...extraPropia.map(([a, b]) => [a, b, 'bg-violet-500'] as [number, number, string])], duracionTxt(largo(trabaja)))}
            {necesita && cubren.map((c, i) => {
              const p = leg(c.leg), ts = filas[i].ts
              if (!p || !ts.length) return null
              const suPlan = planDe(p.legajo)
              return linea(p.nombre.split(' ').slice(0, 2).join(' '), [...suPlan.map(([a, b]) => [a, b, 'bg-sky-500/40'] as [number, number, string]), ...ts.map(([a, b]) => [a, b, suPlan.some((x) => solapa([a, b], x) > 0) ? 'bg-red-500' : 'bg-violet-500'] as [number, number, string])], duracionTxt(largo(unir([...suPlan, ...ts]))))
            })}
          </div>
          <p className="mt-2 flex flex-wrap gap-3 text-[11px] text-sub">
            <span><i className="mr-1 inline-block size-2 rounded-full bg-sky-500/60" />horario de la carga horaria</span>
            <span><i className="mr-1 inline-block size-2 rounded-full bg-red-400/70" />no está</span>
            <span><i className="mr-1 inline-block size-2 rounded-full bg-violet-500" />cubre / de más</span>
            <span><i className="mr-1 inline-block size-2 rounded-full bg-red-500" />se pisa</span>
          </p>
        </div>
      )}

      {error && <p role="alert" className="mb-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">{error}</p>}
      <button type="button" onClick={() => void enviar()} disabled={!listo || enviando}
        className="btn-press flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 text-base font-semibold text-white shadow-soft hover:bg-violet-700 disabled:opacity-45">
        {enviando ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />} {enviando ? 'Enviando…' : 'Enviar a RR. HH.'}
      </button>
      {!listo && <p className="mt-1.5 text-center text-xs text-sub">Para enviar: {[...new Set(falta)].join(' · ')}</p>}
    </div>
  )
}
