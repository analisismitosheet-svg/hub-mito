import { Fragment, useMemo, useState } from 'react'
import { Download, Footprints, Grid3x3, LineChart, Store, Trophy, Users } from 'lucide-react'
import { Seccion, Seg, calor, fechaCorta, num, plata } from '@/components/analisisVentas/comun'
import type { FilaSup } from '@/lib/analisisVentas'
import { I, agrupar, bajarExcel, claveLegajo, type Legajo, type Listo } from './datos'

/**
 * Supervisores > Zapas CF / Zapas Converse (hojas ZAPAS CF y ZAPAS CONVERSE del Power BI SUPERVISORES).
 * Calzado (material 1) de temporada Continuo de un proveedor: ranking de locales (la web cuenta como local),
 * unidades por semana, artículo × local, y local › vendedor › artículo / vendedor › artículo con el precio promedio.
 */

export interface ConfigZapas {
  titulo: string
  top: number
  /** locales de la matriz artículo × local (vacío = sin matriz) */
  exclusivos: string[]
  colores: { top: string; loc: string; sem: string; mat: string; ven: string }
}

const precio = (s: { unid: number; monto: number }) => (s.unid > 0 ? s.monto / s.unid : 0)

export default function Zapas({ datos, legajos, cfg }: { datos: Listo; legajos: Map<string, Legajo>; cfg: ConfigZapas }) {
  const [metrica, setMetrica] = useState<'unid' | 'monto'>('unid')
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set())
  const filas = datos.filas
  const nomArt = (a: string) => `${a}${datos.nombres[a] ? ` · ${datos.nombres[a]}` : ''}`
  const nomVen = (v: string) => {
    const n = legajos.get(claveLegajo(v))?.nombre || datos.vendedores[v] || ''
    return v ? `${v}${n ? ` · ${n}` : ''}` : '(sin vendedor)'
  }
  const alternar = (k: string) => setAbiertos((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n })

  const porLocal = useMemo(() => agrupar(filas, (f) => f[I.loc]), [filas])
  const porSem = useMemo(() => {
    const v = datos.semanas.map(() => 0)
    for (const f of filas) if (f[I.sem] < v.length) v[f[I.sem]] += f[I.unid]
    return v
  }, [filas, datos.semanas])
  const tot = porLocal.reduce((a, [, s]) => ({ unid: a.unid + s.unid, monto: a.monto + s.monto }), { unid: 0, monto: 0 })

  // artículo × local (exclusivos)
  const matriz = useMemo(() => {
    if (!cfg.exclusivos.length) return null
    const fs = filas.filter((f) => cfg.exclusivos.includes(f[I.loc]))
    const arts = agrupar(fs, (f) => f[I.k], metrica)
    const locs = cfg.exclusivos.filter((l) => fs.some((f) => f[I.loc] === l))
    const celda = new Map<string, number>()
    let max = 0
    for (const f of fs) {
      const k = `${f[I.k]}|${f[I.loc]}`
      const v = (celda.get(k) ?? 0) + f[metrica === 'unid' ? I.unid : I.monto]
      celda.set(k, v)
    }
    for (const v of celda.values()) max = Math.max(max, v)
    return { arts, locs, celda, max }
  }, [filas, cfg.exclusivos, metrica])

  const sub = (fs: FilaSup[], clave: (f: FilaSup) => string) => agrupar(fs, clave)
  const porLocVen = useMemo(() => {
    const m = new Map<string, FilaSup[]>()
    for (const f of filas) { const x = m.get(f[I.loc]); if (x) x.push(f); else m.set(f[I.loc], [f]) }
    return m
  }, [filas])
  const porVen = useMemo(() => agrupar(filas, (f) => f[I.ven]), [filas])
  const filasVen = useMemo(() => {
    const m = new Map<string, FilaSup[]>()
    for (const f of filas) { const x = m.get(f[I.ven]); if (x) x.push(f); else m.set(f[I.ven], [f]) }
    return m
  }, [filas])

  const fmt = (v: number) => (metrica === 'unid' ? num(v) : plata(v))
  const excel = () => bajarExcel(`supervisores-${cfg.titulo.toLowerCase().replace(/\s+/g, '-')}-${datos.desde}-al-${datos.hasta}.xlsx`, [
    ['Locales', porLocal.map(([l, s]) => ({ Local: l, Unidades: s.unid, 'Venta $': s.monto }))],
    ['Detalle', filas.map((f) => ({
      Local: f[I.loc], Legajo: f[I.ven], Vendedor: legajos.get(claveLegajo(f[I.ven]))?.nombre || datos.vendedores[f[I.ven]] || '',
      Artículo: f[I.k], Descripción: datos.nombres[f[I.k]] ?? '', 'Semana desde': datos.semanas[f[I.sem]] ?? '', Unidades: f[I.unid], 'Venta $': f[I.monto],
    }))],
  ])

  const maxSem = Math.max(1, ...porSem)
  const W = 640, H = 170, P = 26
  const x = (i: number) => P + (porSem.length > 1 ? (i * (W - 2 * P)) / (porSem.length - 1) : (W - 2 * P) / 2)
  const y = (v: number) => H - 22 - (v / maxSem) * (H - 44)

  return (
    <>
      <div className="mb-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <Seccion icono={<Trophy size={15} style={{ color: cfg.colores.top }} aria-hidden />} titulo={`Top ${cfg.top} locales`}>
          <ol className="space-y-1.5">
            {porLocal.slice(0, cfg.top).map(([l, s], i) => (
              <li key={l} className="flex items-center gap-3 rounded-xl border border-line bg-surface2/40 px-3 py-2">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-extrabold text-black" style={{ background: cfg.colores.top }}>{i + 1}</span>
                <span className="flex-1 text-sm font-semibold text-ink">{l}</span>
                <b className="text-lg tabular-nums text-ink">{num(s.unid)}</b><span className="text-[11px] text-sub">u.</span>
              </li>
            ))}
            {!porLocal.length && <li className="py-6 text-center text-xs text-sub">Sin ventas en el período.</li>}
          </ol>
        </Seccion>
        <Seccion icono={<LineChart size={15} style={{ color: cfg.colores.sem }} aria-hidden />} titulo="Unidades por semana">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Unidades vendidas por semana">
            <line x1={P} x2={W - P} y1={H - 22} y2={H - 22} stroke="currentColor" className="text-line" />
            {porSem.length > 1 && <polyline fill="none" stroke={cfg.colores.sem} strokeWidth={2.5} points={porSem.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />}
            {porSem.map((v, i) => (
              <g key={i}>
                <circle cx={x(i)} cy={y(v)} r={3.5} fill={cfg.colores.sem}><title>{`Semana del ${fechaCorta(datos.semanas[i])}: ${num(v)} u.`}</title></circle>
                <text x={x(i)} y={y(v) - 8} textAnchor="middle" className="fill-ink text-[10px] tabular-nums">{num(v)}</text>
                {(porSem.length <= 14 || i % Math.ceil(porSem.length / 14) === 0) && (
                  <text x={x(i)} y={H - 6} textAnchor="middle" className="fill-sub text-[9.5px]">{datos.semanas[i].slice(8)}/{datos.semanas[i].slice(5, 7)}</text>
                )}
              </g>
            ))}
          </svg>
          <p className="text-[11px] text-sub">Semanas de 7 días desde el «Desde» elegido.</p>
        </Seccion>
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <Seccion icono={<Store size={15} style={{ color: cfg.colores.loc }} aria-hidden />} titulo="Locales"
          derecha={<button type="button" onClick={excel} className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line"><Download size={14} /> Excel</button>}>
          <table className="w-full text-[12.5px] tabular-nums">
            <thead className="text-[10px] uppercase tracking-wider text-sub">
              <tr className="border-b border-line"><th className="px-2 py-1.5 text-left">Local</th><th className="px-2 py-1.5 text-right">Unidades</th><th className="px-2 py-1.5 text-right">Venta $</th></tr>
            </thead>
            <tbody>
              {porLocal.map(([l, s]) => (
                <tr key={l} className="border-b border-line">
                  <td className="px-2 py-1.5 text-ink">{l}</td>
                  <td className="relative px-2 py-1.5 text-right font-semibold text-ink">
                    <i className="absolute inset-y-1 right-0 rounded-l opacity-25" style={{ width: `${(s.unid / Math.max(1, porLocal[0]?.[1].unid ?? 1)) * 100}%`, background: cfg.colores.loc }} />
                    <span className="relative">{num(s.unid)}</span>
                  </td>
                  <td className="px-2 py-1.5 text-right text-ink">{plata(s.monto)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr className="border-t border-line2 font-bold text-ink"><td className="px-2 py-1.5">Total</td><td className="px-2 py-1.5 text-right">{num(tot.unid)}</td><td className="px-2 py-1.5 text-right">{plata(tot.monto)}</td></tr></tfoot>
          </table>
        </Seccion>

        <Seccion icono={<Users size={15} style={{ color: cfg.colores.ven }} aria-hidden />} titulo="Vendedores">
          <div className="max-h-[440px] overflow-auto">
            <table className="w-full min-w-[520px] text-[12.5px] tabular-nums [&_td]:whitespace-nowrap">
              <thead className="sticky top-0 bg-surface text-[10px] uppercase tracking-wider text-sub">
                <tr className="border-b border-line"><th className="px-2 py-1.5 text-left">Vendedor › artículo</th><th className="px-2 py-1.5 text-right">Unidades</th><th className="px-2 py-1.5 text-right">Precio prom.</th></tr>
              </thead>
              <tbody>
                {porVen.map(([v, s]) => {
                  const k = `v|${v}`, ab = abiertos.has(k)
                  return (
                    <Fragment key={k}>
                      <tr className="cursor-pointer border-b border-line hover:bg-white/[.04]" onClick={() => alternar(k)}>
                        <td className="max-w-[340px] truncate px-2 py-1.5 text-ink"><span className="text-sub">{ab ? '▾ ' : '▸ '}</span>{nomVen(v)}</td>
                        <td className="px-2 py-1.5 text-right font-semibold text-ink">{num(s.unid)}</td>
                        <td className="px-2 py-1.5 text-right text-ink">{plata(precio(s))}</td>
                      </tr>
                      {ab && sub(filasVen.get(v) ?? [], (f) => f[I.k]).map(([a, sa]) => (
                        <tr key={`${k}|${a}`} className="border-b border-line bg-white/[.02] text-[12px]">
                          <td className="max-w-[340px] truncate py-1 pl-7 pr-2 text-sub">{nomArt(a)}</td>
                          <td className="px-2 py-1 text-right text-ink">{num(sa.unid)}</td>
                          <td className="px-2 py-1 text-right text-ink">{plata(precio(sa))}</td>
                        </tr>
                      ))}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11px] text-sub">Tocá un vendedor para ver qué artículos vendió. Precio prom. = venta $ / unidades.</p>
        </Seccion>
      </div>

      {matriz && (
        <Seccion className="mb-4" icono={<Grid3x3 size={15} style={{ color: cfg.colores.mat }} aria-hidden />} titulo={`Exclusivos ${cfg.titulo.replace(/^Zapas /i, '')} · artículo × local`}
          derecha={<Seg valor={metrica} onChange={setMetrica} opciones={[['unid', 'Unidades'], ['monto', '$ Venta']]} />}>
          <div className="max-h-[520px] overflow-auto">
            <table className="w-full min-w-[640px] text-[12px] tabular-nums [&_td]:whitespace-nowrap">
              <thead className="sticky top-0 bg-surface text-[10px] uppercase tracking-wider text-sub">
                <tr className="border-b border-line">
                  <th className="px-2 py-1.5 text-left">Artículo</th>
                  {matriz.locs.map((l) => <th key={l} className="px-2 py-1.5 text-right">{l}</th>)}
                  <th className="px-2 py-1.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {matriz.arts.map(([a, s]) => (
                  <tr key={a} className="border-b border-line">
                    <td className="max-w-[320px] truncate px-2 py-1 text-ink" title={nomArt(a)}>{nomArt(a)}</td>
                    {matriz.locs.map((l) => {
                      const v = matriz.celda.get(`${a}|${l}`) ?? 0
                      return <td key={l} className="px-2 py-1 text-right text-ink" style={{ background: calor(v, matriz.max) }}>{v ? fmt(v) : ''}</td>
                    })}
                    <td className="px-2 py-1 text-right font-semibold text-ink">{fmt(s[metrica])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Seccion>
      )}

      <Seccion className="mb-4" icono={<Footprints size={15} style={{ color: cfg.colores.loc }} aria-hidden />} titulo="Local › vendedor › artículo">
        <div className="max-h-[560px] overflow-auto">
          <table className="w-full min-w-[560px] text-[12.5px] tabular-nums [&_td]:whitespace-nowrap">
            <thead className="sticky top-0 bg-surface text-[10px] uppercase tracking-wider text-sub">
              <tr className="border-b border-line"><th className="px-2 py-1.5 text-left">Local › vendedor › artículo</th><th className="px-2 py-1.5 text-right">Unidades</th><th className="px-2 py-1.5 text-right">Precio prom.</th></tr>
            </thead>
            <tbody>
              {porLocal.map(([l, s]) => {
                const kl = `l|${l}`, abL = abiertos.has(kl)
                const fl = porLocVen.get(l) ?? []
                return (
                  <Fragment key={kl}>
                    <tr className="cursor-pointer border-b border-line hover:bg-white/[.04]" onClick={() => alternar(kl)}>
                      <td className="px-2 py-1.5 font-semibold text-ink"><span className="text-sub">{abL ? '▾ ' : '▸ '}</span>{l}</td>
                      <td className="px-2 py-1.5 text-right font-semibold text-ink">{num(s.unid)}</td>
                      <td className="px-2 py-1.5 text-right text-ink">{plata(precio(s))}</td>
                    </tr>
                    {abL && sub(fl, (f) => f[I.ven]).map(([v, sv]) => {
                      const kv = `${kl}|${v}`, abV = abiertos.has(kv)
                      return (
                        <Fragment key={kv}>
                          <tr className="cursor-pointer border-b border-line bg-white/[.02] hover:bg-white/[.05]" onClick={() => alternar(kv)}>
                            <td className="max-w-[360px] truncate py-1 pl-6 pr-2 text-ink"><span className="text-sub">{abV ? '▾ ' : '▸ '}</span>{nomVen(v)}</td>
                            <td className="px-2 py-1 text-right text-ink">{num(sv.unid)}</td>
                            <td className="px-2 py-1 text-right text-ink">{plata(precio(sv))}</td>
                          </tr>
                          {abV && sub(fl.filter((f) => f[I.ven] === v), (f) => f[I.k]).map(([a, sa]) => (
                            <tr key={`${kv}|${a}`} className="border-b border-line bg-white/[.04] text-[12px]">
                              <td className="max-w-[360px] truncate py-1 pl-12 pr-2 text-sub">{nomArt(a)}</td>
                              <td className="px-2 py-1 text-right text-ink">{num(sa.unid)}</td>
                              <td className="px-2 py-1 text-right text-ink">{plata(precio(sa))}</td>
                            </tr>
                          ))}
                        </Fragment>
                      )
                    })}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      </Seccion>
    </>
  )
}
