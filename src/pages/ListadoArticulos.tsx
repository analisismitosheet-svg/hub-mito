import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Download, Loader2, RefreshCw, TableProperties, TriangleAlert } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import FiltroDesplegable from '@/components/reparto/FiltroDesplegable'
import { FILTROS } from '@/lib/reparto'
import { Seg, num, fechaCorta } from '@/components/analisisVentas/comun'
import {
  NO_MINORISTAS, pedirListado,
  type DimFiltro, type Listado, type PedidoAnalisis,
} from '@/lib/analisisVentas'

/**
 * Compras > Listado de artículos (/compras/listado-articulos, permiso analisis_ventas.view).
 * Una fila por artículo con los filtros de la página del Power BI (ID + adicional, locales, proveedor, material,
 * temporada, año, línea, familia, género, grupo y TODO / CF-ZTH / MARCAS) y Excel.
 * Lo arma el Puente SQL (accion 'listado_articulos' en puente-sql/analisis-ventas.js + sql/listado-articulos.sql):
 * stock de la foto de hoy, venta de la memoria de Análisis ventas, precios, ingresos y pedidos de compra de Dragon.
 */

type Bases = 'locales' | 'todo'
type Origen = '' | 'MITO' | 'MARCAS'
const I = { cod: 0, nom: 1, precio: 2, outlet: 3, prov: 4, mat: 5, grupo: 6, linea: 7, anio: 8, total: 9, stock: 10, v12: 11, v7: 12, ped: 13, ing: 14, cuanto: 15, temp: 16, publ: 17, flia: 18, gen: 19 } as const
type Col = keyof typeof I | 'dias'

const plata = (n: number) => (n > 0 ? `$ ${num(n)}` : '')
const diasDesde = (dia: string, hoy: string) => (dia ? Math.round((Date.parse(`${hoy}T12:00:00`) - Date.parse(`${dia}T12:00:00`)) / 86_400_000) : null)
const POR_PAGINA = 200

