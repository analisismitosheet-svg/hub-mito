import { useEffect, useMemo, useRef, useState } from 'react'
import { Camera, Loader2, MapPin, PackageSearch, Search, X } from 'lucide-react'
import ScannerCamara from '@/components/ScannerCamara'
import { consultarArticulos, type Articulo } from '@/lib/articulosConsulta'
import { compararTalles } from '@/lib/stockMayorista'

/**
 * F12 Consulta dentro de Mi repo (legajos de Mayorista): hoja de abajo con el stock MITO
 * de un artículo por color × talle, lo que está en pedidos y la ubicación del Mapeo depósito.
 * Sin precio. Lo que se escanea acá no suma a ningún armado.
 * Datos: los mismos del F12 de Mayorista (consultarArticulos → vw_ARTICULOS_MITO).
 */

interface Props {
  alCerrar: () => void
}

/** Etiqueta escaneada: ART!COLOR!TALLE o ART%CCTALLE → artículo + color/talle a resaltar */
function leerEtiqueta(texto: string): { q: string; color: string | null; talle: string | null } {
  const t = texto.trim().toUpperCase()
  if (t.includes('!')) {
    const [a, c, ta] = t.split('!')
    return { q: a.trim(), color: c?.trim() || null, talle: ta?.trim() || null }
  }
  const m = /^([A-Z0-9]+)%([A-Z0-9]{2})(.+)$/.exec(t)
  if (m) return { q: m[1], color: m[2], talle: m[3].trim() }
  return { q: texto.trim(), color: null, talle: null }
}

const ESPERA_MS = 450

