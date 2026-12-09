import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowLeftRight, CalendarDays, Camera, CheckCircle2, ChevronDown, FileText, Loader2, Minus, Plus, RefreshCw, ScanBarcode, Trash2, Truck } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import EscanerZxing from '@/components/EscanerZxing'
import RemitoTransferencias from '@/components/RemitoTransferencias'
import { useAuth } from '@/context/AuthContext'
import {
  LOCALES_FACTURA, buscarArticulo, detalleRemito, generarRemito, listarRemitos, nombreRemito, pedirDatosRemito, sugerirArticulos,
  type Articulo, type DatosRemito, type RemitoListado, type ResultadoRemito, type Sugerencia,
} from '@/lib/facturaLocal'

/* ------------------------------------------------------------------ */
/*  Locales → Remitir mercadería. El local manda prendas a otro local   */
/*  con un remito R (PV de remitos a locales) por la API REST de Dragon */
/*  de su base. Mismo Puente que la facturación                         */
/*  (puente-sql/facturacion-locales.js, ops remito_*).                  */
/* ------------------------------------------------------------------ */

interface Renglon { key: string; art: Articulo; color: string; talle: string; cantidad: number }

const nuevaClave = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)
const CLAVE_VENDEDOR = 'facturacion.vendedor'
const titulo = (s: string) => s.toLowerCase().replace(/(^|\s)(\S)/g, (_, a: string, b: string) => a + b.toUpperCase())
const inputCls = 'h-11 w-full min-w-0 rounded-xl border border-line bg-surface2 px-3 text-[15px] text-ink placeholder:text-sub/70'
const stockDe = (r: Renglon) => r.art.variantes.find((v) => v.col === r.color && v.tal === r.talle)?.stock ?? 0

