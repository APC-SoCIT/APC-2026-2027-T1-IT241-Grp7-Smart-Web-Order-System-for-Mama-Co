import { useEffect, useState } from 'react';
import { Search, AlertTriangle, TrendingDown, Package, PackageCheck, Plus, RefreshCw } from 'lucide-react';
import { useProducts } from '../context/ProductContext';
import StockModal, { StockBadge } from '../components/StockModal';

const FILTERS = [
    { key: 'all', label: 'All Products', active: 'bg-[#D4A843] text-white' },
    { key: 'in-stock', label: 'In stock', active: 'bg-green-600 text-white' },
    { key: 'low-stock', label: 'Low on stock', active: 'bg-yellow-500 text-white' },
    { key: 'out-of-stock', label: 'Out of stock', active: 'bg-red-500 text-white' },
    { key: 'uncounted', label: 'Not counted yet', active: 'bg-gray-600 text-white' },
];

const fmtDate = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');

// Stock of every product. The same page is used by the Admin and Staff panels.
export default function StockTracker() {
    const { products, loading, stockError, refreshStock } = useProducts();
    const [query, setQuery] = useState('');
    const [filter, setFilter] = useState('all');
    const [editing, setEditing] = useState(null);
    const [refreshing, setRefreshing] = useState(false);

    const refresh = async () => {
        setRefreshing(true);
        await refreshStock();
        setRefreshing(false);
    };
    // Orders change the stock, so load the latest counts whenever the page opens.
    useEffect(() => { refresh(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const matches = (p, key) => key === 'all' || (key === 'uncounted' ? p.stock === null : p.stockStatus === key);
    const count = (key) => products.filter((p) => matches(p, key)).length;
    const q = query.trim().toLowerCase();
    const shown = products
        .filter((p) => matches(p, filter) && (!q || [p.name, p.code, p.category].some((v) => String(v || '').toLowerCase().includes(q))))
        .sort((a, b) => String(a.code || a.name).localeCompare(String(b.code || b.name), undefined, { numeric: true }));

    const cards = [
        { label: 'Total Products', key: 'all', color: 'text-[#2C5F4F]', tint: 'bg-blue-100 text-blue-600', icon: Package },
        { label: 'In stock', key: 'in-stock', color: 'text-green-600', tint: 'bg-green-100 text-green-600', icon: PackageCheck },
        { label: 'Low on stock', key: 'low-stock', color: 'text-yellow-600', tint: 'bg-yellow-100 text-yellow-600', icon: TrendingDown },
        { label: 'Out of stock', key: 'out-of-stock', color: 'text-red-600', tint: 'bg-red-100 text-red-600', icon: AlertTriangle },
    ];
    const th = 'py-3 px-3 sm:px-5 text-sm font-medium text-gray-600';
    const td = 'py-3 px-3 sm:px-5';

    return (<div className="p-4 sm:p-6">
      <div className="flex items-start justify-between gap-3 mb-6">
        <div>
          <h1 className="mb-1">Stock Tracker</h1>
          <p className="text-gray-600">See how many of each product are left and add new stock. Orders are subtracted automatically.</p>
        </div>
        <button onClick={refresh} disabled={refreshing} aria-label="Refresh stock" className="p-2.5 text-gray-500 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors shrink-0">
          <RefreshCw className={`w-5 h-5 ${refreshing ? 'animate-spin' : ''}`}/>
        </button>
      </div>

      {stockError && (<p role="alert" className="mb-6 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-4 py-3">
          Could not load the stock counts. Check your connection, then press refresh.
        </p>)}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
        {cards.map(({ label, key, color, tint, icon: Icon }) => (<div key={key} className="bg-white rounded-lg shadow-sm p-4 sm:p-5">
            <div className={`${tint} p-2.5 rounded-lg w-fit mb-2`}><Icon className="w-5 h-5"/></div>
            <p className="text-gray-600 text-sm mb-1">{label}</p>
            <p className={`text-2xl sm:text-3xl font-bold ${color}`}>{loading ? '-' : count(key)}</p>
          </div>))}
      </div>

      <div className="bg-white rounded-lg shadow-sm p-4 mb-6 space-y-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-5 h-5"/>
          <input type="text" aria-label="Search products" placeholder="Search by name, code, or category..." value={query} onChange={(e) => setQuery(e.target.value)} className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2C5F4F] text-sm"/>
        </div>
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (<button key={f.key} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)} className={`px-3 py-1.5 rounded-full text-sm border transition-colors ${filter === f.key ? `${f.active} border-transparent` : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`}>
              {f.label}{!loading && ` (${count(f.key)})`}
            </button>))}
        </div>
      </div>

      <div className="bg-white rounded-lg shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-gray-50 border-b">
              <tr>
                <th className={th}>Product</th>
                <th className={`${th} hidden lg:table-cell`}>Category</th>
                <th className={th}>Stock</th>
                <th className={`${th} hidden sm:table-cell`}>Status</th>
                <th className={`${th} hidden md:table-cell`}>Last restocked</th>
                <th className={`${th} text-right`}>Action</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (<tr key={p.id} className="border-b last:border-0 hover:bg-gray-50 transition-colors">
                  <td className={td}>
                    <p className="font-medium text-sm">{p.name}</p>
                    {p.code && <p className="text-xs text-gray-500 font-mono">{p.code}</p>}
                    <div className="sm:hidden mt-1.5"><StockBadge status={p.stockStatus}/></div>
                  </td>
                  <td className={`${td} text-sm text-gray-600 hidden lg:table-cell`}>{p.category}</td>
                  <td className={td}>
                    {p.stock === null
                        ? <span className="text-xs text-gray-500">Not counted</span>
                        : <><span className="font-bold text-gray-800">{p.stock}</span><span className="block text-xs text-gray-500 whitespace-nowrap">low at {p.lowLevel}</span></>}
                  </td>
                  <td className={`${td} hidden sm:table-cell`}><StockBadge status={p.stockStatus}/></td>
                  <td className={`${td} text-sm text-gray-600 hidden md:table-cell whitespace-nowrap`}>{fmtDate(p.lastRestocked)}</td>
                  <td className={`${td} text-right`}>
                    <button onClick={() => setEditing(p)} aria-label={`Add stock to ${p.name}`} className="inline-flex items-center gap-1.5 bg-[#2C5F4F] hover:bg-[#1F4437] text-white px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap">
                      <Plus className="w-4 h-4"/><span className="hidden sm:inline">Add Stock</span><span className="sm:hidden">Add</span>
                    </button>
                  </td>
                </tr>))}
            </tbody>
          </table>
        </div>
        {shown.length === 0 && (<div className="text-center py-12">
            <Package className="w-12 h-12 text-gray-300 mx-auto mb-3"/>
            <p className="text-gray-500">{loading ? 'Loading products…' : 'No products found'}</p>
          </div>)}
      </div>

      {editing && <StockModal product={editing} onClose={() => setEditing(null)}/>}
    </div>);
}
