import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { AtSign } from 'lucide-react'
import { usuariosMencionables, type UsuarioMencionable } from '@/lib/menciones'

/* ------------------------------------------------------------------ */
/*  Campo de texto con @: al escribir @ aparece la lista de usuarios y  */
/*  se filtra con lo que se tipea; Enter / Tab / clic elige y deja      */
/*  «@Nombre ». Sirve como input (una línea) o textarea (multiline).    */
/*  Quién quedó mencionado se saca al guardar con mencionadosEn().      */
/* ------------------------------------------------------------------ */

interface Props {
  value: string
  onChange: (v: string) => void
  multiline?: boolean
  rows?: number
  className?: string
  placeholder?: string
  'aria-label'?: string
  /** Solo se llama cuando la lista del @ está cerrada (Enter para guardar, etc.) */
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void
  autoFocus?: boolean
}

/** Muestra un texto con los «@Nombre» de usuarios conocidos resaltados en violeta */
export function ConMenciones({ texto, usuarios }: { texto: string; usuarios: UsuarioMencionable[] }) {
  const partes = useMemo(() => {
    if (!texto) return ['']
    const nombres = usuarios.map((u) => u?.nombre).filter((n): n is string => typeof n === 'string' && n.trim() !== '')
      .sort((a, b) => b.length - a.length)
      .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    if (!texto.includes('@') || !nombres.length) return [texto]
    // Si algo falla al resaltar, se muestra el texto tal cual: nunca tira abajo la pantalla
    try {
      // Impares = las menciones. Sin split: con lookbehind + unicode se salteaba el «ale@ana.com»
      const re = new RegExp(`(?<![\\p{L}\\p{N}_])@(?:${nombres.join('|')})(?![\\p{L}\\p{N}_])`, 'giu')
      const out: string[] = []
      let desde = 0
      for (const m of texto.matchAll(re)) {
        out.push(texto.slice(desde, m.index), m[0])
        desde = m.index + m[0].length
      }
      out.push(texto.slice(desde))
      return out
    } catch {
      return [texto]
    }
  }, [texto, usuarios])
  return (
    <>
      {partes.map((p, i) => (i % 2 === 1
        ? <span key={i} className="rounded bg-violet-500/15 px-0.5 font-medium text-violet-500">{p}</span>
        : <span key={i}>{p}</span>))}
    </>
  )
}

const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export default function TextoConMenciones({ value, onChange, multiline, rows = 3, className, placeholder, onKeyDown, autoFocus, ...rest }: Props) {
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const [usuarios, setUsuarios] = useState<UsuarioMencionable[]>([])
  // Lo que se está buscando después del @ (null = lista cerrada) y dónde empieza el @
  const [busca, setBusca] = useState<{ q: string; desde: number } | null>(null)
  const [sel, setSel] = useState(0)

  useEffect(() => {
    if (busca && !usuarios.length) void usuariosMencionables().then(setUsuarios)
  }, [busca, usuarios.length])

  const opciones = useMemo(() => {
    if (!busca) return []
    const q = sinTildes(busca.q)
    return usuarios
      .filter((u) => {
        if (!q) return true
        const n = sinTildes(u.nombre)
        return n.startsWith(q) || n.split(/\s+/).some((p) => p.startsWith(q))
      })
  }, [busca, usuarios])
  // Con las flechas la lista (con scroll, están todos) acompaña al elegido
  const listaRef = useRef<HTMLUListElement>(null)
  useEffect(() => {
    listaRef.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [sel])

  /** Mira si el cursor está justo después de un «@algo» y abre o cierra la lista */
  function revisar(texto: string, cursor: number | null) {
    const antes = texto.slice(0, cursor ?? texto.length)
    const m = antes.match(/(^|[\s(])@([^\s@]{0,30})$/u)
    if (m) {
      setBusca({ q: m[2], desde: antes.length - m[2].length - 1 })
      setSel(0)
    } else {
      setBusca(null)
    }
  }

  function elegir(u: UsuarioMencionable) {
    if (!busca) return
    const fin = busca.desde + 1 + busca.q.length
    const nuevo = `${value.slice(0, busca.desde)}@${u.nombre} ${value.slice(fin)}`
    const pos = busca.desde + u.nombre.length + 2
    onChange(nuevo)
    setBusca(null)
    requestAnimationFrame(() => {
      ref.current?.focus()
      ref.current?.setSelectionRange(pos, pos)
    })
  }

  function teclas(e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (busca && opciones.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => (s + 1) % opciones.length); return }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => (s - 1 + opciones.length) % opciones.length); return }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); elegir(opciones[Math.min(sel, opciones.length - 1)]); return }
    }
    if (busca && e.key === 'Escape') { e.preventDefault(); setBusca(null); return }
    onKeyDown?.(e)
  }

  const comunes = {
    ref,
    value,
    placeholder,
    autoFocus,
    'aria-label': rest['aria-label'],
    'aria-autocomplete': 'list' as const,
    'aria-expanded': !!busca && opciones.length > 0,
    className,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      onChange(e.target.value)
      revisar(e.target.value, e.target.selectionStart)
    },
    onKeyDown: teclas,
    onClick: (e: React.MouseEvent<HTMLInputElement | HTMLTextAreaElement>) => revisar(e.currentTarget.value, e.currentTarget.selectionStart),
    onBlur: () => setTimeout(() => setBusca(null), 150),
  }

  return (
    <div className="relative min-w-0 flex-1">
      {multiline ? <textarea rows={rows} {...comunes} /> : <input {...comunes} />}
      {busca && (
        <ul ref={listaRef} role="listbox" className="absolute left-0 top-full z-50 mt-1 max-h-72 w-64 max-w-full overflow-auto overscroll-contain rounded-xl border border-line bg-[var(--surface-solid)] py-1 shadow-xl">
          {!usuarios.length && <li className="px-3 py-2 text-xs text-sub">Cargando usuarios…</li>}
          {opciones.length > 0 && (
            <li className="px-3 pb-1 pt-0.5 text-[11px] text-sub">
              {busca.q ? `${opciones.length} con «${busca.q}»` : `${opciones.length} usuarios · seguí escribiendo para filtrar`}
            </li>
          )}
          {usuarios.length > 0 && !opciones.length && <li className="px-3 py-2 text-xs text-sub">Nadie con «{busca.q}»</li>}
          {opciones.map((u, i) => (
            <li key={u.id} role="option" aria-selected={i === sel} data-i={i}>
              <button type="button"
                onMouseDown={(e) => { e.preventDefault(); elegir(u) }}
                onMouseEnter={() => setSel(i)}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm ${i === sel ? 'bg-violet-500/15 text-ink' : 'text-ink/90'}`}>
                <AtSign size={13} className="shrink-0 text-violet-500" aria-hidden />
                <span className="truncate">{u.nombre}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
