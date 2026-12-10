import { Fragment, useMemo, useState } from 'react'
import { Award, BadgePercent, Download, PieChart, Tag, Users } from 'lucide-react'
import FiltroDesplegable from '@/components/reparto/FiltroDesplegable'
import { Dona, Seccion, millones, num, plata } from '@/components/analisisVentas/comun'
import type { FilaSup } from '@/lib/analisisVentas'
import { I, agrupar, bajarExcel, claveLegajo, localPrincipal, type Legajo, type Listo, type Suma } from './datos'

/**
 * Supervisores > Vendedores y > CF Vendedores (hojas VENDEDORES y CF VENDEDORES del Power BI SUPERVISORES).
 * Venta por vendedor (FVEN de Dragon = legajo) con sus promos, cruzada con el puesto, la carga horaria
 * y la comisión del legajo en RR. HH. Sin la web (pv 39), el pv 1 ni el 94 de CFD, como el PBI.
 *   comisiones = true: la hoja CF VENDEDORES (tabla con comisión, sin top/torta/materiales).
 */

const SIN_PROMO = '(sin promo)'

export default function Vendedores({ datos, legajos, nombreMat, colores, comisiones = false }: {
  datos: Listo
  legajos: Map<string, Legajo>
  nombreMat: (cod: string) => string
  colores: { top: string; torta: string; tabla: string; mat: string; promo: string }
  comisiones?: boolean
}) {
  const [puestos, setPuestos] = useState<Set<string>>(new Set())
  const [cats, setCats] = useState<Set<string>>(new Set())
  const [vens, setVens] = useState<Set<string>>(new Set())
  const [proms, setProms] = useState<Set<string>>(new Set())
  const [mats, setMats] = useState<Set<string>>(new Set())
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set())
  const [orden, setOrden] = useState<'prom' | 'monto' | 'unid'>(comisiones ? 'monto' : 'prom')

  const leg = (v: string) => legajos.get(claveLegajo(v))
  const nomVen = (v: string) => {
    const n = leg(v)?.nombre || datos.vendedores[v] || ''
    return v ? `${v}${n ? ` · ${n}` : ''}` : '(sin vendedor)'
  }
  const nomPromo = (p: string) => (p ? `${p}${datos.promos[p] ? ` · ${datos.promos[p]}` : ''}` : SIN_PROMO)

  // opciones de los filtros (de lo que vino en el período)
  const opc = useMemo(() => {
    const p = new Set<string>(), c = new Set<string>(), v = new Set<string>(), pr = new Set<string>(), m = new Set<string>()
    for (const f of datos.filas) {
      const l = leg(f[I.ven])
      p.add(l?.puesto || '(sin dato)'); c.add(l?.carga || '(sin dato)'); v.add(f[I.ven]); if (f[I.promo]) pr.add(f[I.promo]); m.add(f[I.k])
    }
    const a = (s: Set<string>, lab: (x: string) => string = (x) => x) => [...s].sort().map((x) => ({ id: x, label: lab(x) }))
    return { puestos: a(p), cats: [...c].sort((x, y) => x.localeCompare(y, undefined, { numeric: true })).map((x) => ({ id: x, label: x })), vens: a(v, nomVen), proms: a(pr, nomPromo), mats: a(m, (x) => nombreMat(x)) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, legajos])

  const filas = useMemo(() => datos.filas.filter((f) => {
    const l = leg(f[I.ven])
    if (puestos.size && !puestos.has(l?.puesto || '(sin dato)')) return false
    if (cats.size && !cats.has(l?.carga || '(sin dato)')) return false
    if (vens.size && !vens.has(f[I.ven])) return false
    if (proms.size && !proms.has(f[I.promo])) return false
    if (mats.size && !mats.has(f[I.k])) return false
    return true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [datos, legajos, puestos, cats, vens, proms, mats])

  const porVen = useMemo(() => agrupar(filas, (f) => f[I.ven], orden), [filas, orden])
  const locs = useMemo(() => localPrincipal(filas), [filas])
  const porPromo = useMemo(() => agrupar(filas.filter((f) => f[I.promo]), (f) => f[I.promo], 'prom'), [filas])
  const porVenMat = useMemo(() => {
    const m = new Map<string, FilaSup[]>()
    for (const f of filas) { const x = m.get(f[I.ven]); if (x) x.push(f); else m.set(f[I.ven], [f]) }
    return m
  }, [filas])
  const tot = porVen.reduce((a, [, s]) => ({ unid: a.unid + s.unid, monto: a.monto + s.monto, prom: a.prom + s.prom }), { unid: 0, monto: 0, prom: 0 })
  const hayFiltros = puestos.size + cats.size + vens.size + proms.size + mats.size > 0
  const limpiar = () => { setPuestos(new Set()); setCats(new Set()); setVens(new Set()); setProms(new Set()); setMats(new Set()) }

  /** comisión del legajo en RR. HH.: viene como % de la venta (ej. «0,7» = 0,7 %) */
  const pctComision = (v: string) => {
    const c = leg(v)?.comision ?? ''
    const n = Number(c.replace('%', '').replace(',', '.').trim())
    return c && isFinite(n) && n > 0 ? n : null
  }

  const excel = () => bajarExcel(`supervisores-${comisiones ? 'cf-vendedores' : 'vendedores'}-${datos.desde}-al-${datos.hasta}.xlsx`, [
    ['Vendedores', porVen.map(([v, s]) => {
      const l = leg(v), pc = pctComision(v)
      return {
        Legajo: v, Nombre: l?.nombre || datos.vendedores[v] || '', Puesto: l?.puesto ?? '', Local: (locs.get(v) ?? []).join(' / '),
        'Carga horaria': l?.carga ?? '', Promos: s.prom, Unidades: s.unid, 'Venta $': s.monto,
        ...(comisiones ? { Comisión: l?.comision ?? '', 'Comisión $': pc == null ? '' : Math.round((s.monto * pc) / 100) } : {}),
      }
    })],
    ['Total por promo', porPromo.map(([p, s]) => ({ Promo: p, Descripción: datos.promos[p] ?? '', Promos: s.prom, 'Venta $': s.monto }))],
    ...(!comisiones ? [['Vendedor y material', filas.map((f) => ({
      Legajo: f[I.ven], Nombre: datos.vendedores[f[I.ven]] ?? '', Local: f[I.loc], Material: nombreMat(f[I.k]), Promo: f[I.promo], Promos: f[I.prom], Unidades: f[I.unid], 'Venta $': f[I.monto],
    }))] as [string, Record<string, unknown>[]]] : []),
  ])

  const top5 = useMemo(() => agrupar(filas, (f) => f[I.ven], 'prom').filter(([, s]) => s.prom > 0).slice(0, 5), [filas])
  const torta = porPromo.slice(0, 10).map(([p, s]) => ({ etiqueta: nomPromo(p), valor: s.prom }))
  if (porPromo.length > 10) torta.push({ etiqueta: `Otras (${porPromo.length - 10})`, valor: porPromo.slice(10).reduce((a, [, s]) => a + s.prom, 0), otros: true } as never)

  const th = (k: typeof orden, t: string) => (
    <th className={`cursor-pointer px-2 py-1.5 text-right ${orden === k ? 'text-lime-300' : ''}`} onClick={() => setOrden(k)}>{t}</th>
  )

  return (
    <>
      <div className="mb-4 grid gap-x-5 gap-y-3 rounded-2xl border border-line bg-surface p-3 sm:grid-cols-2 lg:grid-cols-5">
        <FiltroDesplegable titulo="Puesto" opciones={opc.puestos} valor={puestos} onChange={setPuestos} todos="Todos" />
        <FiltroDesplegable titulo="Carga horaria" opciones={opc.cats} valor={cats} onChange={setCats} />
        <FiltroDesplegable titulo="Vendedor" opciones={opc.vens} valor={vens} onChange={setVens} todos="Todos" />
        {!comisiones && <FiltroDesplegable titulo="Promo" opciones={opc.proms} valor={proms} onChange={setProms} />}
        {!comisiones && <FiltroDesplegable titulo="Material" opciones={opc.mats} valor={mats} onChange={setMats} todos="Todos" />}
        {hayFiltros && <button type="button" className="h-9 self-end text-left text-xs text-sky-400" onClick={limpiar}>Limpiar filtros</button>}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { l: 'Promos', v: num(tot.prom), c: colores.promo },
          { l: 'Venta $', v: millones(tot.monto), c: colores.tabla },
          { l: 'Unidades', v: num(tot.unid), c: colores.mat },
          { l: 'Vendedores', v: num(porVen.length), c: colores.top },
        ].map((x) => (
          <div key={x.l} className="rounded-2xl border border-line bg-surface p-3">
            <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: x.c }}>{x.l}</div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight text-ink">{x.v}</div>
          </div>
        ))}
      </div>

      {!comisiones && (
        <div className="mb-4 grid gap-4 lg:grid-cols-2">
          <Seccion icono={<Award size={15} style={{ color: colores.top }} aria-hidden />} titulo="Vendedores top 5 (promos)">
            {!top5.length && <p className="py-6 text-center text-xs text-sub">Sin promos en el período.</p>}
            <ol className="space-y-1.5">
              {top5.map(([v, s], i) => (
                <li key={v} className="flex items-center gap-3 rounded-xl border border-line bg-surface2/40 px-3 py-2">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-extrabold text-black" style={{ background: colores.top }}>{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-sm text-ink">{nomVen(v)}<span className="ml-2 text-[11px] text-sub">{(locs.get(v) ?? [])[0]}</span></span>
                  <b className="text-lg tabular-nums text-ink">{num(s.prom)}</b>
                </li>
              ))}
            </ol>
          </Seccion>
          <Seccion icono={<PieChart size={15} style={{ color: colores.torta }} aria-hidden />} titulo="Promos">
            {torta.length ? <Dona titulo="Promos vendidas" items={torta} fmt={num} /> : <p className="py-6 text-center text-xs text-sub">Sin promos en el período.</p>}
          </Seccion>
        </div>
      )}

      <Seccion className="mb-4" icono={<Users size={15} style={{ color: colores.tabla }} aria-hidden />} titulo={comisiones ? 'Vendedores y comisión' : 'Promos por vendedor'}
        derecha={<button type="button" onClick={excel} className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line"><Download size={14} /> Excel</button>}>
        <div className="max-h-[560px] overflow-auto">
          <table className="w-full min-w-[860px] text-[12.5px] tabular-nums [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
            <thead className="sticky top-0 z-[1] bg-surface text-[10px] uppercase tracking-wider text-sub">
              <tr className="border-b border-line">
                <th className="px-2 py-1.5 text-left">Vendedor</th>
                <th className="px-2 py-1.5 text-left">Puesto</th>
                <th className="px-2 py-1.5 text-left">Local</th>
                <th className="px-2 py-1.5 text-left" title="Horas por semana del contrato (legajo en RR. HH.)">Carga horaria</th>
                {th('prom', 'Promos')}
                {th('unid', 'Unidades')}
                {th('monto', 'Venta $')}
                {comisiones && <th className="px-2 py-1.5 text-right">Comisión</th>}
                {comisiones && <th className="px-2 py-1.5 text-right">Comisión $</th>}
              </tr>
            </thead>
            <tbody>
              {porVen.map(([v, s]) => {
                const l = leg(v), ab = abiertos.has(v), pc = pctComision(v)
                const ls = locs.get(v) ?? []
                return (
                  <Fragment key={v}>
                    <tr className={`border-b border-line ${comisiones ? '' : 'cursor-pointer hover:bg-white/[.04]'}`}
                      onClick={() => !comisiones && setAbiertos((p) => { const n = new Set(p); if (n.has(v)) n.delete(v); else n.add(v); return n })}>
                      <td className="max-w-[300px] truncate px-2 py-1.5 text-ink">{!comisiones && <span className="text-sub">{ab ? '▾ ' : '▸ '}</span>}{nomVen(v)}</td>
                      <td className="px-2 py-1.5 text-sub">{l?.puesto || '—'}</td>
                      <td className="px-2 py-1.5 text-ink" title={ls.join(' / ')}>{ls[0] ?? ''}{ls.length > 1 && <span className="text-sub"> +{ls.length - 1}</span>}</td>
                      <td className="px-2 py-1.5 text-sub">{l?.carga || '—'}</td>
                      <td className="px-2 py-1.5 text-right font-semibold text-ink">{num(s.prom)}</td>
                      <td className="px-2 py-1.5 text-right text-ink">{num(s.unid)}</td>
                      <td className="px-2 py-1.5 text-right text-ink">{plata(s.monto)}</td>
                      {comisiones && <td className="px-2 py-1.5 text-right text-sub">{pc == null ? (l?.comision || '—') : `${pc.toLocaleString('es-AR')} %`}</td>}
                      {comisiones && <td className="px-2 py-1.5 text-right font-semibold text-ink">{pc == null ? '—' : plata((s.monto * pc) / 100)}</td>}
                    </tr>
                    {ab && agrupar(porVenMat.get(v) ?? [], (f) => f[I.k]).map(([m, sm]) => (
                      <tr key={`${v}|${m}`} className="border-b border-line bg-white/[.02] text-[12px]">
                        <td className="py-1 pl-7 pr-2 text-sub" colSpan={4}>{nombreMat(m)}</td>
                        <td className="px-2 py-1 text-right text-ink">{num(sm.prom)}</td>
                        <td className="px-2 py-1 text-right text-ink">{num(sm.unid)}</td>
                        <td className="px-2 py-1 text-right text-ink">{plata(sm.monto)}</td>
                      </tr>
                    ))}
                  </Fragment>
                )
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-line2 font-bold text-ink">
                <td className="px-2 py-1.5" colSpan={4}>Total</td>
                <td className="px-2 py-1.5 text-right">{num(tot.prom)}</td>
                <td className="px-2 py-1.5 text-right">{num(tot.unid)}</td>
                <td className="px-2 py-1.5 text-right">{plata(tot.monto)}</td>
                {comisiones && <td />}
                {comisiones && <td className="px-2 py-1.5 text-right">{plata(porVen.reduce((a, [v, s]) => { const pc = pctComision(v); return a + (pc == null ? 0 : (s.monto * pc) / 100) }, 0))}</td>}
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-sub">
          {comisiones
            ? 'Comisión = la del legajo en RR. HH. (Empleados), como % de la venta del período (0,7 = 0,7 %).'
            : 'Tocá un vendedor para abrirlo por material. Promos = cantidad de promos de los renglones (PROMDET de Dragon).'}
          {' '}Puesto y carga horaria (horas por semana del contrato) salen del legajo en RR. HH.; Local = donde más vendió (pasá el mouse si vendió en más de uno).
        </p>
      </Seccion>

      <TotalPorPromo porPromo={porPromo} nomPromo={(p) => datos.promos[p] ?? ''} color={colores.promo} />
    </>
  )
}

export function TotalPorPromo({ porPromo, nomPromo, color }: { porPromo: [string, Suma][]; nomPromo: (p: string) => string; color: string }) {
  const tot = porPromo.reduce((a, [, s]) => ({ prom: a.prom + s.prom, monto: a.monto + s.monto }), { prom: 0, monto: 0 })
  return (
    <Seccion className="mb-4" icono={<BadgePercent size={15} style={{ color }} aria-hidden />} titulo="Total por promo">
      <div className="max-h-[420px] overflow-auto">
        <table className="w-full min-w-[560px] text-[12.5px] tabular-nums">
          <thead className="sticky top-0 bg-surface text-[10px] uppercase tracking-wider text-sub">
            <tr className="border-b border-line">
              <th className="px-2 py-1.5 text-left">Promo</th>
              <th className="px-2 py-1.5 text-left">Descripción</th>
              <th className="px-2 py-1.5 text-right">Promos</th>
              <th className="px-2 py-1.5 text-right">Venta $</th>
            </tr>
          </thead>
          <tbody>
            {porPromo.map(([p, s]) => (
              <tr key={p} className="border-b border-line">
                <td className="whitespace-nowrap px-2 py-1.5 text-ink"><Tag size={12} className="mr-1 inline text-sub" />{p}</td>
                <td className="px-2 py-1.5 text-sub">{nomPromo(p)}</td>
                <td className="px-2 py-1.5 text-right font-semibold text-ink">{num(s.prom)}</td>
                <td className="px-2 py-1.5 text-right text-ink">{plata(s.monto)}</td>
              </tr>
            ))}
            {!porPromo.length && <tr><td colSpan={4} className="py-6 text-center text-xs text-sub">Sin promos en el período.</td></tr>}
          </tbody>
          {porPromo.length > 0 && (
            <tfoot><tr className="border-t border-line2 font-bold text-ink"><td className="px-2 py-1.5" colSpan={2}>Total</td><td className="px-2 py-1.5 text-right">{num(tot.prom)}</td><td className="px-2 py-1.5 text-right">{plata(tot.monto)}</td></tr></tfoot>
          )}
        </table>
      </div>
      <p className="mt-2 text-[11px] text-sub">Venta $ = el monto de los renglones que llevaron esa promo.</p>
    </Seccion>
  )
}
