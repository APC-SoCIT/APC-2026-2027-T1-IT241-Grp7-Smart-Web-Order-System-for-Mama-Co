import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Archive, CheckCircle2, Plus } from 'lucide-react';
import { useOrders } from '../context/OrderContext';
import { useProducts } from '../context/ProductContext';
import StockModal, { StockBadge } from './StockModal';

// Pieces used by both the Admin and Staff dashboards.

const REFRESH_MS = 30000;

// Keeps orders and stock current while a dashboard is open.
export function useLiveDashboard() {
    const { refreshOrders } = useOrders();
    const { refreshStock } = useProducts();
    useEffect(() => {
        const load = () => { if (!document.hidden) { refreshOrders(); refreshStock(); } };
        load();
        const t = setInterval(load, REFRESH_MS);
        return () => clearInterval(t);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

const STATUS_STYLE = {
    pending: 'bg-yellow-100 text-yellow-700',
    processing: 'bg-blue-100 text-blue-700',
    completed: 'bg-green-100 text-green-700',
    delivered: 'bg-green-100 text-green-700',
    cancelled: 'bg-red-100 text-red-700',
};
export function OrderBadge({ status }) {
    return <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-semibold capitalize ${STATUS_STYLE[status] || 'bg-gray-100 text-gray-600'}`}>{status}</span>;
}

export function Panel({ title, link, linkLabel = 'View all', className = '', children }) {
    return (<section className={`bg-white rounded-lg shadow-sm p-4 sm:p-6 min-w-0 ${className}`}>
      <div className="flex items-center justify-between gap-3 mb-4">
        <h2 className="text-lg font-semibold text-[#2C5F4F]">{title}</h2>
        {link && <Link to={link} className="text-sm font-medium text-[#8A6A1F] hover:underline whitespace-nowrap">{linkLabel}</Link>}
      </div>
      {children}
    </section>);
}

// A count that links to the page where it is handled; highlighted while there is something to do.
export function TaskCard({ icon: Icon, label, count, to }) {
    const busy = count > 0;
    return (<Link to={to} className={`flex items-center gap-3 rounded-lg border p-4 transition-colors ${busy ? 'bg-amber-50 border-amber-300 hover:bg-amber-100' : 'bg-white border-gray-200 hover:bg-gray-50'}`}>
      <Icon className={`w-5 h-5 shrink-0 ${busy ? 'text-amber-700' : 'text-gray-400'}`}/>
      <span className="min-w-0">
        <span className={`block text-2xl font-bold leading-none ${busy ? 'text-amber-900' : 'text-gray-400'}`}>{count}</span>
        <span className="block text-sm text-gray-600 mt-1">{label}</span>
      </span>
    </Link>);
}

export const needsStock = (products) => products.filter((p) => p.stockStatus !== 'in-stock');

// Products that are out of or low on stock, with the Add Stock window right there.
export function StockAlerts({ base, className }) {
    const { products } = useProducts();
    const [editing, setEditing] = useState(null);
    const alerts = needsStock(products).sort((a, b) => (a.stock || 0) - (b.stock || 0));
    const uncounted = products.filter((p) => p.stock === null).length;
    return (<Panel title="Stock alerts" link={`${base}/stock`} linkLabel="Stock Tracker" className={className}>
      {alerts.length === 0 ? (<p className="flex items-center gap-2 text-sm text-gray-600"><CheckCircle2 className="w-5 h-5 text-green-600 shrink-0"/>Nothing is low or out of stock.</p>) : (<ul className="divide-y divide-gray-100">
          {alerts.slice(0, 6).map((p) => (<li key={p.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0">
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{p.name}</p>
                <div className="flex items-center gap-2 mt-1">
                  <StockBadge status={p.stockStatus}/>
                  {p.stock > 0 && <span className="text-xs text-gray-500">{p.stock} left</span>}
                </div>
              </div>
              <button onClick={() => setEditing(p)} aria-label={`Add stock to ${p.name}`} className="shrink-0 inline-flex items-center gap-1 px-3 py-2 rounded-lg text-sm font-medium text-[#2C5F4F] border border-[#2C5F4F] hover:bg-emerald-50">
                <Plus className="w-4 h-4"/>Add
              </button>
            </li>))}
        </ul>)}
      {alerts.length > 6 && <p className="text-sm text-gray-500 mt-2">and {alerts.length - 6} more</p>}
      {uncounted > 0 && (<p className="flex items-start gap-2 text-xs text-gray-600 bg-gray-50 rounded-lg px-3 py-2.5 mt-4">
          <Archive className="w-4 h-4 shrink-0"/>{uncounted} product{uncounted === 1 ? ' has' : 's have'} no stock count yet, so we can't warn you when {uncounted === 1 ? 'it runs' : 'they run'} low.
        </p>)}
      {editing && <StockModal product={editing} onClose={() => setEditing(null)}/>}
    </Panel>);
}
