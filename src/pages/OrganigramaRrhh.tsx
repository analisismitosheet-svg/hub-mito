import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { MoreHorizontal, Network, Plus, Search, Tags, Trash2, X } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import TarjetaLegajoOrg, { iniciales, type AreaOrg, type Equipo, type TareaOrg } from '@/components/rrhh/TarjetaLegajoOrg'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'
import { localDe } from '@/lib/horarios'
import { CARGOS, type Cargo } from '@/lib/rankLegajos'
import './organigrama.css'

/* ------------------------------------------------------------------ */
/*  RR. HH. → Organigrama empresarial (03/12/2026).                     */
/*  Maqueta: mockups/organigrama-empresarial.html. SQL:                 */
/*  sql/rrhh_organigrama.sql.                                           */
/*  - Locales: fijo, sale de los cargos de Carga horaria                */
/*    (rrhh_planilla_cargos; sin fila = vendedor, PPP si es plan).      */
/*  - Depósito, Fábrica y Polo 52: árbol de puestos que arma RR. HH.    */
/*    (rrhh_org_puestos + rrhh_org_puesto_legajos).                     */
/*  - Tocar una persona abre su tarjeta: datos del legajo y todas sus   */
/*    tareas (propias, por área a cargo y del puesto).                  */
/*  Ven: rrhh.organigrama.view. Cambian: admin y rol rr_hh.             */
/* ------------------------------------------------------------------ */

type LugarK = 'LOCALES' | 'DEPOSITO' | 'FABRICA' | 'POLO52'
const LUGARES: { k: LugarK; n: string }[] = [
  { k: 'LOCALES', n: 'Locales' },
  { k: 'DEPOSITO', n: 'Depósito' },
  { k: 'FABRICA', n: 'Fábrica' },
  { k: 'POLO52', n: 'Polo 52' },
]
const COLORES = ['#f59e0b', '#a855f7', '#06b6d4', '#3b82f6', '#22c55e', '#ef4444', '#ec4899', '#14b8a6', '#eab308', '#6366f1', '#f97316', '#84cc16']
/** Lugares de la nómina que no son locales */
const NO_LOCALES = new Set(['FABRICA', 'POLO 52', 'SOCIO', 'SIN LOCAL'])

interface Persona {
  legajo: string; nombre: string; lugar: string; sector: string; ubicacion: string | null
  horas: number | null; plan: boolean; cargos: { local: string; cargo: Cargo; orden: number }[]
}
interface Puesto { id: number; lugar: LugarK; nombre: string; padre_id: number | null; cantidad: number; color: string; tareas: string[]; orden: number }
interface Asig { puesto_id: number; legajo: string }
/** Nodo del árbol: un puesto real o un cargo de local (id negativo) */
interface Nodo { id: number; nombre: string; padre: number | null; cantidad: number | null; color: string; tareas: string[]; legs: Persona[] }

/** Legajos que en principio son de cada lugar (para sugerir al asignar) */
function esDe(p: Persona, l: LugarK): boolean {
  const dep = p.lugar === 'FABRICA' && (/DEP|STOCK/.test(p.sector) || (p.ubicacion ?? '').startsWith('DEPOSITO'))
  if (l === 'DEPOSITO') return dep
  if (l === 'FABRICA') return p.lugar === 'FABRICA' && !dep
  if (l === 'POLO52') return p.lugar === 'POLO 52'
  return !NO_LOCALES.has(localDe(p.lugar, p.sector))
}
const num = (v: unknown) => (v == null || v === '' ? null : Number(v))

