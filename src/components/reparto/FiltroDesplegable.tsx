import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Eraser, Search } from 'lucide-react'

export interface OpcionDesplegable { id: string; label: string }

/**
 * Filtro como los del tablero de Power BI: lista desplegable con buscador, «Seleccionar todo» y
 * casillas. Vacío = «Todas» (todo tildado); «Seleccionar todo» tilda o destilda todo de una y
 * después se tildan las que se quieren (sin nada tildado sigue siendo «Todas»: nunca vacía la grilla).
 * Con algo escrito en el buscador, «Seleccionar todo» tilda solo lo encontrado (o lo suma a lo ya elegido). Muestra «Todas»,
 * el elegido, «Todos menos X, Y» o «Selección múltiple (n)». Activo = naranja.
 * Con algo elegido aparece la goma junto al título: borra solo ese filtro.
 */
export default function FiltroDesplegable({
  titulo,
  opciones,
  valor,
  onChange,
  todos = 'Todas',
}: {
  titulo: string
  opciones: OpcionDesplegable[]
  valor: Set<string>
  onChange: (s: Set<string>) => void
  todos?: string
}) {
  const [abierto, setAbierto] = useState(false)
  const [busq, setBusq] = useState('')
  // «Seleccionar todo» destildado: nada tildado a la vista, pero por afuera sigue vacío = «Todas»
  // hasta que se tilde alguna (la grilla nunca queda vacía).
  const [nada, setNada] = useState(false)
  const boton = useRef<HTMLButtonElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null)

  const filtradas = useMemo(() => {
    const t = busq.trim().toUpperCase()
    return t ? opciones.filter((o) => o.label.toUpperCase().includes(t)) : opciones
  }, [opciones, busq])

  const ninguno = valor.has('\u0000')
  const todoTildado = !nada && !ninguno && valor.size === 0
  const tildada = (id: string) => !nada && !ninguno && (valor.size === 0 || valor.has(id))
  const activo = valor.size > 0
  const faltan = opciones.filter((o) => !valor.has(o.id))
  const texto = ninguno
    ? 'Ninguno'
    : valor.size === 0
      ? todos
      : valor.size === 1
        ? opciones.find((o) => valor.has(o.id))?.label ?? [...valor][0]
        : faltan.length > 0 && faltan.length <= 2 && valor.size > 2
          ? `Todos menos ${faltan.map((o) => o.id).join(', ')}`
          : `Selección múltiple (${valor.size})`

  function toggle(id: string) {
    // Con «Todas» (vacío) se ven todas tildadas: tocar una la saca. Con «Seleccionar todo»
    // destildado se arranca de cero. Sacar la última vuelve a «Todas» por afuera (no vacía la grilla).
    const base = nada || ninguno ? new Set<string>() : valor.size === 0 ? new Set(opciones.map((o) => o.id)) : new Set(valor)
    if (base.has(id)) base.delete(id)
    else base.add(id)
    setNada(base.size === 0)
    if (base.size === opciones.length) onChange(new Set())
    else onChange(base) // vacío = «Todas»
  }

  // Con algo escrito en el buscador, «Seleccionar todo» es solo lo encontrado (como en Power BI)
  const buscando = busq.trim() !== '' && filtradas.length < opciones.length
  const encontradosTildados = buscando && !nada && !ninguno && valor.size > 0 && filtradas.length > 0 && filtradas.every((o) => valor.has(o.id))

  /** «Seleccionar todo» tilda todo o, si ya estaba todo, destilda todo. Buscando: lo mismo pero solo con lo encontrado. */
  function tocarTodo() {
    if (buscando) {
      if (encontradosTildados) {
        // saca lo encontrado de la selección
        const base = new Set(valor)
        for (const o of filtradas) base.delete(o.id)
        setNada(base.size === 0)
        onChange(base)
      } else {
        // «Todas» o nada tildado: queda solo lo encontrado. Con una selección armada: se le suma lo encontrado.
        const base = nada || ninguno || valor.size === 0 ? new Set<string>() : new Set(valor)
        for (const o of filtradas) base.add(o.id)
        setNada(false)
        onChange(base.size === opciones.length ? new Set() : base)
      }
      return
    }
    if (todoTildado) setNada(true)
    else { setNada(false); onChange(new Set()) }
  }

  useLayoutEffect(() => {
    if (!abierto) return
    const ubicar = () => {
      const r = boton.current?.getBoundingClientRect()
      if (!r) return
      const width = Math.max(240, r.width)
      setPos({ top: r.bottom + 4, left: Math.min(r.left, window.innerWidth - width - 8), width })
    }
    ubicar()
    window.addEventListener('scroll', ubicar, true)
    window.addEventListener('resize', ubicar)
    return () => {
      window.removeEventListener('scroll', ubicar, true)
      window.removeEventListener('resize', ubicar)
    }
  }, [abierto])

  return (
    <div>
      <div className="mb-1 flex h-4 items-center justify-between gap-2">
        <p className="truncate text-[11px] font-medium uppercase tracking-wider text-sub/80">{titulo}</p>
        {activo && <Goma titulo={titulo} onClick={() => onChange(new Set())} />}
      </div>
      <button
        ref={boton}
        type="button"
        onClick={() => { setAbierto((a) => !a); setBusq(''); setNada(false) }}
        className={
          'btn-press flex h-9 w-full items-center justify-between gap-2 rounded-lg border px-2.5 text-left text-[13px] transition ' +
          (activo ? 'border-orange-500/60 bg-orange-500/10 font-semibold text-orange-300' : 'border-line2 bg-surface2 text-ink hover:border-line2')
        }
      >
        <span className="truncate">{texto}</span>
        <ChevronDown size={14} className="shrink-0 text-sub" aria-hidden />
      </button>
      {abierto && pos &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[70]" onClick={() => { setAbierto(false); setNada(false) }} />
            <div className="fixed z-[80] rounded-xl border border-line2 p-2 shadow-soft-lg" style={{ ...pos, background: 'var(--surface-solid)' }}>
              <div className="mb-1 flex items-center gap-1.5 rounded-lg border border-line bg-surface2 px-2">
                <Search size={13} className="text-sub/70" aria-hidden />
                <input autoFocus value={busq} onChange={(e) => setBusq(e.target.value)} placeholder="Buscar" className="h-8 w-full bg-transparent text-xs text-ink outline-none placeholder:text-sub/60" />
              </div>
              <label className="flex cursor-pointer items-center gap-2 border-b border-line px-1.5 py-1.5 text-xs font-semibold text-ink">
                <input type="checkbox" className="h-3.5 w-3.5 accent-orange-500" checked={buscando ? encontradosTildados : todoTildado} onChange={tocarTodo} />
                {buscando ? `Seleccionar los ${filtradas.length} encontrados` : 'Seleccionar todo'}
              </label>
              <div className="max-h-64 overflow-y-auto">
                {filtradas.map((o) => (
                  <label key={o.id} className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-xs text-ink hover:bg-surface2">
                    <input type="checkbox" className="h-3.5 w-3.5 accent-orange-500" checked={tildada(o.id)} onChange={() => toggle(o.id)} />
                    <span className="truncate">{o.label}</span>
                  </label>
                ))}
                {!filtradas.length && <p className="p-2 text-xs text-sub">Sin resultados</p>}
              </div>
            </div>
          </>,
          // en pantalla completa solo se ve lo que está adentro del elemento en pantalla completa
          document.fullscreenElement ?? document.body,
        )}
    </div>
  )
}

