import { useCallback, useEffect, useMemo, useState } from 'react'
import { Bell, BookOpen, HeartPulse, History, Loader2, Plus, RefreshCw, Search, Send, Trash2, TriangleAlert } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'
import { estadoDe, haceCuanto, minutosATexto, type EstadoSalud, type ProcesoSalud } from '@/lib/salud'
import VisorMarkdown from '@/components/VisorMarkdown'
import { ACCION_UI, CambiosAuditoria, fechaHora, type FilaAuditoria } from '@/components/HistorialAuditoria'

/**
 * Sistemas → Salud del sistema (/sistemas/salud).
 *  - Procesos: puente (Funnel y respaldo), agentes IA y cada proceso programado de la PC del puente,
 *    con su último OK. Los procesos mandan un latido al terminar (puente-sql/scripts/latido.js) y
 *    /api/informe?evento=salud (pg_cron cada 5 min) prueba lo externo y avisa por Telegram.
 *  - Auditoría: quién cambió qué y cuándo en las tablas que se cargan a mano.
 *  - Avisos (admin): a qué teléfonos llega el aviso por Telegram.
 *  - Runbook: qué hacer cuando se cae el puente (docs/mapa/Runbook del puente.md, se lee tal cual).
 * Ver sql/salud_y_auditoria.sql.
 */

const REFRESCO_MS = 60_000

const ESTADO_UI: Record<EstadoSalud, { texto: string; chip: string; punto: string }> = {
  ok: { texto: 'Anda', chip: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500', punto: 'bg-emerald-500' },
  error_suelto: { texto: 'Un error', chip: 'border-amber-500/30 bg-amber-500/10 text-amber-500', punto: 'bg-amber-500' },
  atrasado: { texto: 'Atrasado', chip: 'border-rose-500/30 bg-rose-500/10 text-rose-500', punto: 'bg-rose-500' },
  falla: { texto: 'Falla', chip: 'border-rose-500/40 bg-rose-500/15 text-rose-400', punto: 'bg-rose-400' },
  sin_datos: { texto: 'Sin datos', chip: 'border-line bg-surface2 text-sub', punto: 'bg-sub/50' },
  apagado: { texto: 'No se vigila', chip: 'border-line bg-surface2 text-sub', punto: 'bg-sub/30' },
}

const ORDEN_ESTADO: Record<EstadoSalud, number> = { falla: 0, atrasado: 1, error_suelto: 2, sin_datos: 3, ok: 4, apagado: 5 }

const btnChico =
  'btn-press inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-surface2 px-2.5 text-xs font-medium text-ink transition hover:bg-line disabled:opacity-50'

async function apiInforme<T>(payload: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Supabase no está configurado.')
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Sin sesión activa.')
  const res = await fetch('/api/informe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  })
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (!res.ok || body?.error) throw new Error(body?.error ?? `Error ${res.status}`)
  return body as T
}

type Pestana = 'procesos' | 'runbook' | 'auditoria' | 'avisos'

export default function SaludSistema() {
  const { isAdmin, can } = useAuth()
  const veAuditoria = isAdmin || can('sistemas.auditoria.view')
  const [pestana, setPestana] = useState<Pestana>('procesos')

  const pestanas: Array<{ id: Pestana; label: string; icon: typeof HeartPulse }> = [
    { id: 'procesos', label: 'Procesos', icon: HeartPulse },
    { id: 'runbook', label: 'Runbook', icon: BookOpen },
    ...(veAuditoria ? [{ id: 'auditoria' as const, label: 'Auditoría', icon: History }] : []),
    ...(isAdmin ? [{ id: 'avisos' as const, label: 'Avisos', icon: Bell }] : []),
  ]

  return (
    <Layout>
      <BackButton />
      <header className="mb-4 mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
          <HeartPulse size={22} className="text-emerald-500" aria-hidden /> Salud del sistema
        </h1>
      </header>
      {pestanas.length > 1 && (
        <div className="mb-4 flex gap-1 rounded-xl border border-line bg-surface p-1" role="tablist">
          {pestanas.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={pestana === p.id}
              onClick={() => setPestana(p.id)}
              className={`btn-press flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                pestana === p.id ? 'bg-surface2 text-ink shadow-soft' : 'text-sub hover:text-ink'
              }`}
            >
              <p.icon size={15} aria-hidden /> {p.label}
            </button>
          ))}
        </div>
      )}
      {pestana === 'procesos' && <Procesos esAdmin={isAdmin} />}
      {pestana === 'runbook' && <Runbook />}
      {pestana === 'auditoria' && veAuditoria && <Auditoria />}
      {pestana === 'avisos' && isAdmin && <Avisos />}
    </Layout>
  )
}

