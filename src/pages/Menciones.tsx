import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, AtSign, CheckCheck } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import { ConMenciones } from '@/components/TextoConMenciones'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'
import { usuariosMencionables, type UsuarioMencionable } from '@/lib/menciones'

/* ------------------------------------------------------------------ */
/*  Bandeja de menciones (/menciones): todo lo que a uno le escribieron  */
/*  con @ en el hub, con el texto y el botón para ir a la pantalla.      */
/*  La abre la campana con ?abrir=<id>. RPC mis_menciones,              */
/*  mencion_vista (sql/menciones.sql). Cualquier usuario logueado.       */
/* ------------------------------------------------------------------ */

interface Mencion {
  id: string
  de_nombre: string | null
  modulo: string
  ref: string
  ruta: string
  titulo: string
  extracto: string | null
  creado_at: string
  visto_at: string | null
}

const fecha = (iso: string) => new Date(iso).toLocaleString('es-AR', {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Cordoba',
})

export default function Menciones() {
  const { can, isAdmin } = useAuth()
  /** ¿Puede entrar a la pantalla de la mención? Si no, se queda con el texto de acá */
  const puedeAbrir = (m: Mencion) => {
    if (isAdmin) return true
    const area = m.modulo === 'tareas' ? m.ruta.match(/^\/tareas\/([a-z0-9_]+)/)?.[1] : null
    if (area) return can(area === 'web' ? 'tareas.view' : `area_${area}.view`)
    return true
  }
  const [lista, setLista] = useState<Mencion[]>([])
  const [usuarios, setUsuarios] = useState<UsuarioMencionable[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [params] = useSearchParams()
  const abrir = params.get('abrir')

  const cargar = useCallback(async () => {
    if (!supabase) return
    const { data, error: e } = await supabase.rpc('mis_menciones')
    if (e) setError(e.message)
    setLista((data as Mencion[] | null) ?? [])
    setCargando(false)
  }, [])
  useEffect(() => { void cargar() }, [cargar])
  useEffect(() => { void usuariosMencionables().then(setUsuarios) }, [])

  // La que vino de la campana se marca vista y se lleva a la vista
  useEffect(() => {
    if (!abrir || cargando || !supabase) return
    document.getElementById(`m-${abrir}`)?.scrollIntoView({ block: 'center' })
    void supabase.rpc('mencion_vista', { p_id: abrir }).then(() => window.dispatchEvent(new Event('hub-menciones')))
  }, [abrir, cargando])

  async function todasVistas() {
    if (!supabase) return
    await supabase.rpc('mencion_vista', { p_id: null })
    window.dispatchEvent(new Event('hub-menciones'))
    void cargar()
  }

  async function ir(m: Mencion) {
    if (!m.visto_at && supabase) {
      await supabase.rpc('mencion_vista', { p_id: m.id })
      window.dispatchEvent(new Event('hub-menciones'))
    }
  }

  const sinVer = lista.filter((m) => !m.visto_at).length

  return (
    <Layout>
      <BackButton />
      <header className="mb-4 mt-2 flex flex-wrap items-end gap-2">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
            <AtSign size={22} className="text-fuchsia-500" aria-hidden /> Menciones
          </h1>
          <p className="mt-1 text-sm text-sub">Lo que te escribieron con @ en el hub.</p>
        </div>
        {sinVer > 0 && (
          <button type="button" onClick={() => void todasVistas()}
            className="btn-press ml-auto flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs text-sub hover:text-ink">
            <CheckCheck size={14} /> Marcar todas como vistas
          </button>
        )}
      </header>

      {error && <p className="mb-3 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-500">{error}</p>}
      {cargando && <p className="text-sm text-sub">Cargando…</p>}
      {!cargando && !lista.length && <p className="py-10 text-center text-sm text-sub">Todavía nadie te mencionó.</p>}

      <ul className="flex flex-col gap-2">
        {lista.map((m) => (
          <li key={m.id} id={`m-${m.id}`}
            className={`rounded-2xl border bg-surface p-3 ${m.id === abrir ? 'border-fuchsia-500/60' : m.visto_at ? 'border-line' : 'border-fuchsia-500/30'}`}>
            <div className="flex items-center gap-2 text-xs text-sub">
              {!m.visto_at && <span className="h-2 w-2 shrink-0 rounded-full bg-fuchsia-500" aria-label="Sin ver" />}
              <span className="font-semibold text-ink">{m.de_nombre ?? 'Alguien'}</span>
              <span className="truncate">· {m.titulo}</span>
              <span className="ml-auto shrink-0">{fecha(m.creado_at)}</span>
            </div>
            {m.extracto && (
              <p className="mt-1.5 whitespace-pre-wrap text-sm text-ink"><ConMenciones texto={m.extracto} usuarios={usuarios} /></p>
            )}
            <div className="mt-2 flex">
              {puedeAbrir(m) ? <Link to={m.ruta} onClick={() => void ir(m)}
                className="btn-press ml-auto flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs text-ink hover:border-fuchsia-500/40">
                Abrir <ArrowRight size={14} />
              </Link> : <span className="ml-auto text-[11px] text-sub/70">No tenés acceso a esa pantalla: el texto completo está acá</span>}
            </div>
          </li>
        ))}
      </ul>
    </Layout>
  )
}