/**
 * Desplegable de una sola opción con buscador (reemplaza a un <select> común).
 * `vacio`: texto de la opción en blanco (si no viene, no se puede dejar vacío).
 */
export function SelectBuscable({
  valor,
  onChange,
  opciones,
  vacio,
}: {
  valor: string
  onChange: (v: string) => void
  opciones: string[]
  vacio?: string
}) {
  const [abierto, setAbierto] = useState(false)
  const [busq, setBusq] = useState('')
  const boton = useRef<HTMLButtonElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null)

  const filtradas = useMemo(() => {
    const t = busq.trim().toUpperCase()
    return t ? opciones.filter((o) => o.toUpperCase().includes(t)) : opciones
  }, [opciones, busq])

  useLayoutEffect(() => {
    if (!abierto) return
    const ubicar = () => {
      const r = boton.current?.getBoundingClientRect()
      if (!r) return
      const width = Math.max(200, r.width)
      setPos({ top: r.bottom + 4, left: Math.min(r.left, window.innerWidth - width - 8), width })
    }
    ubicar()
    window.addEventListener('scroll', ubicar, true)
    window.addEventListener('resize', ubicar)
    return () => {
      window.removeEventListener('scroll', ubicar, true)
      window.removeEventListener('resize', ubicar)
    }
  }, [abierto])

  const elegir = (v: string) => { onChange(v); setAbierto(false) }
  const item = (v: string, texto: string) => (
    <button
      key={v || '\u0000'}
      type="button"
      onClick={() => elegir(v)}
      className={`block w-full truncate rounded-md px-1.5 py-1 text-left text-xs hover:bg-surface2 ${valor === v ? 'font-semibold text-orange-300' : 'text-ink'}`}
    >
      {texto}
    </button>
  )

  return (
    <>
      <button
        ref={boton}
        type="button"
        onClick={(e) => { e.preventDefault(); setAbierto((a) => !a); setBusq('') }}
        className="btn-press mt-1 flex h-9 min-w-[120px] items-center justify-between gap-2 rounded-lg border border-line bg-surface2 px-2.5 text-left text-sm font-normal normal-case tracking-normal text-ink"
      >
        <span className="truncate">{valor || vacio || ''}</span>
        <ChevronDown size={14} className="shrink-0 text-sub" aria-hidden />
      </button>
      {abierto && pos &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[70]" onClick={() => setAbierto(false)} />
            <div className="fixed z-[80] rounded-xl border border-line2 p-2 shadow-soft-lg" style={{ ...pos, background: 'var(--surface-solid)' }}>
              <div className="mb-1 flex items-center gap-1.5 rounded-lg border border-line bg-surface2 px-2">
                <Search size={13} className="text-sub/70" aria-hidden />
                <input
                  autoFocus
                  value={busq}
                  onChange={(e) => setBusq(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && filtradas.length) { e.preventDefault(); elegir(filtradas[0]) } if (e.key === 'Escape') setAbierto(false) }}
                  placeholder="Buscar"
                  className="h-8 w-full bg-transparent text-xs text-ink outline-none placeholder:text-sub/60"
                />
              </div>
              <div className="max-h-64 overflow-y-auto">
                {vacio !== undefined && !busq.trim() && item('', vacio)}
                {filtradas.map((o) => item(o, o))}
                {!filtradas.length && <p className="p-2 text-xs text-sub">Sin resultados</p>}
              </div>
            </div>
          </>,
          document.fullscreenElement ?? document.body,
        )}
    </>
  )
}

/** Goma: borra un solo filtro (vuelve a «Todas»). */
export function Goma({ titulo, onClick }: { titulo: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={`Borrar el filtro ${titulo}`}
      aria-label={`Borrar el filtro ${titulo}`}
      className="btn-press inline-flex h-4 shrink-0 items-center gap-1 rounded px-1 text-[10.5px] font-semibold text-orange-300 hover:bg-orange-500/15"
    >
      <Eraser size={12} aria-hidden /> borrar
    </button>
  )
}
