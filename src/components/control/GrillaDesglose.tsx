import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Loader2, Plus, Search, X } from 'lucide-react'
import { compararTalles } from '@/lib/ordenPiso'
import {
  coloresDragon,
  CURVAS_RAPIDAS,
  esSinColor,
  esSinTalle,
  MOTIVOS_DIFERENCIA,
  n0,
  nombreTalle,
  tallesDragon,
  talleRango,
  type Desglose,
  type ItemMaestro,
  type LineaControl,
} from '@/lib/controlFisico'

/** Lo que se guarda: el desglose de cada renglón del picking del grupo */
export interface DesglosePorLinea {
  linea: LineaControl
  desglose: Desglose[]
  motivo: string | null
}

/**
 * Desglose de un artículo en color × talle (siempre se desglosa).
 * Recibe todos los renglones del mismo artículo (y OC) que vienen sin color o sin talle:
 *  - color 00 con talles (3.5, 4.5, 6…): las columnas son ESOS talles, cada una con lo
 *    que dice el picking, y se agregan los colores.
 *  - color con talle U: las filas son esos colores y se agregan los talles.
 *  - 00 / U: se agregan colores y talles.
 * Colores y talles solo de los maestros de Dragon Indo. Cada celda se guarda en el
 * renglón del picking que le corresponde (el picking no cambia).
 */
