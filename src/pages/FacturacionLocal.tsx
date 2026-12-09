import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, CalendarDays, Wallet, Camera, CheckCircle2, CreditCard, Download, FileText, Loader2, Mail, Minus, Percent, Plus, ReceiptText, RefreshCw, ScanBarcode,
  Share2, Trash2, X,
} from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import EscanerZxing from '@/components/EscanerZxing'
import { useAuth } from '@/context/AuthContext'
import {
  LOCALES_FACTURA, buscarArticulo, buscarCliente, calcularPromos, emitirFactura, escribirPesos, esTarjeta, leerPesos, nombreComprobante,
  leerCaja, leerFactura, listarFacturas, pdfFactura, pedirDatos, pesos, qrPng, renglonesDragon, sugerirArticulos, urlQrArca,
  type Articulo, type Caja, type ClienteDragon, type DatosLocal, type Emisor, type Emitida, type FacturaListada, type Linea, type Sugerencia, type Valor,
} from '@/lib/facturaLocal'

/* ------------------------------------------------------------------ */
/*  Locales → Facturación electrónica. El local factura desde el       */
/*  celular por la API REST de Dragon de su base (CAE de ARCA). El     */
/*  usuario de local usa siempre su base (lo fuerza el servidor); el   */
/*  admin elige. Ver puente-sql/facturacion-locales.js.                */
/* ------------------------------------------------------------------ */

interface Pago { id: number; valor: string; monto: number; ultimos: string; cupon: string; cuotas: string }

const nuevaClave = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)
const CLAVE_VENDEDOR = 'facturacion.vendedor'
const claveCaja = (local: string) => `facturacion.caja.${local}`
const titulo = (s: string) => s.toLowerCase().replace(/(^|\s)(\S)/g, (_, a: string, b: string) => a + b.toUpperCase())
const inputCls = 'h-11 w-full min-w-0 rounded-xl border border-line bg-surface2 px-3 text-[15px] text-ink placeholder:text-sub/70'

/** Arma el PDF (con QR de ARCA si hay CUIT del emisor) y lo comparte, lo descarga o lo prepara para el mail. */
async function salidaPdf(
  modo: 'compartir' | 'descargar' | 'mail',
  e: Emitida,
  o: { emisor: Emisor | null | undefined; local: string; cliente: string; vendedor: string; pagos: { nom: string; monto: number }[]; email?: string; docRec?: { tipo: number; nro: number } },
) {
  const url = urlQrArca(e, o.emisor, o.docRec)
  const blob = await pdfFactura(e, { ...o, qrPng: url ? await qrPng(url) : null })
  const f = new File([blob], `${nombreComprobante(e).replace(/\s+/g, '_')}.pdf`, { type: 'application/pdf' })
  const descargar = () => {
    const u = URL.createObjectURL(f)
    const a = document.createElement('a')
    a.href = u
    a.download = f.name
    a.click()
    setTimeout(() => URL.revokeObjectURL(u), 5000)
  }
  if (modo === 'compartir') {
    if (navigator.canShare?.({ files: [f] })) {
      await navigator.share({ files: [f], title: f.name, text: `${nombreComprobante(e)} · ${pesos(e.total)}` }).catch(() => undefined)
    } else descargar()
  } else if (modo === 'descargar') descargar()
  else {
    descargar()
    const asunto = encodeURIComponent(nombreComprobante(e))
    const cuerpo = encodeURIComponent(`Hola, te mandamos tu ${nombreComprobante(e)} por ${pesos(e.total)}. Adjuntamos el PDF.\n\nGracias por tu compra.`)
    window.location.href = `mailto:${encodeURIComponent(o.email ?? '')}?subject=${asunto}&body=${cuerpo}`
  }
}