/* ------------------------------------------------------------------ */
/*  Runbook                                                             */
/* ------------------------------------------------------------------ */

function Runbook() {
  const [texto, setTexto] = useState<string | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let vivo = true
    import('@/lib/runbookPuente')
      .then((m) => vivo && setTexto(m.default))
      .catch(() => vivo && setError(true))
    return () => {
      vivo = false
    }
  }, [])

  if (error) return <p className="text-sm text-rose-500">No se pudo cargar el runbook.</p>
  if (texto === null)
    return (
      <p className="flex items-center gap-2 text-sm text-sub">
        <Loader2 size={15} className="animate-spin" aria-hidden /> Cargando…
      </p>
    )
  return (
    <article className="rounded-2xl border border-line bg-surface p-4 sm:p-6">
      <VisorMarkdown texto={texto} />
    </article>
  )
}

/* ------------------------------------------------------------------ */
/*  Procesos                                                            */
/* ------------------------------------------------------------------ */

function Procesos({ esAdmin }: { esAdmin: boolean }) {
  const [procesos, setProcesos] = useState<ProcesoSalud[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revisando, setRevisando] = useState(false)
  const [ahora, setAhora] = useState(Date.now())

  const cargar = useCallback(async () => {
    if (!supabase) return
    const { data, error: e } = await supabase.from('salud_procesos').select('*').order('orden')
    if (e) setError(e.message)
    else {
      setProcesos((data ?? []) as ProcesoSalud[])
      setError(null)
    }
    setAhora(Date.now())
  }, [])

  useEffect(() => {
    void cargar()
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void cargar()
    }, REFRESCO_MS)
    return () => clearInterval(t)
  }, [cargar])

  const revisar = async () => {
    setRevisando(true)
    try {
      await apiInforme({ salud: 'revisar' })
      await cargar()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setRevisando(false)
    }
  }

  const alternarActivo = async (p: ProcesoSalud) => {
    if (!supabase) return
    const { error: e } = await supabase.from('salud_procesos').update({ activo: !p.activo }).eq('proceso', p.proceso)
    if (e) setError(e.message)
    else await cargar()
  }

  const conEstado = useMemo(
    () =>
      (procesos ?? [])
        .map((p) => ({ p, e: estadoDe(p, ahora) }))
        .sort((a, b) => ORDEN_ESTADO[a.e] - ORDEN_ESTADO[b.e] || a.p.orden - b.p.orden),
    [procesos, ahora],
  )
  const caidos = conEstado.filter((x) => x.e === 'falla' || x.e === 'atrasado').length
  const vigilados = conEstado.filter((x) => x.e !== 'apagado').length
  const andan = conEstado.filter((x) => x.e === 'ok').length

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <p role="alert" className="rounded-xl border border-brand-600/30 bg-brand-600/10 p-3 text-sm text-brand-400">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <div
          className={`flex flex-1 items-center gap-3 rounded-2xl border p-4 ${
            !procesos ? 'border-line bg-surface' : caidos ? 'border-rose-500/30 bg-rose-500/10' : 'border-emerald-500/30 bg-emerald-500/10'
          }`}
        >
          {!procesos ? (
            <Loader2 size={22} className="animate-spin text-sub" aria-hidden />
          ) : caidos ? (
            <TriangleAlert size={22} className="text-rose-500" aria-hidden />
          ) : (
            <HeartPulse size={22} className="text-emerald-500" aria-hidden />
          )}
          <div>
            <p className={`font-display text-lg font-semibold ${caidos ? 'text-rose-500' : 'text-ink'}`}>
              {!procesos ? 'Cargando…' : caidos ? `${caidos} ${caidos === 1 ? 'cosa no anda' : 'cosas no andan'}` : 'Todo anda'}
            </p>
            {procesos && (
              <p className="text-xs text-sub">
                {andan} de {vigilados} en verde · se revisa solo cada 5 min y avisa por Telegram
              </p>
            )}
          </div>
        </div>
        <button type="button" onClick={() => void revisar()} disabled={revisando} className={btnChico}>
          <RefreshCw size={13} className={revisando ? 'animate-spin' : ''} aria-hidden /> Revisar ahora
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {conEstado.map(({ p, e }) => (
          <TarjetaProceso key={p.proceso} p={p} e={e} ahora={ahora} esAdmin={esAdmin} onAlternar={() => void alternarActivo(p)} />
        ))}
      </div>

      <p className="text-xs text-sub/70">
        Los procesos de la PC del puente (DESKTOP-OA4GU6I) avisan al terminar cada corrida. «Atrasado» = pasó más tiempo que la
        tolerancia sin una corrida bien (PC apagada, tarea frenada o colgada). «Falla» = falló varias veces seguidas.
      </p>
    </div>
  )
}

