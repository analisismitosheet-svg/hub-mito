import { lazy, Suspense } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeftRight, BarChart3, Loader2 } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'

/**
 * Web > Ventas web.
 *
 * Pedidos de la tienda Tiendanube (Indonesiashop). Los copia a Supabase
 * puente-sql/scripts/sync-tiendanube.js desde la PC central cada 20 minutos
 * (tablas tn_pedidos / tn_pedidos_items, sql/tiendanube.sql).
 * Pestaña Ventas: ventasWeb/VentasResumen.tsx (RPC tn_ventas_filtrado, con filtros de pedido y artículo).
 * Pestaña Cruce con Dragon: ventasWeb/CruceDragon.tsx (pedido -> remito -> factura).
 */

const VentasResumen = lazy(() => import('./ventasWeb/VentasResumen'))
const CruceDragon = lazy(() => import('./ventasWeb/CruceDragon'))
const cargandoPestaña = <p className="flex items-center gap-2 text-sm text-sub"><Loader2 size={16} className="animate-spin" aria-hidden /> Cargando…</p>

export default function VentasWeb() {
  const [params, setParams] = useSearchParams()
  const vista = params.get('vista') === 'cruce' ? 'cruce' : 'ventas'
  const elegirVista = (v: 'ventas' | 'cruce') => setParams(v === 'cruce' ? { vista: 'cruce' } : {}, { replace: true })
  return (
    <Layout>
      <BackButton />
      <div className="mt-2 mb-3 inline-flex gap-1 rounded-xl border border-line bg-surface p-1" role="tablist" aria-label="Vista de Ventas web">
        {([['ventas', 'Ventas', BarChart3], ['cruce', 'Cruce con Dragon', ArrowLeftRight]] as const).map(([id, texto, Icono]) => (
          <button key={id} type="button" role="tab" aria-selected={vista === id} onClick={() => elegirVista(id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition ${vista === id ? 'bg-violet-600 text-white' : 'text-sub hover:bg-surface2'}`}>
            <Icono size={15} aria-hidden /> {texto}
          </button>
        ))}
      </div>
      {vista === 'cruce' ? (
        <>
          <header className="mb-3">
            <h1 className="font-display text-2xl font-semibold text-ink">Cruce con Dragon</h1>
            <p className="text-sm text-sub">Pedido de Tiendanube → remito R 0001 → factura PV 39</p>
          </header>
          <Suspense fallback={cargandoPestaña}>
            <CruceDragon />
          </Suspense>
        </>
      ) : <Suspense fallback={cargandoPestaña}><VentasResumen /></Suspense>}
    </Layout>
  )
}