export default function RemitosLocal() {
  const { perfil, isAdmin } = useAuth()
  const propio = (perfil?.local ?? '').toUpperCase()
  const [elegido, setElegido] = useState(LOCALES_FACTURA[0].codigo)
  const local = isAdmin ? elegido : propio
  const habilitado = LOCALES_FACTURA.some((l) => l.codigo === local)
  const nombreLocal = LOCALES_FACTURA.find((l) => l.codigo === local)?.nombre ?? local

  const [pestana, setPestana] = useState<'nuevo' | 'enviados'>('nuevo')
  const [modo, setModo] = useState<'transfer' | 'libre'>('transfer')
  const [datos, setDatos] = useState<DatosRemito | null>(null)
  const [errDatos, setErrDatos] = useState<string | null>(null)

  const [destino, setDestino] = useState('')
  const [motivo, setMotivo] = useState('')
  const [vendedor, setVendedor] = useState(() => localStorage.getItem(CLAVE_VENDEDOR) ?? '')
  const [obs, setObs] = useState('')
  const [renglones, setRenglones] = useState<Renglon[]>([])

  const [codigo, setCodigo] = useState('')
  const [buscando, setBuscando] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)
  const [camara, setCamara] = useState(false)
  const [elegirVariante, setElegirVariante] = useState<Articulo | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [sugerencias, setSugerencias] = useState<Sugerencia[]>([])
  const [sugiriendo, setSugiriendo] = useState(false)

  const [clave, setClave] = useState(nuevaClave)
  const [confirmando, setConfirmando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [errEnvio, setErrEnvio] = useState<{ texto: string; dudosa: boolean } | null>(null)
  const [hecho, setHecho] = useState<Extract<ResultadoRemito, { ok: true }> | null>(null)

  useEffect(() => {
    if (!habilitado) return
    setDatos(null)
    setErrDatos(null)
    pedirDatosRemito(local).then(
      (d) => {
        setDatos(d)
        setMotivo((m) => m || d.motivos[0]?.cod || '')
      },
      (e: Error) => setErrDatos(e.message),
    )
  }, [local, habilitado])

  useEffect(() => {
    if (vendedor) localStorage.setItem(CLAVE_VENDEDOR, vendedor)
  }, [vendedor])

  useEffect(() => {
    const t = codigo.trim()
    if (t.length < 2 || /[!%]/.test(t) || /^\d{12,14}$/.test(t) || !habilitado) {
      setSugerencias([])
      setSugiriendo(false)
      return
    }
    let vivo = true
    const id = setTimeout(() => {
      setSugiriendo(true)
      sugerirArticulos(local, t)
        .then((r) => vivo && setSugerencias(r.resultados))
        .catch(() => vivo && setSugerencias([]))
        .finally(() => vivo && setSugiriendo(false))
    }, 300)
    return () => {
      vivo = false
      clearTimeout(id)
      setSugiriendo(false)
    }
  }, [codigo, local, habilitado])

  const unidades = renglones.reduce((s, r) => s + r.cantidad, 0)

  /* ---------------------------- artículos ---------------------------- */

  const agregar = useCallback((a: Articulo, color: string, talle: string) => {
    const stock = a.variantes.find((v) => v.col === color && v.tal === talle)?.stock ?? 0
    setRenglones((rs) => {
      const i = rs.findIndex((r) => r.art.art === a.art && r.color === color && r.talle === talle)
      const ya = i >= 0 ? rs[i].cantidad : 0
      if (ya + 1 > stock) {
        setAviso(`${a.art} ${color} · ${talle}: hay ${stock} en stock${ya ? ` y ya pusiste ${ya}` : ''}.`)
        return rs
      }
      setAviso(null)
      if (i >= 0) return rs.map((r, j) => (j === i ? { ...r, cantidad: r.cantidad + 1 } : r))
      return [{ key: `${a.art}|${color}|${talle}|${Date.now()}`, art: a, color, talle, cantidad: 1 }, ...rs]
    })
  }, [])

  const leer = useCallback(
    async (texto: string) => {
      const t = texto.trim()
      if (!t || !habilitado) return
      setBuscando(true)
      setAviso(null)
      try {
        const a = await buscarArticulo(local, t)
        if (!a.encontrado) return setAviso(`No encontré «${t}» en Dragon de ${nombreLocal}.`)
        if (a.color && a.talle) return agregar(a, a.color, a.talle)
        const conStock = a.variantes.filter((v) => v.stock > 0)
        if (!conStock.length) return setAviso(`${a.art} no tiene stock en ${nombreLocal}.`)
        if (conStock.length === 1) return agregar(a, conStock[0].col, conStock[0].tal)
        setElegirVariante({ ...a, variantes: conStock })
      } catch (e) {
        setAviso((e as Error).message)
      } finally {
        setBuscando(false)
        setCodigo('')
        setSugerencias([])
      }
    },
    [local, habilitado, nombreLocal, agregar],
  )

  const cambiarCant = (key: string, n: number) =>
    setRenglones((rs) => rs.flatMap((r) => (r.key !== key ? [r] : r.cantidad + n <= 0 ? [] : [{ ...r, cantidad: Math.min(stockDe(r), r.cantidad + n) }])))

  /* ----------------------------- validar ----------------------------- */

  const faltas: string[] = []
  if (!destino) faltas.push('Elegí a qué local va.')
  if (!motivo) faltas.push('Elegí el motivo.')
  if (!vendedor) faltas.push('Elegí quién remite.')
  if (!renglones.length) faltas.push('Escaneá al menos una prenda.')
  if (renglones.some((r) => r.cantidad > stockDe(r))) faltas.push('Hay renglones con más unidades que el stock.')
  const listo = faltas.length === 0 && !!datos

  const destinoNom = datos?.destinos.find((d) => d.cod === destino)?.nom ?? destino

  const enviar = async () => {
    setEnviando(true)
    setErrEnvio(null)
    try {
      const r = await generarRemito(local, clave, {
        destino,
        motivo,
        vendedor,
        obs: `Hub · ${perfil?.email ?? ''}${obs.trim() ? ` · ${obs.trim()}` : ''}`.slice(0, 200),
        items: renglones.map((x) => ({ articulo: x.art.art, color: x.color, talle: x.talle, cantidad: x.cantidad })),
      })
      if (r.ok) {
        setHecho(r)
        setConfirmando(false)
      } else {
        setErrEnvio({ texto: r.error, dudosa: r.dudosa === true })
        if (!r.dudosa) setClave(nuevaClave())
      }
    } catch (e) {
      const dudosa = (e as { dudosa?: boolean }).dudosa === true
      setErrEnvio({ texto: (e as Error).message, dudosa })
      if (!dudosa) setClave(nuevaClave())
    } finally {
      setEnviando(false)
    }
  }

  const nuevo = () => {
    setHecho(null)
    setRenglones([])
    setObs('')
    setDestino('')
    setErrEnvio(null)
    setClave(nuevaClave())
    setTimeout(() => inputRef.current?.focus(), 50)
  }

  /* ------------------------------ vista ------------------------------ */

  if (!habilitado) {
    return (
      <Layout>
        <BackButton />
        <div className="mx-auto mt-6 max-w-md rounded-2xl border border-line bg-surface p-6 text-center">
          <Truck className="mx-auto text-orange-500" size={32} aria-hidden />
          <h1 className="mt-2 font-display text-xl font-semibold text-ink">Remitir mercadería</h1>
          <p className="mt-2 text-sm text-sub">
            {propio ? `Tu local (${propio}) todavía no tiene los remitos por el hub. Por ahora anda en 9 de Julio.` : 'Tu usuario no tiene local asignado.'}
          </p>
        </div>
      </Layout>
    )
  }

  return (
    <Layout>
      <div className="w-full overflow-x-hidden pb-36 md:pb-10">
        <BackButton />
        <header className="mb-3 mt-2 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
              <Truck size={22} className="text-orange-500" aria-hidden /> Remitir mercadería
            </h1>
            <p className="mt-0.5 text-sm text-sub">Sale de {nombreLocal}{datos ? ` · punto de venta ${String(datos.pv).padStart(4, '0')}` : ''}</p>
          </div>
          {isAdmin && (
            <select value={elegido} onChange={(e) => setElegido(e.target.value)} aria-label="Local de origen" className="h-10 rounded-xl border border-line bg-surface2 px-3 text-sm text-ink">
              {LOCALES_FACTURA.map((l) => <option key={l.codigo} value={l.codigo}>{l.nombre}</option>)}
            </select>
          )}
        </header>

        <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>En prueba. Cada remito que generás es <b>real</b>: descuenta el stock de {nombreLocal} en Dragon.</span>
        </div>

        <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl border border-line bg-surface2 p-1" role="tablist">
          {([['nuevo', 'Nuevo remito', Truck], ['enviados', 'Remitos enviados', FileText]] as const).map(([id, txt, Icono]) => (
            <button key={id} type="button" role="tab" aria-selected={pestana === id} onClick={() => setPestana(id)}
              className={`btn-press flex h-10 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold ${pestana === id ? 'bg-surface text-ink shadow-sm' : 'text-sub'}`}>
              <Icono size={16} aria-hidden /> {txt}
            </button>
          ))}
        </div>

        {pestana === 'nuevo' && (
          <div className="mb-3 inline-flex rounded-xl border border-line bg-surface2 p-1 text-sm font-semibold" role="tablist" aria-label="Qué vas a remitir">
            {([['transfer', 'Transferencias que me pidieron', ArrowLeftRight], ['libre', 'Remito libre', ScanBarcode]] as const).map(([id, txt, Icono]) => (
              <button key={id} type="button" role="tab" aria-selected={modo === id} onClick={() => setModo(id)}
                className={`btn-press flex h-9 items-center gap-1.5 rounded-lg px-3 ${modo === id ? 'bg-surface text-ink shadow-sm' : 'text-sub'}`}>
                <Icono size={15} aria-hidden /> {txt}
              </button>
            ))}
          </div>
        )}

        {pestana === 'enviados' ? (
          <RemitosEnviados local={local} nombreLocal={nombreLocal} />
        ) : modo === 'transfer' ? (<>
          {errDatos && <p className="mb-3 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-600">{errDatos}</p>}
          {!datos && !errDatos && <p className="flex items-center gap-2 py-6 text-sm text-sub"><Loader2 size={16} className="animate-spin" /> Leyendo Dragon de {nombreLocal}…</p>}
          {datos && <RemitoTransferencias key={local} local={local} nombreLocal={nombreLocal} datos={datos} email={perfil?.email ?? ''} />}
        </>) : (<>
        {errDatos && <p className="mb-3 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-600">{errDatos}</p>}
        {!datos && !errDatos && <p className="flex items-center gap-2 py-6 text-sm text-sub"><Loader2 size={16} className="animate-spin" /> Leyendo Dragon de {nombreLocal}…</p>}

        {hecho ? (
          <section className="rounded-2xl border border-emerald-500/40 bg-surface p-5 text-center">
            <CheckCircle2 className="mx-auto text-emerald-500" size={40} aria-hidden />
            <h2 className="mt-2 font-display text-xl font-semibold text-ink">{nombreRemito(hecho.puntoDeVenta, hecho.numero)}</h2>
            <p className="mt-1 text-sm text-sub">A {titulo(destinoNom)} · {hecho.unidades} unid.</p>
            {hecho.avisoPv && (
              <p className="mx-auto mt-3 max-w-sm rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-left text-xs text-red-600">{hecho.avisoPv}</p>
            )}
            <p className="mx-auto mt-3 max-w-sm text-xs text-sub">El stock ya salió de {nombreLocal}. Lo ves en «Remitos enviados» y en Stock › Remitos entre locales cuando llegue a la base del destino.</p>
            <button type="button" onClick={nuevo} className="btn-press mt-5 h-12 w-full rounded-xl bg-brand-600 font-semibold text-white">Nuevo remito</button>
          </section>
        ) : datos && (
          <div className="mx-auto grid max-w-3xl grid-cols-1 gap-3">
            <section className="min-w-0 rounded-2xl border border-line bg-surface p-4">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <select value={destino} onChange={(e) => setDestino(e.target.value)} aria-label="Destino" className={inputCls}>
                  <option value="">¿A qué local va?</option>
                  {datos.destinos.map((d) => <option key={d.cod} value={d.cod}>{d.cod} - {titulo(d.nom)}</option>)}
                </select>
                <select value={motivo} onChange={(e) => setMotivo(e.target.value)} aria-label="Motivo" className={inputCls}>
                  <option value="">Motivo…</option>
                  {datos.motivos.map((m) => <option key={m.cod} value={m.cod}>{m.cod} - {titulo(m.nom)}</option>)}
                </select>
                <select value={vendedor} onChange={(e) => setVendedor(e.target.value)} aria-label="Quién remite" className={inputCls}>
                  <option value="">¿Quién remite?</option>
                  {datos.vendedores.map((v) => <option key={v.cod} value={v.cod}>{v.cod} · {titulo(v.nom)}</option>)}
                </select>
                <input value={obs} onChange={(e) => setObs(e.target.value.slice(0, 120))} placeholder="Observaciones (opcional)" className={inputCls} />
              </div>
            </section>

            <section className="min-w-0 rounded-2xl border border-line bg-surface">
              <form className="flex gap-2 border-b border-line p-3" onSubmit={(e) => { e.preventDefault(); void leer(codigo) }}>
                <div className="relative min-w-0 flex-1">
                  <ScanBarcode size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sub" aria-hidden />
                  <input ref={inputRef} value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Escaneá, o escribí código o descripción…" autoCapitalize="characters"
                    className={`${inputCls} pl-10`} enterKeyHint="search" />
                </div>
                <button type="button" onClick={() => setCamara(true)} aria-label="Escanear con la cámara" className="btn-press grid h-11 w-12 shrink-0 place-items-center rounded-xl bg-blue-600 text-white">
                  {buscando ? <Loader2 size={18} className="animate-spin" /> : <Camera size={20} />}
                </button>
              </form>
              {(sugerencias.length > 0 || sugiriendo) && (
                <ul className="max-h-72 overflow-y-auto border-b border-line bg-surface2/40">
                  {sugiriendo && !sugerencias.length && <li className="flex items-center gap-2 px-4 py-2 text-sm text-sub"><Loader2 size={14} className="animate-spin" /> Buscando…</li>}
                  {sugerencias.map((x) => (
                    <li key={x.art}>
                      <button type="button" onClick={() => void leer(x.art)} disabled={x.stock <= 0} className="btn-press flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-surface2 disabled:opacity-50">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-ink">{x.art} <span className="font-normal text-sub">· {x.des}</span></span>
                          {x.desAdic && <span className="block truncate text-xs text-sub">{x.desAdic}</span>}
                        </span>
                        <span className={`shrink-0 text-xs ${x.stock > 0 ? 'text-emerald-600' : 'text-sub'}`}>stock {x.stock}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {aviso && <p className="border-b border-line px-4 py-2 text-sm text-amber-600">{aviso}</p>}
              {!renglones.length && <p className="px-4 py-6 text-center text-sm text-sub">Escaneá la primera prenda.</p>}
              <ul className="divide-y divide-line">
                {renglones.map((r) => {
                  const stock = stockDe(r)
                  return (
                    <li key={r.key} className="flex items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-ink">{r.art.art} <span className="text-xs font-normal text-sub">{r.color} · {r.talle}</span></p>
                        <p className="truncate text-xs text-sub">{r.art.des}</p>
                        <p className={`text-xs ${r.cantidad >= stock ? 'text-amber-600' : 'text-sub'}`}>Stock en {nombreLocal}: {stock}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button type="button" onClick={() => cambiarCant(r.key, -1)} aria-label="Uno menos" className="btn-press grid h-8 w-8 place-items-center rounded-lg border border-line bg-surface2 text-ink">
                          {r.cantidad === 1 ? <Trash2 size={14} /> : <Minus size={14} />}
                        </button>
                        <span className="w-6 text-center font-semibold text-ink">{r.cantidad}</span>
                        <button type="button" onClick={() => cambiarCant(r.key, 1)} disabled={r.cantidad >= stock} aria-label="Uno más" className="btn-press grid h-8 w-8 place-items-center rounded-lg border border-line bg-surface2 text-ink disabled:opacity-40">
                          <Plus size={14} />
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>

            <section className="min-w-0 rounded-2xl border border-line bg-surface p-4 text-sm">
              <div className="flex justify-between text-lg font-bold text-ink"><span>Unidades</span><span>{unidades}</span></div>
              <p className="text-sub">{renglones.length} renglón(es){destino ? ` · a ${titulo(destinoNom)}` : ''}</p>
              {faltas.length > 0 && renglones.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs text-amber-600">{faltas.map((f) => <li key={f}>{f}</li>)}</ul>}
              <button type="button" onClick={() => setConfirmando(true)} disabled={!listo}
                className="btn-press mt-3 hidden h-12 w-full rounded-xl bg-orange-600 font-semibold text-white disabled:opacity-40 md:block">
                Generar remito
              </button>
            </section>
          </div>
        )}
        </>)}
      </div>

      {pestana === 'nuevo' && modo === 'libre' && datos && !hecho && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur md:hidden">
          <div className="min-w-0">
            <p className="truncate text-xs text-sub">{destino ? `A ${titulo(destinoNom)}` : 'Sin destino'}</p>
            <p className="text-2xl font-bold text-ink">{unidades} unid.</p>
          </div>
          <button type="button" onClick={() => setConfirmando(true)} disabled={!listo}
            className="btn-press h-12 shrink-0 rounded-xl bg-orange-600 px-5 font-semibold text-white disabled:opacity-40">
            Generar remito
          </button>
        </div>
      )}

      {elegirVariante && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center" onClick={() => setElegirVariante(null)}>
          <div className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-surface p-4 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <p className="font-semibold text-ink">{elegirVariante.art} · {elegirVariante.des}</p>
            <p className="text-sm text-sub">Elegí color y talle (solo los que tienen stock)</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {elegirVariante.variantes.map((v) => (
                <button key={`${v.col}|${v.tal}`} type="button" onClick={() => { agregar(elegirVariante, v.col, v.tal); setElegirVariante(null) }}
                  className="btn-press rounded-xl border border-line bg-surface2 px-3 py-2 text-left text-sm text-ink">
                  <b>{titulo(v.colDes || v.col)}</b> · {v.tal}
                  <span className="block text-xs text-sub">Stock {v.stock}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {confirmando && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center" onClick={() => !enviando && setConfirmando(false)}>
          <div className="w-full max-w-md rounded-t-2xl bg-surface p-5 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="font-display text-lg font-semibold text-ink">¿Generar el remito?</h2>
            <p className="mt-1 text-sm text-sub">De {nombreLocal} a <b className="text-ink">{titulo(destinoNom)}</b></p>
            <p className="mt-3 text-3xl font-bold text-ink">{unidades} unid.</p>
            <p className="mt-1 text-sm text-sub">{renglones.length} renglón(es) · motivo {titulo(datos?.motivos.find((m) => m.cod === motivo)?.nom ?? motivo)}</p>
            <p className="mt-2 text-xs text-sub">Descuenta el stock de {nombreLocal} en Dragon apenas se genera.</p>
            {errEnvio && (
              <p className={`mt-3 rounded-xl border px-3 py-2 text-sm ${errEnvio.dudosa ? 'border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'border-red-500/40 bg-red-500/10 text-red-600'}`}>
                {errEnvio.texto}
              </p>
            )}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setConfirmando(false)} disabled={enviando} className="btn-press h-12 rounded-xl border border-line bg-surface2 font-semibold text-ink">Volver</button>
              <button type="button" onClick={enviar} disabled={enviando || errEnvio?.dudosa === true}
                className="btn-press flex h-12 items-center justify-center gap-2 rounded-xl bg-orange-600 font-semibold text-white disabled:opacity-50">
                {enviando ? <><Loader2 size={18} className="animate-spin" /> Generando…</> : 'Generar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {camara && <EscanerZxing onLectura={(t) => { setCamara(false); void leer(t) }} onCerrar={() => setCamara(false)} />}
    </Layout>
  )
}

/* ------------------------------------------------------------------ */
/*  Pestaña «Remitos enviados»: remitos R del PV de remitos a locales   */
/*  (réplica de Dragon), por período; tocando uno se ven los renglones. */
/* ------------------------------------------------------------------ */

const hoyAr = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)
function rango(p: 'hoy' | 'semana' | 'mes'): [string, string] {
  const h = hoyAr()
  const d = new Date(`${h}T12:00:00Z`)
  if (p === 'semana') d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  if (p === 'mes') d.setUTCDate(1)
  return [p === 'hoy' ? h : d.toISOString().slice(0, 10), h]
}
const fechaCorta = (f: string) => f.slice(8, 10) + '/' + f.slice(5, 7)

function RemitosEnviados({ local, nombreLocal }: { local: string; nombreLocal: string }) {
  const [periodo, setPeriodo] = useState<'hoy' | 'semana' | 'mes' | 'fechas'>('hoy')
  const [desde, setDesde] = useState(hoyAr)
  const [hasta, setHasta] = useState(hoyAr)
  const [destino, setDestino] = useState('')
  const [lista, setLista] = useState<RemitoListado[] | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [abierto, setAbierto] = useState<string | null>(null)
  const [detalle, setDetalle] = useState<Record<string, { art: string; des: string; color: string; talle: string; cantidad: number }[] | 'cargando' | string>>({})

  const elegir = (p: 'hoy' | 'semana' | 'mes' | 'fechas') => {
    setPeriodo(p)
    if (p !== 'fechas') {
      const [d, h] = rango(p)
      setDesde(d)
      setHasta(h)
    }
  }

  const cargar = useCallback(() => {
    if (!desde || !hasta) return
    setCargando(true)
    setError(null)
    listarRemitos(local, desde, hasta)
      .then((r) => setLista(r.remitos))
      .catch((e: Error) => setError(e.message))
      .finally(() => setCargando(false))
  }, [local, desde, hasta])
  useEffect(cargar, [cargar])

  const abrir = (r: RemitoListado) => {
    if (abierto === r.codigo) return setAbierto(null)
    setAbierto(r.codigo)
    if (detalle[r.codigo] && detalle[r.codigo] !== 'cargando' && typeof detalle[r.codigo] !== 'string') return
    setDetalle((d) => ({ ...d, [r.codigo]: 'cargando' }))
    detalleRemito(local, r.codigo).then(
      (x) => setDetalle((d) => ({ ...d, [r.codigo]: x.items })),
      (e: Error) => setDetalle((d) => ({ ...d, [r.codigo]: e.message })),
    )
  }

  const destinos = [...new Map((lista ?? []).map((r) => [r.destino, r.destinoNom])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const visibles = (lista ?? []).filter((r) => !destino || r.destino === destino)
  const validos = visibles.filter((r) => !r.anulado)
  const unidades = validos.reduce((s, r) => s + r.unidades, 0)

  return (
    <section className="min-w-0 space-y-3">
      <div className="rounded-2xl border border-line bg-surface p-3">
        <div className="grid grid-cols-4 gap-1">
          {([['hoy', 'Hoy'], ['semana', 'Semana'], ['mes', 'Mes'], ['fechas', 'Fechas']] as const).map(([id, txt]) => (
            <button key={id} type="button" onClick={() => elegir(id)}
              className={`btn-press h-10 rounded-xl border text-sm font-semibold ${periodo === id ? 'border-orange-500 bg-orange-500/15 text-orange-700 dark:text-orange-300' : 'border-line bg-surface2 text-sub'}`}>
              {txt}
            </button>
          ))}
        </div>
        <div className="mt-2 flex items-center gap-1.5">
          <CalendarDays size={16} className="hidden shrink-0 text-sub sm:block" aria-hidden />
          <input type="date" value={desde} max={hasta} onChange={(e) => { setPeriodo('fechas'); setDesde(e.target.value) }} aria-label="Desde" className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-surface2 px-2 text-sm text-ink" />
          <span className="text-sm text-sub">a</span>
          <input type="date" value={hasta} min={desde} max={hoyAr()} onChange={(e) => { setPeriodo('fechas'); setHasta(e.target.value) }} aria-label="Hasta" className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-surface2 px-2 text-sm text-ink" />
          <button type="button" onClick={cargar} aria-label="Actualizar" className="btn-press grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line bg-surface2 text-ink">
            <RefreshCw size={16} className={cargando ? 'animate-spin' : ''} />
          </button>
        </div>
        {destinos.length > 1 && (
          <select value={destino} onChange={(e) => setDestino(e.target.value)} aria-label="Filtrar por destino" className="mt-2 h-10 w-full rounded-xl border border-line bg-surface2 px-2 text-sm text-ink">
            <option value="">Todos los destinos</option>
            {destinos.map(([c, n]) => <option key={c} value={c}>{c} - {titulo(n)}</option>)}
          </select>
        )}
      </div>

      {error && <p className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-600">{error}</p>}

      {lista && (
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-2xl border border-line bg-surface p-3"><p className="text-xs text-sub">Remitos</p><p className="text-xl font-bold text-ink">{validos.length}</p></div>
          <div className="rounded-2xl border border-line bg-surface p-3"><p className="text-xs text-sub">Unidades</p><p className="text-xl font-bold text-ink">{unidades}</p></div>
        </div>
      )}

      {cargando && !lista && <p className="flex items-center gap-2 py-6 text-sm text-sub"><Loader2 size={16} className="animate-spin" /> Leyendo Dragon de {nombreLocal}…</p>}
      {lista && !visibles.length && <p className="py-6 text-center text-sm text-sub">No hay remitos en esas fechas.</p>}

      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
        {visibles.map((r) => {
          const det = detalle[r.codigo]
          return (
            <li key={r.codigo} className={r.anulado ? 'opacity-50' : ''}>
              <button type="button" onClick={() => abrir(r)} className="btn-press flex w-full items-center gap-3 px-4 py-3 text-left">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">
                    R {String(r.pv).padStart(4, '0')}-{String(r.numero).padStart(8, '0')}
                    {(r.hub || r.obs.includes('Hub ·')) && <span className="ml-1.5 rounded bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-bold text-orange-700 dark:text-orange-300">HUB</span>}
                    {r.anulado && <span className="ml-1.5 rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-bold text-red-600">ANULADO</span>}
                  </p>
                  <p className="truncate text-xs text-sub">{fechaCorta(r.fecha)} {r.hora.slice(0, 5)} · a {r.destino} - {titulo(r.destinoNom)}</p>
                  <p className="truncate text-xs text-sub">{r.motivo} - {titulo(r.motivoNom)} · {r.vendedor} - {titulo(r.vendedorNom)}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1 text-right">
                  <span className="font-bold text-ink">{r.unidades} u.</span>
                  <ChevronDown size={16} className={`text-sub transition-transform ${abierto === r.codigo ? 'rotate-180' : ''}`} />
                </div>
              </button>
              {abierto === r.codigo && (
                <div className="bg-surface2/50 px-4 pb-3 text-xs">
                  {det === 'cargando' && <p className="flex items-center gap-2 py-2 text-sub"><Loader2 size={12} className="animate-spin" /> Leyendo renglones…</p>}
                  {typeof det === 'string' && det !== 'cargando' && <p className="py-2 text-red-600">{det}</p>}
                  {Array.isArray(det) && (
                    <ul className="space-y-1 pt-1">
                      {det.map((x, i) => (
                        <li key={i} className="flex justify-between gap-2">
                          <span className="min-w-0 truncate text-ink">{x.art} <span className="text-sub">{x.color} · {x.talle} · {x.des}</span></span>
                          <span className="shrink-0 font-semibold text-ink">{x.cantidad}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {r.obs && <p className="mt-1 text-sub">Obs.: {r.obs}</p>}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
