import { useMemo, useState } from 'react'
import { Grid3x3, PieChart, Store } from 'lucide-react'
import type { Analisis, Dim, DimPart } from '@/lib/analisisVentas'
import { Dona, SERIES, Seccion, Seg, calor, millones, num, pct1, plata } from './comun'

/**
 * Análisis ventas > cuadros del Power BI INDONESIA (páginas VENTAS, PARTICIPACION y FACTURACION):
 *  - Participación: tortas por local, material, género, temporada, proveedor y color.
 *  - Locales / Mayorista / Polo 52 por mes, con su % (no respeta «Solo locales» ni los locales elegidos:
 *    es justamente el reparto entre canales).
 *  - Unidades (o $) por local × material.
 * Todo lo arma el puente en la misma respuesta del análisis (part, canal, locmat).
 */

type Metrica = 'monto' | 'unid'
const TITULOS: [DimPart, string][] = [
  ['local', 'Por local'], ['mat', 'Por material'], ['gen', 'Por género'], ['temp', 'Por temporada'], ['prov', 'Por proveedor'], ['col', 'Por color'],
]
const CANALES = [['LOC', 'Locales', SERIES[0]], ['MAY', 'Mayorista', SERIES[3]], ['POLO', 'Polo 52', SERIES[2]]] as const