export default function FacturacionLocal() {
  const { perfil, isAdmin } = useAuth()
  const propio = (perfil?.local ?? '').toUpperCase()
  const [elegido, setElegido] = useState(LOCALES_FACTURA[0].codigo)
  const local = isAdmin ? elegido : propio
  const habilitado = LOCALES_FACTURA.some((l) => l.codigo === local)
  const nombreLocal = LOCALES_FACTURA.find((l) => l.codigo === local)?.nombre ?? local

  const [pestana, setPestana] = useState<'nueva' | 'emitidas' | 'caja'>('nueva')
  const [datos, setDatos] = useState<DatosLocal | null>(null)
  const [errDatos, setErrDatos] = useState<string | null>(null)

  // comprobante en armado
  const [letra, setLetra] = useState<'A' | 'B'>('B')
  const [cuit, setCuit] = useState('')
  const [cliente, setCliente] = useState<ClienteDragon | null>(null)
  const [buscandoCli, setBuscandoCli] = useState(false)
  const [errCli, setErrCli] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [vendedor, setVendedor] = useState(() => localStorage.getItem(CLAVE_VENDEDOR) ?? '')
  const [caja, setCaja] = useState(0)
  const [lineas, setLineas] = useState<Linea[]>([])
  const [pagos, setPagos] = useState<Pago[]>([{ id: 1, valor: '0', monto: 0, ultimos: '', cupon: '', cuotas: '1' }])
  const [montoTocado, setMontoTocado] = useState(false)

  // escaneo
  const [codigo, setCodigo] = useState('')
  const [buscando, setBuscando] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)
  const [camara, setCamara] = useState(false)
  const [elegirVariante, setElegirVariante] = useState<Articulo | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [sugerencias, setSugerencias] = useState<Sugerencia[]>([])
  const [sugiriendo, setSugiriendo] = useState(false)

  // emisión
  const [clave, setClave] = useState(nuevaClave)
  const [confirmando, setConfirmando] = useState(false)
  const [emitiendo, setEmitiendo] = useState(false)
  const [errEmision, setErrEmision] = useState<{ texto: string; dudosa: boolean } | null>(null)
  const [emitida, setEmitida] = useState<Emitida | null>(null)
  const [pagosEmitidos, setPagosEmitidos] = useState<{ nom: string; monto: number }[]>([])

  useEffect(() => {
    if (!habilitado) return
    setDatos(null)
    setErrDatos(null)
    pedirDatos(local).then(setDatos, (e: Error) => setErrDatos(e.message))
  }, [local, habilitado])

  useEffect(() => {
    if (vendedor) localStorage.setItem(CLAVE_VENDEDOR, vendedor)
  }, [vendedor])

  // Caja: la última que se usó en este equipo para el local, si sigue configurada; si no, la sugerida del Puente
  const cajas = datos?.cajas ?? []
  useEffect(() => {
    if (!datos) return
    const lista = datos.cajas ?? []
    const guardada = Number(localStorage.getItem(claveCaja(local)))
    setCaja(lista.some((c) => c.nro === guardada) ? guardada : datos.cajaSugerida ?? lista[0]?.nro ?? 0)
  }, [datos, local])
  const elegirCaja = (n: number) => {
    setCaja(n)
    localStorage.setItem(claveCaja(local), String(n))
  }
  const cajaWeb = cajas.find((c) => c.nro === caja)?.web === true

  // Sugerencias mientras escriben: código, descripción o descripción adicional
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

  const promos = useMemo(() => calcularPromos(lineas, datos?.promos ?? []), [lineas, datos])
  const subtotal = useMemo(() => lineas.reduce((s, l) => s + l.art.precio * l.cantidad, 0), [lineas])
  const total = Math.round((subtotal - promos.descuento) * 100) / 100
  const unidades = lineas.reduce((s, l) => s + l.cantidad, 0)
  const pagado = pagos.reduce((s, p) => s + p.monto, 0)
  const efectivo = pagos.find((p) => p.valor === '0')
  const vuelto = efectivo && pagado > total ? pagado - total : 0

  // Con una sola forma de pago, el monto sigue al total hasta que lo tocan
  useEffect(() => {
    if (pagos.length === 1 && !montoTocado) setPagos((ps) => [{ ...ps[0], monto: total }])
  }, [total, pagos.length, montoTocado])

  const valores = datos?.valores ?? []
  const valorDe = (cod: string) => valores.find((v) => v.cod === cod)
  const masUsadas = valores.filter((v) => v.usos > 0).slice(0, 6)
  const resto = valores.filter((v) => !masUsadas.includes(v))

  /* ---------------------------- artículos ---------------------------- */

  const agregar = useCallback((a: Articulo, color: string, talle: string) => {
    setLineas((ls) => {
      const i = ls.findIndex((l) => l.art.art === a.art && l.color === color && l.talle === talle)
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, cantidad: l.cantidad + 1 } : l))
      return [...ls, { key: `${a.art}|${color}|${talle}|${Date.now()}`, art: a, color, talle, cantidad: 1 }]
    })
    setAviso(null)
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
        if (!a.precio) return setAviso(`${a.art} no tiene precio en ${datos?.lista ?? 'la lista'}.`)
        if (a.color && a.talle) return agregar(a, a.color, a.talle)
        const conStock = a.variantes.filter((v) => v.stock > 0)
        if (a.variantes.length === 1) return agregar(a, a.variantes[0].col, a.variantes[0].tal)
        if (!a.variantes.length) return setAviso(`${a.art} no tiene colores ni talles cargados en este local.`)
        setElegirVariante({ ...a, variantes: conStock.length ? [...conStock, ...a.variantes.filter((v) => v.stock <= 0)] : a.variantes })
      } catch (e) {
        setAviso((e as Error).message)
      } finally {
        setBuscando(false)
        setCodigo('')
        setSugerencias([])
      }
    },
    [local, habilitado, nombreLocal, datos, agregar],
  )

  const cambiarCant = (key: string, n: number) =>
    setLineas((ls) => ls.flatMap((l) => (l.key !== key ? [l] : l.cantidad + n <= 0 ? [] : [{ ...l, cantidad: Math.min(99, l.cantidad + n) }])))

  const stockDe = (l: Linea) => l.art.variantes.find((v) => v.col === l.color && v.tal === l.talle)?.stock ?? 0

  /* ----------------------------- cliente ----------------------------- */

  const buscarCuit = async () => {
    setErrCli(null)
    setCliente(null)
    if (cuit.replace(/\D/g, '').length !== 11) return setErrCli('El CUIT tiene 11 números.')
    setBuscandoCli(true)
    try {
      const c = await buscarCliente(local, cuit)
      if (!c) setErrCli('Ese CUIT no está dado de alta como cliente en Dragon del local. Cargalo en Dragon y volvé a buscar.')
      else {
        setCliente(c)
        if (c.email && !email) setEmail(c.email)
      }
    } catch (e) {
      setErrCli((e as Error).message)
    } finally {
      setBuscandoCli(false)
    }
  }

  /* ----------------------------- validar ----------------------------- */

  const faltas: string[] = []
  if (!lineas.length) faltas.push('Escaneá al menos un artículo.')
  if (!vendedor) faltas.push('Elegí el vendedor.')
  if (!cajas.some((c) => c.nro === caja)) faltas.push('Elegí la caja.')
  if (letra === 'A' && !cliente) faltas.push('Buscá el cliente por CUIT para la factura A.')
  for (const p of pagos) {
    const v = valorDe(p.valor)
    if (!v) faltas.push('Elegí la forma de pago.')
    if (!(p.monto > 0)) faltas.push('Poné el monto de cada pago.')
    if (esTarjeta(v) && (!/^\d{4}$/.test(p.ultimos) || !/^\d{1,20}$/.test(p.cupon))) faltas.push(`${v?.nom}: faltan los últimos 4 números de la tarjeta y el cupón.`)
  }
  if (lineas.length && pagado < total - 0.5) faltas.push(`Faltan ${pesos(total - pagado)} en los pagos.`)
  if (lineas.length && pagado > total + 0.5 && !efectivo) faltas.push(`Los pagos suman ${pesos(pagado)} y el total es ${pesos(total)} (solo el efectivo puede tener vuelto).`)
  const listo = faltas.length === 0 && !!datos

  /* ----------------------------- emitir ----------------------------- */

  const emitir = async () => {
    setEmitiendo(true)
    setErrEmision(null)
    // El efectivo con vuelto se manda por lo que cubre del total
    let falta = total
    const pagosOk = pagos.map((p) => {
      const monto = Math.min(p.monto, Math.max(0, falta))
      falta -= monto
      return { ...p, monto: Math.round(monto * 100) / 100 }
    }).filter((p) => p.monto > 0)
    try {
      const r = await emitirFactura(local, clave, {
        caja,
        letra,
        cliente: letra === 'A' ? cliente?.cod ?? '' : '',
        vendedor,
        email: email.trim(),
        obs: `Hub · ${perfil?.email ?? ''}${promos.aplicadas.length ? ` · Promos ${promos.aplicadas.map((a) => a.codigo).join(', ')}` : ''}`,
        items: renglonesDragon(lineas, promos),
        pagos: pagosOk.map((p) => {
          const v = valorDe(p.valor)
          return esTarjeta(v) ? { valor: p.valor, monto: p.monto, ultimos: p.ultimos, cupon: p.cupon, cuotas: Number(p.cuotas) || 1 } : { valor: p.valor, monto: p.monto }
        }),
      })
      if (r.ok) {
        setEmitida(r)
        setPagosEmitidos(pagosOk.map((p) => ({ nom: titulo(valorDe(p.valor)?.nom ?? p.valor), monto: p.monto })))
        setConfirmando(false)
      } else {
        setErrEmision({ texto: r.error, dudosa: r.dudosa === true })
        if (!r.dudosa) setClave(nuevaClave())
      }
    } catch (e) {
      const dudosa = (e as { dudosa?: boolean }).dudosa === true
      setErrEmision({ texto: (e as Error).message, dudosa })
      if (!dudosa) setClave(nuevaClave())
    } finally {
      setEmitiendo(false)
    }
  }

  const nueva = () => {
    setEmitida(null)
    setLineas([])
    setPagos([{ id: 1, valor: '0', monto: 0, ultimos: '', cupon: '', cuotas: '1' }])
    setMontoTocado(false)
    setCliente(null)
    setCuit('')
    setEmail('')
    setLetra('B')
    setErrEmision(null)
    setClave(nuevaClave())
    setTimeout(() => inputRef.current?.focus(), 50)
  }

  /* ------------------------------- PDF ------------------------------- */

  const [compartiendo, setCompartiendo] = useState(false)
  const pdf = async (modo: 'compartir' | 'descargar' | 'mail') => {
    if (!emitida) return
    setCompartiendo(true)
    try {
      await salidaPdf(modo, emitida, {
        emisor: datos?.emisor,
        local: nombreLocal,
        cliente: letra === 'A' && cliente ? `${cliente.nom} · CUIT ${cliente.cuit}` : 'Consumidor final',
        vendedor: titulo(datos?.vendedores.find((v) => v.cod === vendedor)?.nom ?? ''),
        pagos: pagosEmitidos,
        email: email.trim(),
        docRec: letra === 'A' && cliente ? { tipo: 80, nro: Number(cliente.cuit.replace(/\D/g, '')) } : undefined,
      })
    } finally {
      setCompartiendo(false)
    }
  }

  /* ------------------------------ vista ------------------------------ */

  if (!habilitado) {
    return (
      <Layout>
        <BackButton />
        <div className="mx-auto mt-6 max-w-md rounded-2xl border border-line bg-surface p-6 text-center">
          <ReceiptText className="mx-auto text-teal-500" size={32} aria-hidden />
          <h1 className="mt-2 font-display text-xl font-semibold text-ink">Facturación electrónica</h1>
          <p className="mt-2 text-sm text-sub">
            {propio ? `Tu local (${propio}) todavía no tiene la facturación por el hub. Por ahora anda en 9 de Julio.` : 'Tu usuario no tiene local asignado.'}
          </p>
        </div>
      </Layout>
    )
  }

  return (
    <Layout>
      <div className="mx-auto max-w-3xl overflow-x-hidden pb-36 md:pb-10">
        <BackButton />
        <header className="mb-3 mt-2 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
              <ReceiptText size={22} className="text-teal-500" aria-hidden /> Facturación
            </h1>
            <p className="mt-0.5 text-sm text-sub">
              {nombreLocal} · {datos?.lista ?? 'LISTA1'} · Factura electrónica {letra}
            </p>
          </div>
          {isAdmin && (
            <select value={elegido} onChange={(e) => setElegido(e.target.value)} aria-label="Base del local" className="h-10 rounded-xl border border-line bg-surface2 px-3 text-sm text-ink">
              {LOCALES_FACTURA.map((l) => <option key={l.codigo} value={l.codigo}>{l.nombre}</option>)}
            </select>
          )}
        </header>

        <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>En prueba. Cada factura que emitís es <b>real, con CAE de ARCA</b>: para anularla hace falta una nota de crédito en Dragon.</span>
        </div>

        <div className="mb-3 grid grid-cols-3 gap-1 rounded-xl border border-line bg-surface2 p-1" role="tablist">
          {([['nueva', 'Nueva', ReceiptText], ['emitidas', 'Emitidas', FileText], ['caja', 'Caja', Wallet]] as const).map(([id, txt, Icono]) => (
            <button key={id} type="button" role="tab" aria-selected={pestana === id} onClick={() => setPestana(id)}
              className={`btn-press flex h-10 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold ${pestana === id ? 'bg-surface text-ink shadow-sm' : 'text-sub'}`}>
              <Icono size={16} aria-hidden /> {txt}
            </button>
          ))}
        </div>

        {pestana === 'emitidas' ? (
          <FacturasEmitidas local={local} nombreLocal={nombreLocal} emisor={datos?.emisor} />
        ) : pestana === 'caja' ? (
          <CajaHub local={local} nombreLocal={nombreLocal} />
        ) : (<>
        {errDatos && <p className="mb-3 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-600">{errDatos}</p>}
        {!datos && !errDatos && <p className="flex items-center gap-2 py-6 text-sm text-sub"><Loader2 size={16} className="animate-spin" /> Leyendo Dragon de {nombreLocal}…</p>}

        {emitida ? (
          /* ---------------------------- emitida ---------------------------- */
          <section className="rounded-2xl border border-emerald-500/40 bg-surface p-5 text-center">
            <CheckCircle2 className="mx-auto text-emerald-500" size={40} aria-hidden />
            <h2 className="mt-2 font-display text-xl font-semibold text-ink">{nombreComprobante(emitida)}</h2>
            <p className="mt-1 text-3xl font-bold text-ink">{pesos(emitida.total)}</p>
            <p className="mt-1 text-sm text-sub">CAE {emitida.cae ?? '—'}{emitida.caja ? ` · Caja ${emitida.caja}` : ''}</p>
            {emitida.avisoPv && (
              <p className="mx-auto mt-3 max-w-sm rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-left text-xs text-red-600">{emitida.avisoPv}</p>
            )}
            {Math.abs(emitida.total - total) > 1 && (
              <p className="mx-auto mt-3 max-w-sm rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-left text-xs text-amber-700 dark:text-amber-300">
                Ojo: el hub calculó {pesos(total)} y Dragon facturó {pesos(emitida.total)}. Revisá la factura en Dragon (puede que haya aplicado las promos de otra forma).
              </p>
            )}
            <div className="mt-4 grid gap-2 sm:grid-cols-3">
              <button type="button" onClick={() => void pdf('compartir')} disabled={compartiendo}
                className="btn-press flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 font-semibold text-white disabled:opacity-60">
                {compartiendo ? <Loader2 size={18} className="animate-spin" /> : <Share2 size={18} />} WhatsApp / compartir
              </button>
              <button type="button" onClick={() => void pdf('mail')} className="btn-press flex h-12 items-center justify-center gap-2 rounded-xl border border-line bg-surface2 font-semibold text-ink">
                <Mail size={18} /> Mail
              </button>
              <button type="button" onClick={() => void pdf('descargar')} className="btn-press flex h-12 items-center justify-center gap-2 rounded-xl border border-line bg-surface2 font-semibold text-ink">
                <Download size={18} /> Descargar PDF
              </button>
            </div>
            {!datos?.emisor && (
              <p className="mt-3 text-xs text-sub">Faltan los datos fiscales del local (razón social y CUIT) en el Puente: el PDF sale sin el QR de ARCA.</p>
            )}
            <button type="button" onClick={nueva} className="btn-press mt-5 h-12 w-full rounded-xl bg-brand-600 font-semibold text-white">Nueva factura</button>
          </section>
        ) : datos && (
          <div className="grid grid-cols-1 gap-3">
            {/* ---------------------------- cliente ---------------------------- */}
            <section className="min-w-0 rounded-2xl border border-line bg-surface p-4">
              <div className="grid grid-cols-2 gap-2">
                {(['B', 'A'] as const).map((l) => (
                  <button key={l} type="button" onClick={() => setLetra(l)}
                    className={`btn-press h-11 rounded-xl border text-sm font-semibold ${letra === l ? 'border-teal-500 bg-teal-500/15 text-teal-700 dark:text-teal-300' : 'border-line bg-surface2 text-sub'}`}>
                    {l === 'B' ? 'Consumidor final (B)' : 'Con CUIT (A)'}
                  </button>
                ))}
              </div>
              {letra === 'A' && (
                <div className="mt-3">
                  <div className="flex gap-2">
                    <input value={cuit} onChange={(e) => { setCuit(e.target.value); setCliente(null) }} inputMode="numeric" placeholder="CUIT del cliente" className={inputCls} />
                    <button type="button" onClick={buscarCuit} disabled={buscandoCli} className="btn-press h-11 shrink-0 rounded-xl bg-teal-600 px-4 text-sm font-semibold text-white disabled:opacity-60">
                      {buscandoCli ? <Loader2 size={16} className="animate-spin" /> : 'Buscar'}
                    </button>
                  </div>
                  {cliente && <p className="mt-2 text-sm text-ink">✓ {cliente.nom} <span className="text-sub">({cliente.cod})</span></p>}
                  {errCli && <p className="mt-2 text-sm text-red-600">{errCli}</p>}
                </div>
              )}
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <select value={vendedor} onChange={(e) => setVendedor(e.target.value)} aria-label="Vendedor" className={inputCls}>
                  <option value="">Vendedor…</option>
                  {datos.vendedores.map((v) => <option key={v.cod} value={v.cod}>{v.cod} · {titulo(v.nom)}</option>)}
                </select>
                <select value={caja || ''} onChange={(e) => elegirCaja(Number(e.target.value))} aria-label="Caja" className={inputCls}>
                  {!cajas.length && <option value="">Caja…</option>}
                  {cajas.map((c) => <option key={c.nro} value={c.nro}>Caja {c.nro}{c.web ? ' (la de la web)' : ''}</option>)}
                </select>
                <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" inputMode="email" placeholder="Mail del cliente (opcional)" className={inputCls} />
              </div>
              {cajaWeb && (
                <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                  {cajas.length > 1
                    ? `La caja ${caja} es la misma que usa la web: lo que factures acá se mezcla con las ventas web.`
                    : `Por ahora solo está la caja ${caja}, que es la misma de la web. Para facturar por otra caja hay que armar su servicio de Dragon en el local.`}
                </p>
              )}
            </section>

            {/* ---------------------------- artículos ---------------------------- */}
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
                      <button type="button" onClick={() => void leer(x.art)} className="btn-press flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-surface2">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-ink">{x.art} <span className="font-normal text-sub">· {x.des}</span></span>
                          {x.desAdic && <span className="block truncate text-xs text-sub">{x.desAdic}</span>}
                        </span>
                        <span className="shrink-0 text-right text-xs">
                          <span className="block font-semibold text-ink">{x.precio ? pesos(x.precio) : 'sin precio'}</span>
                          <span className={x.stock > 0 ? 'text-emerald-600' : 'text-sub'}>stock {x.stock}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {aviso && <p className="border-b border-line px-4 py-2 text-sm text-amber-600">{aviso}</p>}
              {!lineas.length && <p className="px-4 py-6 text-center text-sm text-sub">Todavía no hay artículos.</p>}
              <ul className="divide-y divide-line">
                {lineas.map((l) => {
                  const descs = promos.porLinea[l.key] ?? []
                  const des = descs.reduce((s, d) => s + (l.art.precio * d.pct) / 100, 0)
                  const bruto = l.art.precio * l.cantidad
                  const stock = stockDe(l)
                  return (
                    <li key={l.key} className="flex gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-ink">{l.art.art} <span className="text-xs font-normal text-sub">{l.color} · {l.talle}</span></p>
                        <p className="truncate text-xs text-sub">{l.art.des}</p>
                        <p className={`text-xs ${stock < l.cantidad ? 'text-amber-600' : 'text-sub'}`}>Stock {stock} · {pesos(l.art.precio)} c/u</p>
                        {[...new Set(descs.map((d) => `${d.codigo} −${d.pct}%`))].map((t) => (
                          <span key={t} className="mr-1 mt-1 inline-block rounded-md bg-fuchsia-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-fuchsia-600 dark:text-fuchsia-300">PROMO {t}</span>
                        ))}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1.5">
                        {des > 0 && <span className="text-xs text-sub line-through">{pesos(bruto)}</span>}
                        <span className={`font-bold ${des > 0 ? 'text-fuchsia-600 dark:text-fuchsia-300' : 'text-ink'}`}>{pesos(bruto - des)}</span>
                        <div className="flex items-center gap-1">
                          <button type="button" onClick={() => cambiarCant(l.key, -1)} aria-label="Uno menos" className="btn-press grid h-8 w-8 place-items-center rounded-lg border border-line bg-surface2 text-ink">
                            {l.cantidad === 1 ? <Trash2 size={14} /> : <Minus size={14} />}
                          </button>
                          <span className="w-6 text-center font-semibold text-ink">{l.cantidad}</span>
                          <button type="button" onClick={() => cambiarCant(l.key, 1)} aria-label="Uno más" className="btn-press grid h-8 w-8 place-items-center rounded-lg border border-line bg-surface2 text-ink">
                            <Plus size={14} />
                          </button>
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>

            {/* ---------------------------- promos ---------------------------- */}
            {(promos.aplicadas.length > 0 || promos.cerca.length > 0) && (
              <section className="min-w-0 rounded-2xl border border-fuchsia-500/30 bg-surface p-4">
                <h2 className="flex items-center gap-2 font-semibold text-ink"><Percent size={16} className="text-fuchsia-500" /> Promociones</h2>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {promos.aplicadas.map((a) => (
                    <li key={a.codigo} className="flex justify-between gap-2">
                      <span className="min-w-0 text-ink"><b>{a.codigo}</b> <span className="text-sub">{titulo(a.descrip)}</span></span>
                      <span className="shrink-0 font-semibold text-fuchsia-600 dark:text-fuchsia-300">−{pesos(a.beneficio)}</span>
                    </li>
                  ))}
                  {promos.cerca.map((c) => (
                    <li key={c.codigo} className="text-sub">💡 Sumando una prenda más: {titulo(c.descrip)} ({c.codigo})</li>
                  ))}
                </ul>
              </section>
            )}

            {/* ---------------------------- pagos ---------------------------- */}
            <section className="min-w-0 rounded-2xl border border-line bg-surface p-4">
              <h2 className="flex items-center gap-2 font-semibold text-ink"><CreditCard size={16} className="text-blue-500" /> Forma de pago</h2>
              <div className="mt-2 space-y-3">
                {pagos.map((p, i) => {
                  const v = valorDe(p.valor)
                  const tarjeta = esTarjeta(v)
                  const cambiar = (c: Partial<Pago>) => setPagos((ps) => ps.map((x) => (x.id === p.id ? { ...x, ...c } : x)))
                  return (
                    <div key={p.id} className="rounded-xl border border-line bg-surface2/50 p-2">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_10rem_auto]">
                        <select value={p.valor} onChange={(e) => cambiar({ valor: e.target.value })} aria-label="Forma de pago" className={inputCls}>
                          <optgroup label={`Más usadas en ${nombreLocal}`}>
                            {masUsadas.map((x) => <option key={x.cod} value={x.cod}>{x.cod} - {titulo(x.nom)}</option>)}
                          </optgroup>
                          {grupos(resto).map(([g, vs]) => (
                            <optgroup key={g} label={g}>{vs.map((x) => <option key={x.cod} value={x.cod}>{x.cod} - {titulo(x.nom)}</option>)}</optgroup>
                          ))}
                        </select>
                        <input value={escribirPesos(p.monto)} inputMode="numeric" aria-label="Monto"
                          onChange={(e) => { setMontoTocado(true); cambiar({ monto: leerPesos(e.target.value) }) }} placeholder="$ 0" className={`${inputCls} text-right font-semibold`} />
                        {pagos.length > 1 && (
                          <button type="button" onClick={() => setPagos((ps) => ps.filter((x) => x.id !== p.id))} aria-label="Quitar pago"
                            className="btn-press grid h-11 w-11 place-items-center rounded-xl border border-line text-sub"><X size={16} /></button>
                        )}
                      </div>
                      {tarjeta && (
                        <div className="mt-2 grid grid-cols-3 gap-2">
                          <input value={p.ultimos} onChange={(e) => cambiar({ ultimos: e.target.value.replace(/\D/g, '').slice(0, 4) })} inputMode="numeric" placeholder="Últimos 4" aria-label="Últimos 4 números de la tarjeta" className={inputCls} />
                          <input value={p.cupon} onChange={(e) => cambiar({ cupon: e.target.value.replace(/\D/g, '').slice(0, 20) })} inputMode="numeric" placeholder="N° cupón" aria-label="Número de cupón" className={inputCls} />
                          <input value={p.cuotas} onChange={(e) => cambiar({ cuotas: e.target.value.replace(/\D/g, '').slice(0, 2) })} inputMode="numeric" placeholder="Cuotas" aria-label="Cuotas" className={inputCls} />
                        </div>
                      )}
                      {i === 0 && pagos.length === 1 && vuelto > 0 && <p className="mt-1 text-right text-sm text-emerald-600">Vuelto {pesos(vuelto)}</p>}
                    </div>
                  )
                })}
              </div>
              <button type="button" onClick={() => { setMontoTocado(true); setPagos((ps) => [...ps, { id: Date.now(), valor: masUsadas[0]?.cod ?? '0', monto: Math.max(0, total - pagado), ultimos: '', cupon: '', cuotas: '1' }]) }}
                className="btn-press mt-3 text-sm font-semibold text-blue-600">+ Otra forma de pago</button>
            </section>

            {/* ---------------------------- totales ---------------------------- */}
            <section className="min-w-0 rounded-2xl border border-line bg-surface p-4 text-sm">
              <div className="flex justify-between text-sub"><span>Subtotal ({unidades} unid.)</span><span>{pesos(subtotal)}</span></div>
              {promos.descuento > 0 && <div className="flex justify-between text-fuchsia-600 dark:text-fuchsia-300"><span>Promociones</span><span>−{pesos(promos.descuento)}</span></div>}
              <div className="mt-1 flex justify-between text-lg font-bold text-ink"><span>Total</span><span>{pesos(total)}</span></div>
              {faltas.length > 0 && lineas.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs text-amber-600">{[...new Set(faltas)].map((f) => <li key={f}>{f}</li>)}</ul>}
              <button type="button" onClick={() => setConfirmando(true)} disabled={!listo}
                className="btn-press mt-3 hidden h-12 w-full rounded-xl bg-emerald-600 font-semibold text-white disabled:opacity-40 md:block">
                Emitir factura {letra}
              </button>
            </section>
          </div>
        )}
        </>)}
      </div>

      {/* barra fija del celular */}
      {pestana === 'nueva' && datos && !emitida && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur md:hidden">
          <div className="min-w-0">
            <p className="text-xs text-sub">{unidades} unid.{promos.descuento > 0 ? ` · promos −${pesos(promos.descuento)}` : ''}</p>
            <p className="text-2xl font-bold text-ink">{pesos(total)}</p>
          </div>
          <button type="button" onClick={() => setConfirmando(true)} disabled={!listo}
            className="btn-press h-12 shrink-0 rounded-xl bg-emerald-600 px-5 font-semibold text-white disabled:opacity-40">
            Emitir factura
          </button>
        </div>
      )}

      {/* elegir color y talle */}
      {elegirVariante && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center" onClick={() => setElegirVariante(null)}>
          <div className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-surface p-4 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <p className="font-semibold text-ink">{elegirVariante.art} · {elegirVariante.des}</p>
            <p className="text-sm text-sub">{pesos(elegirVariante.precio)} · elegí color y talle</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {elegirVariante.variantes.map((v) => (
                <button key={`${v.col}|${v.tal}`} type="button" onClick={() => { agregar(elegirVariante, v.col, v.tal); setElegirVariante(null) }}
                  className={`btn-press rounded-xl border px-3 py-2 text-left text-sm ${v.stock > 0 ? 'border-line bg-surface2 text-ink' : 'border-line/50 text-sub'}`}>
                  <b>{titulo(v.colDes || v.col)}</b> · {v.tal}
                  <span className="block text-xs text-sub">Stock {v.stock}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* confirmar */}
      {confirmando && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center" onClick={() => !emitiendo && setConfirmando(false)}>
          <div className="w-full max-w-md rounded-t-2xl bg-surface p-5 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="font-display text-lg font-semibold text-ink">¿Emitir la factura {letra}?</h2>
            <p className="mt-1 text-sm text-sub">
              {letra === 'A' && cliente ? cliente.nom : 'Consumidor final'} · {unidades} unid. · {nombreLocal} · <b className="text-ink">Caja {caja}</b>
            </p>
            <p className="mt-3 text-3xl font-bold text-ink">{pesos(total)}</p>
            <p className="mt-2 text-xs text-sub">Sale con CAE de ARCA. Una vez emitida solo se anula con nota de crédito.</p>
            {errEmision && (
              <p className={`mt-3 rounded-xl border px-3 py-2 text-sm ${errEmision.dudosa ? 'border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'border-red-500/40 bg-red-500/10 text-red-600'}`}>
                {errEmision.texto}
              </p>
            )}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setConfirmando(false)} disabled={emitiendo} className="btn-press h-12 rounded-xl border border-line bg-surface2 font-semibold text-ink">Volver</button>
              <button type="button" onClick={emitir} disabled={emitiendo || errEmision?.dudosa === true}
                className="btn-press flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 font-semibold text-white disabled:opacity-50">
                {emitiendo ? <><Loader2 size={18} className="animate-spin" /> Emitiendo…</> : 'Emitir'}
              </button>
            </div>
          </div>
        </div>
      )}

      {camara && (
        <EscanerZxing
          onLectura={(t) => { setCamara(false); void leer(t) }}
          onCerrar={() => setCamara(false)}
        />
      )}
    </Layout>
  )
}

/** Agrupa las formas de pago que no están entre las más usadas */
function grupos(vs: Valor[]): [string, Valor[]][] {
  const g: Record<string, Valor[]> = { Efectivo: [], Débito: [], Crédito: [], Otras: [] }
  for (const v of vs) {
    if (v.tipo === 1) g.Efectivo.push(v)
    else if (v.tarj === 'D') g['Débito'].push(v)
    else if (v.tarj === 'C') g['Crédito'].push(v)
    else g.Otras.push(v)
  }
  return Object.entries(g).filter(([, x]) => x.length > 0)
}

/* ------------------------------------------------------------------ */
/*  Pestaña «Facturas emitidas»: facturas y notas de crédito            */
/*  electrónicas del local (réplica de Dragon), por período.            */
/* ------------------------------------------------------------------ */

const hoyAr = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)
function rango(p: 'hoy' | 'semana' | 'mes'): [string, string] {
  const h = hoyAr()
  const d = new Date(`${h}T12:00:00Z`)
  if (p === 'semana') d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)) // desde el lunes
  if (p === 'mes') d.setUTCDate(1)
  return [p === 'hoy' ? h : d.toISOString().slice(0, 10), h]
}
const fechaCorta = (f: string) => f.slice(8, 10) + '/' + f.slice(5, 7)

