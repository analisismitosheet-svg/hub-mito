import { Fragment, useMemo, useState } from 'react'
import { Download, Store } from 'lucide-react'
import { Seccion, millones, num, plata } from '@/components/analisisVentas/comun'
import type { FilaSup } from '@/lib/analisisVentas'
import { I, agrupar, bajarExcel, claveLegajo, type Legajo, type Listo } from './datos'

/**
 * Supervisores > SR: venta de los artículos que empiezan con un código (por defecto «SR»):
 * total por local › vendedor › SKU (artículo, color y talle), con unidades, $ y ticket promedio (venta / tickets de venta
 * distintos; los tickets por local y por vendedor los cuenta el puente, así un ticket con varios SKU cuenta una vez).
 * Datos: puente accion 'supervisores' con nivel 'sku' (puente-sql/sql/supervisores-sku.sql); la web (pv 39) es el local WEB.
 */

const tkProm = (monto: number, tk: number | undefined) => (tk ? plata(monto / tk) : '—')

export default function ArticulosSR({ datos, legajos, pre, colores }: {
  datos: Listo
  legajos: Map<string, Legajo>
  pre: string
  colores: { loc: string; kpi: string[] }
}) {
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set())
  const alternar = (k: string) => setAbiertos((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const nomVen = (v: string) => {
    const n = legajos.get(claveLegajo(v))?.nombre || datos.vendedores[v] || ''
    return v ? `${v}${n ? ` · ${n}` : ''}` : '(sin vendedor)'
  }
  const sku = (k: string) => {
    const [art = '', col = '', tal = ''] = k.split('|')
    return { art, desc: datos.nombres[art] ?? '', col, coln: datos.colores?.[col] ?? '', tal }
  }

  const filas = datos.filas
  const porLocal = useMemo(() => agrupar(filas, (f) => f[I.loc]), [filas])
  const porLoc = useMemo(() => {
    const m = new Map<string, FilaSup[]>()
    for (const f of filas) { const x = m.get(f[I.loc]); if (x) x.push(f); else m.set(f[I.loc], [f]) }
    return m
  }, [filas])
  const tot = porLocal.reduce((a, [, s]) => ({ unid: a.unid + s.unid, monto: a.monto + s.monto }), { unid: 0, monto: 0 })
  // tickets de venta: por local y vendedor vienen contados del puente; por SKU, la suma de sus filas
  const tk = datos.tickets
  const tkLoc = (l: string) => tk?.loc[l]
  const tkVen = (l: string, v: string) => tk?.ven[`${l}|${v}`]
  const tkFilas = (fs: FilaSup[]) => (tk ? fs.reduce((a, f) => a + (f[8] ?? 0), 0) : undefined)
  const tkTot = tk ? porLocal.reduce((a, [l]) => a + (tk.loc[l] ?? 0), 0) : undefined
  const nVen = new Set(filas.map((f) => f[I.ven])).size
  const nArt = new Set(filas.map((f) => f[I.k].split('|')[0])).size
  const maxLoc = Math.max(1, ...porLocal.map(([, s]) => s.unid))
  const todosAbiertos = porLocal.length > 0 && porLocal.every(([l]) => abiertos.has(`l|${l}`))

  const excel = () => bajarExcel(`supervisores-${pre.toLowerCase()}-${datos.desde}-al-${datos.hasta}.xlsx`, [
    ['Locales', porLocal.map(([l, s]) => ({ Local: l, Unidades: s.unid, 'Venta $': s.monto, Tickets: tkLoc(l) ?? '', 'TK prom.': tkLoc(l) ? Math.round(s.monto / tkLoc(l)!) : '' }))],
    ['Local vendedor SKU', agrupar(filas, (f) => `${f[I.loc]}\t${f[I.ven]}\t${f[I.k]}`).map(([k, s]) => {
      const [l, v, kk] = k.split('\t')
      const x = sku(kk)
      return {
        Local: l, Legajo: v, Vendedor: legajos.get(claveLegajo(v))?.nombre || datos.vendedores[v] || '',
        Artículo: x.art, Descripción: x.desc, Color: x.col, 'Nombre color': x.coln, Talle: x.tal,
        Unidades: s.unid, 'Venta $': s.monto, ...((t) => ({ Tickets: t ?? '', 'TK prom.': t ? Math.round(s.monto / t) : '' }))(tkFilas(filas.filter((f) => f[I.loc] === l && f[I.ven] === v && f[I.k] === kk))),
      }
    })],
  ])

  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          { l: 'Unidades', v: num(tot.unid) },
          { l: 'Venta $', v: millones(tot.monto) },
          { l: 'Locales', v: num(porLocal.length) },
          { l: 'Vendedores', v: num(nVen) },
          { l: 'Artículos', v: num(nArt) },
        ].map((x, i) => (
          <div key={x.l} className="rounded-2xl border border-line bg-surface p-3">
            <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: colores.kpi[i] }}>{x.l}</div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight text-ink">{x.v}</div>
          </div>
        ))}
      </div>

      <Seccion className="mb-4" icono={<Store size={15} style={{ color: colores.loc }} aria-hidden />} titulo={`Artículos ${pre} · local › vendedor › SKU`}
        derecha={
          <div className="flex gap-2">
            <button type="button" disabled={!porLocal.length} className="h-8 text-xs text-sky-400 disabled:opacity-40"
              onClick={() => setAbiertos(todosAbiertos ? new Set() : new Set(porLocal.map(([l]) => `l|${l}`)))}>
              {todosAbiertos ? 'Cerrar todo' : 'Abrir locales'}
            </button>
            <button type="button" disabled={!filas.length} onClick={excel} className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line disabled:opacity-40"><Download size={14} /> Excel</button>
          </div>
        }>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-[12.5px] tabular-nums [&_td]:whitespace-nowrap">
            <thead className="text-[10px] uppercase tracking-wider text-sub">
              <tr className="border-b border-line">
                <th className="px-2 py-1.5 text-left">Local › vendedor › SKU</th>
                <th className="px-2 py-1.5 text-left">Color</th>
                <th className="px-2 py-1.5 text-left">Talle</th>
                <th className="px-2 py-1.5 text-right">Unidades</th>
                <th className="px-2 py-1.5 text-right">Venta $</th>
                <th className="px-2 py-1.5 text-right" title="Ticket promedio: venta / tickets de venta distintos">TK prom.</th>
              </tr>
            </thead>
            <tbody>
              {porLocal.map(([l, s]) => {
                const kl = `l|${l}`, abL = abiertos.has(kl)
                const fl = porLoc.get(l) ?? []
                return (
                  <Fragment key={kl}>
                    <tr className="cursor-pointer border-b border-line hover:bg-white/[.04]" onClick={() => alternar(kl)}>
                      <td className="relative px-2 py-1.5 font-semibold text-ink" colSpan={3}>
                        <i className="absolute inset-y-1 left-0 rounded-r opacity-20" style={{ width: `${(s.unid / maxLoc) * 60}%`, background: colores.loc }} />
                        <span className="relative"><span className="text-sub">{abL ? '▾ ' : '▸ '}</span>{l}</span>
                      </td>
                      <td className="px-2 py-1.5 text-right font-semibold text-ink">{num(s.unid)}</td>
                      <td className="px-2 py-1.5 text-right text-ink">{plata(s.monto)}</td>
                      <td className="px-2 py-1.5 text-right text-sub" title={tkLoc(l) ? `${num(tkLoc(l)!)} tickets` : undefined}>{tkProm(s.monto, tkLoc(l))}</td>
                    </tr>
                    {abL && agrupar(fl, (f) => f[I.ven]).map(([v, sv]) => {
                      const kv = `${kl}|${v}`, abV = abiertos.has(kv)
                      return (
                        <Fragment key={kv}>
                          <tr className="cursor-pointer border-b border-line bg-white/[.02] hover:bg-white/[.05]" onClick={() => alternar(kv)}>
                            <td className="max-w-[380px] truncate py-1 pl-6 pr-2 text-ink" colSpan={3}><span className="text-sub">{abV ? '▾ ' : '▸ '}</span>{nomVen(v)}</td>
                            <td className="px-2 py-1 text-right text-ink">{num(sv.unid)}</td>
                            <td className="px-2 py-1 text-right text-ink">{plata(sv.monto)}</td>
                            <td className="px-2 py-1 text-right text-sub" title={tkVen(l, v) ? `${num(tkVen(l, v)!)} tickets` : undefined}>{tkProm(sv.monto, tkVen(l, v))}</td>
                          </tr>
                          {abV && agrupar(fl.filter((f) => f[I.ven] === v), (f) => f[I.k]).map(([k, sk]) => {
                            const x = sku(k)
                            const tks = tkFilas(fl.filter((f) => f[I.ven] === v && f[I.k] === k))
                            return (
                              <tr key={`${kv}|${k}`} className="border-b border-line bg-white/[.04] text-[12px]">
                                <td className="max-w-[380px] truncate py-1 pl-12 pr-2 text-ink" title={`${x.art} · ${x.desc}`}><b>{x.art}</b> <span className="text-sub">{x.desc}</span></td>
                                <td className="px-2 py-1 text-sub">{x.col}{x.coln ? ` · ${x.coln}` : ''}</td>
                                <td className="px-2 py-1 text-ink">{x.tal || '—'}</td>
                                <td className="px-2 py-1 text-right text-ink">{num(sk.unid)}</td>
                                <td className="px-2 py-1 text-right text-ink">{plata(sk.monto)}</td>
                                <td className="px-2 py-1 text-right text-sub" title={tks ? `${num(tks)} tickets` : undefined}>{tkProm(sk.monto, tks)}</td>
                              </tr>
                            )
                          })}
                        </Fragment>
                      )
                    })}
                  </Fragment>
                )
              })}
              {!porLocal.length && <tr><td colSpan={6} className="py-8 text-center text-xs text-sub">No hay ventas de artículos que empiecen con {pre} en el período.</td></tr>}
            </tbody>
            {porLocal.length > 0 && (
              <tfoot><tr className="border-t border-line2 font-bold text-ink">
                <td className="px-2 py-1.5" colSpan={3}>Total</td>
                <td className="px-2 py-1.5 text-right">{num(tot.unid)}</td>
                <td className="px-2 py-1.5 text-right">{plata(tot.monto)}</td>
                <td className="px-2 py-1.5 text-right text-sub" title={tkTot ? `${num(tkTot)} tickets` : undefined}>{tkProm(tot.monto, tkTot)}</td>
              </tr></tfoot>
            )}
          </table>
        </div>
        <p className="mt-2 text-[11px] text-sub">
          Tocá un local para ver sus vendedores y un vendedor para ver los SKU (artículo, color y talle). Unidades = vendidas menos devueltas;
          la web (punto de venta 39) cuenta como local WEB. TK prom. = venta (con devoluciones restando) / tickets de venta distintos con
          artículos {pre} (las notas de crédito no cuentan como ticket); pasá el mouse para ver cuántos tickets son.
          {!tk && ' Para ver el ticket promedio hay que reiniciar el Puente SQL.'}
        </p>
      </Seccion>
    </>
  )
}