function TarjetaProceso({
  p,
  e,
  ahora,
  esAdmin,
  onAlternar,
}: {
  p: ProcesoSalud
  e: EstadoSalud
  ahora: number
  esAdmin: boolean
  onAlternar: () => void
}) {
  const ui = ESTADO_UI[e]
  const mal = e === 'falla' || e === 'atrasado' || e === 'error_suelto'
  return (
    <article className={`rounded-2xl border border-line bg-surface p-4 shadow-soft ${e === 'apagado' ? 'opacity-60' : ''}`}>
      <div className="flex items-start gap-2">
        <div className="min-w-0">
          <h2 className="truncate font-display text-base font-semibold text-ink">{p.nombre}</h2>
          <p className="truncate text-[11px] text-sub/70" title={p.descripcion ?? p.proceso}>
            {p.descripcion ?? p.proceso}
          </p>
        </div>
        <span className={`ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${ui.chip}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${ui.punto}`} aria-hidden />
          {ui.texto}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-surface2 p-3 text-xs">
        <div>
          <p className="text-[10px] uppercase tracking-wide text-sub/70">Último OK</p>
          <p className={`font-semibold ${mal ? 'text-rose-500' : 'text-ink'}`}>{haceCuanto(p.ultimo_ok_at, ahora)}</p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-wide text-sub/70">Última corrida</p>
          <p className="font-semibold text-ink">
            {haceCuanto(p.ultimo_fin, ahora)}
            {p.duracion_ms != null && <span className="font-normal text-sub"> · {(p.duracion_ms / 1000).toFixed(1)} s</span>}
          </p>
        </div>
      </div>
      {p.detalle && (
        <p
          className={`mt-2 line-clamp-2 rounded-lg p-2 text-[11px] leading-snug ${
            p.ok === false ? 'border border-rose-500/30 bg-rose-500/10 text-rose-400' : 'text-sub'
          }`}
          title={p.detalle}
        >
          {p.detalle}
        </p>
      )}
      <div className="mt-2 flex items-center gap-2 text-[11px] text-sub">
        <span>Tolerancia {minutosATexto(p.max_sin_ok_min)}</span>
        {p.errores_seguidos > 0 && <span className="text-rose-400">· {p.errores_seguidos} error(es) seguidos</span>}
        {esAdmin && (
          <button type="button" onClick={onAlternar} className="ml-auto underline decoration-dotted hover:text-ink">
            {p.activo ? 'Dejar de vigilar' : 'Vigilar'}
          </button>
        )}
      </div>
    </article>
  )
}

/* ------------------------------------------------------------------ */
/*  Auditoría                                                           */
/* ------------------------------------------------------------------ */

const TABLAS_AUDITADAS: Array<[string, string]> = [
  ['', 'Todas las tablas'],
  ['usuarios', 'Usuarios'],
  ['usuario_roles', 'Roles de usuarios'],
  ['usuario_permisos', 'Permisos individuales'],
  ['rol_permisos', 'Permisos de roles'],
  ['roles', 'Roles'],
  ['ordenes_compra', 'Órdenes de compra'],
  ['clientes', 'Clientes'],
  ['guias', 'Guías'],
  ['facturacion_fabrica', 'Facturación fábrica'],
  ['notas_credito', 'Notas de crédito'],
  ['empleados', 'Empleados'],
  ['novedades', 'Novedades RR. HH.'],
  ['rrhh_carga_horaria', 'Carga horaria'],
  ['objetivos_cargados', 'Objetivos'],
  ['objetivos_feriados', 'Feriados'],
  ['requerimientos', 'Requerimientos'],
  ['informes', 'Informes'],
  ['informes_contactos', 'Contactos de informes'],
  ['franquicias_clientes', 'Franquicias'],
  ['mapeo_deposito', 'Mapeo depósito'],
  ['tapera_ocultos', 'Tapera (ocultos)'],
  ['transportes', 'Transportes'],
  ['locales', 'Locales'],
  ['config_app', 'Configuración'],
  ['sql_conexion', 'Conexión SQL'],
  ['salud_contactos', 'Avisos de salud'],
]
const NOMBRE_TABLA = Object.fromEntries(TABLAS_AUDITADAS)

