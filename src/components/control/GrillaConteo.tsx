import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Loader2, Plus, X } from 'lucide-react'
import { compararTalles } from '@/lib/ordenPiso'
import {
  coloresDragon,
  CURVAS_RAPIDAS,
  esExtra,
  MOTIVOS_DIFERENCIA,
  n0,
  nombreTalle,
  tallesDragon,
  type ExtraConteo,
  type ItemMaestro,
  type LineaControl,
} from '@/lib/controlFisico'
import { BuscadorMaestro, RangoDeTalles } from '@/components/control/GrillaDesglose'

/** Lo que se guarda de cada renglón del picking del artículo */
export interface ConteoPorLinea {
  linea: LineaControl
  /** null = casilla vacía (sin contar) */
  contado: number | null
  motivo: string | null
}

const celda = (color: string, talle: string) => `${color}|${talle}`
const ordenColor = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true })
/** Mismas cantidades sin importar el orden (ej. 4, 4, 2, 4 y 4, 2, 4, 4) */
const mismasCantidades = (a: number[], b: number[]) =>
  a.length >= 2 && a.length === b.length && [...a].sort((x, y) => x - y).every((v, i) => v === [...b].sort((x, y) => x - y)[i])

/** Colores (filas) y talles (columnas) de los renglones de un artículo, ordenados */
export function ejesArticulo(lineas: LineaControl[]) {
  const colores = [...new Set(lineas.map((l) => l.color))].sort(ordenColor)
  const talles = [...new Set(lineas.map((l) => l.talle))].sort(compararTalles)
  const porCelda = new Map(lineas.map((l) => [celda(l.color, l.talle), l]))
  return { colores, talles, porCelda }
}

/**
 * Conteo de un artículo que ya viene con color y talle en el picking:
 * una grilla color × talle con lo que dice el picking en cada celda.
 * Se cambia solo lo que no coincide; cada celda se guarda en su renglón.
 * Si en el piso aparece otro color o talle se agrega (de los maestros de Dragon):
 * esas casillas no son del picking y quedan como sobrante.
 */
