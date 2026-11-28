import { useCallback, useEffect, useMemo, useState } from 'react'
import { Repeat } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'
import { localPlanilla } from '@/lib/horarios'
import type { Valores } from '@/lib/cambiosHorario'
import CargarCambio from '@/components/rrhh/cambios/CargarCambio'
import ListaCambios from '@/components/rrhh/cambios/ListaCambios'
import MotivosCambio from '@/components/rrhh/cambios/MotivosCambio'
import ValorHoraExtra from '@/components/rrhh/cambios/ValorHoraExtra'
import InformeCambios from '@/components/rrhh/cambios/InformeCambios'
import { SELECT_CAMBIO, useLegajos, useMotivos, type Cambio } from '@/components/rrhh/cambios/datos'

/* ------------------------------------------------------------------ */
/*  RR. HH. / Locales → Planilla cambios de horario (28/11/2026).       */
/*  Maqueta aprobada: mockups/cambio-horario-carga.html.                */
/*  - El local (rol locales, cambios_horario.cargar) SOLO ve la carga   */
/*    y la lista de lo que cargó con el estado (sin importes).          */
/*  - RR. HH. / admin: Cargar, Para aprobar, Motivos, Valor hora extra  */
/*    e Informe del mes. cambios_horario.view sin rol rr_hh: mira.      */
/*  SQL: sql/rrhh_cambios_horario.sql + sql/rrhh_cambios_horario_v2.sql */
/* ------------------------------------------------------------------ */

type Pestana = 'cargar' | 'aprobar' | 'motivos' | 'valor' | 'informe'
type Estado = 'pendiente' | 'aprobado' | 'rechazado' | ''