export default function Participacion({ datos, etiqueta, colorPart, colorCanal, colorMat }: {
  datos: Analisis
  etiqueta: (d: Dim, cod: string, nom?: string) => string
  colorPart: string
  colorCanal: string
  colorMat: string
}) {
  const [metrica, setMetrica] = useState<Metrica>('monto')
  const fmt = (v: number) => (metrica === 'monto' ? millones(v) : `${num(v)} u.`)
  const nombre = (d: DimPart, cod: string, nom: string) => (d === 'col' ? (cod ? `${cod} · ${nom || ''}`.replace(/ · $/, '') : '(sin color)') : etiqueta(d as Dim, cod, nom))

  const canal = datos.canal ?? []
  const maxCanal = Math.max(1, ...canal.map((m) => m.LOC[metrica] + m.MAY[metrica] + m.POLO[metrica]))
  const totCanal = canal.reduce((t, m) => ({ LOC: t.LOC + m.LOC[metrica], MAY: t.MAY + m.MAY[metrica], POLO: t.POLO + m.POLO[metrica] }), { LOC: 0, MAY: 0, POLO: 0 })
  const totalCanal = totCanal.LOC + totCanal.MAY + totCanal.POLO

  const lm = datos.locmat
  const matriz = useMemo(() => {
    if (!lm) return null
    const mats = lm.mats.slice(0, 14)
    const celda = new Map<string, [number, number]>()
    for (const [l, m, u, $] of lm.celdas) celda.set(`${l}|${m}`, [u, $])
    const val = (l: string, m: string) => celda.get(`${l}|${m}`)?.[metrica === 'unid' ? 0 : 1] ?? 0
    let max = 0
    for (const l of lm.locales) for (const m of mats) max = Math.max(max, val(l.cod, m))
    return { mats, val, max }
  }, [lm, metrica])

  if (!datos.part) return null
  return (
    <>
      <Seccion
        className="mb-4"
        icono={<PieChart size={15} style={{ color: colorPart }} aria-hidden />}
        titulo="Participación"
        derecha={<Seg valor={metrica} onChange={setMetrica} opciones={[['monto', '$ Venta'], ['unid', 'Unidades']]} />}
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {TITULOS.map(([d, t]) => {
            const items = [...(datos.part?.[d] ?? [])]
              .sort((a, b) => (a.otros ? 1 : b.otros ? -1 : b[metrica] - a[metrica]))
              .map((x) => ({ etiqueta: x.otros ? x.nom : nombre(d, x.cod, x.nom), valor: x[metrica], otros: x.otros }))
            return <Dona key={d} titulo={t} items={items} fmt={fmt} />
          })}
        </div>
        <p className="mt-2 text-[11px] text-sub">Con los filtros y el período de arriba. Se ven los 10 más grandes y el resto junto en «Otros».</p>
      </Seccion>

      {canal.length > 0 && (
        <Seccion
          className="mb-4"
          icono={<Store size={15} style={{ color: colorCanal }} aria-hidden />}
          titulo="Locales / Mayorista / Polo 52 por mes"
          derecha={<Seg valor={metrica} onChange={setMetrica} opciones={[['monto', '$ Venta'], ['unid', 'Unidades']]} />}
        >
          <div className="mb-2 flex flex-wrap gap-4 text-[11px] text-sub">
            {CANALES.map(([k, t, c]) => <span key={k}><i className="mr-1 inline-block h-2 w-2 rounded-sm align-middle" style={{ background: c }} />{t}</span>)}
          </div>
          <div className="flex h-44 items-end gap-1.5 border-b border-line pb-1">
            {canal.map((m) => {
              const tot = m.LOC[metrica] + m.MAY[metrica] + m.POLO[metrica]
              return (
                <div key={m.desde} className="group relative flex h-full min-w-0 flex-1 flex-col justify-end" title={`${m.lab}: ${fmt(tot)}`}>
                  {CANALES.map(([k, , c]) => (
                    <div key={k} style={{ height: `${(m[k][metrica] / maxCanal) * 100}%`, background: c }} className="w-full first:rounded-t opacity-85 group-hover:opacity-100" />
                  ))}
                </div>
              )
            })}
          </div>
          <div className="flex gap-1.5 pt-1">
            {canal.map((m) => <div key={m.desde} className="min-w-0 flex-1 truncate text-center text-[10px] text-sub">{m.lab}</div>)}
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-[12px] tabular-nums [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
              <thead className="text-[10px] uppercase tracking-wider text-sub">
                <tr className="border-b border-line">
                  <th className="px-2 py-1 text-left">Mes</th>
                  {CANALES.map(([k, t]) => <th key={k} className="px-2 py-1 text-right" colSpan={2}>{t}</th>)}
                  <th className="px-2 py-1 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {canal.map((m) => {
                  const tot = m.LOC[metrica] + m.MAY[metrica] + m.POLO[metrica]
                  return (
                    <tr key={m.desde} className="border-b border-line">
                      <td className="px-2 py-1 text-ink">{m.lab}{m.faltan ? ' *' : ''}</td>
                      {CANALES.map(([k]) => [
                        <td key={`${k}v`} className="px-2 py-1 text-right text-ink">{fmt(m[k][metrica])}</td>,
                        <td key={`${k}p`} className="px-2 py-1 text-right text-sub">{tot ? pct1((m[k][metrica] / tot) * 100) : '—'}</td>,
                      ])}
                      <td className="px-2 py-1 text-right font-semibold text-ink">{fmt(tot)}</td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr className="font-bold text-ink">
                  <td className="px-2 py-1.5">Total</td>
                  {CANALES.map(([k]) => [
                    <td key={`${k}v`} className="px-2 py-1.5 text-right">{fmt(totCanal[k])}</td>,
                    <td key={`${k}p`} className="px-2 py-1.5 text-right">{totalCanal ? pct1((totCanal[k] / totalCanal) * 100) : '—'}</td>,
                  ])}
                  <td className="px-2 py-1.5 text-right">{fmt(totalCanal)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="mt-2 text-[11px] text-sub">
            Locales = todas las bases de locales; Mayorista = base MITO; Polo 52 = POLO52. Respeta tipificaciones y artículo, no los locales elegidos ni «Solo locales».
            Meses del período (con menos de 2 meses, los últimos 12). {canal.some((m) => m.faltan) && '* todavía faltan días de ese mes en el puente.'}
          </p>
        </Seccion>
      )}

      {lm && matriz && lm.locales.length > 0 && (
        <Seccion
          className="mb-4"
          icono={<Grid3x3 size={15} style={{ color: colorMat }} aria-hidden />}
          titulo="Local × material"
          derecha={<Seg valor={metrica} onChange={setMetrica} opciones={[['monto', '$ Venta'], ['unid', 'Unidades']]} />}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-[12px] tabular-nums [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
              <thead className="text-[10px] uppercase tracking-wider text-sub">
                <tr className="border-b border-line">
                  <th className="sticky left-0 bg-surface px-2 py-1 text-left">Local</th>
                  {matriz.mats.map((m) => <th key={m} className="max-w-[110px] truncate px-2 py-1 text-right" title={etiqueta('mat', m)}>{etiqueta('mat', m)}</th>)}
                  <th className="px-2 py-1 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {lm.locales.map((l) => {
                  const tot = lm.mats.reduce((a, m) => a + matriz.val(l.cod, m), 0)
                  return (
                    <tr key={l.cod} className="border-b border-line">
                      <td className="sticky left-0 bg-surface px-2 py-1 font-semibold text-ink">{etiqueta('local', l.cod, l.nom)}</td>
                      {matriz.mats.map((m) => {
                        const v = matriz.val(l.cod, m)
                        return <td key={m} className="px-2 py-1 text-right text-ink" style={{ background: calor(v, matriz.max) }}>{v ? (metrica === 'monto' ? millones(v) : num(v)) : ''}</td>
                      })}
                      <td className="px-2 py-1 text-right font-semibold text-ink">{metrica === 'monto' ? plata(tot) : num(tot)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {lm.mats.length > matriz.mats.length && <p className="mt-2 text-[11px] text-sub">Se ven los {matriz.mats.length} materiales que más venden; el total de cada local los incluye a todos.</p>}
        </Seccion>
      )}
    </>
  )
}