function Auditoria() {
  const [tabla, setTabla] = useState('')
  const [usuario, setUsuario] = useState('')
  const [registro, setRegistro] = useState('')
  const [dias, setDias] = useState(7)
  const [filas, setFilas] = useState<FilaAuditoria[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)

  const buscar = useCallback(async () => {
    if (!supabase) return
    setCargando(true)
    let q = supabase
      .from('auditoria')
      .select('*')
      .gte('fecha', new Date(Date.now() - dias * 86_400_000).toISOString())
      .order('fecha', { ascending: false })
      .limit(300)
    if (tabla) q = q.eq('tabla', tabla)
    if (usuario.trim()) q = q.ilike('usuario_email', `%${usuario.trim()}%`)
    if (registro.trim()) q = q.ilike('registro', `%${registro.trim()}%`)
    const { data, error: e } = await q
    setCargando(false)
    if (e) setError(e.message)
    else {
      setFilas((data ?? []) as FilaAuditoria[])
      setError(null)
    }
  }, [tabla, usuario, registro, dias])

  useEffect(() => {
    const t = setTimeout(() => void buscar(), 300)
    return () => clearTimeout(t)
  }, [buscar])

  const input = 'h-9 rounded-lg border border-line bg-surface px-2.5 text-sm text-ink outline-none focus:border-cyan-500'

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <select value={tabla} onChange={(e) => setTabla(e.target.value)} className={input} aria-label="Tabla">
          {TABLAS_AUDITADAS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <div className={`${input} flex items-center gap-1.5`}>
          <Search size={14} className="text-sub" aria-hidden />
          <input value={usuario} onChange={(e) => setUsuario(e.target.value)} placeholder="Usuario (mail)" className="w-36 bg-transparent outline-none" />
        </div>
        <input value={registro} onChange={(e) => setRegistro(e.target.value)} placeholder="N° / código del registro" className={`${input} w-44`} />
        <select value={dias} onChange={(e) => setDias(Number(e.target.value))} className={input} aria-label="Período">
          <option value={1}>Hoy y ayer</option>
          <option value={7}>Últimos 7 días</option>
          <option value={30}>Últimos 30 días</option>
          <option value={365}>Último año</option>
        </select>
        {cargando && <Loader2 size={16} className="animate-spin text-sub" aria-hidden />}
      </div>

      {error && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-400">{error}</p>}

      {filas && filas.length === 0 && (
        <div className="rounded-2xl border border-line bg-surface p-6 text-sm text-sub">
          Sin cambios con ese filtro. La auditoría registra desde el 09/12/2026 los cambios que hacen las personas (no los syncs).
        </div>
      )}

      {filas && filas.length > 0 && (
        <ol className="flex flex-col gap-2">
          {filas.map((f) => (
            <li key={f.id} className="rounded-2xl border border-line bg-surface p-3">
              <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${ACCION_UI[f.accion].cls}`}>
                  {ACCION_UI[f.accion].label}
                </span>
                <span className="font-semibold text-ink">{NOMBRE_TABLA[f.tabla] ?? f.tabla}</span>
                <span className="truncate rounded bg-surface2 px-1.5 py-0.5 font-mono text-[11px] text-sub" title={f.registro}>
                  {f.registro}
                </span>
                <span className="text-sub">por</span>
                <span className="font-medium text-ink">{f.usuario_email ?? 'sin usuario'}</span>
                <span className="ml-auto tabular-nums text-sub">{fechaHora(f.fecha)}</span>
              </div>
              <CambiosAuditoria fila={f} />
            </li>
          ))}
        </ol>
      )}
      {filas && filas.length >= 300 && <p className="text-xs text-sub">Se muestran los últimos 300: afiná el filtro para ver más atrás.</p>}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  Avisos (solo admin)                                                 */
/* ------------------------------------------------------------------ */

interface Contacto {
  telefono: string
  nombre: string | null
}

function Avisos() {
  const [contactos, setContactos] = useState<Contacto[] | null>(null)
  const [telefono, setTelefono] = useState('')
  const [nombre, setNombre] = useState('')
  const [mensaje, setMensaje] = useState<{ ok: boolean; texto: string } | null>(null)
  const [enviando, setEnviando] = useState(false)

  const cargar = useCallback(async () => {
    if (!supabase) return
    const { data, error } = await supabase.from('salud_contactos').select('telefono,nombre').order('creado_at')
    if (error) setMensaje({ ok: false, texto: error.message })
    else setContactos((data ?? []) as Contacto[])
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const agregar = async () => {
    const tel = telefono.replace(/[^\d]/g, '')
    if (tel.length < 10) {
      setMensaje({ ok: false, texto: 'Cargá el celular con característica, sin 0 ni 15 (ej. 3512400630).' })
      return
    }
    if (!supabase) return
    const { error } = await supabase.from('salud_contactos').upsert({ telefono: tel, nombre: nombre.trim() || null })
    if (error) setMensaje({ ok: false, texto: error.message })
    else {
      setTelefono('')
      setNombre('')
      setMensaje(null)
      await cargar()
    }
  }

  const quitar = async (tel: string) => {
    if (!supabase) return
    const { error } = await supabase.from('salud_contactos').delete().eq('telefono', tel)
    if (error) setMensaje({ ok: false, texto: error.message })
    else await cargar()
  }

  const probar = async () => {
    setEnviando(true)
    try {
      const r = await apiInforme<{ enviados: number; errores: string[] }>({ salud: 'probar' })
      setMensaje(
        r.errores.length
          ? { ok: r.enviados > 0, texto: `Enviados: ${r.enviados}. ${r.errores.join(' · ')}` }
          : { ok: true, texto: `Listo: le llegó a ${r.enviados} ${r.enviados === 1 ? 'persona' : 'personas'}.` },
      )
    } catch (e) {
      setMensaje({ ok: false, texto: e instanceof Error ? e.message : String(e) })
    } finally {
      setEnviando(false)
    }
  }

  const input = 'h-9 rounded-lg border border-line bg-surface px-2.5 text-sm text-ink outline-none focus:border-cyan-500'

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <p className="text-sm text-sub">
        Cuando algo se cae (o vuelve a andar) llega un mensaje por Telegram a estos celulares. Cada persona tiene que estar vinculada
        al bot (Sistemas → Envío informes → Contactos → «Compartir mi número»); si no, no le llega.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="Celular (3512400630)" inputMode="tel" className={`${input} w-44`} />
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre (opcional)" className={`${input} w-44`} />
        <button type="button" onClick={() => void agregar()} className={btnChico}>
          <Plus size={13} aria-hidden /> Agregar
        </button>
        <button type="button" onClick={() => void probar()} disabled={enviando || !contactos?.length} className={`${btnChico} ml-auto`}>
          {enviando ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Send size={13} aria-hidden />} Mandar prueba
        </button>
      </div>
      {mensaje && (
        <p
          className={`rounded-xl border p-3 text-sm ${
            mensaje.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500' : 'border-rose-500/30 bg-rose-500/10 text-rose-400'
          }`}
        >
          {mensaje.texto}
        </p>
      )}
      {contactos?.length === 0 && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-500">
          Todavía no hay a quién avisar: agregá al menos un celular.
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {contactos?.map((c) => (
          <li key={c.telefono} className="flex items-center gap-3 rounded-xl border border-line bg-surface p-3 text-sm">
            <Bell size={15} className="text-cyan-500" aria-hidden />
            <span className="font-medium text-ink">{c.nombre ?? 'Sin nombre'}</span>
            <span className="font-mono text-sub">{c.telefono}</span>
            <button type="button" onClick={() => void quitar(c.telefono)} className="ml-auto rounded-lg p-1 text-sub hover:bg-surface2 hover:text-rose-400" aria-label={`Quitar ${c.telefono}`}>
              <Trash2 size={15} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
