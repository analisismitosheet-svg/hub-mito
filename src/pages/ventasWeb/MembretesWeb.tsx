import { useState } from 'react'
import { AlertTriangle, BookmarkPlus, Printer, X } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { supabase } from '@/lib/supabase'
import { guardarMedidasMembrete, medidasMembrete } from '@/components/EtiquetasBultos'
import { codigoMembrete, EPICK_WEB, LOCALES_RETIRO, MIPACK_WEB, type LocalRetiro } from '@/lib/localesRetiroWeb'

/** Destinos que se pueden elegir a mano (el cliente pide retirarlo en otro local) */
const DESTINOS: LocalRetiro[] = [...LOCALES_RETIRO, MIPACK_WEB, EPICK_WEB]

/**
 * Membretes con QR para mandar pedidos web (retiro en local) por Transporte.
 * Misma base que las etiquetas de Facturación fábrica / Guías: clase .etiqueta-bulto
 * (index.css), mismo tamaño predefinido y la misma impresión (página del tamaño del membrete).
 * Diseño v2 aprobado el 02/12/2026: arriba a la izquierda ORIGEN y PEDIDO WEB (mismo tamaño),
 * el QR ocupa el cuarto de arriba a la derecha, DESTINO = nombre del local, cliente en grande.
 * Siempre un bulto por pedido. QR: ORIGEN-WEB<pedido>-DESTINO-SI, ver codigoMembrete.
 * Cada membrete se imprime una sola vez (tabla tn_membretes, RPC tn_membretes_impresos):
 * si alguno ya se imprimió, antes de imprimir pide confirmación (03/12/2026).
 * El destino se puede cambiar a mano por pedido (09/12/2026): cuando el cliente pide retirarlo
 * en otro local; cambia el texto DESTINO, la dirección y la base del QR (solo en este membrete).
 */

export interface MembreteImpreso {
  pedido: number
  primera_at: string
  primera_por: string | null
  ultima_at: string
  ultima_por: string | null
  veces: number
}

export interface PedidoMembrete {
  numero: number
  cliente: string | null
  local: LocalRetiro
  remito: number | null
  factura: string | null
  /** Quién retira, si no es el comprador (datos de retiro de Tiendanube; DNI si lo escribió en la nota) */
  retira?: { nombre: string; dni: string | null } | null
  /** Si ya se imprimió (cuándo y quién) */
  impreso?: MembreteImpreso | null
}

const cuando = (f: string) => new Date(f).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const textoImpreso = (m: MembreteImpreso) =>
  `${m.veces > 1 ? `${m.veces} veces, la última ` : ''}${cuando(m.ultima_at)}${m.ultima_por ? ` por ${m.ultima_por}` : ''}`

const inputCls = 'w-full rounded-xl border border-line bg-surface2 px-3 py-1.5 text-[13px] text-ink outline-none transition duration-250 placeholder:text-sub/70 focus-visible:border-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500/40'
const rem = (n: number | null) => (n == null ? '-' : `R 0001-${String(n).padStart(8, '0')}`)