export default function ListadoArticulos() {
  const [bases, setBases] = useState<Bases>('locales')
  const [origen, setOrigen] = useState<Origen>('')
  const [locSel, setLocSel] = useState<Set<string>>(new Set())
  const [sel, setSel] = useState<Record<DimFiltro, Set<string>>>(
    () => Object.fromEntries(FILTROS.map((f) => [f.k, new Set<string>()])) as Record<DimFiltro, Set<string>>,
  )
  const [buscar, setBuscar] = useState('')
  const [buscarD, setBuscarD] = useState('')
  const [todos, setTodos] = useState(false)
  const [orden, setOrden] = useState<{ col: Col; desc: boolean }>({ col: 'cod', desc: false })
  const [ver, setVer] = useState(POR_PAGINA)
  const [datos, setDatos] = useState<Listado | null>(null)
  const [opciones, setOpciones] = useState<NonNullable<Extract<Listado, { estado: 'listo' }>['opciones']> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const [bajando, setBajando] = useState(false)
  const [vuelta, setVuelta] = useState(0)
  const [forzar, setForzar] = useState(false)
  const id = useRef(0)

  useEffect(() => { const t = setTimeout(() => setBuscarD(buscar.trim().toUpperCase()), 500); return () => clearTimeout(t) }, [buscar])

  const filtros = useMemo<PedidoAnalisis['filtros']>(() => {
    const f: PedidoAnalisis['filtros'] = {}
    for (const x of FILTROS) if (sel[x.k].size) f[x.k] = [...sel[x.k]]
    if (locSel.size) f.locales = [...locSel]
    if (bases === 'locales') f.excluir = NO_MINORISTAS
    if (origen) f.origen = origen
    return f
  }, [sel, locSel, bases, origen])

  // «Días» ordena por el último ingreso al revés (más días = ingreso más viejo)
  const ordenPuente = useMemo(() => (orden.col === 'dias' ? { col: I.ing, desc: !orden.desc } : { col: I[orden.col], desc: orden.desc }), [orden])
  const clave = JSON.stringify({ filtros, buscarD, todos, ordenPuente })
  useEffect(() => { setVer(POR_PAGINA) }, [clave])
  useEffect(() => {
    const yo = ++id.current
    const ctrl = new AbortController()
    setCargando(true)
    const t = setTimeout(() => {
      pedirListado({ filtros, buscar: buscarD, todos, top: 3000, orden: ordenPuente, forzar, opciones: !opciones }, ctrl.signal)
        .then((d) => {
          if (yo !== id.current) return
          if (d.estado !== 'listo' && d.estado !== 'calculando') throw new Error('El Puente SQL no tiene el Listado de artículos todavía: hay que reiniciarlo.')
          setError(null)
          setForzar(false)
          if (d.estado === 'listo') {
            setDatos(d)
            if (d.opciones) setOpciones(d.opciones)
            if (d.faltan > 0) setTimeout(() => { if (yo === id.current) setVuelta((v) => v + 1) }, 5000)
          } else {
            setDatos((p) => p ?? d)
            setTimeout(() => { if (yo === id.current) setVuelta((v) => v + 1) }, 4000)
          }
        })
        .catch((e: Error) => { if (yo === id.current && e.name !== 'AbortError') setError(e.message) })
        .finally(() => { if (yo === id.current) setCargando(false) })
    }, 300)
    return () => { clearTimeout(t); ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, vuelta])

  const listo = datos?.estado === 'listo' ? datos : null
  const nombres = useMemo(() => {
    const m = new Map<string, string>()
    if (opciones) for (const k of Object.keys(opciones) as DimFiltro[]) for (const o of opciones[k] ?? []) m.set(`${k}|${o.cod}`, o.nom)
    return m
  }, [opciones])
  const con = (k: DimFiltro, cod: string) => {
    if (!cod) return ''
    const n = nombres.get(`${k}|${cod}`)
    return n ? `${cod} - ${n}` : cod
  }
  const opcionesDe = (k: DimFiltro) => (opciones?.[k] ?? []).map((o) => ({ id: o.cod, label: o.nom ? `${o.cod} ${o.nom}` : o.cod }))
  const opcionesLocales = (listo?.locales ?? [])
    .filter((l) => bases === 'todo' || !NO_MINORISTAS.includes(l.cod))
    .map((l) => ({ id: l.cod, label: l.nom ? `${l.cod} · ${l.nom}` : l.cod }))
  const hayFiltros = FILTROS.some((f) => sel[f.k].size) || locSel.size > 0 || !!buscar || bases !== 'locales' || !!origen || todos
  const limpiar = () => {
    setSel(Object.fromEntries(FILTROS.map((f) => [f.k, new Set<string>()])) as Record<DimFiltro, Set<string>>)
    setLocSel(new Set()); setBuscar(''); setBases('locales'); setOrigen(''); setTodos(false)
  }

  const hoy = listo?.hoy ?? ''
  // el puente ya las manda ordenadas (y cortadas en las primeras 3000 de ese orden)
  const filas = listo?.filas ?? []

  const ordenar = (col: Col) => setOrden((o) => (o.col === col ? { col, desc: !o.desc } : { col, desc: !['cod', 'nom', 'prov', 'mat', 'grupo', 'linea', 'temp'].includes(col) }))

  async function excel() {
    if (!listo) return
    setBajando(true)
    try {
      // el Excel lleva todo lo filtrado (hasta 25.000 artículos), no solo lo que se ve
      const d = listo.encontrados > listo.filas.length
        ? await pedirListado({ filtros, buscar: buscarD, todos, top: 25_000, orden: ordenPuente })
        : listo
      if (d.estado !== 'listo') throw new Error('El puente todavía está calculando: probá de nuevo en unos segundos.')
      const XLSX = await import('xlsx')
      const filasX = d.filas.map((f) => ({
        CODIGO: f[I.cod],
        DESCRIPCION: f[I.nom],
        'PRECIO PUBLICO': f[I.precio] || null,
        OUTLET: f[I.outlet] || null,
        PROVEEDOR: con('prov', f[I.prov]),
        MAT: f[I.mat],
        'GRUPO DESCRIPCION': con('grupo', f[I.grupo]),
        LINEA: f[I.linea],
        'AÑO': f[I.anio] ? Number(f[I.anio]) || f[I.anio] : '',
        'TOTAL STOCK': f[I.total],
        STOCK: f[I.stock],
        '1 Año': f[I.v12] || null,
        '7 meses': f[I.v7] || null,
        'Pedidos Este Año': f[I.ped] || null,
        DIAS: diasDesde(f[I.ing], d.hoy),
        CUANTO: f[I.cuanto] || null,
        'ULTIMO INGRESO': f[I.ing] ? new Date(`${f[I.ing]}T12:00:00`) : null,
        TEMPORADA: nombres.get(`temp|${f[I.temp]}`) || f[I.temp],
        PUBLICADO: !!f[I.publ],
        FAMILIA: con('flia', f[I.flia]),
        GENERO: f[I.gen],
      }))
      const ws = XLSX.utils.json_to_sheet(filasX, { cellDates: true })
      // formatos: precios con $ y la fecha dd/mm/aaaa
      const rango = XLSX.utils.decode_range(ws['!ref'] ?? 'A1')
      for (let r = 1; r <= rango.e.r; r++) {
        for (const c of [2, 3]) { const x = ws[XLSX.utils.encode_cell({ r, c })]; if (x && x.t === 'n') x.z = '"$"#,##0' }
        const fch = ws[XLSX.utils.encode_cell({ r, c: 16 })]; if (fch && fch.t === 'd') fch.z = 'dd/mm/yyyy'
      }
      ws['!cols'] = [14, 50, 14, 12, 28, 6, 26, 8, 6, 12, 10, 9, 9, 16, 7, 9, 14, 14, 11, 22, 10].map((w) => ({ wch: w }))
      ws['!autofilter'] = { ref: ws['!ref'] ?? 'A1' }
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Listado')
      XLSX.writeFile(wb, `listado-articulos-${d.hoy}.xlsx`)
      if (d.encontrados > d.filas.length) setError(`El Excel lleva ${num(d.filas.length)} de ${num(d.encontrados)} artículos: filtrá un poco más para bajar todo.`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBajando(false)
    }
  }

  const k = listo?.kpis
  const Th = ({ col, children, der = false, w }: { col: Col; children: ReactNode; der?: boolean; w?: string }) => (
    <th className={`sticky top-0 z-10 cursor-pointer select-none whitespace-nowrap border-b border-line2 bg-surface2 px-2 py-2 text-[10.5px] font-bold uppercase tracking-wide text-sub hover:text-ink ${der ? 'text-right' : 'text-left'} ${w ?? ''}`}
      onClick={() => ordenar(col)} aria-sort={orden.col === col ? (orden.desc ? 'descending' : 'ascending') : 'none'}>
      <span className="inline-flex items-center gap-0.5">
        {children}
        {orden.col === col && (orden.desc ? <ArrowDown size={11} /> : <ArrowUp size={11} />)}
      </span>
    </th>
  )

  return (
    <Layout>
      <BackButton />
      <header className="mb-4 mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
          <TableProperties size={22} className="text-cyan-400" aria-hidden /> Listado de artículos
        </h1>
        <span className="text-xs text-sub/80">Precio, stock, venta, pedidos e ingresos por artículo · Dragon, todas las bases</span>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={() => { setForzar(true); setVuelta((v) => v + 1) }} className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line">
            {cargando ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Actualizar
          </button>
          <button type="button" disabled={!listo || bajando} onClick={excel} className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line disabled:opacity-40">
            {bajando ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Excel
          </button>
        </div>
      </header>

      <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col text-[11px] text-sub">
            ID + adicional
            <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Código o descripción" className="mt-1 h-9 w-64 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
          </label>
          <div className="flex flex-col text-[11px] text-sub">
            Todo / CF-ZTH
            <div className="mt-1"><Seg valor={origen} onChange={setOrigen} opciones={[['', 'Todo'], ['MITO', 'CF-ZTH'], ['MARCAS', 'Marcas']]} /></div>
          </div>
          <div className="flex flex-col text-[11px] text-sub">
            Stock y venta de
            <div className="mt-1"><Seg valor={bases} onChange={(v) => { setBases(v); setLocSel(new Set()) }} opciones={[['locales', 'Solo locales'], ['todo', 'Todas las bases']]} /></div>
          </div>
          <label className="flex h-9 items-center gap-2 text-xs text-sub">
            <input type="checkbox" checked={todos} onChange={(e) => setTodos(e.target.checked)} className="h-4 w-4 accent-cyan-500" />
            Incluir artículos sin stock ni movimiento
          </label>
          {hayFiltros && <button type="button" className="h-9 text-xs text-sky-400" onClick={limpiar}>Borrar todas las segmentaciones</button>}
        </div>
        <div className="mt-3 grid gap-x-5 gap-y-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <FiltroDesplegable titulo="Locales" todos="Todos" opciones={opcionesLocales} valor={locSel} onChange={setLocSel} />
          {FILTROS.map((f) => (
            <FiltroDesplegable key={f.k} titulo={f.titulo} opciones={opcionesDe(f.k)} valor={sel[f.k]}
              onChange={(s) => setSel((p) => ({ ...p, [f.k]: s }))} todos="Todas" />
          ))}
        </div>
      </section>

      {error && <div className="mb-4 flex items-start gap-2 rounded-2xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300"><TriangleAlert size={16} className="mt-0.5 shrink-0" /> {error}</div>}
      {!listo && !error && (
        <div className="flex items-center gap-2 p-6 text-sm text-sub"><Loader2 size={16} className="animate-spin" /> {datos?.estado === 'calculando' ? 'Leyendo stock, precios e ingresos de Dragon (tarda unos segundos)…' : 'Calculando…'}</div>
      )}
      {listo && listo.faltan > 0 && (
        <div className="mb-4 flex items-center gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
          <Loader2 size={16} className="animate-spin" /> Bajando del SQL la venta de {listo.faltan} días que faltan. Los números se completan solos.
        </div>
      )}
      {listo && listo.fallidas.length > 0 && (
        <div className="mb-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
          No se pudo leer el stock de: {listo.fallidas.map((f) => f.base).join(', ')}.
        </div>
      )}

      {listo && k && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {[
              { l: 'Artículos', v: num(k.arts), s: todos ? 'todos los del filtro' : 'con stock, venta, pedido o ingreso' },
              { l: 'Total stock', v: num(k.total), s: 'todas las bases' },
              { l: 'Stock', v: num(k.stock), s: locSel.size ? `${locSel.size} local${locSel.size > 1 ? 'es' : ''}` : bases === 'locales' ? 'solo locales' : 'todas las bases' },
              { l: 'Venta 1 año (u.)', v: num(k.v12), s: `${fechaCorta(listo.d12)} al ${fechaCorta(listo.ayer)}` },
              { l: 'Venta 7 meses (u.)', v: num(k.v7), s: `${fechaCorta(listo.d7)} al ${fechaCorta(listo.ayer)}` },
              { l: 'Pedidos este año (u.)', v: num(k.ped), s: 'pedidos de compra INDOD' },
            ].map((x) => (
              <div key={x.l} className="rounded-2xl border border-line bg-surface p-3">
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-cyan-400">{x.l}</div>
                <div className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight text-ink">{x.v}</div>
                <div className="text-[11px] text-sub">{x.s}</div>
              </div>
            ))}
          </div>

          <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] text-sub">
            {listo.encontrados > listo.filas.length
              ? <span className="text-amber-300">Se ven los primeros {num(listo.filas.length)} de {num(listo.encontrados)} artículos en este orden: filtrá para achicar. El Excel lleva hasta 25.000.</span>
              : <span>{num(listo.encontrados)} artículos</span>}
            <span className="ml-auto">Stock de las {new Date(listo.stock_al).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} · precios e ingresos de las {new Date(listo.datos_al).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} · tocá un título para ordenar</span>
          </div>
          <div className="max-h-[70vh] overflow-auto rounded-2xl border border-line bg-surface">
            <table className="w-full border-separate border-spacing-0 text-[11.5px]">
              <thead>
                <tr>
                  <Th col="cod">Código</Th>
                  <Th col="nom" w="min-w-[260px]">Descripción</Th>
                  <Th col="precio" der>Precio público</Th>
                  <Th col="outlet" der>Outlet</Th>
                  <Th col="prov">Proveedor</Th>
                  <Th col="mat">Mat</Th>
                  <Th col="grupo">Grupo descripción</Th>
                  <Th col="linea">Línea</Th>
                  <Th col="anio" der>Año</Th>
                  <Th col="total" der>Total stock</Th>
                  <Th col="stock" der>Stock</Th>
                  <Th col="v12" der>1 año</Th>
                  <Th col="v7" der>7 meses</Th>
                  <Th col="ped" der>Pedidos este año</Th>
                  <Th col="dias" der>Días</Th>
                  <Th col="cuanto" der>Cuánto</Th>
                  <Th col="ing" der>Último ingreso</Th>
                  <Th col="temp">Temporada</Th>
                  <Th col="publ">Publicado</Th>
                </tr>
              </thead>
              <tbody>
                {filas.slice(0, ver).map((f) => {
                  const dias = diasDesde(f[I.ing], hoy)
                  return (
                    <tr key={f[I.cod]} className="odd:bg-white/[.02] hover:bg-cyan-500/[.06]">
                      <td className="whitespace-nowrap px-2 py-1 font-mono text-ink">{f[I.cod]}</td>
                      <td className="max-w-[360px] truncate px-2 py-1 text-ink" title={f[I.nom]}>{f[I.nom]}</td>
                      <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums text-ink">{plata(f[I.precio])}</td>
                      <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums text-ink">{plata(f[I.outlet])}</td>
                      <td className="max-w-[180px] truncate px-2 py-1 text-ink" title={con('prov', f[I.prov])}>{con('prov', f[I.prov])}</td>
                      <td className="px-2 py-1 text-ink" title={con('mat', f[I.mat])}>{f[I.mat]}</td>
                      <td className="max-w-[170px] truncate px-2 py-1 text-ink" title={con('grupo', f[I.grupo])}>{con('grupo', f[I.grupo])}</td>
                      <td className="px-2 py-1 text-ink" title={con('linea', f[I.linea])}>{f[I.linea]}</td>
                      <td className="px-2 py-1 text-right tabular-nums text-ink">{f[I.anio]}</td>
                      <td className="px-2 py-1 text-right tabular-nums text-ink">{num(f[I.total])}</td>
                      <td className="px-2 py-1 text-right tabular-nums text-ink">{num(f[I.stock])}</td>
                      <td className="px-2 py-1 text-right tabular-nums text-ink">{f[I.v12] ? num(f[I.v12]) : ''}</td>
                      <td className="px-2 py-1 text-right tabular-nums text-ink">{f[I.v7] ? num(f[I.v7]) : ''}</td>
                      <td className="px-2 py-1 text-right tabular-nums text-ink">{f[I.ped] ? num(f[I.ped]) : ''}</td>
                      <td className="px-2 py-1 text-right tabular-nums text-ink">{dias ?? ''}</td>
                      <td className="px-2 py-1 text-right tabular-nums text-ink">{f[I.cuanto] ? num(f[I.cuanto]) : ''}</td>
                      <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums text-ink">{f[I.ing] ? fechaCorta(f[I.ing]) : ''}</td>
                      <td className="whitespace-nowrap px-2 py-1 text-ink">{nombres.get(`temp|${f[I.temp]}`) || f[I.temp]}</td>
                      <td className={`px-2 py-1 ${f[I.publ] ? 'text-emerald-400' : 'text-sub'}`}>{f[I.publ] ? 'Sí' : 'No'}</td>
                    </tr>
                  )
                })}
                {!filas.length && (
                  <tr><td colSpan={19} className="p-6 text-center text-sm text-sub">No hay artículos con estos filtros.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          {filas.length > ver && (
            <div className="mt-2 flex justify-center gap-3 text-xs">
              <button type="button" className="text-sky-400" onClick={() => setVer((v) => v + POR_PAGINA * 5)}>Ver {num(Math.min(POR_PAGINA * 5, filas.length - ver))} más</button>
              <span className="text-sub">({num(ver)} de {num(filas.length)})</span>
            </div>
          )}
        </>
      )}
    </Layout>
  )
}
