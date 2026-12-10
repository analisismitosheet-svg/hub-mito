import { Fragment, useMemo, useState } from 'react'
import { Download, Medal, Trophy } from 'lucide-react'
import { Seccion, millones, num, plata } from '@/components/analisisVentas/comun'
import type { FilaSup } from '@/lib/analisisVentas'
import { I, agrupar, bajarExcel, claveLegajo, localPrincipal, type Legajo, type Listo } from './datos'

/**
 * Supervisores > Queen Juana (10/12/2026): competencia entre vendedores por cantidad de un proveedor.
 * Ranking por unidades (vendidas menos devueltas; empate = mismo puesto), podio, y vendedor › artículo.
 * Datos: puente accion 'supervisores' nivel 'art' filtrado por el proveedor (prov), sin la web ni el pv 1.
 */

const MEDALLAS = ['#eab308', '#94a3b8', '#d97706']

export default function Competencia({ datos, legajos, titulo, colores }: {
  datos: Listo
  legajos: Map<string, Legajo>
  titulo: string
  colores: { barra: string; kpi: string[] }
}) {
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set())
  const alternar = (k: string) => setAbiertos((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const nombre = (v: string) => legajos.get(claveLegajo(v))?.nombre || datos.vendedores[v] || ''
  const filas = datos.filas

  const locales = useMemo(() => localPrincipal(filas), [filas])
  const porVen = useMemo(() => {
    const m = new Map<string, FilaSup[]>()
    for (const f of filas) { const x = m.get(f[I.ven]); if (x) x.push(f); else m.set(f[I.ven], [f]) }
    return m
  }, [filas])
  // ranking por unidades; a igual cantidad, mismo puesto (desempata la venta solo para el orden)
  const ranking = useMemo(() => {
    const lista = agrupar(filas.filter((f) => f[I.ven]), (f) => f[I.ven])
      .sort((a, b) => b[1].unid - a[1].unid || b[1].monto - a[1].monto)
    let puesto = 0
    return lista.map(([v, s], i) => {
      if (i === 0 || s.unid !== lista[i - 1][1].unid) puesto = i + 1
      return { v, s, puesto }
    })
  }, [filas])
  const sinVen = useMemo(() => filas.filter((f) => !f[I.ven]).reduce((a, f) => ({ unid: a.unid + f[I.unid], monto: a.monto + f[I.monto] }), { unid: 0, monto: 0 }), [filas])
  const tot = filas.reduce((a, f) => ({ unid: a.unid + f[I.unid], monto: a.monto + f[I.monto] }), { unid: 0, monto: 0 })
  const nLoc = new Set(filas.map((f) => f[I.loc])).size
  const maxU = Math.max(1, ...ranking.map((r) => r.s.unid))
  const podio = ranking.filter((r) => r.puesto <= 3 && r.s.unid > 0)
  const lider = ranking[0]

  const excel = () => bajarExcel(`supervisores-${titulo.toLowerCase().replace(/\s+/g, '-')}-${datos.desde}-al-${datos.hasta}.xlsx`, [
    ['Ranking', ranking.map((r) => ({
      Puesto: r.puesto, Legajo: r.v, Vendedor: nombre(r.v), Local: (locales.get(r.v) ?? []).join(', '),
      Unidades: r.s.unid, 'Venta $': r.s.monto, '% unidades': tot.unid ? Math.round((r.s.unid / tot.unid) * 1000) / 10 : 0,
    }))],
    ['Vendedor artículo', agrupar(filas, (f) => `${f[I.ven]}\t${f[I.k]}`).map(([k, s]) => {
      const [v, a] = k.split('\t')
      return { Legajo: v, Vendedor: nombre(v), Artículo: a, Descripción: datos.nombres[a] ?? '', Unidades: s.unid, 'Venta $': s.monto }
    })],
  ])

  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          { l: 'Unidades', v: num(tot.unid) },
          { l: 'Venta $', v: millones(tot.monto) },
          { l: 'Vendedores', v: num(ranking.length) },
          { l: 'Locales', v: num(nLoc) },
          { l: 'Va ganando', v: lider ? `${num(lider.s.unid)} u.` : '—', sub: lider ? nombre(lider.v) || lider.v : '' },
        ].map((x, i) => (
          <div key={x.l} className="rounded-2xl border border-line bg-surface p-3">
            <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: colores.kpi[i] }}>{x.l}</div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight text-ink">{x.v}</div>
            {x.sub && <div className="truncate text-[11px] text-sub" title={x.sub}>{x.sub}</div>}
          </div>
        ))}
      </div>

      {podio.length > 0 && (
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          {podio.map((r) => (
            <div key={r.v} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full text-lg font-extrabold text-black" style={{ background: MEDALLAS[r.puesto - 1] }}>{r.puesto}</span>
              <div className="min-w-0">
                <div className="truncate font-semibold text-ink" title={nombre(r.v)}>{nombre(r.v) || r.v}</div>
                <div className="truncate text-[11px] text-sub">Legajo {r.v} · {(locales.get(r.v) ?? []).join(', ')}</div>
              </div>
              <div className="ml-auto text-right">
                <div className="text-xl font-extrabold tabular-nums text-ink">{num(r.s.unid)}</div>
                <div className="text-[10px] uppercase tracking-wider text-sub">unidades</div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Seccion className="mb-4" icono={<Trophy size={15} style={{ color: colores.barra }} aria-hidden />} titulo={`Competencia ${titulo} · ranking por unidades`}
        derecha={<button type="button" disabled={!filas.length} onClick={excel} className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line disabled:opacity-40"><Download size={14} /> Excel</button>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-[12.5px] tabular-nums [&_td]:whitespace-nowrap">
            <thead className="text-[10px] uppercase tracking-wider text-sub">
              <tr className="border-b border-line">
                <th className="w-12 px-2 py-1.5 text-center">#</th>
                <th className="px-2 py-1.5 text-left">Vendedor › artículo</th>
                <th className="px-2 py-1.5 text-left">Local</th>
                <th className="px-2 py-1.5 text-right">Unidades</th>
                <th className="px-2 py-1.5 text-right">% unid.</th>
                <th className="px-2 py-1.5 text-right">Venta $</th>
              </tr>
            </thead>
            <tbody>
              {ranking.map((r) => {
                const ab = abiertos.has(r.v)
                return (
                  <Fragment key={r.v}>
                    <tr className="cursor-pointer border-b border-line hover:bg-white/[.04]" onClick={() => alternar(r.v)}>
                      <td className="px-2 py-1.5 text-center font-bold text-ink">
                        {r.puesto <= 3 && r.s.unid > 0 ? <Medal size={15} className="inline" style={{ color: MEDALLAS[r.puesto - 1] }} aria-label={`Puesto ${r.puesto}`} /> : r.puesto}
                      </td>
                      <td className="relative max-w-[360px] truncate px-2 py-1.5 font-semibold text-ink">
                        <i className="absolute inset-y-1 left-0 rounded-r opacity-20" style={{ width: `${(Math.max(0, r.s.unid) / maxU) * 70}%`, background: colores.barra }} />
                        <span className="relative"><span className="text-sub">{ab ? '▾ ' : '▸ '}</span>{r.v}{nombre(r.v) ? ` · ${nombre(r.v)}` : ''}</span>
                      </td>
                      <td className="px-2 py-1.5 text-sub">{(locales.get(r.v) ?? []).join(', ')}</td>
                      <td className="px-2 py-1.5 text-right font-bold text-ink">{num(r.s.unid)}</td>
                      <td className="px-2 py-1.5 text-right text-sub">{tot.unid ? `${((r.s.unid / tot.unid) * 100).toFixed(1).replace('.', ',')} %` : '—'}</td>
                      <td className="px-2 py-1.5 text-right text-ink">{plata(r.s.monto)}</td>
                    </tr>
                    {ab && agrupar(porVen.get(r.v) ?? [], (f) => f[I.k]).map(([a, s]) => (
                      <tr key={`${r.v}|${a}`} className="border-b border-line bg-white/[.03] text-[12px]">
                        <td />
                        <td className="max-w-[360px] truncate py-1 pl-6 pr-2 text-ink" title={`${a} · ${datos.nombres[a] ?? ''}`}><b>{a}</b> <span className="text-sub">{datos.nombres[a] ?? ''}</span></td>
                        <td />
                        <td className="px-2 py-1 text-right text-ink">{num(s.unid)}</td>
                        <td />
                        <td className="px-2 py-1 text-right text-ink">{plata(s.monto)}</td>
                      </tr>
                    ))}
                  </Fragment>
                )
              })}
              {sinVen.unid !== 0 && (
                <tr className="border-b border-line text-sub">
                  <td className="px-2 py-1.5 text-center">—</td>
                  <td className="px-2 py-1.5" colSpan={2}>(sin vendedor cargado)</td>
                  <td className="px-2 py-1.5 text-right">{num(sinVen.unid)}</td>
                  <td />
                  <td className="px-2 py-1.5 text-right">{plata(sinVen.monto)}</td>
                </tr>
              )}
              {!filas.length && <tr><td colSpan={6} className="py-8 text-center text-xs text-sub">No hay ventas de {titulo} en el período.</td></tr>}
            </tbody>
            {filas.length > 0 && (
              <tfoot><tr className="border-t border-line2 font-bold text-ink">
                <td className="px-2 py-1.5" colSpan={3}>Total</td>
                <td className="px-2 py-1.5 text-right">{num(tot.unid)}</td>
                <td />
                <td className="px-2 py-1.5 text-right">{plata(tot.monto)}</td>
              </tr></tfoot>
            )}
          </table>
        </div>
        <p className="mt-2 text-[11px] text-sub">
          Gana quien más unidades de {titulo} vende en el período (vendidas menos devueltas); con la misma cantidad comparten el puesto.
          Tocá un vendedor para ver qué artículos vendió. Local = donde vendió (si vendió en más de uno, primero el de más venta).
        </p>
      </Seccion>
    </>
  )
}
