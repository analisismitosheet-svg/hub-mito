import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Download, Loader2, RefreshCw, TriangleAlert, Zap } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import { coloresUnicos } from '@/lib/coloresUnicos'
import { PARAMS_INICIALES, pedirVuelan, type Ingreso, type ParamsVuelan, type Vuelan } from '@/lib/ingresosVuelan'

/**
 * Compras > Ingresos que vuelan (/compras/ingresos-vuelan, permiso analisis_ventas.view).
 * Artículos nuevos que los locales aceptaron hace pocos días y se venden rápido: % vendido, velocidad
 * contando solo días con stock, días para agotar contra el lead time, comparación con su línea,
 * talles, locales y recompra sugerida.
 * Fecha de ingreso = cuando el LOCAL ACEPTA la mercadería (movimiento de stock de entrada en su base).
 * Lo calcula el Puente SQL (puente-sql/ingresos-vuelan.js); la primera vez tarda ~40 s y queda 30 min.
 * Maqueta: mockups/compras-planificacion.html (solapa «Ingresos que vuelan»).
 */

const nf = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const num = (n: number) => nf.format(Math.round(n))
const dec = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 1 })
const millones = (n: number) => (Math.abs(n) >= 1e6 ? `$ ${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M` : `$ ${num(n)}`)
const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

const [cTitulo, cIngresos, cVuelan, cAgotados, cRecompra] = coloresUnicos(['#e11d48', '#38bdf8', '#a3e635', '#f97316', '#a78bfa'])

const ESTADOS: Record<Ingreso['estado'], [string, string]> = {
  urgente: ['Urgente', 'bg-rose-500 text-white'],
  vuela: ['Vuela', 'bg-lime-400 text-slate-900'],
  muestra: ['Muestra chica', 'bg-slate-500/30 text-ink'],
  normal: ['Normal', 'bg-surface2 text-sub'],
}

const CAMPOS: [keyof ParamsVuelan, string, number, number, number][] = [
  // campo, etiqueta, mín, máx, paso
  ['ventana', 'Aceptados por el local hace ≤ (días)', 1, 90, 1],
  ['min', 'Mínimo aceptado (u.)', 1, 10000, 1],
  ['pct14', '% vendido en 14 días ≥', 1, 100, 5],
  ['mult', 'Vende × su línea ≥', 1, 20, 0.5],
  ['vend_min', 'Vendidas mínimas para alertar', 0, 1000, 1],
  ['lt', 'Lead time (días)', 1, 365, 1],
]

function Curva({ f }: { f: Ingreso }) {
  const serie = f.serie ?? []
  if (!serie.length) return null
  const W = 240, H = 64, n = Math.max(serie.length, 14)
  let acc = 0
  const pts = serie.map((s, i) => {
    acc += s.venta
    return `${((i + 1) / n) * W},${H - Math.min(1, acc / Math.max(1, f.aceptado)) * H}`
  })
  const maxSt = Math.max(1, ...serie.map((s) => s.stock))
  const stock = serie.map((s, i) => `${((i + 1) / n) * W},${H - (s.stock / maxSt) * H * 0.9}`)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-16 w-full" preserveAspectRatio="none" aria-label="Venta acumulada y stock desde el ingreso">
      {serie.map((s, i) => (s.stock <= 0 ? <rect key={s.dia} x={(i / n) * W} y={0} width={W / n} height={H} fill="rgba(244,63,94,.18)" /> : null))}
      <polyline fill="none" stroke="#64748b" strokeDasharray="4 3" strokeWidth={1.2} points={`0,${H} ${stock.join(' ')}`} />
      <polyline fill="none" stroke="#a3e635" strokeWidth={2.2} points={`0,${H} ${pts.join(' ')}`} />
    </svg>
  )
}

function Barra({ pct, color }: { pct: number; color: string }) {
  return (
    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface2">
      <i className="block h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: color }} />
    </div>
  )
}