function EtiquetaWeb({ p, ancho, alto, fontSize }: { p: PedidoMembrete; ancho: number; alto: number; fontSize: number }) {
  const codigo = codigoMembrete(p.numero, p.local.base)
  // El QR llena el cuarto de arriba a la derecha (deja lugar para el código abajo)
  const qr = Math.max(8, Math.min(ancho / 2, alto / 2) - 3.5)
  // Si se agranda la letra, el texto baja de renglón en vez de cortarse con «…»
  const grande = { fontWeight: 700, fontSize: '1.45em', textTransform: 'uppercase', overflowWrap: 'anywhere', lineHeight: 1.05 } as const
  return (
    <div className="etiqueta-bulto" style={{ width: `${ancho}mm`, height: `${alto}mm`, fontSize: `${fontSize}px`, gap: '1px' }}>
      <div style={{ display: 'flex', height: `${alto / 2 - 1}mm`, flexShrink: 0, gap: '2px' }}>
        <div style={{ flex: 1, minWidth: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: '3px' }}>
          <div style={grande}>ORIGEN: 9 DE JULIO</div>
          <div style={grande}>PEDIDO WEB #{p.numero}</div>
        </div>
        <div style={{ width: `${ancho / 2 - 1}mm`, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', flexShrink: 0 }}>
          <QRCodeSVG value={codigo} size={128} level="M" style={{ width: `${qr}mm`, height: `${qr}mm` }} />
          <div className="etq-qr-txt" style={{ fontSize: '0.65em' }}>{codigo}</div>
        </div>
      </div>
      <div style={{ ...grande, fontSize: '1.6em', flexShrink: 0 }}>DESTINO: {p.local.nombre}</div>
      <div style={{ fontSize: '0.95em', overflowWrap: 'anywhere', flexShrink: 0 }}>{p.local.direccion}</div>
      <div style={{ ...grande, fontSize: p.retira ? '1.7em' : '2.1em', flex: '1 1 auto', minHeight: 0, overflow: 'hidden', display: 'flex', alignItems: 'center' }}>
        <span>{p.cliente || '-'}</span>
      </div>
      {p.retira && (
        <div style={{ ...grande, fontSize: '1.25em', flexShrink: 0 }}>
          RETIRA: {p.retira.nombre}{p.retira.dni ? ` · DNI ${p.retira.dni}` : ''}
        </div>
      )}
      <div style={{ fontSize: '0.85em', fontWeight: 600, overflowWrap: 'anywhere', flexShrink: 0 }}>
        REMITO: {rem(p.remito)}{p.factura ? ` · FACTURA: ${p.factura}` : ''}
      </div>
    </div>
  )
}

export default function MembretesWeb({ pedidos: todos, onClose, onImpresos }: {
  pedidos: PedidoMembrete[]
  onClose: () => void
  /** Avisa que se imprimieron (para refrescar la pantalla de atrás) */
  onImpresos?: () => void
}) {
  const [predef] = useState(medidasMembrete)
  const [ancho, setAncho] = useState(predef.ancho)
  const [alto, setAlto] = useState(predef.alto)
  const [fontSize, setFontSize] = useState(predef.fontSize)
  const [generadas, setGeneradas] = useState(false)
  const [guardado, setGuardado] = useState(false)
  // Impresos: lo que vino de la pantalla + lo que se imprime acá
  const [impresos, setImpresos] = useState(() => new Map(todos.filter((p) => p.impreso).map((p) => [p.numero, p.impreso!])))
  // Qué se imprime: por defecto solo los que nunca se imprimieron (si son todos repetidos, todos)
  const [incluir, setIncluir] = useState(() => {
    const nuevos = todos.filter((p) => !p.impreso)
    return new Set((nuevos.length ? nuevos : todos).map((p) => p.numero))
  })
  const [confirmar, setConfirmar] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Destino cambiado a mano (pedido -> local elegido)
  const [cambios, setCambios] = useState<Map<number, LocalRetiro>>(() => new Map())
  const conDestino = (p: PedidoMembrete): PedidoMembrete => (cambios.has(p.numero) ? { ...p, local: cambios.get(p.numero)! } : p)
  const pedidos = todos.filter((p) => incluir.has(p.numero)).map(conDestino)
  const repetidos = pedidos.filter((p) => impresos.has(p.numero))

  async function registrar(numeros: number[]) {
    if (!supabase || numeros.length === 0) return
    const { data, error: e } = await supabase.rpc('tn_membretes_impresos', { p_pedidos: numeros })
    if (e) { setError(`Se imprimió, pero no se pudo anotar: ${e.message}`); return }
    setImpresos((m) => { const n = new Map(m); for (const r of (data as MembreteImpreso[] | null) ?? []) n.set(r.pedido, r); return n })
    onImpresos?.()
  }

  function pedirImprimir() {
    if (repetidos.length) setConfirmar(true)
    else imprimir()
  }

  function imprimir() {
    setConfirmar(false)
    const src = document.getElementById('membretes-web-print-area')
    if (!src || !src.innerHTML.trim()) return
    const root = document.createElement('div')
    root.id = 'etiquetas-print-root'
    root.innerHTML = src.innerHTML
    document.body.appendChild(root)
    const style = document.createElement('style')
    style.id = 'etiquetas-print-css'
    style.innerHTML = [
      `@page { size: ${ancho}mm ${alto}mm; margin: 0; }`,
      `@media print {`,
      `  body > *:not(#etiquetas-print-root) { display: none !important; }`,
      `  #etiquetas-print-root { display: block !important; position: static !important; margin: 0 !important; padding: 0 !important; }`,
      `  #etiquetas-print-root .etiqueta-bulto { page-break-after: always; break-after: page; }`,
      `}`,
    ].join('\n')
    document.head.appendChild(style)
    const numeros = pedidos.map((p) => p.numero)
    requestAnimationFrame(() => {
      window.print()
      root.remove()
      document.getElementById('etiquetas-print-css')?.remove()
      void registrar(numeros)
    })
  }

  const etiquetas = generadas ? pedidos : []
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div className="relative flex w-[95vw] max-w-[1400px] flex-col rounded-2xl border border-line bg-surface shadow-2xl" style={{ maxHeight: '92vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
            <Printer size={18} className="text-amber-400" aria-hidden /> Membretes de pedidos web — {todos.length === 1 ? `#${todos[0].numero}` : `${todos.length} pedidos`}
          </h2>
          <button onClick={onClose} aria-label="Cerrar" className="rounded-lg border border-line p-1.5 text-sub transition hover:bg-line hover:text-ink"><X size={16} aria-hidden /></button>
        </div>

        {/* Config: medidas (las mismas predefinidas de Facturación) */}
        <div className="border-b border-line px-5 py-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-sub">Ancho (mm)</span>
              <input type="number" min={10} value={ancho} onChange={(e) => setAncho(Number(e.target.value) || 80)} className={inputCls} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-sub">Alto (mm)</span>
              <input type="number" min={10} value={alto} onChange={(e) => setAlto(Number(e.target.value) || 50)} className={inputCls} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-sub">Tamaño letra (px)</span>
              <input type="number" min={5} max={20} value={fontSize} onChange={(e) => setFontSize(Math.max(5, Math.min(20, Number(e.target.value) || 8)))} className={inputCls} />
            </label>
            <div className="flex flex-col items-end gap-1">
              <button onClick={() => setGeneradas(true)} className="btn-press w-full rounded-xl bg-brand-600 px-3 py-2 text-sm font-medium text-white hover:bg-brand-700">Generar membretes</button>
              <button onClick={() => { guardarMedidasMembrete({ ancho, alto, fontSize, qrSize: predef.qrSize }); setGuardado(true) }}
                className="btn-press inline-flex w-full items-center justify-center gap-1 rounded-xl border border-line bg-surface2 px-3 py-1.5 text-xs font-medium text-ink hover:bg-line">
                <BookmarkPlus size={13} aria-hidden /> Guardar como predefinido
              </button>
              {guardado && <span className="text-[11px] font-medium text-emerald-500">✓ Predefinido guardado</span>}
            </div>
          </div>
          <div className="mt-3 max-h-36 overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-[11px] uppercase tracking-wide text-sub">
                <tr><th className="w-6 py-1" /><th className="py-1 pr-3">Pedido</th><th className="py-1 pr-3">Cliente</th><th className="py-1 pr-3">Destino</th><th className="py-1 pr-3">Retira</th><th className="py-1 pr-3">QR</th><th className="py-1 pr-3">Impreso</th></tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {todos.map((p) => {
                  const imp = impresos.get(p.numero)
                  return (
                  <tr key={p.numero} className={incluir.has(p.numero) ? '' : 'opacity-50'}>
                    <td className="py-1">
                      <input type="checkbox" checked={incluir.has(p.numero)} aria-label={`Imprimir #${p.numero}`}
                        onChange={(e) => setIncluir((s) => { const n = new Set(s); if (e.target.checked) n.add(p.numero); else n.delete(p.numero); return n })} />
                    </td>
                    <td className="py-1 pr-3 font-semibold text-ink">#{p.numero}</td>
                    <td className="max-w-[12rem] truncate py-1 pr-3 text-ink">{p.cliente ?? '—'}</td>
                    <td className="py-1 pr-3">
                      <select value={DESTINOS.findIndex((d) => d.base === (cambios.get(p.numero) ?? p.local).base && d.nombre === (cambios.get(p.numero) ?? p.local).nombre)}
                        aria-label={`Destino de #${p.numero}`}
                        onChange={(e) => {
                          const d = DESTINOS[Number(e.target.value)]
                          setCambios((m) => { const n = new Map(m); if (d.base === p.local.base && d.nombre === p.local.nombre) n.delete(p.numero); else n.set(p.numero, d); return n })
                        }}
                        className={`rounded-lg border bg-surface2 px-2 py-0.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${cambios.has(p.numero) ? 'border-amber-500 font-semibold text-amber-500' : 'border-line text-ink'}`}>
                        {DESTINOS.map((d, i) => <option key={d.nombre} value={i}>{d.nombre}{d.base === p.local.base && d.nombre === p.local.nombre ? ' (del pedido)' : ''}</option>)}
                      </select>
                    </td>
                    <td className="max-w-[12rem] truncate py-1 pr-3 text-ink">{p.retira ? `${p.retira.nombre}${p.retira.dni ? ` · DNI ${p.retira.dni}` : ''}` : <span className="text-sub">El comprador</span>}</td>
                    <td className="py-1 pr-3 font-mono text-xs text-sub">{codigoMembrete(p.numero, (cambios.get(p.numero) ?? p.local).base)}</td>
                    <td className="py-1 pr-3 text-xs">
                      {imp ? <span className="font-semibold text-amber-500">Ya impreso · {textoImpreso(imp)}</span> : <span className="text-sub">No</span>}
                    </td>
                  </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Previsualización */}
        <div className="flex-1 overflow-auto px-5 py-4">
          {!generadas ? (
            <p className="py-10 text-center text-sm text-sub">Revisá las medidas y presioná "Generar membretes".</p>
          ) : (
            <div className="etq-preview flex flex-wrap gap-3">
              {etiquetas.map((p) => <EtiquetaWeb key={p.numero} p={p} ancho={ancho} alto={alto} fontSize={fontSize} />)}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-line px-5 py-3">
          <p className="text-xs text-sub">
            Tamaño: {ancho} × {alto} mm · {pedidos.length} membretes (1 por pedido)
            {cambios.size > 0 && <span className="ml-1 font-semibold text-amber-500">· {cambios.size} con destino cambiado</span>}
            {repetidos.length > 0 && <span className="ml-1 font-semibold text-amber-500">· {repetidos.length} ya impreso{repetidos.length > 1 ? 's' : ''}</span>}
            {error && <span className="ml-1 font-semibold text-red-500">· {error}</span>}
          </p>
          <div className="flex gap-2">
            <button onClick={onClose} className="btn-press rounded-xl border border-line bg-surface2 px-4 py-2 text-sm font-medium text-ink hover:bg-line">Cerrar</button>
            <button onClick={pedirImprimir} disabled={!generadas || etiquetas.length === 0} className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50">
              <Printer size={15} aria-hidden /> Imprimir
            </button>
          </div>
        </div>

        {/* Confirmación para volver a imprimir */}
        {confirmar && (
          <div className="absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-black/60" onClick={() => setConfirmar(false)}>
            <div role="alertdialog" aria-modal="true" aria-labelledby="reimprimir-titulo" onClick={(e) => e.stopPropagation()}
              className="w-[92vw] max-w-md rounded-2xl border border-amber-500/40 bg-surface p-5 shadow-2xl">
              <h3 id="reimprimir-titulo" className="flex items-center gap-2 text-base font-semibold text-ink">
                <AlertTriangle size={18} className="text-amber-500" aria-hidden />
                {repetidos.length === 1 ? 'Este membrete ya se imprimió' : `${repetidos.length} membretes ya se imprimieron`}
              </h3>
              <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto text-sm">
                {repetidos.map((p) => (
                  <li key={p.numero} className="text-ink">#{p.numero} <span className="text-sub">· {textoImpreso(impresos.get(p.numero)!)}</span></li>
                ))}
              </ul>
              <p className="mt-3 text-sm text-sub">Si lo imprimís de nuevo puede quedar un bulto repetido. ¿Seguro que querés imprimirlo otra vez?</p>
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <button onClick={() => setConfirmar(false)} autoFocus className="btn-press rounded-xl border border-line bg-surface2 px-4 py-2 text-sm font-medium text-ink hover:bg-line">Cancelar</button>
                {repetidos.length < pedidos.length && (
                  <button onClick={() => { setIncluir(new Set(pedidos.filter((p) => !impresos.has(p.numero)).map((p) => p.numero))); setConfirmar(false) }}
                    className="btn-press rounded-xl border border-line bg-surface2 px-4 py-2 text-sm font-medium text-ink hover:bg-line">Sacar los ya impresos</button>
                )}
                <button onClick={imprimir} className="btn-press rounded-xl bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700">Sí, imprimir de nuevo</button>
              </div>
            </div>
          </div>
        )}

        {/* Área de impresión oculta en pantalla */}
        <div id="membretes-web-print-area" className="etiquetas-print-area">
          {etiquetas.map((p) => <EtiquetaWeb key={`p${p.numero}`} p={p} ancho={ancho} alto={alto} fontSize={fontSize} />)}
        </div>
      </div>
    </div>
  )
}