export default function CambiosHorario() {
  const { isAdmin, perfil, can } = useAuth()
  const esRRHH = isAdmin || (perfil?.roles ?? []).includes('rr_hh')
  const verTodo = esRRHH || can('cambios_horario.view')
  const miLocal = localPlanilla(perfil?.local)
  const { legs, localesDe, nombre } = useLegajos()
  const { motivos, leerMotivos } = useMotivos()
  const [pestana, setPestana] = useState<Pestana>(verTodo ? 'aprobar' : 'cargar')
  const [localCarga, setLocalCarga] = useState(miLocal ?? '')
  const [cambios, setCambios] = useState<Cambio[]>([])
  const [filtroLocal, setFiltroLocal] = useState('')
  const [estado, setEstado] = useState<Estado>(verTodo ? 'pendiente' : '')
  const [valores, setValores] = useState<Partial<Record<'fabrica' | 'locales', Valores>> | null>(null)
  const [error, setError] = useState<string | null>(null)

  const locales = useMemo(() => [...new Set(legs.map((l) => l.local))].filter((l) => l !== 'SIN LOCAL').sort(), [legs])
  useEffect(() => { if (!localCarga && locales.length) setLocalCarga(locales[0]) }, [locales, localCarga])

  const leerCambios = useCallback(async () => {
    if (!supabase) return
    let q = supabase.from('rrhh_cambios_horario').select(SELECT_CAMBIO).order('fecha', { ascending: false }).order('id', { ascending: false }).limit(300)
    if (!verTodo && miLocal) q = q.eq('local', miLocal)
    if (verTodo && filtroLocal) q = q.eq('local', filtroLocal)
    const { data, error: e } = await q
    if (e) setError(e.message)
    setCambios((data as Cambio[] | null) ?? [])
  }, [verTodo, miLocal, filtroLocal])
  useEffect(() => { void leerCambios() }, [leerCambios])

  // Valor vigente de la hora extra (solo RR. HH. / admin lo ven)
  const leerValores = useCallback(async () => {
    if (!supabase || !verTodo) return
    const { data } = await supabase.from('rrhh_valor_hora_extra').select('*').order('vigente_desde', { ascending: false })
    const filas = (data as (Valores & { area: 'fabrica' | 'locales' })[] | null) ?? []
    const v: Partial<Record<'fabrica' | 'locales', Valores>> = {}
    for (const a of ['fabrica', 'locales'] as const) {
      const f = filas.find((x) => x.area === a)
      if (f) v[a] = { ...f, sem_diurna: Number(f.sem_diurna), sem_nocturna: Number(f.sem_nocturna), finde_diurna: Number(f.finde_diurna), finde_nocturna: Number(f.finde_nocturna) }
    }
    setValores(v)
  }, [verTodo])
  useEffect(() => { void leerValores() }, [leerValores])

  const visibles = cambios.filter((c) => !estado || c.estado === estado)
  const cuenta = (e: Estado) => (e ? cambios.filter((c) => c.estado === e).length : cambios.length)
  const filtros = (orden: Estado[]) => (
    <div className="flex flex-wrap gap-1.5">
      {orden.map((e) => (
        <button key={e || 'todas'} onClick={() => setEstado(e)} aria-pressed={estado === e}
          className={`btn-press rounded-lg border px-3 py-1.5 text-xs transition ${estado === e ? 'border-violet-500/60 bg-violet-500/15 font-semibold text-ink' : 'border-line bg-surface text-sub hover:text-ink'}`}>
          {e === '' ? 'Todas' : e === 'pendiente' ? 'Pendientes' : e === 'aprobado' ? 'Aprobados' : 'Rechazados'} <span className="opacity-70">{cuenta(e)}</span>
        </button>
      ))}
    </div>
  )

  const PESTANAS: { v: Pestana; t: string; solo?: boolean }[] = [
    { v: 'cargar', t: 'Cargar cambio' },
    { v: 'aprobar', t: esRRHH ? 'Para aprobar' : 'Planillas' },
    { v: 'motivos', t: 'Motivos', solo: true },
    { v: 'valor', t: 'Valor hora extra', solo: true },
    { v: 'informe', t: 'Informe del mes' },
  ]

  return (
    <Layout>
      <BackButton />
      <header className="mb-4 mt-2">
        <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
          <Repeat size={22} className="text-violet-500" aria-hidden /> {verTodo ? 'Cambios de horario' : 'Nuevo cambio de horario'}
        </h1>
        <p className="mt-1 text-sm text-sub">
          {verTodo
            ? 'Cada cambio se compara con la carga horaria de cada legajo: las horas que deja alguien se tienen que cubrir todas. Al aprobarlo se actualiza la carga horaria de ese día; el informe junta las horas y las horas extra del mes.'
            : 'Avisale a RR. HH. quién no va a estar y quién cubre esas horas. Se compara con la carga horaria: hasta que no estén cubiertas todas las horas no se puede enviar.'}
        </p>
      </header>

      {!verTodo && !miLocal && <p className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-500">Tu usuario no tiene local asignado: pedile a Sistemas que te lo cargue.</p>}
      {error && <p role="alert" className="mb-3 text-sm text-red-400">{error}</p>}

      {verTodo && (
        <div className="mb-4 flex flex-wrap gap-1 rounded-2xl border border-line bg-surface p-1">
          {PESTANAS.filter((p) => !p.solo || esRRHH).map((p) => (
            <button key={p.v} onClick={() => { setPestana(p.v); if (p.v === 'aprobar') setEstado(esRRHH ? 'pendiente' : '') }} aria-pressed={pestana === p.v}
              className={`btn-press rounded-xl px-4 py-2 text-sm transition ${pestana === p.v ? 'bg-violet-600 font-semibold text-white' : 'text-sub hover:text-ink'}`}>
              {p.t}{p.v === 'aprobar' && esRRHH && cuenta('pendiente') > 0 && pestana !== 'aprobar' ? ` · ${cuenta('pendiente')}` : ''}
            </button>
          ))}
        </div>
      )}

      {pestana === 'cargar' && (miLocal || verTodo) && (
        <>
          <CargarCambio
            local={verTodo ? localCarga : miLocal!} locales={verTodo ? locales : undefined} onLocal={verTodo ? setLocalCarga : undefined}
            legs={legs} localesDe={localesDe} motivos={motivos} valores={esRRHH ? valores : null} onEnviado={() => void leerCambios()}
          />
          {!verTodo && (
            <section className="mt-8">
              <h2 className="font-display text-lg font-semibold text-ink">Planillas cargadas por {miLocal}</h2>
              <p className="mb-2 text-sm text-sub">Todo lo que cargó el local y en qué quedó. Mientras está pendiente se puede borrar.</p>
              <div className="mb-3">{filtros(['', 'pendiente', 'aprobado', 'rechazado'])}</div>
              <ListaCambios cambios={visibles} aprobar={false} mostrarLocal={false} nombre={nombre} onCambio={() => void leerCambios()} />
            </section>
          )}
        </>
      )}

      {pestana === 'aprobar' && verTodo && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <select value={filtroLocal} onChange={(e) => setFiltroLocal(e.target.value)} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm text-ink" aria-label="Local">
              <option value="">Todos los locales</option>
              {locales.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
            {filtros(['pendiente', 'aprobado', 'rechazado', ''])}
          </div>
          <ListaCambios cambios={visibles} aprobar={esRRHH} mostrarLocal={!filtroLocal} nombre={nombre} onCambio={() => void leerCambios()} />
        </>
      )}

      {pestana === 'motivos' && esRRHH && <MotivosCambio motivos={motivos} onCambio={() => void leerMotivos()} />}
      {pestana === 'valor' && esRRHH && <ValorHoraExtra onCambio={() => void leerValores()} />}
      {pestana === 'informe' && verTodo && <InformeCambios legs={legs} localesDe={localesDe} locales={locales} />}
    </Layout>
  )
}
