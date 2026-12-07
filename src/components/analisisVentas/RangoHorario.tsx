import { useEffect, useMemo, useRef, useState } from 'react'
import { Clock, Loader2, TriangleAlert } from 'lucide-react'
import { pedirHorario, type Dim, type Horario, type PedidoAnalisis } from '@/lib/analisisVentas'
import { Seccion, Seg, calor, fechaCorta, millones, num } from './comun'

/**
 * Análisis ventas > «Rango horario» (cuadro VENTA POR DÍA Y RANGO DE HORA del Power BI INDONESIA):
 * venta por hora del comprobante (filas) y día de la semana (columnas), y por local y hora.
 * Lo lee el puente del SQL aparte (accion 'analisis_horario', sql/analisis-horario.sql), con los mismos
 * filtros que la pantalla; el período se recorta a los últimos 120 días. La primera vez de un período tarda unos segundos.
 */

const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const ORDEN_DIA = [1, 2, 3, 4, 5, 6, 0] // columnas de lunes a domingo
type Metrica = 'unid' | 'monto'
type Modo = 'total' | 'prom'

export default function RangoHorario({ pedido, etiqueta, color }: {
  pedido: Pick<PedidoAnalisis, 'desde' | 'hasta' | 'filtros' | 'camino'>
  etiqueta: (d: Dim, cod: string, nom?: string) => string
  color: string
}) {
  const [datos, setDatos] = useState<Horario | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const [vuelta, setVuelta] = useState(0)
  const [metrica, setMetrica] = useState<Metrica>('unid')
  const [modo, setModo] = useState<Modo>('prom')
  const id = useRef(0)
  const clave = JSON.stringify(pedido)

  useEffect(() => {
    const yo = ++id.current
    const ctrl = new AbortController()
    setCargando(true)
    const t = setTimeout(() => {
      pedirHorario(pedido, ctrl.signal)
        .then((d) => {
          if (yo !== id.current) return
          setError(null)
          if (d.estado === 'listo') setDatos(d)
          else setTimeout(() => { if (yo === id.current) setVuelta((v) => v + 1) }, 4000)
        })
        .catch((e: Error) => { if (yo === id.current && e.name !== 'AbortError') setError(e.message) })
        .finally(() => { if (yo === id.current) setCargando(false) })
    }, 400)
    return () => { clearTimeout(t); ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, vuelta])

  const listo = datos?.estado === 'listo' ? datos : null
  const tabla = useMemo(() => {
    if (!listo) return null
    const k = metrica === 'unid' ? 2 : 3
    const horas = [...new Set(listo.grid.map((g) => g[0]))].sort((a, b) => a - b)
    const div = (dw: number) => (modo === 'prom' ? Math.max(1, listo.dias[dw]) : 1)
    const celda = new Map<string, number>()
    for (const g of listo.grid) celda.set(`${g[0]}|${g[1]}`, g[k] / div(g[1]))
    let max = 0
    for (const v of celda.values()) if (v > max) max = v
    const porLocal = new Map<string, Map<number, number>>()
    for (const p of listo.locales) {
      let m = porLocal.get(p[0])
      if (!m) { m = new Map(); porLocal.set(p[0], m) }
      m.set(p[1], (m.get(p[1]) ?? 0) + p[k])
    }
    const diasPeriodo = listo.dias.reduce((a, b) => a + b, 0)
    const locs = [...porLocal.entries()]
      .map(([l, m]) => ({ l, m, tot: [...m.values()].reduce((a, b) => a + b, 0) }))
      .sort((a, b) => b.tot - a.tot)
    let maxL = 0
    for (const x of locs) for (const v of x.m.values()) maxL = Math.max(maxL, modo === 'prom' ? v / diasPeriodo : v)
    return { horas, celda, max, locs, maxL, diasPeriodo }
  }, [listo, metrica, modo])

  const fmt = (v: number) => (metrica === 'monto' ? millones(v) : num(v))
  const hh = (h: number) => (h < 0 ? 'sin hora' : `${String(h).padStart(2, '0')} a ${String(h + 1).padStart(2, '0')}`)

  return (
    <Seccion
      className="mb-4"
      icono={<Clock size={15} style={{ color }} aria-hidden />}
      titulo="Rango horario"
      derecha={
        <>
          {cargando && <Loader2 size={14} className="animate-spin text-sub" />}
          <Seg valor={metrica} onChange={setMetrica} opciones={[['unid', 'Unidades'], ['monto', '$ Venta']]} />
          <Seg valor={modo} onChange={setModo} opciones={[['prom', 'Promedio por día'], ['total', 'Total del período']]} />
        </>
      }
    >
      {error && <div className="mb-2 flex items-center gap-2 text-xs text-red-300"><TriangleAlert size={14} /> {error}</div>}
      {datos?.estado === 'calculando' && !listo && (
        <div className="flex items-center gap-2 p-4 text-xs text-sub"><Loader2 size={14} className="animate-spin" /> Leyendo la venta por hora del SQL…</div>
      )}
      {listo && tabla && (
        <>
          <div className="grid gap-4 xl:grid-cols-2">
            <div className="overflow-x-auto">
              <table className="w-full text-[12px] tabular-nums [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                <thead className="text-[10px] uppercase tracking-wider text-sub">
                  <tr className="border-b border-line">
                    <th className="px-2 py-1 text-left">Hora</th>
                    {ORDEN_DIA.map((d, i) => <th key={d} className="px-2 py-1 text-right">{DIAS[i]}</th>)}
                    <th className="px-2 py-1 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {tabla.horas.map((h) => {
                    const fila = ORDEN_DIA.map((d) => tabla.celda.get(`${h}|${d}`) ?? 0)
                    return (
                      <tr key={h} className="border-b border-line">
                        <td className="px-2 py-1 text-ink">{hh(h)}</td>
                        {fila.map((v, i) => (
                          <td key={i} className="px-2 py-1 text-right text-ink" style={{ background: calor(v, tabla.max, '56,189,248') }}>{v ? fmt(v) : ''}</td>
                        ))}
                        <td className="px-2 py-1 text-right font-semibold text-ink">{fmt(fila.reduce((a, b) => a + b, 0))}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[12px] tabular-nums [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                <thead className="text-[10px] uppercase tracking-wider text-sub">
                  <tr className="border-b border-line">
                    <th className="sticky left-0 bg-surface px-2 py-1 text-left">Local</th>
                    {tabla.horas.map((h) => <th key={h} className="px-1.5 py-1 text-right">{h < 0 ? '?' : `${h}h`}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {tabla.locs.map((x) => (
                    <tr key={x.l} className="border-b border-line">
                      <td className="sticky left-0 bg-surface px-2 py-1 font-semibold text-ink">{etiqueta('local', x.l, listo.nombres[x.l])}</td>
                      {tabla.horas.map((h) => {
                        const v0 = x.m.get(h) ?? 0
                        const v = modo === 'prom' ? v0 / Math.max(1, tabla.diasPeriodo) : v0
                        return (
                          <td key={h} className="px-1.5 py-1 text-right text-ink" style={{ background: calor(v, tabla.maxL, '56,189,248') }}>
                            {v ? (metrica === 'monto' ? `${(v / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })}M` : num(v)) : ''}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-sub">
            Hora en que se hizo el comprobante. {modo === 'prom' ? 'Promedio por día: lo de cada día de la semana dividido por cuántos hubo en el período.' : 'Total del período.'}
            {' '}Del {fechaCorta(listo.desde)} al {fechaCorta(listo.hasta)}{listo.recortado && ' (se recortó a los últimos 120 días del período)'}.
            {listo.fallidas.length > 0 && ` No se pudo leer: ${listo.fallidas.map((f) => f.base).join(', ')}.`}
          </p>
        </>
      )}
    </Seccion>
  )
}
