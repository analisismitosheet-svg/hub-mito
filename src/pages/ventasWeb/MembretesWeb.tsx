import { useState } from 'react'
import { BookmarkPlus, Printer, X } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { guardarMedidasMembrete, medidasMembrete } from '@/components/EtiquetasBultos'
import { codigoMembrete, type LocalRetiro } from '@/lib/localesRetiroWeb'

/**
 * Membretes con QR para mandar pedidos web (retiro en local) por Transporte.
 * Misma base que las etiquetas de Facturación fábrica / Guías: clase .etiqueta-bulto
 * (index.css), mismo tamaño predefinido y la misma impresión (página del tamaño del membrete).
 * Diseño v2 aprobado el 02/12/2026: arriba a la izquierda ORIGEN y PEDIDO WEB (mismo tamaño),
 * el QR ocupa el cuarto de arriba a la derecha, DESTINO = nombre del local, cliente en grande.
 * Siempre un bulto por pedido. QR: ORIGEN-WEB<pedido>-DESTINO-SI, ver codigoMembrete.
 */

export interface PedidoMembrete {
  numero: number
  cliente: string | null
  local: LocalRetiro
  remito: number | null
  factura: string | null
}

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
      <div style={{ ...grande, fontSize: '2.1em', flex: '1 1 auto', minHeight: 0, overflow: 'hidden', display: 'flex', alignItems: 'center' }}>
        <span>{p.cliente || '-'}</span>
      </div>
      <div style={{ fontSize: '0.85em', fontWeight: 600, overflowWrap: 'anywhere', flexShrink: 0 }}>
        REMITO: {rem(p.remito)}{p.factura ? ` · FACTURA: ${p.factura}` : ''}
      </div>
    </div>
  )
}

export default function MembretesWeb({ pedidos, onClose }: { pedidos: PedidoMembrete[]; onClose: () => void }) {
  const [predef] = useState(medidasMembrete)
  const [ancho, setAncho] = useState(predef.ancho)
  const [alto, setAlto] = useState(predef.alto)
  const [fontSize, setFontSize] = useState(predef.fontSize)
  const [generadas, setGeneradas] = useState(false)
  const [guardado, setGuardado] = useState(false)

  function imprimir() {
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
    requestAnimationFrame(() => {
      window.print()
      root.remove()
      document.getElementById('etiquetas-print-css')?.remove()
    })
  }

  const etiquetas = generadas ? pedidos : []
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div className="flex w-[95vw] max-w-[1400px] flex-col rounded-2xl border border-line bg-surface shadow-2xl" style={{ maxHeight: '92vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
            <Printer size={18} className="text-amber-400" aria-hidden /> Membretes de pedidos web — {pedidos.length === 1 ? `#${pedidos[0].numero}` : `${pedidos.length} pedidos`}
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
                <tr><th className="py-1 pr-3">Pedido</th><th className="py-1 pr-3">Cliente</th><th className="py-1 pr-3">Destino</th><th className="py-1 pr-3">QR</th></tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {pedidos.map((p) => (
                  <tr key={p.numero}>
                    <td className="py-1 pr-3 font-semibold text-ink">#{p.numero}</td>
                    <td className="max-w-[12rem] truncate py-1 pr-3 text-ink">{p.cliente ?? '—'}</td>
                    <td className="py-1 pr-3 text-sub">{p.local.nombre}</td>
                    <td className="py-1 pr-3 font-mono text-xs text-sub">{codigoMembrete(p.numero, p.local.base)}</td>
                  </tr>
                ))}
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
          <p className="text-xs text-sub">Tamaño: {ancho} × {alto} mm · {pedidos.length} membretes (1 por pedido)</p>
          <div className="flex gap-2">
            <button onClick={onClose} className="btn-press rounded-xl border border-line bg-surface2 px-4 py-2 text-sm font-medium text-ink hover:bg-line">Cerrar</button>
            <button onClick={imprimir} disabled={!generadas || etiquetas.length === 0} className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50">
              <Printer size={15} aria-hidden /> Imprimir
            </button>
          </div>
        </div>

        {/* Área de impresión oculta en pantalla */}
        <div id="membretes-web-print-area" className="etiquetas-print-area">
          {etiquetas.map((p) => <EtiquetaWeb key={`p${p.numero}`} p={p} ancho={ancho} alto={alto} fontSize={fontSize} />)}
        </div>
      </div>
    </div>
  )
}
