import { useMemo, useState } from 'react'
import { BookmarkPlus, Printer, X } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { guardarMedidasMembrete, medidasMembrete } from '@/components/EtiquetasBultos'
import { codigoMembrete, ORIGEN_WEB, type LocalRetiro } from '@/lib/localesRetiroWeb'

/**
 * Membretes con QR para mandar pedidos web (retiro en local) por Transporte.
 * Misma plantilla que las etiquetas de Facturación fábrica / Guías: clases .etiqueta-bulto
 * (index.css), mismo tamaño predefinido y la misma impresión (página del tamaño del membrete).
 * QR: ORIGEN-WEB<pedido>[(n/total)]-DESTINO-SI, ver codigoMembrete.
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

function EtiquetaWeb({ p, num, total, ancho, alto, fontSize, qrSize, copia }: {
  p: PedidoMembrete; num: number; total: number; ancho: number; alto: number; fontSize: number; qrSize: number; copia?: boolean
}) {
  const codigo = codigoMembrete(p.numero, p.local.base, num, total)
  return (
    <div className="etiqueta-bulto" style={{ width: `${ancho}mm`, height: `${alto}mm`, fontSize: `${fontSize}px` }}>
      <div className="etq-top">
        <div className="etq-lado">
          <div className="etq-num">PEDIDO WEB #{p.numero}</div>
          <div className="etq-origen"><span>ORIGEN:</span> 9 DE JULIO ({ORIGEN_WEB})</div>
        </div>
        {!copia && (
          <div className="etq-qr-col">
            <QRCodeSVG value={codigo} size={qrSize} level="M" />
            <div className="etq-qr-txt">{codigo}</div>
          </div>
        )}
      </div>
      <div className="etq-razon">RETIRA EN: {p.local.nombre} ({p.local.base})</div>
      <div className="etq-dir"><b>DIR. LOCAL:</b> {p.local.direccion}</div>
      <div className="etq-line"><b>CLIENTE:</b> {p.cliente || '-'}</div>
      <div className="etq-obs">REMITO: {rem(p.remito)}{p.factura ? ` · FACTURA: ${p.factura}` : ''}</div>
      <div className="etq-transp">TIENDA WEB · RETIRO EN LOCAL{copia ? ' · COPIA' : ` · BULTOS ${num}/${total}`}</div>
    </div>
  )
}

export default function MembretesWeb({ pedidos, onClose }: { pedidos: PedidoMembrete[]; onClose: () => void }) {
  const [predef] = useState(medidasMembrete)
  const [ancho, setAncho] = useState(predef.ancho)
  const [alto, setAlto] = useState(predef.alto)
  const [fontSize, setFontSize] = useState(predef.fontSize)
  const [qrSize, setQrSize] = useState(predef.qrSize)
  const [bultos, setBultos] = useState<Record<number, number>>({})
  const [copia, setCopia] = useState(false)
  const [generadas, setGeneradas] = useState(false)
  const [guardado, setGuardado] = useState(false)

  const total = (n: number) => Math.max(1, bultos[n] ?? 1)
  const etiquetas = useMemo(() => (generadas
    ? pedidos.flatMap((p) => [
      ...Array.from({ length: total(p.numero) }, (_, i) => ({ p, num: i + 1, copia: false })),
      ...(copia ? [{ p, num: 1, copia: true }] : []),
    ])
    : []), [generadas, pedidos, bultos, copia]) // eslint-disable-line react-hooks/exhaustive-deps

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

  const n = etiquetas.length
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div className="flex w-[95vw] max-w-[1400px] flex-col rounded-2xl border border-line bg-surface shadow-2xl" style={{ maxHeight: '92vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
            <Printer size={18} className="text-amber-400" aria-hidden /> Membretes de pedidos web — {pedidos.length === 1 ? `#${pedidos[0].numero}` : `${pedidos.length} pedidos`}
          </h2>
          <button onClick={onClose} aria-label="Cerrar" className="rounded-lg border border-line p-1.5 text-sub transition hover:bg-line hover:text-ink"><X size={16} aria-hidden /></button>
        </div>

        {/* Config: medidas (las mismas predefinidas de Facturación) y bultos por pedido */}
        <div className="border-b border-line px-5 py-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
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
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-sub">Tamaño QR (px)</span>
              <input type="number" min={10} max={80} value={qrSize} onChange={(e) => setQrSize(Math.max(10, Math.min(80, Number(e.target.value) || 30)))} className={inputCls} />
            </label>
            <label className="flex items-end gap-2 pb-2 text-sm text-ink">
              <input type="checkbox" checked={copia} onChange={(e) => setCopia(e.target.checked)} className="h-4 w-4 accent-violet-600" /> Copia sin QR por pedido
            </label>
            <div className="flex flex-col items-end gap-1">
              <button onClick={() => setGeneradas(true)} className="btn-press w-full rounded-xl bg-brand-600 px-3 py-2 text-sm font-medium text-white hover:bg-brand-700">Generar membretes</button>
              <button onClick={() => { guardarMedidasMembrete({ ancho, alto, fontSize, qrSize }); setGuardado(true) }}
                className="btn-press inline-flex w-full items-center justify-center gap-1 rounded-xl border border-line bg-surface2 px-3 py-1.5 text-xs font-medium text-ink hover:bg-line">
                <BookmarkPlus size={13} aria-hidden /> Guardar como predefinido
              </button>
              {guardado && <span className="text-[11px] font-medium text-emerald-500">✓ Predefinido guardado</span>}
            </div>
          </div>
          <div className="mt-3 max-h-36 overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-[11px] uppercase tracking-wide text-sub">
                <tr><th className="py-1 pr-3">Pedido</th><th className="py-1 pr-3">Cliente</th><th className="py-1 pr-3">Retira en</th><th className="py-1 pr-3">QR</th><th className="w-24 py-1">Bultos</th></tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {pedidos.map((p) => (
                  <tr key={p.numero}>
                    <td className="py-1 pr-3 font-semibold text-ink">#{p.numero}</td>
                    <td className="max-w-[12rem] truncate py-1 pr-3 text-ink">{p.cliente ?? '—'}</td>
                    <td className="py-1 pr-3 text-sub">{p.local.nombre}</td>
                    <td className="py-1 pr-3 font-mono text-xs text-sub">{codigoMembrete(p.numero, p.local.base, 1, total(p.numero))}</td>
                    <td className="py-1">
                      <input type="number" min={1} max={20} value={total(p.numero)} aria-label={`Bultos del pedido ${p.numero}`}
                        onChange={(e) => setBultos((b) => ({ ...b, [p.numero]: Math.max(1, Math.min(20, Number(e.target.value) || 1)) }))} className={inputCls} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Previsualización */}
        <div className="flex-1 overflow-auto px-5 py-4">
          {!generadas ? (
            <p className="py-10 text-center text-sm text-sub">Revisá los bultos de cada pedido y presioná "Generar membretes".</p>
          ) : (
            <div className="etq-preview flex flex-wrap gap-3">
              {etiquetas.map((e, i) => <EtiquetaWeb key={i} p={e.p} num={e.num} total={total(e.p.numero)} copia={e.copia} ancho={ancho} alto={alto} fontSize={fontSize} qrSize={qrSize} />)}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-line px-5 py-3">
          <p className="text-xs text-sub">Tamaño: {ancho} × {alto} mm · {n || pedidos.reduce((a, p) => a + total(p.numero), 0)} membretes</p>
          <div className="flex gap-2">
            <button onClick={onClose} className="btn-press rounded-xl border border-line bg-surface2 px-4 py-2 text-sm font-medium text-ink hover:bg-line">Cerrar</button>
            <button onClick={imprimir} disabled={!generadas || n === 0} className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50">
              <Printer size={15} aria-hidden /> Imprimir
            </button>
          </div>
        </div>

        {/* Área de impresión oculta en pantalla */}
        <div id="membretes-web-print-area" className="etiquetas-print-area">
          {etiquetas.map((e, i) => <EtiquetaWeb key={`p${i}`} p={e.p} num={e.num} total={total(e.p.numero)} copia={e.copia} ancho={ancho} alto={alto} fontSize={fontSize} qrSize={qrSize} />)}
        </div>
      </div>
    </div>
  )
}
