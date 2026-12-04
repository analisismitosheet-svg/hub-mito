import { useMemo, useState } from 'react'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { compararTalles } from '@/lib/ordenPiso'
import { MOTIVOS_DIFERENCIA, n0, nombreTalle, type LineaControl } from '@/lib/controlFisico'

/** Lo que se guarda de cada renglón del picking del artículo */
export interface ConteoPorLinea {
  linea: LineaControl
  contado: number
  motivo: string | null
}

const celda = (color: string, talle: string) => `${color}|${talle}`

/** Colores (filas) y talles (columnas) de los renglones de un artículo, ordenados */
export function ejesArticulo(lineas: LineaControl[]) {
  const colores = [...new Set(lineas.map((l) => l.color))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
  const talles = [...new Set(lineas.map((l) => l.talle))].sort(compararTalles)
  const porCelda = new Map(lineas.map((l) => [celda(l.color, l.talle), l]))
  return { colores, talles, porCelda }
}

/**
 * Conteo de un artículo que ya viene con color y talle en el picking:
 * una grilla color × talle con lo que dice el picking en cada celda.
 * Se cambia solo lo que no coincide; cada celda se guarda en su renglón.
 */
export default function GrillaConteo({
  lineas,
  onVolver,
  onGuardar,
}: {
  lineas: LineaControl[]
  onVolver: () => void
  onGuardar: (items: ConteoPorLinea[]) => Promise<void>
}) {
  const primera = lineas[0]
  const { colores, talles, porCelda } = useMemo(() => ejesArticulo(lineas), [lineas])
  const pickingTotal = lineas.reduce((s, l) => s + l.picking, 0)

  const [cant, setCant] = useState<Record<string, string>>(() => {
    const m: Record<string, string> = {}
    for (const l of lineas) m[celda(l.color, l.talle)] = String(l.contado ?? l.picking)
    return m
  })
  const [motivo, setMotivo] = useState(lineas.find((l) => l.motivo)?.motivo ?? '')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const valor = (l: LineaControl) => {
    const v = parseInt(cant[celda(l.color, l.talle)] ?? '', 10)
    return Number.isFinite(v) && v >= 0 ? v : 0
  }
  const total = lineas.reduce((s, l) => s + valor(l), 0)
  const cortas = lineas.filter((l) => valor(l) < l.picking)
  const falta = cortas.reduce((s, l) => s + l.picking - valor(l), 0)
  const sobra = lineas.reduce((s, l) => s + Math.max(0, valor(l) - l.picking), 0)
  const pideMotivo = cortas.length > 0
  const tono = (hecho: number, meta: number) => (hecho === meta ? 'text-emerald-400' : hecho < meta ? 'text-red-400' : 'text-lime-300')

  async function guardar() {
    setError(null)
    if (pideMotivo && !motivo) { setError(`Faltan ${n0.format(falta)} u.: elegí el motivo.`); return }
    setGuardando(true)
    try {
      await onGuardar(lineas.map((l) => ({ linea: l, contado: valor(l), motivo: valor(l) < l.picking ? motivo : null })))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setGuardando(false)
    }
  }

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
        <p className="mt-2 text-sm font-semibold text-ink">Cada casilla trae lo del picking: cambiá solo lo que no coincide.</p>
      </div>

      <div className="overflow-x-auto">
        <table className="border-separate border-spacing-1 text-sm">
          <thead>
            <tr>
              <th className="text-left text-xs font-semibold text-sky-400">Color</th>
              {talles.map((t) => (
                <th key={t} className="min-w-[3.25rem] text-center text-xs font-semibold text-violet-400">{nombreTalle(t)}</th>
              ))}
              <th className="text-center text-xs text-sub">Tot.</th>
            </tr>
          </thead>
          <tbody>
            {colores.map((c) => {
              const delColor = lineas.filter((l) => l.color === c)
              const fila = delColor.reduce((s, l) => s + valor(l), 0)
              const meta = delColor.reduce((s, l) => s + l.picking, 0)
              return (
                <tr key={c}>
                  <th className="pr-1 text-left text-xs font-bold text-sky-400">{c}</th>
                  {talles.map((t) => {
                    const l = porCelda.get(celda(c, t))
                    if (!l) return <td key={t} className="text-center text-xs text-line">·</td>
                    const k = celda(c, t)
                    const v = valor(l)
                    const dif = v !== l.picking
                    return (
                      <td key={t}>
                        <input
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={cant[k] ?? ''}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setCant((m) => ({ ...m, [k]: e.target.value.replace(/\D/g, '').slice(0, 5) }))}
                          aria-label={`Cantidad color ${c} talle ${t}`}
                          className={`h-11 w-full min-w-[3.25rem] rounded-xl border text-center text-base font-bold outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/30 ${
                            !dif ? 'border-line bg-surface2 text-ink' : v < l.picking ? 'border-red-500/60 bg-red-500/10 text-red-300' : 'border-lime-400/60 bg-lime-400/10 text-lime-300'
                          }`}
                        />
                        <span className="block text-center text-[10px] text-sub">de {l.picking}</span>
                      </td>
                    )
                  })}
                  <td className={`text-center font-bold tabular-nums ${tono(fila, meta)}`}>{fila}</td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr>
              <th className="text-left text-xs text-sub">Tot.</th>
              {talles.map((t) => {
                const delTalle = lineas.filter((l) => l.talle === t)
                const col = delTalle.reduce((s, l) => s + valor(l), 0)
                return <td key={t} className={`text-center font-bold tabular-nums ${tono(col, delTalle.reduce((s, l) => s + l.picking, 0))}`}>{col}</td>
              })}
              <td className={`text-center font-bold tabular-nums ${tono(total, pickingTotal)}`}>{total}</td>
            </tr>
          </tfoot>
        </table>
      </div>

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
        {!pideMotivo && !sobra && (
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
          {guardando && <Loader2 size={16} className="animate-spin" aria-hidden />} Guardar conteo
        </button>
      </div>
    </div>
  )
}