function Tarjeta({ f, lt }: { f: Ingreso; lt: number }) {
  const [en, ec] = ESTADOS[f.estado]
  const maxLoc = Math.max(1, ...f.locales.map((l) => l.vendido))
  const [todos, setTodos] = useState(false)
  const locales = todos ? f.locales : f.locales.slice(0, 6)
  // locales que se quedaron sin stock vendiendo y locales con stock quieto: sugerencia de transferencia
  const vacios = f.locales.filter((l) => l.stock <= 0 && l.vendido > 0).map((l) => l.loc)
  const quietos = f.locales.filter((l) => l.stock >= 3 && l.vendido <= 1).map((l) => l.loc)
  const tallesAg = f.talles.filter((t) => t.ing > 0 && t.vend / t.ing >= 0.9).map((t) => t.tal)
  const dato = (titulo: string, cuerpo: ReactNode) => (
    <div className="rounded-lg bg-surface2 p-2">
      <p className="text-[10px] text-sub">{titulo}</p>
      <div className="text-xs text-ink">{cuerpo}</div>
    </div>
  )
  return (
    <article className="rounded-2xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${ec}`}>{en}</span>
        <b className="text-sm text-ink">{f.nombre || f.art}</b>
        <span className="font-mono text-[11px] text-sub">{f.art}</span>
        <span className="ml-auto text-[11px] text-sub">{f.prov} · aceptado hace {f.edad} días ({fechaCorta(f.primer)})</span>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-[1fr_1.2fr]">
        <div className="grid grid-cols-2 gap-2">
          {dato('Vendido', <>{num(f.vendido)} de {num(f.aceptado)} · <b className="text-lime-400">{dec(f.pct)} %</b></>)}
          {dato('Velocidad', <>{dec(f.vel)} u./día <span className="text-sub">· últ. 7: {dec(f.vel7)}</span></>)}
          {dato('Días para agotar', f.stock <= 0 ? <b className="text-rose-400">agotado</b>
            : f.agota == null ? <span className="text-sub">sin venta en 7 días</span>
            : <><b className={f.agota < lt ? 'text-rose-400' : ''}>{num(f.agota)}</b> <span className="text-sub">vs lead time {lt} (supuesto)</span></>)}
          {dato('Vs. su línea', f.x_linea == null ? '—' : <><b>{dec(f.x_linea)}×</b> <span className="text-sub">{f.base_linea === 'línea' ? `línea ${f.linea || 's/d'}` : 'todos los ingresos'}</span></>)}
        </div>
        <div className="rounded-lg bg-surface2 p-2">
          <p className="text-[10px] text-sub">
            Desde el ingreso: <span className="text-lime-400">━ venta acumulada</span> · <span>┅ stock</span>
            {f.dias_sin_stock > 0 && <span className="text-rose-400"> · ▮ sin stock ({f.dias_sin_stock} días-local)</span>}
          </p>
          <Curva f={f} />
          <p className="text-[10px] text-sub">Stock hoy: <b className="text-ink">{num(f.stock)}</b> en {f.locales.filter((l) => l.stock > 0).length} de {f.locales.length} locales</p>
        </div>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wide text-sub">Por talle (vendido / aceptado · stock)</p>
          <div className="mt-1 space-y-1">
            {f.talles.map((t) => {
              const p = t.ing ? (t.vend / t.ing) * 100 : 0
              return (
                <div key={t.tal} className="flex items-center gap-2 text-[11px]">
                  <span className="w-9 truncate text-ink">{t.tal || '—'}</span>
                  <Barra pct={p} color={p >= 90 ? '#f43f5e' : p >= 40 ? '#a3e635' : '#64748b'} />
                  <span className="w-20 text-right tabular-nums text-sub">{num(t.vend)}/{num(t.ing)} · {num(t.stock)}</span>
                </div>
              )
            })}
          </div>
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wide text-sub">Por local (vendido · stock)</p>
          <div className="mt-1 space-y-1">
            {locales.map((l) => (
              <div key={l.loc} className="flex items-center gap-2 text-[11px]" title={`Aceptó ${num(l.aceptado)} el ${fechaCorta(l.aceptado_el)} · ${l.dias_con_stock} de ${l.dias} días con stock`}>
                <span className="w-20 truncate text-ink">{l.loc}</span>
                <Barra pct={(l.vendido / maxLoc) * 100} color="#0ea5e9" />
                <span className="w-16 text-right tabular-nums text-sub">{num(l.vendido)} · <span className={l.stock <= 0 ? 'text-rose-400' : ''}>{num(l.stock)}</span></span>
              </div>
            ))}
            {f.locales.length > 6 && (
              <button type="button" onClick={() => setTodos((v) => !v)} className="text-[11px] font-semibold text-sky-400 hover:underline">
                {todos ? 'Ver menos' : `Ver los ${f.locales.length} locales`}
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1">
        {f.motivos.map((m) => <span key={m} className="rounded-full bg-lime-400/15 px-2 py-0.5 text-[10px] font-bold text-lime-300">{m}</span>)}
        {f.costo == null && <span className="rounded-full border border-dashed border-line2 px-2 py-0.5 text-[10px] font-bold text-sub">sin costo</span>}
      </div>
      <div className="mt-2 rounded-xl bg-surface2 p-2 text-xs text-ink">
        <b>→ {f.recompra > 0
          ? `Recomprar ${num(f.recompra)} u.${f.inversion ? ` (${millones(f.inversion)} a costo)` : ''}${f.edad < 14 ? ', en dos tandas: tiene menos de 14 días y el pico inicial suele bajar' : ''}.`
          : 'Hoy no hace falta recomprar: el stock cubre el lead time con la venta de los últimos 7 días.'}</b>
        {tallesAg.length > 0 && <span> Cargar la curva a {tallesAg.join(', ')} (agotados).</span>}
        {vacios.length > 0 && quietos.length > 0 && <span> Mientras tanto, pasar de {quietos.slice(0, 3).join(', ')} a {vacios.slice(0, 3).join(', ')}.</span>}
      </div>
    </article>
  )
}

/** El contenido de la pantalla: también va como solapa de Planificación de compras (embebido). */
export function IngresosVuelanContenido({ embebido = false }: { embebido?: boolean }) {
  const [params, setParams] = useState<ParamsVuelan>(PARAMS_INICIALES)
  const [borrador, setBorrador] = useState<ParamsVuelan>(PARAMS_INICIALES)
  const [datos, setDatos] = useState<Vuelan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const [vuelta, setVuelta] = useState(0)
  const forzar = useRef(false)
  const pedido = useRef(0)

  // los parámetros se aplican medio segundo después de dejar de tipear
  useEffect(() => {
    const t = setTimeout(() => setParams(borrador), 600)
    return () => clearTimeout(t)
  }, [borrador])

  useEffect(() => {
    const id = ++pedido.current
    const ctrl = new AbortController()
    setCargando(true)
    const f = forzar.current
    forzar.current = false
    pedirVuelan({ ...params, forzar: f }, ctrl.signal)
      .then((d) => {
        if (id !== pedido.current) return
        setError(null)
        if (d.estado === 'listo') setDatos(d)
        else setTimeout(() => { if (id === pedido.current) setVuelta((v) => v + 1) }, 5000) // el puente sigue calculando
      })
      .catch((e: Error) => { if (id === pedido.current && e.name !== 'AbortError') setError(e.message) })
      .finally(() => { if (id === pedido.current) setCargando(false) })
    return () => ctrl.abort()
  }, [params, vuelta])

  const listo = datos?.estado === 'listo' ? datos : null
  const r = listo?.resumen
  const basesMal = listo?.bases.filter((b) => !b.ok) ?? []

  async function bajarExcel() {
    if (!listo) return
    const XLSX = await import('xlsx')
    const fila = (f: Ingreso) => ({
      Estado: ESTADOS[f.estado][0], Artículo: f.art, Descripción: f.nombre, Proveedor: f.prov, Línea: f.linea,
      'Aceptado el': f.primer.slice(0, 10), 'Días': f.edad, Aceptado: f.aceptado, Vendido: f.vendido, '% vendido': f.pct, '% en 14 días': f.pct14,
      'Stock hoy': f.stock, 'Venta/día': f.vel, 'Venta/día últ. 7': f.vel7, 'Días para agotar': f.agota, 'Vs. su línea': f.x_linea,
      Locales: f.locales.length, 'Días-local sin stock': f.dias_sin_stock, 'Recompra (u.)': f.recompra, 'Recompra ($ costo)': f.inversion,
      Motivos: f.motivos.join(' · '), Aviso: f.aviso ?? '',
    })
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(listo.alertas.map(fila)), 'Vuelan')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(listo.observacion.map(fila)), 'En observación')
    XLSX.writeFile(wb, `ingresos-que-vuelan-${listo.hoy}.xlsx`)
  }

  const kpi = (l: string, c: string, v: string, sub: string) => (
    <div className="min-w-[150px] flex-1 rounded-2xl border border-line bg-surface p-3">
      <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: c }}>{l}</div>
      <div className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight text-ink">{v}</div>
      <div className="text-[11px] text-sub">{sub}</div>
    </div>
  )

  return (
    <>
      {!embebido && <BackButton />}
      <header className="mb-4 mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        {embebido ? (
          <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-sub">
            <Zap size={16} style={{ color: cTitulo }} aria-hidden /> Ingresos que vuelan
          </h2>
        ) : (
          <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
            <Zap size={22} style={{ color: cTitulo }} aria-hidden /> Ingresos que vuelan
          </h1>
        )}
        <span className="text-xs text-sub/80">
          Artículos nuevos desde que cada local los aceptó
          {listo && <> · datos de las {hora(listo.en)} · venta hasta el {fechaCorta(listo.venta_hasta)}</>}
        </span>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={() => { forzar.current = true; setVuelta((v) => v + 1) }} disabled={cargando}
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line disabled:opacity-60">
            {cargando ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Actualizar
          </button>
          <button type="button" disabled={!listo} onClick={bajarExcel}
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line disabled:opacity-40">
            <Download size={14} /> Excel
          </button>
        </div>
      </header>

      <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-end gap-3 text-xs">
          {CAMPOS.map(([k, t, min, max, paso]) => (
            <label key={k} className="flex flex-col gap-1">
              <span className="text-sub">{t}</span>
              <input type="number" min={min} max={max} step={paso} value={borrador[k]}
                onChange={(e) => { const v = Number(e.target.value); if (isFinite(v)) setBorrador((b) => ({ ...b, [k]: v })) }}
                className="h-8 w-24 rounded-lg border border-line bg-surface2 px-2 text-ink" />
            </label>
          ))}
          <p className="max-w-md text-[11px] text-sub lg:ml-auto">
            Vuela si cumple una: % vendido en sus primeros 14 días, se agota antes de que llegue una recompra, o vende más que su línea
            (esta última solo si además vendió al menos la mitad del %). La velocidad cuenta solo los días con stock de cada local.
          </p>
        </div>
      </section>

      {error && (
        <p className="mb-4 flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
          <TriangleAlert size={16} /> {error}
        </p>
      )}
      {!listo && !error && (
        <p className="mb-4 flex items-center gap-2 rounded-xl border border-line bg-surface p-4 text-sm text-sub">
          <Loader2 size={16} className="animate-spin" /> Leyendo las aceptaciones de los locales en Dragon… la primera vez tarda cerca de un minuto.
        </p>
      )}

      {listo && r && (
        <>
          {(basesMal.length > 0 || listo.faltan_dias.length > 0) && (
            <p className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-200">
              <TriangleAlert size={14} />
              {basesMal.length > 0 && <span>No se leyeron: {basesMal.map((b) => b.base.replace('DRAGONFISH_', '')).join(', ')}.</span>}
              {listo.faltan_dias.length > 0 && <span>Faltan {listo.faltan_dias.length} días de venta en la memoria (se completan solos).</span>}
            </p>
          )}

          <div className="mb-4 flex flex-wrap gap-3">
            {kpi('Ingresos nuevos', cIngresos, num(r.ingresos), `${num(r.aceptado)} u. aceptadas en ${listo.parametros.ventana} días`)}
            {kpi('Vuelan', cVuelan, num(r.vuelan), `${num(r.urgentes)} urgentes`)}
            {kpi('Agotados vendiendo', cAgotados, num(r.agotados), 'sin stock en ningún local')}
            {kpi('Recompra sugerida', cRecompra, millones(r.recompra_inv), `${num(r.recompra_u)} u. a costo${r.sin_costo ? ` · ${r.sin_costo} sin costo` : ''}`)}
          </div>

          <div className="mb-4 grid gap-3 xl:grid-cols-2">
            {listo.alertas.map((f) => <Tarjeta key={f.art} f={f} lt={listo.parametros.lt} />)}
            {!listo.alertas.length && <p className="text-sm text-sub">Ningún ingreso de los últimos {listo.parametros.ventana} días cumple los criterios.</p>}
          </div>

          <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-sub">En observación (no disparan alerta) · los que más vendieron</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-left text-[10px] uppercase tracking-wide text-sub">
                  <tr className="border-b border-line">
                    <th className="py-1.5 pr-2">Artículo</th><th className="px-2">Estado</th><th className="px-2 text-right">Días</th>
                    <th className="px-2 text-right">Aceptado</th><th className="px-2 text-right">Vendido</th><th className="px-2 text-right">%</th>
                    <th className="px-2 text-right">Stock</th><th className="px-2 text-right">× línea</th><th className="px-2 text-right">Locales</th><th className="px-2">Aviso</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {listo.observacion.map((f) => (
                    <tr key={f.art} className="text-ink">
                      <td className="py-1.5 pr-2"><span className="font-mono text-[10px] text-sub">{f.art}</span> {f.nombre}</td>
                      <td className="px-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${ESTADOS[f.estado][1]}`}>{ESTADOS[f.estado][0]}</span></td>
                      <td className="px-2 text-right tabular-nums">{f.edad}</td>
                      <td className="px-2 text-right tabular-nums">{num(f.aceptado)}</td>
                      <td className="px-2 text-right tabular-nums">{num(f.vendido)}</td>
                      <td className="px-2 text-right tabular-nums">{dec(f.pct)}</td>
                      <td className="px-2 text-right tabular-nums">{num(f.stock)}</td>
                      <td className="px-2 text-right tabular-nums">{f.x_linea == null ? '—' : `${dec(f.x_linea)}×`}</td>
                      <td className="px-2 text-right tabular-nums">{f.locales.length}</td>
                      <td className="px-2 text-sub">{f.aviso ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="mb-6 rounded-2xl border border-dashed border-line2 p-3 text-[11px] text-sub">
            <b className="text-ink">Supuestos:</b>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {listo.supuestos.map((s) => <li key={s}>{s}</li>)}
              <li>Ingreso nuevo = el artículo no había entrado a ningún local en los 180 días anteriores; fecha = cuando cada local lo aceptó.</li>
            </ul>
          </section>
        </>
      )}
    </>
  )
}

export default function IngresosVuelan() {
  return (
    <Layout>
      <IngresosVuelanContenido />
    </Layout>
  )
}