export default function GrillaConteo({
  lineas,
  onVolver,
  onGuardar,
}: {
  lineas: LineaControl[]
  onVolver: () => void
  onGuardar: (items: ConteoPorLinea[], extras: ExtraConteo[]) => Promise<void>
}) {
  const delPicking = useMemo(() => lineas.filter((l) => !esExtra(l)), [lineas])
  const primera = delPicking[0] ?? lineas[0]
  const porCelda = useMemo(() => new Map(delPicking.map((l) => [celda(l.color, l.talle), l])), [delPicking])
  const pickingTotal = delPicking.reduce((s, l) => s + l.picking, 0)
  const colPicking = useMemo(() => new Set(delPicking.map((l) => l.color)), [delPicking])
  const talPicking = useMemo(() => new Set(delPicking.map((l) => l.talle)), [delPicking])

  const [colores, setColores] = useState<string[]>(() => [...new Set(lineas.map((l) => l.color))].sort(ordenColor))
  const [talles, setTalles] = useState<string[]>(() => [...new Set(lineas.map((l) => l.talle))].sort(compararTalles))
  const [cant, setCant] = useState<Record<string, string>>(() => {
    const m: Record<string, string> = {}
    for (const l of lineas) if (l.contado != null) m[celda(l.color, l.talle)] = String(l.contado)
    return m
  })
  const [motivo, setMotivo] = useState(delPicking.find((l) => l.motivo)?.motivo ?? '')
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
  const descColor = (cod: string) => maestroColores.find((c) => c.codigo === cod)?.descripcion ?? ''

  const num = (k: string) => {
    const v = parseInt(cant[k] ?? '', 10)
    return Number.isFinite(v) && v >= 0 ? v : 0
  }
  /** Lo cargado en la casilla de un renglón del picking; null = vacía (sin contar) */
  const cargado = (l: LineaControl): number | null => {
    const v = parseInt(cant[celda(l.color, l.talle)] ?? '', 10)
    return Number.isFinite(v) && v >= 0 ? v : null
  }
  const valor = (l: LineaControl) => cargado(l) ?? 0
  const vacias = delPicking.filter((l) => cargado(l) == null)
  /** Casillas fuera del picking con algo cargado */
  const extras = colores.flatMap((c) => talles.filter((t) => !porCelda.has(celda(c, t)) && num(celda(c, t)) > 0).map((t) => ({ c, t, n: num(celda(c, t)) })))
  const totalExtras = extras.reduce((s, x) => s + x.n, 0)
  const total = delPicking.reduce((s, l) => s + valor(l), 0) + totalExtras
  const cortas = delPicking.filter((l) => cargado(l) != null && valor(l) < l.picking)
  const falta = cortas.reduce((s, l) => s + l.picking - valor(l), 0)
  const sobra = delPicking.reduce((s, l) => s + Math.max(0, valor(l) - l.picking), 0) + totalExtras
  const pideMotivo = cortas.length > 0
  /*
   * Agregado que repite lo ya contado (04/12, ADIDAS 015400547273): el operario
   * volvió a cargar las mismas prendas con el talle de la etiqueta (XS/S/M/L → 28/32/36/38)
   * o con el color del artículo vecino. Si las cantidades nuevas son iguales a las de
   * un color o talle del picking (o a todo lo contado), se pide confirmar antes de guardar.
   */
  const repetido = (() => {
    if (extras.length < 2) return null
    const contadas = (f: (l: LineaControl) => boolean) => delPicking.filter((l) => f(l) && valor(l) > 0).map(valor)
    const grupos: { nombre: string; cants: number[] }[] = [{ nombre: 'lo agregado', cants: extras.map((x) => x.n) }]
    for (const c of colores) if (!colPicking.has(c)) grupos.push({ nombre: `el color ${c}`, cants: extras.filter((x) => x.c === c).map((x) => x.n) })
    for (const t of talles) if (!talPicking.has(t)) grupos.push({ nombre: `el talle ${nombreTalle(t)}`, cants: extras.filter((x) => x.t === t).map((x) => x.n) })
    const refs: { nombre: string; cants: number[] }[] = [{ nombre: 'lo contado del picking', cants: contadas(() => true) }]
    for (const c of colPicking) refs.push({ nombre: `el color ${c}`, cants: contadas((l) => l.color === c) })
    for (const t of talPicking) refs.push({ nombre: `el talle ${nombreTalle(t)}`, cants: contadas((l) => l.talle === t) })
    for (const g of grupos) for (const r of refs) if (mismasCantidades(g.cants, r.cants)) return { nuevo: g.nombre, igual: r.nombre }
    return null
  })()
  const [confirmaRepetido, setConfirmaRepetido] = useState(false)
  const tono = (hecho: number, meta: number) => (hecho === meta ? 'text-emerald-400' : hecho < meta ? 'text-red-400' : 'text-lime-300')
  const metaDe = (c: string | null, t: string | null) =>
    delPicking.filter((l) => (c == null || l.color === c) && (t == null || l.talle === t)).reduce((s, l) => s + l.picking, 0)
  const sumaDe = (c: string | null, t: string | null) =>
    (c == null ? colores : [c]).reduce((s, cc) => s + (t == null ? talles : [t]).reduce((s2, tt) => s2 + num(celda(cc, tt)), 0), 0)

  function agregarColor(item: ItemMaestro) {
    setColores((cs) => (cs.includes(item.codigo) ? cs : [...cs, item.codigo]))
    setBuscar(null)
  }
  function agregarTalles(lista: string[]) {
    setTalles((ts) => [...new Set([...ts, ...lista])].sort(compararTalles))
  }
  function quitarColor(c: string) {
    if (colPicking.has(c)) return
    setColores((cs) => cs.filter((x) => x !== c))
    setCant((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !k.startsWith(`${c}|`))))
  }
  function quitarTalle(t: string) {
    if (talPicking.has(t)) return
    setTalles((ts) => ts.filter((x) => x !== t))
    setCant((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !k.endsWith(`|${t}`))))
  }

  async function guardar() {
    setError(null)
    if (pideMotivo && !motivo) { setError(`Faltan ${n0.format(falta)} u.: elegí el motivo.`); return }
    if (repetido && !confirmaRepetido) { setError('Revisá el aviso amarillo: lo agregado repite lo ya contado.'); return }
    setGuardando(true)
    try {
      await onGuardar(
        // las vacías no se guardan (quedan sin contar); si antes tenían algo, se saca
        delPicking
          .filter((l) => cargado(l) != null || l.contado != null)
          .map((l) => ({ linea: l, contado: cargado(l), motivo: cargado(l) != null && valor(l) < l.picking ? motivo : null })),
        extras.map((x) => ({ color: x.c, color_desc: descColor(x.c) || null, talle: x.t, cantidad: x.n })),
      )
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setGuardando(false)
    }
  }

  const tallesDisponibles = new Set(maestroTalles.map((t) => t.codigo))

  return (
    <div className="space-y-3 pb-4">
      <button type="button" onClick={onVolver} className="inline-flex items-center gap-1.5 text-sm font-medium text-sub hover:text-ink">
        <ArrowLeft size={15} aria-hidden /> Renglones del picking
      </button>
      <div>
        <h2 className="font-display text-xl font-bold text-ink">{primera.articulo}</h2>
        <p className="text-sm text-sub">
          {primera.descripcion || '—'}{primera.numero ? ` · OC ${primera.numero}` : ''} · el picking dice <b className="text-ink">{n0.format(pickingTotal)} u.</b>
        </p>
        <p className="mt-2 text-sm font-semibold text-ink">Cargá lo que hay de cada talle y color (abajo de cada casilla dice lo del picking). Si hay otro color o talle, agregalo abajo.</p>
      </div>

      {errMaestro && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-2 text-sm text-red-500">
          No se pudieron traer los colores y talles de Dragon: {errMaestro}{' '}
          <button type="button" onClick={() => setIntento((n) => n + 1)} className="font-semibold underline">Reintentar</button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full table-fixed border-separate border-spacing-1.5 text-sm">
          <thead>
            <tr>
              <th className="w-14" />
              {colores.map((c) => (
                <th key={c} className={`min-w-[4rem] text-center text-sm font-bold ${colPicking.has(c) ? 'text-sky-400' : 'text-lime-300'}`}>
                  <span className="inline-flex items-center gap-0.5">
                    {c}
                    {!colPicking.has(c) && (
                      <button type="button" onClick={() => quitarColor(c)} className="text-sub hover:text-red-400" aria-label={`Quitar color ${c}`}>
                        <X size={13} aria-hidden />
                      </button>
                    )}
                  </span>
                  <span className="block truncate text-[10.5px] font-semibold text-sub">{descColor(c)}{!colPicking.has(c) ? ' · nuevo' : ''}</span>
                </th>
              ))}
              <th className="w-11 text-center text-xs text-sub">Tot.</th>
            </tr>
          </thead>
          <tbody>
            {talles.map((t) => (
              <tr key={t}>
                <th className={`pl-1 text-left font-display text-lg font-bold ${talPicking.has(t) ? 'text-violet-400' : 'text-lime-300'}`}>
                  <span className="inline-flex items-center gap-0.5">
                    {nombreTalle(t)}
                    {!talPicking.has(t) && (
                      <button type="button" onClick={() => quitarTalle(t)} className="text-sub hover:text-red-400" aria-label={`Quitar talle ${t}`}>
                        <X size={13} aria-hidden />
                      </button>
                    )}
                  </span>
                  {!talPicking.has(t) && <span className="block text-[10.5px] font-semibold text-sub">nuevo</span>}
                </th>
                {colores.map((c) => {
                  const k = celda(c, t)
                  const l = porCelda.get(k)
                  const lleno = (cant[k] ?? '') !== ''
                  const v = num(k)
                  const cls = !lleno
                    ? l ? 'border-line bg-surface2 text-ink' : 'border-dashed border-line bg-transparent text-ink'
                    : l
                      ? v === l.picking ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300' : v < l.picking ? 'border-red-500/60 bg-red-500/10 text-red-300' : 'border-lime-400/60 bg-lime-400/10 text-lime-300'
                      : v > 0 ? 'border-lime-400/60 bg-lime-400/10 text-lime-300' : 'border-line bg-surface2 text-ink'
                  return (
                    <td key={c}>
                      <div className="relative">
                        <input
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={cant[k] ?? ''}
                          placeholder={l ? '' : '+'}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setCant((m) => ({ ...m, [k]: e.target.value.replace(/\D/g, '').slice(0, 5) }))}
                          aria-label={`Cantidad talle ${t} color ${c}`}
                          className={`h-[3.25rem] w-full rounded-2xl border pb-2 text-center text-xl font-bold outline-none placeholder:text-sub/50 focus:border-orange-500 focus:ring-2 focus:ring-orange-500/30 ${cls}`}
                        />
                        <span className="pointer-events-none absolute inset-x-0 bottom-1 text-center text-[10px] font-semibold text-sub">{l ? `de ${l.picking}` : 'nuevo'}</span>
                      </div>
                    </td>
                  )
                })}
                <td className={`text-center text-base font-bold tabular-nums ${tono(sumaDe(null, t), metaDe(null, t))}`}>{sumaDe(null, t)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th className="pl-1 text-left text-xs text-sub">Tot.</th>
              {colores.map((c) => (
                <td key={c} className={`text-center text-base font-bold tabular-nums ${tono(sumaDe(c, null), metaDe(c, null))}`}>{sumaDe(c, null)}</td>
              ))}
              <td className={`text-center text-base font-bold tabular-nums ${tono(total, pickingTotal)}`}>{total}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setBuscar('color')} className="inline-flex items-center gap-1 rounded-xl border border-dashed border-sky-500/60 px-3 py-2 text-sm font-semibold text-sky-400">
          <Plus size={15} aria-hidden /> Otro color
        </button>
        <button type="button" onClick={() => setBuscar('talle')} className="inline-flex items-center gap-1 rounded-xl border border-dashed border-violet-500/60 px-3 py-2 text-sm font-semibold text-violet-400">
          <Plus size={15} aria-hidden /> Otro talle
        </button>
      </div>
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
      <RangoDeTalles maestro={maestroTalles} onAgregar={agregarTalles} />

      <div className="sticky bottom-2 space-y-2 rounded-2xl border border-line bg-surface p-3 shadow-soft">
        <div className="flex items-center justify-between text-sm">
          <span className="text-sub">Contado</span>
          <b className={`font-display text-lg tabular-nums ${tono(total, pickingTotal)}`}>{n0.format(total)} / {n0.format(pickingTotal)}</b>
        </div>
        {pideMotivo && (
          <div className="space-y-1.5 rounded-xl border border-red-500/40 bg-red-500/10 p-2 text-xs text-red-300">
            <p>
              Faltan <b>{n0.format(falta)}</b> ({cortas.map((l) => `${l.color} ${nombreTalle(l.talle)}: ${l.picking - valor(l)}`).join(' · ')}). Elegí el motivo:
            </p>
            <select value={motivo} onChange={(e) => setMotivo(e.target.value)} className="h-9 w-full rounded-lg border border-line bg-surface2 px-2 text-sm text-ink">
              <option value="">Motivo…</option>
              {MOTIVOS_DIFERENCIA.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
        )}
        {vacias.length > 0 && (
          <p className="rounded-xl border border-line bg-surface2 p-2 text-xs text-sub">
            Quedan <b className="text-ink">{vacias.length}</b> casilla(s) sin cargar: se guardan como «sin contar».
          </p>
        )}
        {!vacias.length && !pideMotivo && !sobra && (
          <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2 text-xs font-semibold text-emerald-400">✓ Coincide con el picking.</p>
        )}
        {sobra > 0 && (
          <p className="rounded-xl border border-lime-400/40 bg-lime-400/10 p-2 text-xs text-lime-300">
            Sobran <b>{n0.format(sobra)}</b> respecto del picking
            {extras.length > 0 && <> ({extras.map((x) => `${x.c} ${nombreTalle(x.t)}: ${x.n}`).join(' · ')} no están en el picking)</>}
            . Se guarda y queda como diferencia.
          </p>
        )}
        {repetido && (
          <div className="space-y-1.5 rounded-xl border border-amber-500/50 bg-amber-500/10 p-2 text-xs text-amber-300">
            <p>
              <b>¿Lo contaste dos veces?</b> Las cantidades de {repetido.nuevo} son las mismas que las de {repetido.igual}.
              Si son las mismas prendas (por ejemplo, el talle de la etiqueta en vez del de Dragon, o el color del otro artículo), quitá lo agregado con la ✕.
            </p>
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={confirmaRepetido} onChange={(e) => setConfirmaRepetido(e.target.checked)} className="h-4 w-4" />
              No, son otras prendas: sobran de verdad
            </label>
          </div>
        )}
        {error && <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-2 text-xs text-red-400">{error}</p>}
        <button type="button" onClick={() => void guardar()} disabled={guardando}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-60">
          {guardando && <Loader2 size={16} className="animate-spin" aria-hidden />} Guardar conteo
        </button>
      </div>

      {buscar && (
        <BuscadorMaestro
          titulo={buscar === 'color' ? 'Agregar color' : 'Agregar talle'}
          items={buscar === 'color' ? maestroColores : maestroTalles}
          error={errMaestro}
          yaElegidos={new Set(buscar === 'color' ? colores : talles)}
          onElegir={(it) => (buscar === 'color' ? agregarColor(it) : (agregarTalles([it.codigo]), setBuscar(null)))}
          onCerrar={() => setBuscar(null)}
        />
      )}
    </div>
  )
}
