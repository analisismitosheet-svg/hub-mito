import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Loader2, RefreshCw, TriangleAlert } from 'lucide-react'

/* ------------------------------------------------------------------ */
/*  Red de contención de las pantallas (07/12/2026).                    */
/*  Sin esto, cualquier error al dibujar o un archivo de pantalla que   */
/*  no baja (señal floja, versión recién publicada) desmontaba la app   */
/*  entera y quedaba en blanco / colgada hasta cerrar la PWA.           */
/*  - Archivo que no bajó: recarga sola una vez (trae la versión nueva). */
/*  - Otro error: muestra el mensaje y un botón para recargar.          */
/*  Al cambiar de ruta (prop ruta) se limpia el error y se reintenta.   */
/* ------------------------------------------------------------------ */

const MARCA_RECARGA = 'hub-recarga-por-chunk'

const esArchivoQueNoBajo = (e: unknown) =>
  /dynamically imported module|Importing a module script failed|error loading dynamically|ChunkLoadError|Loading chunk/i.test(
    String((e as Error)?.message ?? e),
  )

/** Lo que se ve mientras baja el archivo de una pantalla */
export function CargandoPantalla() {
  return (
    <div className="flex min-h-screen items-center justify-center gap-2 bg-paper text-sub">
      <Loader2 size={18} className="animate-spin" aria-hidden /> Cargando…
    </div>
  )
}

export default class ErrorPantalla extends Component<{ ruta: string; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidUpdate(prev: { ruta: string }) {
    if (prev.ruta !== this.props.ruta && this.state.error) this.setState({ error: null })
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[pantalla]', error, info.componentStack)
    if (esArchivoQueNoBajo(error)) {
      // Una sola vez por sesión, así no queda recargando en bucle sin conexión
      try {
        if (sessionStorage.getItem(MARCA_RECARGA)) return
        sessionStorage.setItem(MARCA_RECARGA, '1')
      } catch { return }
      window.location.reload()
    }
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    const red = esArchivoQueNoBajo(error)
    return (
      <div className="flex min-h-screen items-center justify-center bg-paper p-4">
        <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-5 text-center">
          <TriangleAlert size={28} className="mx-auto text-amber-500" aria-hidden />
          <h1 className="mt-2 text-base font-semibold text-ink">
            {red ? 'No se pudo abrir la pantalla' : 'Algo falló en esta pantalla'}
          </h1>
          <p className="mt-1 text-sm text-sub">
            {red ? 'Revisá la conexión y volvé a intentar.' : 'Recargá para volver a intentar. Si se repite, avisá a Sistemas con este mensaje:'}
          </p>
          {!red && <p className="mt-2 break-words rounded-lg bg-surface2 px-2 py-1 font-mono text-[11px] text-sub">{error.message}</p>}
          <div className="mt-4 flex justify-center gap-2">
            <a href="/" className="btn-press rounded-lg border border-line px-3 py-1.5 text-sm text-sub">Ir al menú</a>
            <button type="button"
              onClick={() => { try { sessionStorage.removeItem(MARCA_RECARGA) } catch { /* nada */ } window.location.reload() }}
              className="btn-press flex items-center gap-1.5 rounded-lg bg-violet-500 px-3 py-1.5 text-sm font-semibold text-white">
              <RefreshCw size={15} aria-hidden /> Recargar
            </button>
          </div>
        </div>
      </div>
    )
  }
}