export default function GrillaDesglose({
  lineas,
  onVolver,
  onGuardar,
}: {
  lineas: LineaControl[]
  onVolver: () => void
  onGuardar: (items: DesglosePorLinea[]) => Promise<void>
}) {
  const primera = lineas[0]
  // Una dimensión queda fija cuando TODOS los renglones la traen detallada
  const talleFijo = lineas.every((l) => !esSinTalle(l.talle))
  const colorFijo = !talleFijo && lineas.every((l) => !esSinColor(l.color))
  const pickingTotal = lineas.reduce((s, l) => s + l.picking, 0)

  /** Renglón del picking al que va una celda */
  const lineaDe = (color: string, talle: string): LineaControl | undefined =>
    talleFijo ? lineas.find((l) => l.talle === talle) : colorFijo ? lineas.find((l) => l.color === color) : primera

  const [colores, setColores] = useState<ItemMaestro[]>(() => {
    if (colorFijo) return lineas.map((l) => ({ codigo: l.color, descripcion: '' }))
    const vistos = new Map<string, ItemMaestro>()
    for (const l of lineas) for (const d of l.desglose ?? []) if (!vistos.has(d.color)) vistos.set(d.color, { codigo: d.color, descripcion: d.color_desc ?? '' })
    return [...vistos.values()]
  })
  const [talles, setTalles] = useState<string[]>(() => {
    if (talleFijo) return [...new Set(lineas.map((l) => l.talle))].sort(compararTalles)
    return [...new Set(lineas.flatMap((l) => (l.desglose ?? []).map((d) => d.talle)))].sort(compararTalles)
  })
  const [cant, setCant] = useState<Record<string, string>>(() => {
    const m: Record<string, string> = {}
    for (const l of lineas) for (const d of l.desglose ?? []) m[`${d.color}|${d.talle}`] = String(d.cantidad)
    return m
  })
  const [motivo, setMotivo] = useState(lineas.find((l) => l.motivo)?.motivo ?? '')
  const [buscar, setBuscar] = useState<'color' | 'talle' | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [maestroColores, setMaestroColores] = useState<ItemMaestro[]>([])
  const [maestroTalles, setMaestroTalles] = useState<ItemMaestro[]>([])
  const [errMaestro, setErrMaestro] = useState<string | null>(null)
  const [intento, setIntento] = useState(0)
  useEffect(() => {
    let vivo = true
    setErrMaestro(null)
    Promise.all([coloresDragon(intento > 0), tallesDragon(intento > 0)])
      .then(([c, t]) => { if (vivo) { setMaestroColores(c); setMaestroTalles(t) } })
      .catch((e: Error) => { if (vivo) setErrMaestro(e.message) })
    return () => { vivo = false }
  }, [intento])
  const descColor = (cod: string, fallback: string) => fallback || maestroColores.find((c) => c.codigo === cod)?.descripcion || ''

  const valor = (c: string, t: string) => {
    const v = parseInt(cant[`${c}|${t}`] ?? '', 10)
    return Number.isFinite(v) && v > 0 ? v : 0
  }
  const total = colores.reduce((s, c) => s + talles.reduce((s2, t) => s2 + valor(c.codigo, t), 0), 0)

  /** Lo repartido en cada renglón del picking */
  const porLinea = useMemo(() => {
    const m = new Map<LineaControl, number>()
    for (const l of lineas) m.set(l, 0)
    for (const c of colores) for (const t of talles) {
      const l = lineaDe(c.codigo, t)
      if (l) m.set(l, (m.get(l) ?? 0) + valor(c.codigo, t))
    }
    return m
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cant, colores, talles, lineas])
  const cortas = lineas.filter((l) => (porLinea.get(l) ?? 0) < l.picking)
  const falta = cortas.reduce((s, l) => s + l.picking - (porLinea.get(l) ?? 0), 0)
  const sobra = lineas.reduce((s, l) => s + Math.max(0, (porLinea.get(l) ?? 0) - l.picking), 0)
  const pideMotivo = cortas.length > 0

  function agregarColor(item: ItemMaestro) {
    if (!colores.some((c) => c.codigo === item.codigo)) setColores((cs) => [...cs, item])
    setBuscar(null)
  }
  function agregarTalles(lista: string[]) {
    setTalles((ts) => [...new Set([...ts, ...lista])].sort(compararTalles))
  }
  function quitarColor(cod: string) {
    if (colorFijo) return
    setColores((cs) => cs.filter((c) => c.codigo !== cod))
    setCant((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !k.startsWith(`${cod}|`))))
  }
  function quitarTalle(t: string) {
    if (talleFijo) return
    setTalles((ts) => ts.filter((x) => x !== t))
    setCant((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !k.endsWith(`|${t}`))))
  }

  async function guardar() {
    setError(null)
    if (pideMotivo && !motivo) { setError(`Faltan ${n0.format(falta)} u.: elegí el motivo.`); return }
    const items: DesglosePorLinea[] = lineas.map((l) => ({ linea: l, desglose: [], motivo: (porLinea.get(l) ?? 0) < l.picking ? motivo : null }))
    for (const c of colores) {
      for (const t of talles) {
        const v = valor(c.codigo, t)
        const l = lineaDe(c.codigo, t)
        if (v > 0 && l) items.find((x) => x.linea === l)!.desglose.push({ color: c.codigo, color_desc: descColor(c.codigo, c.descripcion) || null, talle: t, cantidad: v })
      }
    }
    setGuardando(true)
    try {
      await onGuardar(items)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setGuardando(false)
    }
  }

  const tallesDisponibles = new Set(maestroTalles.map((t) => t.codigo))
  const barra = total < pickingTotal ? 'bg-violet-500' : total === pickingTotal && !sobra ? 'bg-emerald-500' : 'bg-lime-400'
  const tono = (hecho: number, meta: number) => (hecho === meta ? 'text-emerald-400' : hecho < meta ? 'text-red-400' : 'text-lime-300')

  return (
    <div className="space-y-3 pb-4">
      <button type="button" onClick={onVolver} className="inline-flex items-center gap-1.5 text-sm font-medium text-sub hover:text-ink">
        <ArrowLeft size={15} aria-hidden /> Renglones del picking
      </button>
      <div>
        <h2 className="flex flex-wrap items-center gap-2 font-display text-xl font-bold text-ink">
          {primera.articulo}
          <span className="rounded-md border border-dashed border-violet-500/50 bg-violet-500/10 px-1.5 text-xs font-bold text-violet-400">
            {talleFijo ? `color ${primera.color || '—'}` : colorFijo ? `talle ${primera.talle || '—'}` : `${primera.color || '—'} · ${primera.talle || '—'}`}
          </span>
        </h2>
        <p className="text-sm text-sub">
          {primera.descripcion || '—'}{primera.numero ? ` · OC ${primera.numero}` : ''} · el picking dice <b className="text-ink">{n0.format(pickingTotal)} u.</b>
        </p>
        <p className="mt-2 text-sm font-semibold text-ink">
          {talleFijo
            ? 'Ya vienen los talles: agregá los colores y cargá cuántas hay de cada uno'
            : colorFijo
              ? 'Ya vienen los colores: agregá los talles y cargá cuántas hay de cada uno'
              : 'Cargá cuántas hay de cada color y talle'}
        </p>
      </div>

      {errMaestro && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-2 text-sm text-red-500">
          No se pudieron traer los colores y talles de Dragon: {errMaestro}{' '}
          <button type="button" onClick={() => setIntento((n) => n + 1)} className="font-semibold underline">Reintentar</button>
        </div>
      )}

      {talles.length > 0 && colores.length > 0 ? (
        <div className="overflow-x-auto">
          {/* Talles en filas (se leen más grandes en el celular) y colores en columnas */}
          <table className="w-full table-fixed border-separate border-spacing-1.5 text-sm">
            <thead>
              <tr>
                <th className="w-16" />
                {colores.map((c) => {
                  const l = colorFijo ? lineas.find((x) => x.color === c.codigo) : undefined
                  return (
                    <th key={c.codigo} className="min-w-[4rem] text-center text-sm font-bold text-sky-400">
                      <span className="inline-flex items-center gap-0.5">
                        {c.codigo}
                        {!colorFijo && (
                          <button type="button" onClick={() => quitarColor(c.codigo)} className="text-sub hover:text-red-400" aria-label={`Quitar color ${c.codigo}`}>
                            <X size={13} aria-hidden />
                          </button>
                        )}
                      </span>
                      <span className="block truncate text-[10.5px] font-semibold text-sub">{descColor(c.codigo, c.descripcion)}</span>
                      {l && <span className="block text-[10px] font-medium text-sub">de {l.picking}</span>}
                    </th>
                  )
                })}
                <th className="w-11 text-center text-xs text-sub">Tot.</th>
              </tr>
            </thead>
            <tbody>
              {talles.map((t) => {
                const l = talleFijo ? lineas.find((x) => x.talle === t) : undefined
                const fila = colores.reduce((s, c) => s + valor(c.codigo, t), 0)
                return (
                  <tr key={t}>
                    <th className="pl-1 text-left font-display text-lg font-bold text-violet-400">
                      <span className="inline-flex items-center gap-0.5">
                        {nombreTalle(t)}
                        {!talleFijo && (
                          <button type="button" onClick={() => quitarTalle(t)} className="text-sub hover:text-red-400" aria-label={`Quitar talle ${t}`}>
                            <X size={13} aria-hidden />
                          </button>
                        )}
                      </span>
                      {l && <span className="block text-[10px] font-medium text-sub">de {l.picking}</span>}
                    </th>
                    {colores.map((c) => {
                      const k = `${c.codigo}|${t}`
                      const lleno = valor(c.codigo, t) > 0
                      return (
                        <td key={c.codigo}>
                          <input
                            inputMode="numeric"
                            pattern="[0-9]*"
                            value={cant[k] ?? ''}
                            onChange={(e) => setCant((m) => ({ ...m, [k]: e.target.value.replace(/\D/g, '').slice(0, 5) }))}
                            aria-label={`Cantidad talle ${t} color ${c.codigo}`}
                            className={`h-[3.25rem] w-full rounded-2xl border text-center text-xl font-bold text-ink outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/30 ${lleno ? 'border-sky-500/50 bg-sky-500/10' : 'border-line bg-surface2'}`}
                          />
                        </td>
                      )
                    })}
                    <td className={`text-center text-base font-bold tabular-nums ${l ? tono(fila, l.picking) : 'text-sub'}`}>{fila}</td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr>
                <th className="pl-1 text-left text-xs text-sub">Tot.</th>
                {colores.map((c) => {
                  const col = talles.reduce((s, t) => s + valor(c.codigo, t), 0)
                  const l = colorFijo ? lineas.find((x) => x.color === c.codigo) : undefined
                  return <td key={c.codigo} className={`text-center text-base font-bold tabular-nums ${l ? tono(col, l.picking) : 'text-sub'}`}>{col}</td>
                })}
                <td className="text-center text-base font-bold tabular-nums text-ink">{total}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-sub">
          {colores.length === 0 ? 'Agregá los colores que hay en el piso' : 'Agregá los talles'}
          {talleFijo && colores.length === 0 && (
            <span className="mt-2 flex flex-wrap justify-center gap-1.5">
              {talles.map((t) => (
                <span key={t} className="rounded-lg bg-violet-500/15 px-2 py-0.5 text-sm font-bold text-violet-400">
                  {nombreTalle(t)} <span className="text-xs font-medium text-sub">de {lineas.find((x) => x.talle === t)?.picking ?? 0}</span>
                </span>
              ))}
            </span>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {!colorFijo && (
          <button type="button" onClick={() => setBuscar('color')} className="inline-flex items-center gap-1 rounded-xl border border-dashed border-sky-500/60 px-3 py-2 text-sm font-semibold text-sky-400">
            <Plus size={15} aria-hidden /> Color de Dragon
          </button>
        )}
        {!talleFijo && (
          <button type="button" onClick={() => setBuscar('talle')} className="inline-flex items-center gap-1 rounded-xl border border-dashed border-violet-500/60 px-3 py-2 text-sm font-semibold text-violet-400">
            <Plus size={15} aria-hidden /> Talle de Dragon
          </button>
        )}
      </div>
      {!talleFijo && (
        <div className="flex flex-wrap gap-1.5">
          {CURVAS_RAPIDAS.map((cv) => {
            const ok = cv.talles.filter((t) => !maestroTalles.length || tallesDisponibles.has(t))
            return (
              <button key={cv.nombre} type="button" onClick={() => agregarTalles(ok)} disabled={!ok.length}
                className="rounded-lg border border-line bg-surface2 px-2.5 py-1 text-xs font-semibold text-sub hover:text-ink disabled:opacity-40">
                {cv.nombre}
              </button>
            )
          })}
        </div>
      )}
      {!talleFijo && <RangoDeTalles maestro={maestroTalles} onAgregar={agregarTalles} />}

      <div className="sticky bottom-2 space-y-2 rounded-2xl border border-line bg-surface p-3 shadow-soft">
        <div className="flex items-center justify-between text-sm">
          <span className="text-sub">Repartido</span>
          <b className="font-display text-lg tabular-nums text-ink">{n0.format(total)} / {n0.format(pickingTotal)}</b>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-line">
          <div className={`h-full ${barra}`} style={{ width: `${Math.min(100, pickingTotal ? (total / pickingTotal) * 100 : 100)}%` }} />
        </div>
        {pideMotivo && (
          <div className="space-y-1.5 rounded-xl border border-dashed border-violet-500/50 bg-violet-500/10 p-2 text-xs text-violet-300">
            <p>
              Faltan repartir <b>{n0.format(falta)}</b>
              {lineas.length > 1 && <> ({cortas.map((l) => `${talleFijo ? l.talle : l.color}: ${l.picking - (porLinea.get(l) ?? 0)}`).join(' · ')})</>}
              . Si físicamente no están, elegí el motivo:
            </p>
            <select value={motivo} onChange={(e) => setMotivo(e.target.value)} className="h-9 w-full rounded-lg border border-line bg-surface2 px-2 text-sm text-ink">
              <option value="">Motivo…</option>
              {MOTIVOS_DIFERENCIA.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
        )}
        {!pideMotivo && !sobra && total > 0 && (
          <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2 text-xs font-semibold text-emerald-400">✓ Coincide con el picking.</p>
        )}
        {sobra > 0 && (
          <p className="rounded-xl border border-lime-400/40 bg-lime-400/10 p-2 text-xs text-lime-300">
            Contaste <b>{n0.format(sobra)}</b> de más que el picking. Se guarda y queda como diferencia.
          </p>
        )}
        {error && <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-2 text-xs text-red-400">{error}</p>}
        <button type="button" onClick={() => void guardar()} disabled={guardando}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-60">
          {guardando && <Loader2 size={16} className="animate-spin" aria-hidden />} Guardar desglose
        </button>
      </div>

      {buscar && (
        <BuscadorMaestro
          titulo={buscar === 'color' ? 'Agregar color' : 'Agregar talle'}
          items={buscar === 'color' ? maestroColores : maestroTalles}
          error={errMaestro}
          yaElegidos={new Set(buscar === 'color' ? colores.map((c) => c.codigo) : talles)}
          onElegir={(it) => (buscar === 'color' ? agregarColor(it) : (agregarTalles([it.codigo]), setBuscar(null)))}
          onCerrar={() => setBuscar(null)}
        />
      )}
    </div>
  )
}

export function BuscadorMaestro({
  titulo,
  items,
  yaElegidos,
  onElegir,
  onCerrar,
  error,
}: {
  titulo: string
  items: ItemMaestro[]
  error: string | null
  yaElegidos: Set<string>
  onElegir: (it: ItemMaestro) => void
  onCerrar: () => void
}) {
  const [q, setQ] = useState('')
  const filtrados = useMemo(() => {
    const t = q.trim().toUpperCase()
    if (!t) return items.slice(0, 60)
    const palabras = t.split(/\s+/)
    const cumple = items.filter((it) => palabras.every((p) => `${it.codigo} ${it.descripcion}`.toUpperCase().includes(p)))
    // primero el código exacto, después los que empiezan igual
    return cumple
      .sort((a, b) => Number(b.codigo === t) - Number(a.codigo === t) || Number(b.codigo.startsWith(t)) - Number(a.codigo.startsWith(t)))
      .slice(0, 80)
  }, [q, items])

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onCerrar}>
      <div className="flex max-h-[85vh] w-full max-w-md flex-col rounded-t-2xl border border-line bg-surface p-3 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-ink">{titulo}</h3>
          <button type="button" onClick={onCerrar} className="p-1 text-sub hover:text-ink" aria-label="Cerrar"><X size={18} aria-hidden /></button>
        </div>
        <div className="relative mb-2">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sub" aria-hidden />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Código o nombre (ej. 06, verde)"
            className="h-11 w-full rounded-xl border border-line bg-surface2 pl-9 pr-3 text-sm text-ink outline-none focus:border-orange-500" />
        </div>
        <p className="mb-1 text-xs text-sub">{items.length ? `${n0.format(items.length)} en Dragon Indo` : error ? `No se pudo traer de Dragon: ${error}` : 'Cargando de Dragon…'}</p>
        <ul className="min-h-0 flex-1 divide-y divide-line/50 overflow-y-auto">
          {filtrados.map((it) => {
            const ya = yaElegidos.has(it.codigo)
            return (
              <li key={it.codigo}>
                <button type="button" disabled={ya} onClick={() => onElegir(it)}
                  className="flex w-full items-center gap-2 px-1 py-2.5 text-left text-sm text-ink hover:bg-surface2 disabled:opacity-40">
                  <span className="min-w-[2.5rem] rounded bg-sky-500/15 px-1.5 text-center text-xs font-bold text-sky-400">{it.codigo}</span>
                  <span className="flex-1 truncate">{it.descripcion && it.descripcion !== it.codigo ? it.descripcion : ''}</span>
                  <span className="text-xs font-semibold text-emerald-400">{ya ? 'Ya está' : 'Agregar'}</span>
                </button>
              </li>
            )
          })}
          {!filtrados.length && items.length > 0 && <li className="px-1 py-6 text-center text-sm text-sub">No está en Dragon. Pedile a Compras que lo dé de alta.</li>}
        </ul>
      </div>
    </div>
  )
}

/**
 * Talles «desde → hasta»: S a 4XL, 35 a 44, 3 a 12… Si el rango es de números
 * pregunta si se agregan también los medios (3.5, 4.5…). Solo talles de Dragon.
 */
export function RangoDeTalles({ maestro, onAgregar }: { maestro: ItemMaestro[]; onAgregar: (talles: string[]) => void }) {
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [pregunta, setPregunta] = useState<{ enteros: string[]; conMedios: string[]; ejemplo: string; faltanEnteros: string[]; faltanConMedios: string[] } | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  function cerrar(talles: string[], noEstan: string[]) {
    onAgregar(talles)
    setPregunta(null)
    setAviso(
      `Agregados: ${talles.join(', ') || 'ninguno'}` +
        (noEstan.length ? ` · No están en Dragon (no se agregan): ${noEstan.join(', ')}` : ''),
    )
  }

  function agregar() {
    setAviso(null)
    if (!maestro.length) { setAviso('Todavía no llegaron los talles de Dragon'); return }
    const sin = talleRango(desde, hasta, maestro, false)
    if (sin.error) { setAviso(sin.error); return }
    if (sin.numerico) {
      const con = talleRango(desde, hasta, maestro, true)
      const medios = con.talles.filter((t) => !sin.talles.includes(t))
      if (medios.length) {
        setPregunta({ enteros: sin.talles, conMedios: con.talles, ejemplo: medios.slice(0, 3).join(', '), faltanEnteros: sin.noEstan, faltanConMedios: con.noEstan })
        return
      }
    }
    cerrar(sin.talles, sin.noEstan)
  }

  const campo = 'h-9 w-16 rounded-lg border border-line bg-surface2 text-center text-sm font-bold uppercase text-ink outline-none focus:border-violet-500'
  return (
    <div className="space-y-1.5 rounded-xl border border-line bg-surface p-2">
      <p className="text-xs font-semibold text-sub">Rango de talles</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-sub">del</span>
        <input value={desde} onChange={(e) => { setDesde(e.target.value.slice(0, 6)); setPregunta(null) }} placeholder="S" aria-label="Talle desde" className={campo} />
        <span className="text-xs text-sub">al</span>
        <input value={hasta} onChange={(e) => { setHasta(e.target.value.slice(0, 6)); setPregunta(null) }} placeholder="4XL" aria-label="Talle hasta" className={campo} />
        <button type="button" onClick={agregar} disabled={!desde.trim() || !hasta.trim()}
          className="h-9 rounded-lg bg-violet-600 px-3 text-xs font-bold text-white disabled:opacity-40">
          Agregar
        </button>
      </div>
      <p className="text-[11px] text-sub">Ej.: S al 4XL · 35 al 44 · 3 al 12</p>
      {pregunta && (
        <div className="space-y-1.5 rounded-lg border border-violet-500/40 bg-violet-500/10 p-2 text-xs text-violet-200">
          <p>¿Agregás también los medios talles? (ej. {pregunta.ejemplo})</p>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => cerrar(pregunta.conMedios, pregunta.faltanConMedios)} className="flex-1 rounded-lg bg-violet-600 py-1.5 font-bold text-white">Sí, con medios</button>
            <button type="button" onClick={() => cerrar(pregunta.enteros, pregunta.faltanEnteros)} className="flex-1 rounded-lg border border-line py-1.5 font-bold text-ink">No, solo enteros</button>
          </div>
        </div>
      )}
      {aviso && <p className="text-[11px] text-sub">{aviso}</p>}
    </div>
  )
}