function FacturasEmitidas({ local, nombreLocal, emisor }: { local: string; nombreLocal: string; emisor: Emisor | null | undefined }) {
  const [periodo, setPeriodo] = useState<'hoy' | 'semana' | 'mes' | 'fechas'>('hoy')
  const [desde, setDesde] = useState(hoyAr)
  const [hasta, setHasta] = useState(hoyAr)
  const [conWeb, setConWeb] = useState(false)
  const [lista, setLista] = useState<FacturaListada[] | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pdfDe, setPdfDe] = useState<string | null>(null)
  const [errPdf, setErrPdf] = useState<string | null>(null)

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
    listarFacturas(local, desde, hasta)
      .then((r) => setLista(r.facturas))
      .catch((e: Error) => setError(e.message))
      .finally(() => setCargando(false))
  }, [local, desde, hasta])
  useEffect(cargar, [cargar])

  const visibles = (lista ?? []).filter((f) => conWeb || !f.web)
  const validas = visibles.filter((f) => !f.anulado)
  const total = validas.reduce((s, f) => s + f.total * (f.tipo === 'NC' ? -1 : 1), 0)
  const cantWeb = (lista ?? []).filter((f) => f.web).length

  const pdf = async (f: FacturaListada) => {
    setPdfDe(f.codigo)
    setErrPdf(null)
    try {
      const e = await leerFactura(local, f.codigo)
      await salidaPdf('compartir', e, {
        emisor,
        local: nombreLocal,
        cliente: e.cliente || f.cliente || 'Consumidor final',
        vendedor: titulo(f.vendedorNom),
        pagos: (e.pagos ?? []).map((p) => ({ nom: titulo(p.nom), monto: p.monto })),
      })
    } catch (e) {
      setErrPdf((e as Error).message)
    } finally {
      setPdfDe(null)
    }
  }

  return (
    <section className="min-w-0 space-y-3">
      <div className="rounded-2xl border border-line bg-surface p-3">
        <div className="grid grid-cols-4 gap-1">
          {([['hoy', 'Hoy'], ['semana', 'Semana'], ['mes', 'Mes'], ['fechas', 'Fechas']] as const).map(([id, txt]) => (
            <button key={id} type="button" onClick={() => elegir(id)}
              className={`btn-press h-10 rounded-xl border text-sm font-semibold ${periodo === id ? 'border-teal-500 bg-teal-500/15 text-teal-700 dark:text-teal-300' : 'border-line bg-surface2 text-sub'}`}>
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
        {cantWeb > 0 && (
          <label className="mt-2 flex items-center gap-2 text-sm text-sub">
            <input type="checkbox" checked={conWeb} onChange={(e) => setConWeb(e.target.checked)} className="h-4 w-4" />
            Incluir las de la web ({cantWeb})
          </label>
        )}
      </div>

      {error && <p className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-600">{error}</p>}
      {errPdf && <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">{errPdf}</p>}

      {lista && (
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-2xl border border-line bg-surface p-3"><p className="text-xs text-sub">Comprobantes</p><p className="text-xl font-bold text-ink">{validas.length}</p></div>
          <div className="rounded-2xl border border-line bg-surface p-3"><p className="text-xs text-sub">Total (FC − NC)</p><p className="text-xl font-bold text-ink">{pesos(total)}</p></div>
        </div>
      )}

      {cargando && !lista && <p className="flex items-center gap-2 py-6 text-sm text-sub"><Loader2 size={16} className="animate-spin" /> Leyendo Dragon de {nombreLocal}…</p>}
      {lista && !visibles.length && <p className="py-6 text-center text-sm text-sub">No hay facturas electrónicas en esas fechas.</p>}

      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
        {visibles.map((f) => (
          <li key={f.codigo} className={`flex items-center gap-3 px-4 py-3 ${f.anulado ? 'opacity-50' : ''}`}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-ink">
                {f.tipo === 'NC' ? 'NC' : 'Factura'} {f.letra} {String(f.pv).padStart(4, '0')}-{String(f.numero).padStart(8, '0')}
                {f.hub && <span className="ml-1.5 rounded bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-bold text-teal-700 dark:text-teal-300">HUB</span>}
                {f.web && <span className="ml-1.5 rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-bold text-violet-600">WEB</span>}
                {f.anulado && <span className="ml-1.5 rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-bold text-red-600">ANULADA</span>}
              </p>
              <p className="truncate text-xs text-sub">
                {fechaCorta(f.fecha)} {f.hora.slice(0, 5)}{f.caja ? ` · Caja ${f.caja}` : ''} · {f.cliente ? titulo(f.cliente) : 'Consumidor final'} · {f.unidades} unid.
              </p>
              <p className="truncate text-xs text-sub">{f.vendedor} - {titulo(f.vendedorNom)}</p>
            </div>
            <div className="shrink-0 text-right">
              <p className={`font-bold ${f.tipo === 'NC' ? 'text-red-600' : 'text-ink'}`}>{f.tipo === 'NC' ? '−' : ''}{pesos(f.total)}</p>
              {f.tipo === 'FC' && (
                <button type="button" onClick={() => void pdf(f)} disabled={pdfDe !== null}
                  className="btn-press mt-1 inline-flex items-center gap-1 rounded-lg border border-line bg-surface2 px-2 py-1 text-xs font-semibold text-ink disabled:opacity-50">
                  {pdfDe === f.codigo ? <Loader2 size={12} className="animate-spin" /> : <Share2 size={12} />} PDF
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/*  Pestaña «Caja»: lo cobrado desde el hub por forma de pago, al lado  */
/*  del total del local en Dragon (controlador fiscal + electrónica,    */
/*  sin la web), para no mezclar las dos cajas.                         */
/* ------------------------------------------------------------------ */

function CajaHub({ local, nombreLocal }: { local: string; nombreLocal: string }) {
  const [periodo, setPeriodo] = useState<'hoy' | 'semana' | 'mes' | 'fechas'>('hoy')
  const [desde, setDesde] = useState(hoyAr)
  const [hasta, setHasta] = useState(hoyAr)
  const [caja, setCaja] = useState<Caja | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [verTodas, setVerTodas] = useState(false)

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
    leerCaja(local, desde, hasta)
      .then(setCaja)
      .catch((e: Error) => setError(e.message))
      .finally(() => setCargando(false))
  }, [local, desde, hasta])
  useEffect(cargar, [cargar])

  const formas = (caja?.formas ?? []).filter((f) => verTodas || Math.abs(f.hub) >= 0.01)
  const resto = caja ? caja.dragon.total - caja.hub.total : 0

  return (
    <section className="min-w-0 space-y-3">
      <div className="rounded-2xl border border-line bg-surface p-3">
        <div className="grid grid-cols-4 gap-1">
          {([['hoy', 'Hoy'], ['semana', 'Semana'], ['mes', 'Mes'], ['fechas', 'Fechas']] as const).map(([id, txt]) => (
            <button key={id} type="button" onClick={() => elegir(id)}
              className={`btn-press h-10 rounded-xl border text-sm font-semibold ${periodo === id ? 'border-teal-500 bg-teal-500/15 text-teal-700 dark:text-teal-300' : 'border-line bg-surface2 text-sub'}`}>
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
      </div>

      {error && <p className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-600">{error}</p>}
      {cargando && !caja && <p className="flex items-center gap-2 py-6 text-sm text-sub"><Loader2 size={16} className="animate-spin" /> Leyendo Dragon de {nombreLocal}…</p>}

      {caja && (<>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-2xl border border-teal-500/50 bg-teal-500/10 p-3">
            <p className="text-xs font-semibold text-teal-700 dark:text-teal-300">Caja hub</p>
            <p className="text-xl font-bold text-ink">{pesos(caja.hub.total)}</p>
            <p className="text-xs text-sub">{caja.hub.comprobantes} comprobante(s)</p>
          </div>
          <div className="rounded-2xl border border-line bg-surface p-3">
            <p className="text-xs text-sub">Total en Dragon</p>
            <p className="text-xl font-bold text-ink">{pesos(caja.dragon.total)}</p>
            <p className="text-xs text-sub">{caja.dragon.comprobantes} comprobante(s)</p>
          </div>
        </div>
        <p className="px-1 text-xs text-sub">
          Caja del local (controlador fiscal y lo facturado fuera del hub): <b className="text-ink">{pesos(resto)}</b>. La web no entra en ninguna de las dos.
        </p>

        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="grid grid-cols-[1fr_auto_auto] gap-3 border-b border-line px-4 py-2 text-xs font-semibold text-sub">
            <span>Forma de pago</span><span className="w-24 text-right">Hub</span><span className="w-24 text-right">Dragon</span>
          </div>
          {!formas.length && <p className="px-4 py-5 text-center text-sm text-sub">Desde el hub no se cobró nada en esas fechas.</p>}
          <ul className="divide-y divide-line">
            {formas.map((f) => (
              <li key={f.cod} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 px-4 py-2 text-sm">
                <span className="min-w-0 truncate text-ink">{f.cod} - {titulo(f.nom)}</span>
                <span className={`w-24 text-right font-semibold ${f.hub ? 'text-teal-700 dark:text-teal-300' : 'text-sub'}`}>{f.hub ? pesos(f.hub) : '—'}</span>
                <span className="w-24 text-right text-sub">{pesos(f.total)}</span>
              </li>
            ))}
          </ul>
          {(caja.formas.length > formas.length || verTodas) && (
            <button type="button" onClick={() => setVerTodas((v) => !v)} className="btn-press w-full border-t border-line px-4 py-2 text-sm font-semibold text-blue-600">
              {verTodas ? 'Ver solo las del hub' : `Ver todas las formas de pago de Dragon (${caja.formas.length})`}
            </button>
          )}
        </div>
      </>)}
    </section>
  )
}