export default function ConsultaArticuloHoja({ alCerrar }: Props) {
  const [texto, setTexto] = useState('')
  const [marca, setMarca] = useState<{ color: string | null; talle: string | null }>({ color: null, talle: null })
  const [filas, setFilas] = useState<Articulo[]>([])
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [camara, setCamara] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const pedido = useRef(0)

  useEffect(() => {
    input.current?.focus()
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') alCerrar()
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [alCerrar])

  const { q } = leerEtiqueta(texto)
  useEffect(() => {
    const termino = q.trim()
    if (termino.length < 2) {
      setFilas([])
      setError(null)
      return
    }
    const t = setTimeout(() => {
      const mio = ++pedido.current
      setCargando(true)
      setError(null)
      consultarArticulos(termino)
        .then((r) => {
          if (mio !== pedido.current) return
          setFilas(r.filas)
          // Si hay un artículo con ese código exacto, se abre directo
          const exacto = r.filas.find((f) => f.idArticulo.trim().toUpperCase() === termino.toUpperCase())
          setSel(exacto ? exacto.idArticulo : null)
        })
        .catch((e) => {
          if (mio !== pedido.current) return
          setFilas([])
          setError(e instanceof Error ? e.message : 'No se pudo consultar.')
        })
        .finally(() => {
          if (mio === pedido.current) setCargando(false)
        })
    }, ESPERA_MS)
    return () => clearTimeout(t)
  }, [q])

  function escribir(v: string) {
    setTexto(v)
    const e = leerEtiqueta(v)
    setMarca({ color: e.color, talle: e.talle })
  }

  /** Artículos distintos del resultado (para elegir si hay más de uno) */
  const articulos = useMemo(() => {
    const m = new Map<string, { id: string; nombre: string; stock: number }>()
    for (const f of filas) {
      const k = f.idArticulo
      const a = m.get(k) ?? { id: k, nombre: f.nombre, stock: 0 }
      a.stock += Math.max(0, f.stock ?? 0)
      m.set(k, a)
    }
    return [...m.values()]
  }, [filas])

  const elegido = sel ?? (articulos.length === 1 ? articulos[0].id : null)
  const delArt = useMemo(() => filas.filter((f) => f.idArticulo === elegido), [filas, elegido])

  const grilla = useMemo(() => {
    const talles = [...new Set(delArt.map((f) => f.talle || f.talleCodigo))].sort(compararTalles)
    const colores = new Map<string, { etiqueta: string; codigo: string; celdas: Map<string, number> }>()
    for (const f of delArt) {
      const cod = f.colorCodigo || f.color
      const c = colores.get(cod) ?? {
        etiqueta: f.colorCodigo && f.color && f.color !== f.colorCodigo ? `${f.colorCodigo} - ${f.color}` : cod,
        codigo: f.colorCodigo,
        celdas: new Map<string, number>(),
      }
      const t = f.talle || f.talleCodigo
      c.celdas.set(t, (c.celdas.get(t) ?? 0) + Math.max(0, f.stock ?? 0))
      colores.set(cod, c)
    }
    return { talles, colores: [...colores.values()].sort((a, b) => a.etiqueta.localeCompare(b.etiqueta)) }
  }, [delArt])

  const resumen = useMemo(() => {
    const f0 = delArt[0]
    return {
      nombre: f0?.nombre ?? '',
      grupo: [f0?.material, f0?.grupo].filter(Boolean).join(' · '),
      stock: delArt.reduce((s, f) => s + Math.max(0, f.stock ?? 0), 0),
      pedido: delArt.reduce((s, f) => s + Math.max(0, f.pedido ?? 0), 0),
      ubicaciones: f0?.ubicaciones ?? [],
    }
  }, [delArt])

  const esMarca = (codigoColor: string, talle: string) =>
    !!marca.color && !!marca.talle && codigoColor.toUpperCase() === marca.color && talle.toUpperCase() === marca.talle

  return (
    <>
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center" role="dialog" aria-modal="true" aria-label="F12 Consulta artículo" onClick={alCerrar}>
      <div
        className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-line bg-paper shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <span className="flex items-center gap-2 font-display text-base font-bold text-ink">
            <PackageSearch size={18} className="text-violet-400" aria-hidden /> F12 Consulta
          </span>
          <button type="button" onClick={alCerrar} aria-label="Cerrar consulta" className="grid h-9 w-9 place-items-center rounded-xl text-sub hover:bg-surface2 hover:text-ink">
            <X size={18} aria-hidden />
          </button>
        </div>

        <div className="flex gap-2 px-4 pt-3">
          <div className="relative flex-1">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sub" aria-hidden />
            <input
              ref={input}
              value={texto}
              onChange={(e) => escribir(e.target.value)}
              onFocus={(e) => e.target.select()}
              placeholder="Código, nombre o escaneá la etiqueta…"
              aria-label="Buscar artículo"
              className="h-11 w-full rounded-xl border border-violet-500/40 bg-surface pl-9 pr-3 text-sm font-semibold text-ink outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40"
            />
          </div>
          <button type="button" onClick={() => setCamara(true)} aria-label="Escanear con la cámara" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line bg-surface2 text-ink">
            <Camera size={18} aria-hidden />
          </button>
        </div>

        <div className="min-h-[200px] flex-1 overflow-y-auto px-4 pb-4 pt-3">
          {cargando && (
            <p className="flex items-center gap-2 text-sm text-sub"><Loader2 size={15} className="animate-spin" aria-hidden /> Buscando…</p>
          )}
          {error && <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">{error}</p>}
          {!cargando && !error && q.trim().length >= 2 && filas.length === 0 && (
            <p className="text-sm text-sub">No se encontró ningún artículo con «{q.trim()}».</p>
          )}
          {!cargando && q.trim().length < 2 && (
            <p className="text-sm text-sub">Escribí al menos 2 letras o escaneá una etiqueta. Muestra el stock MITO por color y talle y dónde está en el depósito.</p>
          )}

          {/* Varios artículos: elegir uno */}
          {!elegido && articulos.length > 1 && (
            <ul className="divide-y divide-line/60 overflow-hidden rounded-2xl border border-line bg-surface">
              {articulos.slice(0, 40).map((a) => (
                <li key={a.id}>
                  <button type="button" onClick={() => setSel(a.id)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-surface2">
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-ink">{a.id}</span>
                      <span className="block truncate text-xs text-sub">{a.nombre}</span>
                    </span>
                    <span className={`shrink-0 text-xs font-bold tabular-nums ${a.stock > 0 ? 'text-sky-300' : 'text-sub'}`}>{a.stock} u.</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {elegido && delArt.length > 0 && (
            <div className="space-y-3">
              {articulos.length > 1 && (
                <button type="button" onClick={() => setSel(null)} className="text-xs font-semibold text-violet-300 hover:underline">
                  ← Ver los {articulos.length} artículos encontrados
                </button>
              )}
              <div className="rounded-2xl border border-line bg-surface p-3">
                <p className="font-display text-base font-bold text-ink">{elegido}</p>
                <p className="text-xs text-sub">{resumen.nombre}</p>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-bold">
                  <span className="rounded-full border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-sky-300">Stock MITO {resumen.stock}</span>
                  <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-amber-300">En pedidos {resumen.pedido}</span>
                  {resumen.grupo && <span className="rounded-full border border-violet-500/40 bg-violet-500/10 px-2 py-0.5 text-violet-200">{resumen.grupo}</span>}
                </div>
              </div>

              <p className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/5 px-3 py-2 text-sm text-sub">
                <MapPin size={15} className="mt-0.5 shrink-0 text-amber-400" aria-hidden />
                {resumen.ubicaciones.length > 0
                  ? <span>Ubicación en el depósito: <b className="text-amber-300">{resumen.ubicaciones.join(' · ')}</b></span>
                  : <span>Sin ubicación en el Mapeo depósito.</span>}
              </p>

              <div className="overflow-x-auto rounded-2xl border border-line bg-surface p-2">
                <table className="w-full border-separate border-spacing-0 text-sm">
                  <thead>
                    <tr>
                      <th className="px-1.5 py-1.5 text-left text-[10.5px] font-semibold uppercase tracking-wide text-sub">Color</th>
                      {grilla.talles.map((t) => (
                        <th key={t} className="px-1.5 py-1.5 text-center text-[10.5px] font-semibold uppercase tracking-wide text-sub">{t}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {grilla.colores.map((c) => (
                      <tr key={c.etiqueta}>
                        <td className="whitespace-nowrap border-t border-line px-1.5 py-1.5 text-xs font-bold text-ink">{c.etiqueta}</td>
                        {grilla.talles.map((t) => {
                          const n = c.celdas.get(t)
                          const hi = esMarca(c.codigo, t)
                          return (
                            <td
                              key={t}
                              className={`border-t border-line px-1.5 py-1.5 text-center tabular-nums ${
                                hi ? 'rounded-md bg-violet-500/25 font-bold text-white' : n ? 'font-bold text-sky-300' : 'text-sub/50'
                              }`}
                            >
                              {n === undefined ? '–' : n}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="px-1 pt-2 text-[11px] text-sub">Stock MITO disponible. Lo que se consulta acá no suma a ningún armado.</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>

      {camara && (
        <ScannerCamara
          onLectura={(t) => {
            setCamara(false)
            escribir(t)
          }}
          onCerrar={() => setCamara(false)}
        />
      )}
    </>
  )
}

/** Botón «F12 Consulta» (Mi repo y armado) */
export function BotonConsultaF12({ onClick, chico = false }: { onClick: () => void; chico?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Consultar un artículo (F12)"
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-violet-500/45 bg-violet-500/10 font-bold text-violet-200 transition hover:bg-violet-500/20 ${
        chico ? 'h-9 px-2.5 text-xs' : 'h-10 px-3 text-sm'
      }`}
    >
      <PackageSearch size={chico ? 14 : 16} aria-hidden /> {chico ? 'F12' : 'F12 Consulta'}
    </button>
  )
}