export default function OrganigramaRrhh() {
  const { isAdmin, perfil } = useAuth()
  const puedeEditar = isAdmin || (perfil?.roles ?? []).includes('rr_hh')
  const [lugar, setLugar] = useState<LugarK>('DEPOSITO')
  const [local, setLocal] = useState('')
  const [personas, setPersonas] = useState<Persona[]>([])
  const [puestos, setPuestos] = useState<Puesto[]>([])
  const [asig, setAsig] = useState<Asig[]>([])
  const [areasCat, setAreasCat] = useState<AreaOrg[]>([])
  const [legAreas, setLegAreas] = useState<{ legajo: string; area: string }[]>([])
  const [tareas, setTareas] = useState<TareaOrg[]>([])
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)
  const [sel, setSel] = useState<string | null>(null)
  const [editPuesto, setEditPuesto] = useState<{ p: Puesto | null; padre: number | null } | null>(null)
  const [asignarA, setAsignarA] = useState<Puesto | null>(null)
  const [verAreas, setVerAreas] = useState(false)

  const cargarPersonas = useCallback(async () => {
    if (!supabase) return
    const { data, error: e } = await supabase.rpc('rrhh_org_personal')
    if (e) { setError(e.message); return }
    setPersonas(((data as Persona[] | null) ?? []).map((p) => ({ ...p, horas: num(p.horas), cargos: p.cargos ?? [] })))
  }, [])
  const cargarOrg = useCallback(async () => {
    const sb = supabase
    if (!sb) return
    const [pu, as, ar, la, ta] = await Promise.all([
      sb.from('rrhh_org_puestos').select('id,lugar,nombre,padre_id,cantidad,color,tareas,orden').order('orden').order('id'),
      sb.from('rrhh_org_puesto_legajos').select('puesto_id,legajo').range(0, 4999),
      sb.from('rrhh_org_areas').select('nombre,color,tareas').order('nombre'),
      sb.from('rrhh_org_legajo_areas').select('legajo,area').range(0, 4999),
      sb.from('rrhh_org_tareas').select('id,legajo,texto,frecuencia,hecha').order('id').range(0, 9999),
    ])
    const e = pu.error || as.error || ar.error || la.error || ta.error
    if (e) setError(e.message)
    setPuestos((pu.data as Puesto[] | null) ?? [])
    setAsig((as.data as Asig[] | null) ?? [])
    setAreasCat((ar.data as AreaOrg[] | null) ?? [])
    setLegAreas((la.data as { legajo: string; area: string }[] | null) ?? [])
    setTareas((ta.data as TareaOrg[] | null) ?? [])
  }, [])
  useEffect(() => { void Promise.all([cargarPersonas(), cargarOrg()]).finally(() => setCargando(false)) }, [cargarPersonas, cargarOrg])

  const porLegajo = useMemo(() => new Map(personas.map((p) => [p.legajo, p])), [personas])

  // Locales: los de la nómina + los que tienen cargo cargado en Carga horaria
  const locales = useMemo(() => {
    const s = new Set<string>()
    for (const p of personas) {
      const l = localDe(p.lugar, p.sector)
      if (!NO_LOCALES.has(l)) s.add(l)
      for (const c of p.cargos) s.add(c.local.toUpperCase())
    }
    return [...s].sort((a, b) => a.localeCompare(b))
  }, [personas])
  useEffect(() => { if (!local && locales.length) setLocal(locales[0]) }, [local, locales])

  const nodos: Nodo[] = useMemo(() => {
    if (lugar === 'LOCALES') {
      const grupos = new Map<Cargo, Persona[]>(CARGOS.map((c) => [c.k, []]))
      const orden = new Map<string, number>()
      for (const p of personas) {
        const c = p.cargos.find((x) => x.local.toUpperCase() === local)
        const delLocal = localDe(p.lugar, p.sector) === local
        // sin cargo acá: va si es de este local y no tiene cargo cargado en otro
        if (!c && (!delLocal || p.cargos.length)) continue
        grupos.get(c?.cargo ?? (p.plan ? 'ppp' : 'ven'))!.push(p)
        orden.set(p.legajo, c?.orden ?? 999)
      }
      for (const g of grupos.values()) g.sort((a, b) => (orden.get(a.legajo)! - orden.get(b.legajo)!) || a.nombre.localeCompare(b.nombre))
      const id = (k: Cargo) => -(CARGOS.findIndex((c) => c.k === k) + 1)
      const padre: Record<Cargo, Cargo | null> = { enc: null, sub: 'enc', caj: 'sub', ven: 'sub', ppp: 'ven' }
      return CARGOS.map((c) => ({
        id: id(c.k), nombre: c.k === 'enc' ? c.n : c.plural, padre: padre[c.k] ? id(padre[c.k]!) : null,
        cantidad: c.max ?? null, color: c.color, tareas: [], legs: grupos.get(c.k)!,
      }))
    }
    return puestos.filter((p) => p.lugar === lugar).map((p) => ({
      id: p.id, nombre: p.nombre, padre: p.padre_id, cantidad: p.cantidad, color: p.color, tareas: p.tareas ?? [],
      legs: asig.filter((a) => a.puesto_id === p.id).map((a) => porLegajo.get(a.legajo) ?? { legajo: a.legajo, nombre: `Legajo ${a.legajo} (no activo)`, lugar: '', sector: '', ubicacion: null, horas: null, plan: false, cargos: [] })
        .sort((a, b) => a.nombre.localeCompare(b.nombre)),
    }))
  }, [lugar, local, personas, puestos, asig, porLegajo])

  const areasDe = useCallback((leg: string) => legAreas.filter((x) => x.legajo === leg).map((x) => x.area), [legAreas])

  // ---------- acciones ----------
  async function guardar(fn: () => PromiseLike<{ error: { message: string } | null }>): Promise<boolean> {
    setError(null)
    const { error: e } = await fn()
    if (e) { setError(e.message); return false }
    await cargarOrg()
    return true
  }
  async function moverLegajo(leg: string, desde: number, hasta: number) {
    const sb = supabase!
    if (await guardar(() => sb.from('rrhh_org_puesto_legajos').insert({ puesto_id: hasta, legajo: leg })))
      await guardar(() => sb.from('rrhh_org_puesto_legajos').delete().eq('puesto_id', desde).eq('legajo', leg))
  }
  async function sacarLegajo(leg: string, puesto: number) {
    if (!confirm('¿Sacar a esta persona del puesto? Sus áreas y tareas propias quedan guardadas.')) return
    if (await guardar(() => supabase!.from('rrhh_org_puesto_legajos').delete().eq('puesto_id', puesto).eq('legajo', leg))) setSel(null)
  }

  // ---------- render ----------
  const raiz = nodos.filter((n) => n.padre === null || !nodos.some((x) => x.id === n.padre))
  const enEste = nodos.flatMap((n) => n.legs)
  const previstos = nodos.reduce((a, n) => a + (n.cantidad ?? 0), 0)
  const vacantes = nodos.filter((n) => n.cantidad != null && n.legs.length < n.cantidad).length
  const fijo = lugar === 'LOCALES'

  function NodoArbol({ n }: { n: Nodo }): ReactNode {
    const hijos = nodos.filter((h) => h.padre === n.id)
    const faltan = n.cantidad != null ? Math.max(0, n.cantidad - n.legs.length) : 0
    const real = puestos.find((p) => p.id === n.id)
    return (
      <li>
        <div className="relative w-56 overflow-hidden rounded-2xl border border-line bg-surface2 text-left">
          <div className="h-1" style={{ background: n.color }} />
          <div className="flex items-center gap-2 px-2.5 pb-1.5 pt-2">
            <span className="grid h-7 w-7 flex-none place-items-center rounded-lg text-sm font-extrabold" style={{ background: `${n.color}38`, color: n.color }}>{n.nombre[0]}</span>
            <span className="min-w-0 flex-1 text-[13px] font-extrabold leading-tight text-ink">
              {n.nombre}
              <small className="block font-medium text-sub">{n.legs.length}{n.cantidad != null ? `/${n.cantidad}` : ''} {n.legs.length === 1 && n.cantidad == null ? 'persona' : 'personas'}</small>
            </span>
            {!fijo && puedeEditar && real && (
              <button onClick={() => setEditPuesto({ p: real, padre: real.padre_id })} className="rounded-md p-1 text-sub hover:bg-surface hover:text-ink" aria-label={`Editar ${n.nombre}`}><MoreHorizontal size={16} /></button>
            )}
          </div>
          <div className="flex flex-col gap-1 px-2 pb-2">
            {n.legs.map((l) => (
              <button key={l.legajo} onClick={() => setSel(l.legajo)}
                className={`flex w-full items-center gap-2 rounded-lg border px-1.5 py-1 text-left transition ${sel === l.legajo ? '' : 'border-transparent bg-surface hover:border-line2'}`}
                style={sel === l.legajo ? { borderColor: n.color, background: `${n.color}22` } : undefined}>
                <span className="grid h-6 w-6 flex-none place-items-center rounded-full text-[10px] font-extrabold" style={{ background: `${n.color}45`, color: n.color }}>{iniciales(l.nombre)}</span>
                <span className="min-w-0 flex-1 truncate text-xs font-bold leading-tight text-ink">
                  {l.nombre}
                  <small className="block font-normal text-sub">Leg. {l.legajo}{areasDe(l.legajo).length ? ` · ${areasDe(l.legajo).length} área${areasDe(l.legajo).length > 1 ? 's' : ''}` : ''}</small>
                </span>
                {l.horas != null && <span className="flex-none rounded-md bg-surface2 px-1 text-[10px] text-sub">{l.horas} h</span>}
              </button>
            ))}
            {faltan > 0 && <div className="rounded-lg border border-dashed border-orange-500/50 py-1 text-center text-[11.5px] text-orange-400">{faltan} vacante{faltan > 1 ? 's' : ''}</div>}
            {!fijo && puedeEditar && real && (
              <button onClick={() => setAsignarA(real)} className="rounded-lg border border-dashed border-line py-1 text-[11.5px] text-sub hover:border-sky-500 hover:text-ink">＋ asignar legajo</button>
            )}
          </div>
        </div>
        {!fijo && puedeEditar && (
          <button onClick={() => setEditPuesto({ p: null, padre: n.id })} className="mt-1.5 rounded-lg border border-dashed border-line bg-surface px-2 py-0.5 text-[11px] text-sub hover:border-sky-500 hover:text-sky-400">＋ puesto debajo</button>
        )}
        {hijos.length > 0 && <ul>{hijos.map((h) => <NodoArbol key={h.id} n={h} />)}</ul>}
      </li>
    )
  }

  // tarjeta del legajo elegido
  const nodoSel = sel ? nodos.find((n) => n.legs.some((l) => l.legajo === sel)) : undefined
  const persSel = nodoSel?.legs.find((l) => l.legajo === sel)
  const jefeSel = nodoSel ? nodos.find((n) => n.id === nodoSel.padre) : undefined
  const equipoSel: Equipo[] = nodoSel
    ? nodos.filter((n) => n.padre === nodoSel.id).flatMap((n) => n.legs.map((g) => ({ legajo: g.legajo, nombre: g.nombre, puesto: n.nombre, color: n.color })))
    : []

  return (
    <Layout>
      <BackButton />
      <header className="mb-4 mt-2">
        <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
          <Network size={22} className="text-teal-500" aria-hidden /> Organigrama empresarial
        </h1>
        <p className="mt-1 text-sm text-sub">Puestos de cada lugar y quién los ocupa. Tocá una persona para ver su legajo, sus áreas a cargo y todas sus tareas.</p>
      </header>

      <div className="mb-3 flex flex-wrap gap-2">
        {LUGARES.map((l) => {
          const armado = l.k === 'LOCALES' || puestos.some((p) => p.lugar === l.k)
          return (
            <button key={l.k} onClick={() => { setLugar(l.k); setSel(null) }}
              className={`btn-press flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm transition ${lugar === l.k ? 'border-sky-500 bg-sky-500/15 font-semibold text-sky-400' : 'border-line bg-surface text-ink hover:border-line2'}`}>
              {l.n}
              <span className={`rounded-md px-1.5 py-px text-[10px] font-bold ${l.k === 'LOCALES' ? 'bg-emerald-500/15 text-emerald-400' : armado ? 'bg-emerald-500/15 text-emerald-400' : 'bg-orange-500/15 text-orange-400'}`}>
                {l.k === 'LOCALES' ? 'de Carga horaria' : armado ? 'armado' : 'por armar'}
              </span>
            </button>
          )
        })}
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        {fijo && (
          <select value={local} onChange={(e) => { setLocal(e.target.value); setSel(null) }} className="h-9 rounded-lg border border-line bg-surface px-2 text-ink">
            {locales.map((l) => <option key={l}>{l}</option>)}
          </select>
        )}
        <span className="rounded-xl border border-line bg-surface px-3 py-1.5">Puestos <b className="text-sky-500">{nodos.length}</b></span>
        <span className="rounded-xl border border-line bg-surface px-3 py-1.5">Personas <b className="text-sky-500">{enEste.length}</b>{!fijo && previstos ? ` / ${previstos} previstas` : ''}</span>
        {vacantes > 0 && <span className="rounded-xl border border-line bg-surface px-3 py-1.5 text-orange-400">{vacantes} puesto{vacantes > 1 ? 's' : ''} con vacantes</span>}
        <span className="flex-1" />
        <button onClick={() => setVerAreas(true)} className="btn-press flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-ink hover:border-sky-500"><Tags size={15} /> Áreas</button>
        {fijo
          ? <span className="text-xs text-sub">Los cargos se cambian en RR. HH. → Carga horaria</span>
          : puedeEditar && <button onClick={() => setEditPuesto({ p: null, padre: nodos[0]?.id ?? null })} className="btn-press flex h-9 items-center gap-1 rounded-lg bg-sky-500 px-3 font-semibold text-white"><Plus size={16} /> Puesto</button>}
      </div>

      {error && <p role="alert" className="mb-3 text-sm text-red-400">{error}</p>}

      <div className="overflow-x-auto rounded-2xl border border-line bg-surface p-4">
        {cargando ? <p className="py-10 text-center text-sm text-sub">Cargando…</p>
          : !nodos.length ? (
            <div className="py-10 text-center text-sm text-sub">
              El organigrama de <b className="text-ink">{LUGARES.find((l) => l.k === lugar)!.n}</b> todavía no está armado.
              {puedeEditar && (
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button onClick={() => setEditPuesto({ p: null, padre: null })} className="btn-press rounded-lg bg-sky-500 px-3 py-2 font-semibold text-white">＋ Crear el primer puesto</button>
                  {LUGARES.filter((l) => l.k !== 'LOCALES' && l.k !== lugar && puestos.some((p) => p.lugar === l.k)).map((l) => (
                    <button key={l.k} onClick={() => void copiarDe(l.k)} className="btn-press rounded-lg border border-line bg-surface2 px-3 py-2 text-ink">Copiar los puestos de {l.n}</button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="org-arbol"><ul>{raiz.map((n) => <NodoArbol key={n.id} n={n} />)}</ul></div>
          )}
      </div>

      {persSel && nodoSel && (
        <TarjetaLegajoOrg
          persona={persSel}
          lugar={fijo ? local : LUGARES.find((l) => l.k === lugar)!.n}
          puesto={{ nombre: fijo ? CARGOS[-nodoSel.id - 1]?.n ?? nodoSel.nombre : nodoSel.nombre, color: nodoSel.color, tareas: nodoSel.tareas }}
          jefe={jefeSel ? { puesto: jefeSel.nombre, nombre: jefeSel.legs[0]?.nombre ?? null } : null}
          equipo={equipoSel}
          areasCatalogo={areasCat}
          areas={areasDe(persSel.legajo)}
          tareas={tareas.filter((t) => t.legajo === persSel.legajo)}
          puedeEditar={puedeEditar}
          puestos={fijo ? undefined : nodos.map((n) => ({ id: n.id, nombre: n.nombre }))}
          puestoId={fijo ? undefined : nodoSel.id}
          onCambio={() => void cargarOrg()}
          onIr={setSel}
          onMover={(d) => void moverLegajo(persSel.legajo, nodoSel.id, d)}
          onSacar={() => void sacarLegajo(persSel.legajo, nodoSel.id)}
          onClose={() => setSel(null)}
        />
      )}

      {editPuesto && (
        <ModalPuesto
          puesto={editPuesto.p}
          padre={editPuesto.padre}
          lugar={lugar}
          otros={puestos.filter((p) => p.lugar === lugar)}
          ocupantes={editPuesto.p ? asig.filter((a) => a.puesto_id === editPuesto.p!.id).length : 0}
          onClose={() => setEditPuesto(null)}
          onGuardado={async () => { setEditPuesto(null); await cargarOrg() }}
        />
      )}

      {asignarA && (
        <ModalAsignar
          puesto={asignarA}
          lugar={lugar}
          personas={personas}
          ocupados={new Set(asig.filter((a) => puestos.find((p) => p.id === a.puesto_id)?.lugar === lugar).map((a) => a.legajo))}
          onClose={() => setAsignarA(null)}
          onElegir={async (leg) => {
            if (await guardar(() => supabase!.from('rrhh_org_puesto_legajos').insert({ puesto_id: asignarA.id, legajo: leg }))) setAsignarA(null)
          }}
        />
      )}

      {verAreas && <ModalAreas areas={areasCat} puedeEditar={puedeEditar} onClose={() => setVerAreas(false)} onCambio={() => void cargarOrg()} />}
    </Layout>
  )

  async function copiarDe(origen: LugarK) {
    const sb = supabase!
    const fuente = puestos.filter((p) => p.lugar === origen)
    if (!confirm(`Se copian los ${fuente.length} puestos de ${LUGARES.find((l) => l.k === origen)!.n} (sin las personas).`)) return
    const mapa = new Map<number, number>()
    // en orden: primero los de arriba, así el padre ya existe
    const pendientes = [...fuente]
    while (pendientes.length) {
      const i = pendientes.findIndex((p) => p.padre_id === null || mapa.has(p.padre_id) || !fuente.some((f) => f.id === p.padre_id))
      const p = pendientes.splice(i < 0 ? 0 : i, 1)[0]
      const { data, error: e } = await sb.from('rrhh_org_puestos').insert({
        lugar, nombre: p.nombre, padre_id: p.padre_id != null ? mapa.get(p.padre_id) ?? null : null, cantidad: p.cantidad, color: p.color, tareas: p.tareas, orden: p.orden,
      }).select('id').single()
      if (e) { setError(e.message); break }
      mapa.set(p.id, (data as { id: number }).id)
    }
    await cargarOrg()
  }
}

/* ---------------------------- Modales ---------------------------- */

function Modal({ titulo, children, onClose, ancho = 'max-w-md' }: { titulo: string; children: ReactNode; onClose: () => void; ancho?: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className={`max-h-[90vh] w-full ${ancho} overflow-auto rounded-2xl border border-line bg-surface p-4 shadow-2xl`} role="dialog" aria-label={titulo}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-ink">{titulo}</h2>
          <button onClick={onClose} className="rounded-lg p-1 text-sub hover:bg-surface2 hover:text-ink" aria-label="Cerrar"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}
const etiqueta = 'mb-1 block text-xs text-sub'
const campo = 'w-full rounded-lg border border-line bg-surface2 px-2.5 py-2 text-sm text-ink'

function ModalPuesto({ puesto, padre, lugar, otros, ocupantes, onClose, onGuardado }: {
  puesto: Puesto | null; padre: number | null; lugar: LugarK; otros: Puesto[]; ocupantes: number; onClose: () => void; onGuardado: () => Promise<void>
}) {
  const [nombre, setNombre] = useState(puesto?.nombre ?? '')
  const [padreId, setPadreId] = useState<number | null>(puesto ? puesto.padre_id : padre)
  const [cantidad, setCantidad] = useState(puesto?.cantidad ?? 1)
  const [tareas, setTareas] = useState((puesto?.tareas ?? []).join('\n'))
  const [color, setColor] = useState(puesto?.color ?? COLORES.find((c) => !otros.some((o) => o.color === c)) ?? COLORES[0])
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  // no puede depender de sí mismo ni de uno que tiene debajo
  const debajo = useMemo(() => {
    const s = new Set<number>()
    if (!puesto) return s
    const ir = (id: number) => { s.add(id); otros.filter((o) => o.padre_id === id).forEach((o) => ir(o.id)) }
    ir(puesto.id)
    return s
  }, [puesto, otros])

  async function guardar() {
    if (!nombre.trim() || !supabase) return
    setOcupado(true); setError(null)
    const fila = { lugar, nombre: nombre.trim(), padre_id: padreId, cantidad: Math.max(1, Math.min(200, cantidad || 1)), color, tareas: tareas.split('\n').map((t) => t.trim()).filter(Boolean), actualizado_at: new Date().toISOString() }
    const { error: e } = puesto
      ? await supabase.from('rrhh_org_puestos').update(fila).eq('id', puesto.id)
      : await supabase.from('rrhh_org_puestos').insert({ ...fila, orden: otros.length })
    setOcupado(false)
    if (e) setError(e.message)
    else await onGuardado()
  }
  async function quitar() {
    if (!puesto || !supabase) return
    const hijos = otros.filter((o) => o.padre_id === puesto.id).length
    if (!confirm(`¿Quitar el puesto «${puesto.nombre}»?${ocupantes ? ` Sus ${ocupantes} personas quedan sin puesto (no se borra nada del legajo).` : ''}${hijos ? ' Los puestos de abajo pasan a depender del de arriba.' : ''}`)) return
    setOcupado(true)
    const { error: e1 } = await supabase.from('rrhh_org_puestos').update({ padre_id: puesto.padre_id }).eq('padre_id', puesto.id)
    const { error: e2 } = e1 ? { error: e1 } : await supabase.from('rrhh_org_puestos').delete().eq('id', puesto.id)
    setOcupado(false)
    if (e2) setError(e2.message)
    else await onGuardado()
  }

  return (
    <Modal titulo={puesto ? 'Editar puesto' : 'Nuevo puesto'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void guardar() }} className="space-y-3">
        <div><label className={etiqueta}>Nombre del puesto</label><input autoFocus value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej.: Jefe de expedición" className={campo} /></div>
        <div><label className={etiqueta}>Depende de</label>
          <select value={padreId ?? ''} onChange={(e) => setPadreId(e.target.value ? Number(e.target.value) : null)} className={campo}>
            <option value="">— Nadie (puesto más alto) —</option>
            {otros.filter((o) => !debajo.has(o.id)).map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
          </select>
        </div>
        <div><label className={etiqueta}>Cantidad de personas previstas</label><input type="number" min={1} max={200} value={cantidad} onChange={(e) => setCantidad(Number(e.target.value))} className={campo} /></div>
        <div><label className={etiqueta}>Tareas del puesto (las tienen todos los que ocupan el puesto; una por línea)</label>
          <textarea rows={4} value={tareas} onChange={(e) => setTareas(e.target.value)} placeholder="Ej.: Controlar la salida de camiones" className={campo} />
        </div>
        <div><label className={etiqueta}>Color</label>
          <div className="flex flex-wrap gap-1.5">
            {COLORES.map((c) => <button type="button" key={c} onClick={() => setColor(c)} aria-label={`Color ${c}`} className={`h-7 w-7 rounded-lg border-2 ${c === color ? 'border-white' : 'border-transparent'}`} style={{ background: c }} />)}
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <div className="flex gap-2 pt-1">
          {puesto && <button type="button" disabled={ocupado} onClick={() => void quitar()} className="mr-auto flex items-center gap-1 rounded-lg border border-line px-3 py-2 text-sm text-red-400"><Trash2 size={14} /> Quitar puesto</button>}
          <span className="flex-1" />
          <button type="button" onClick={onClose} className="rounded-lg border border-line px-3 py-2 text-sm text-ink">Cancelar</button>
          <button disabled={ocupado || !nombre.trim()} className="btn-press rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Guardar</button>
        </div>
      </form>
    </Modal>
  )
}

function ModalAsignar({ puesto, lugar, personas, ocupados, onClose, onElegir }: {
  puesto: Puesto; lugar: LugarK; personas: Persona[]; ocupados: Set<string>; onClose: () => void; onElegir: (legajo: string) => Promise<void>
}) {
  const [q, setQ] = useState('')
  const [todos, setTodos] = useState(false)
  const nombreLugar = LUGARES.find((l) => l.k === lugar)!.n
  const lista = useMemo(() => {
    const t = q.trim().toUpperCase()
    return personas
      .filter((p) => !ocupados.has(p.legajo))
      .filter((p) => todos || t || esDe(p, lugar))
      .filter((p) => !t || p.nombre.toUpperCase().includes(t) || p.legajo.includes(t))
      .slice(0, 80)
  }, [q, todos, personas, ocupados, lugar])
  return (
    <Modal titulo={`Asignar a «${puesto.nombre}»`} onClose={onClose}>
      <div className="relative mb-2">
        <Search size={15} className="pointer-events-none absolute left-2.5 top-2.5 text-sub" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre o número de legajo" className={`${campo} pl-8`} />
      </div>
      <label className="mb-2 flex items-center gap-2 text-xs text-sub">
        <input type="checkbox" checked={todos} onChange={(e) => setTodos(e.target.checked)} /> Ver toda la nómina (no solo los de {nombreLugar})
      </label>
      <div className="max-h-[50vh] space-y-1 overflow-auto">
        {lista.map((p) => (
          <button key={p.legajo} onClick={() => void onElegir(p.legajo)} className="flex w-full items-center gap-2 rounded-lg border border-transparent bg-surface2 px-2 py-1.5 text-left hover:border-sky-500">
            <span className="grid h-7 w-7 flex-none place-items-center rounded-full bg-sky-500/20 text-[10px] font-extrabold text-sky-400">{iniciales(p.nombre)}</span>
            <span className="min-w-0 flex-1 text-sm font-semibold text-ink">{p.nombre}<small className="block font-normal text-sub">Leg. {p.legajo} · {localDe(p.lugar, p.sector)}{p.sector && p.lugar !== 'LOCALES' ? ` · ${p.sector}` : ''}</small></span>
            {p.horas != null && <span className="text-[11px] text-sub">{p.horas} h</span>}
          </button>
        ))}
        {!lista.length && <p className="py-4 text-center text-sm text-sub">{todos || q ? 'No hay legajos activos que coincidan.' : `No hay legajos de ${nombreLugar} sin puesto. Buscá por nombre o tildá «Ver toda la nómina».`}</p>}
      </div>
    </Modal>
  )
}

function ModalAreas({ areas, puedeEditar, onClose, onCambio }: { areas: AreaOrg[]; puedeEditar: boolean; onClose: () => void; onCambio: () => void }) {
  const [editando, setEditando] = useState<AreaOrg | null>(null)
  const [nombre, setNombre] = useState('')
  const [tareas, setTareas] = useState('')
  const [color, setColor] = useState(COLORES[0])
  const [error, setError] = useState<string | null>(null)

  function abrir(a: AreaOrg | null) {
    setEditando(a ?? { nombre: '', color: COLORES.find((c) => !areas.some((x) => x.color === c)) ?? COLORES[0], tareas: [] })
    setNombre(a?.nombre ?? ''); setTareas((a?.tareas ?? []).join('\n')); setColor(a?.color ?? COLORES.find((c) => !areas.some((x) => x.color === c)) ?? COLORES[0])
    setError(null)
  }
  async function guardar() {
    if (!supabase || !editando || !nombre.trim()) return
    const fila = { nombre: nombre.trim(), color, tareas: tareas.split('\n').map((t) => t.trim()).filter(Boolean), actualizado_at: new Date().toISOString() }
    const { error: e } = editando.nombre
      ? await supabase.from('rrhh_org_areas').update(fila).eq('nombre', editando.nombre)
      : await supabase.from('rrhh_org_areas').insert(fila)
    if (e) { setError(e.message); return }
    setEditando(null); onCambio()
  }
  async function quitar(a: AreaOrg) {
    if (!supabase || !confirm(`¿Quitar el área «${a.nombre}»? Se saca de todas las personas que la tienen a cargo.`)) return
    const { error: e } = await supabase.from('rrhh_org_areas').delete().eq('nombre', a.nombre)
    if (e) setError(e.message)
    else { setEditando(null); onCambio() }
  }

  return (
    <Modal titulo="Áreas" onClose={onClose} ancho="max-w-lg">
      <p className="mb-3 text-xs text-sub">Las áreas que se le pueden dar a cargo a una persona. Cada área trae sus tareas: quien la tiene a cargo las ve en su tarjeta.</p>
      {editando ? (
        <form onSubmit={(e) => { e.preventDefault(); void guardar() }} className="space-y-3">
          <div><label className={etiqueta}>Nombre</label><input autoFocus value={nombre} onChange={(e) => setNombre(e.target.value)} className={campo} /></div>
          <div><label className={etiqueta}>Tareas del área (una por línea)</label><textarea rows={4} value={tareas} onChange={(e) => setTareas(e.target.value)} className={campo} /></div>
          <div className="flex flex-wrap gap-1.5">
            {COLORES.map((c) => <button type="button" key={c} onClick={() => setColor(c)} aria-label={`Color ${c}`} className={`h-7 w-7 rounded-lg border-2 ${c === color ? 'border-white' : 'border-transparent'}`} style={{ background: c }} />)}
          </div>
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          <div className="flex gap-2">
            {editando.nombre && <button type="button" onClick={() => void quitar(editando)} className="mr-auto flex items-center gap-1 rounded-lg border border-line px-3 py-2 text-sm text-red-400"><Trash2 size={14} /> Quitar</button>}
            <span className="flex-1" />
            <button type="button" onClick={() => setEditando(null)} className="rounded-lg border border-line px-3 py-2 text-sm text-ink">Volver</button>
            <button disabled={!nombre.trim()} className="btn-press rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Guardar</button>
          </div>
        </form>
      ) : (
        <>
          <div className="space-y-1.5">
            {areas.map((a) => (
              <button key={a.nombre} disabled={!puedeEditar} onClick={() => abrir(a)} className="flex w-full items-start gap-2 rounded-lg bg-surface2 px-3 py-2 text-left enabled:hover:ring-1 enabled:hover:ring-line2">
                <span className="mt-1 h-3 w-3 flex-none rounded" style={{ background: a.color }} />
                <span className="flex-1 text-sm font-semibold text-ink">{a.nombre}
                  <small className="block font-normal text-sub">{a.tareas.length ? a.tareas.join(' · ') : 'Sin tareas propias del área'}</small>
                </span>
              </button>
            ))}
          </div>
          {error && <p role="alert" className="mt-2 text-sm text-red-400">{error}</p>}
          {puedeEditar && <button onClick={() => abrir(null)} className="btn-press mt-3 flex items-center gap-1 rounded-lg bg-sky-500 px-3 py-2 text-sm font-semibold text-white"><Plus size={15} /> Nueva área</button>}
        </>
      )}
    </Modal>
  )
}
