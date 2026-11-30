import { useMemo, useState } from 'react';
import { Download, Printer, TrendingUp, TrendingDown, Wallet, ShoppingCart, Package, Truck, Receipt, Clock, XCircle, CheckCircle2, CalendarRange } from 'lucide-react';
import { ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { useOrders } from '../context/OrderContext';
import { useProducts } from '../context/ProductContext';
import { useAuth } from '../context/AuthContext';
import { INITIAL_PRODUCTS } from '../../lib/fallbackData';

// Sales Reports built from the real orders in the database.
// A "sale" = an order whose status is completed or delivered (the user's rule).
// Pending / processing are shown separately as pending sales; cancelled orders are excluded.

const SOLD = new Set(['completed', 'delivered']);
const PENDING = new Set(['pending', 'processing']);
const COLORS = ['#D4A843', '#2C5F4F', '#8B7355', '#C2410C', '#0E7490', '#7C3AED', '#BE185D', '#4D7C0F', '#64748B'];
const DAY = 24 * 60 * 60 * 1000;

const peso = (n) => `₱${(Math.round((n || 0) * 100) / 100).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pesoShort = (n) => `₱${Math.round(n || 0).toLocaleString('en-PH')}`;
const fmtDate = (d) => d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
const fmtDateTime = (d) => d.toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const toInput = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromInput = (s) => { const [y, m, d] = String(s).split('-').map(Number); return y ? new Date(y, m - 1, d) : null; };

// Order dates are ISO in the database; copies saved on this device may hold a readable date string.
function parseDate(v) {
    if (!v) return null;
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) return d;
    const d2 = new Date(String(v).replace(/,(?=[^,]*$)/, ''));
    return Number.isNaN(d2.getTime()) ? null : d2;
}
const itemQty = (it) => Math.max(0, Number(it.quantity) || 0);
const itemLine = (it) => (Number(it.price) || 0) * itemQty(it);
const productSales = (o) => (o.items || []).reduce((s, it) => s + itemLine(it), 0);

const PERIODS = [
    { id: 'today', label: 'Today' },
    { id: '7d', label: 'Last 7 days' },
    { id: 'month', label: 'This month' },
    { id: 'lastmonth', label: 'Last month' },
    { id: 'year', label: 'This year' },
    { id: 'all', label: 'All time' },
    { id: 'custom', label: 'Custom' },
];

// Returns [start, endExclusive] for the chosen period.
function periodRange(id, custom, earliest) {
    const now = new Date();
    const today = startOfDay(now);
    const tomorrow = new Date(today.getTime() + DAY);
    switch (id) {
        case 'today': return [today, tomorrow];
        case '7d': return [new Date(today.getTime() - 6 * DAY), tomorrow];
        case 'month': return [new Date(now.getFullYear(), now.getMonth(), 1), new Date(now.getFullYear(), now.getMonth() + 1, 1)];
        case 'lastmonth': return [new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 1)];
        case 'year': return [new Date(now.getFullYear(), 0, 1), new Date(now.getFullYear() + 1, 0, 1)];
        case 'all': return [earliest ? startOfDay(earliest) : today, tomorrow];
        case 'custom': {
            const a = fromInput(custom.from) || today;
            const b = fromInput(custom.to) || today;
            const [s, e] = a <= b ? [a, b] : [b, a];
            return [s, new Date(e.getTime() + DAY)];
        }
        default: return [today, tomorrow];
    }
}

function summarize(list) {
    const sold = list.filter((o) => SOLD.has(o.status));
    const net = sold.reduce((s, o) => s + (Number(o.total) || 0), 0);
    const products = sold.reduce((s, o) => s + productSales(o), 0);
    const items = sold.reduce((s, o) => s + (o.items || []).reduce((a, it) => a + itemQty(it), 0), 0);
    const pending = list.filter((o) => PENDING.has(o.status));
    const cancelled = list.filter((o) => o.status === 'cancelled');
    return {
        sold, net, products, delivery: Math.max(0, net - products), items,
        orders: sold.length, aov: sold.length ? net / sold.length : 0,
        pendingCount: pending.length, pendingValue: pending.reduce((s, o) => s + (Number(o.total) || 0), 0),
        cancelledCount: cancelled.length, cancelledValue: cancelled.reduce((s, o) => s + (Number(o.total) || 0), 0),
    };
}

function Change({ now, prev }) {
    if (!prev) return <p className="text-xs text-gray-400 mt-2 print:hidden">No sales in the previous period to compare</p>;
    const pct = ((now - prev) / prev) * 100;
    const up = pct >= 0;
    const Icon = up ? TrendingUp : TrendingDown;
    return (<p className={`text-xs mt-2 flex items-center gap-1 ${up ? 'text-green-600' : 'text-red-600'}`}>
        <Icon className="w-3.5 h-3.5"/>{up ? '+' : ''}{pct.toFixed(1)}% vs previous period
      </p>);
}

function Metric({ icon: Icon, tint, label, value, now, prev, hint }) {
    return (<div className="bg-white rounded-lg shadow-sm print:shadow-none print:border print:border-gray-300 p-4 sm:p-5 break-inside-avoid">
        <div className="flex items-center gap-3 mb-3">
          <div className={`p-2.5 rounded-lg ${tint}`}><Icon className="w-5 h-5"/></div>
          <h3 className="text-gray-600 text-sm">{label}</h3>
        </div>
        <p className="text-2xl font-bold text-[#2C5F4F] break-words">{value}</p>
        {hint && <p className="text-xs text-gray-500 mt-1">{hint}</p>}
        {prev !== undefined && <Change now={now} prev={prev}/>}
      </div>);
}

export default function AdminSales() {
    const { orders } = useOrders();
    const { products } = useProducts();
    const { user } = useAuth();
    const [period, setPeriod] = useState('month');
    const [custom, setCustom] = useState(() => {
        const t = new Date();
        return { from: toInput(new Date(t.getFullYear(), t.getMonth(), 1)), to: toInput(t) };
    });

    // Orders with a usable date, de-duplicated by id
    const dated = useMemo(() => {
        const seen = new Set();
        const out = [];
        for (const o of orders) {
            if (!o?.id || seen.has(o.id)) continue;
            const d = parseDate(o.date);
            if (!d) continue;
            seen.add(o.id);
            out.push({ ...o, _date: d, status: String(o.status || 'pending').toLowerCase() });
        }
        return out.sort((a, b) => b._date - a._date);
    }, [orders]);
    const earliest = dated.length ? dated[dated.length - 1]._date : null;

    const [start, end] = periodRange(period, custom, earliest);
    const spanMs = end - start;
    const inRange = (o, s, e) => o._date >= s && o._date < e;
    const current = dated.filter((o) => inRange(o, start, end));
    const previous = period === 'all' ? [] : dated.filter((o) => inRange(o, new Date(start.getTime() - spanMs), start));
    const S = summarize(current);
    const P = period === 'all' ? null : summarize(previous);
    const periodLabel = `${fmtDate(start)} – ${fmtDate(new Date(end.getTime() - 1))}`;

    // Product name / id → category
    const categoryOf = useMemo(() => {
        const byName = new Map();
        const byId = new Map();
        // built-in menu first (covers products deleted since they were sold), then the live product list wins
        for (const p of [...INITIAL_PRODUCTS, ...(products || [])]) {
            if (p?.name) byName.set(String(p.name).trim().toLowerCase(), p.category || 'Other');
            if (p?.id) byId.set(String(p.id).toLowerCase(), p.category || 'Other');
            if (p?.code) byId.set(String(p.code).toLowerCase(), p.category || 'Other');
        }
        return (it) => {
            const name = String(it.name || '').trim();
            if (/^custom cake/i.test(name)) return 'Custom Cakes';
            const idKey = String(it.id || '').toLowerCase();
            // cart item ids look like "<product code>-<timestamp>", e.g. "a01-1795089954405"
            return byName.get(name.toLowerCase()) || byId.get(idKey) || byId.get(idKey.split('-')[0]) || 'Other';
        };
    }, [products]);

    // Top products and categories (sold orders only)
    const { topProducts, categories } = useMemo(() => {
        const prod = new Map();
        const cat = new Map();
        for (const o of S.sold) {
            for (const it of o.items || []) {
                const name = String(it.name || 'Item').trim();
                const p = prod.get(name) || { name, qty: 0, sales: 0 };
                p.qty += itemQty(it);
                p.sales += itemLine(it);
                prod.set(name, p);
                const c = categoryOf(it);
                cat.set(c, (cat.get(c) || 0) + itemLine(it));
            }
        }
        return {
            topProducts: [...prod.values()].sort((a, b) => b.sales - a.sales || b.qty - a.qty),
            categories: [...cat.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [S.sold.map((o) => o.id).join(','), categoryOf]);

    // Trend: daily buckets up to ~2 months, monthly beyond that
    const trend = useMemo(() => {
        const daily = spanMs <= 62 * DAY;
        const buckets = new Map();
        if (daily) {
            for (let t = start.getTime(); t < end.getTime(); t += DAY) {
                const d = new Date(t);
                buckets.set(toInput(d), { label: d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }), sales: 0, orders: 0 });
            }
        } else {
            for (let d = new Date(start.getFullYear(), start.getMonth(), 1); d < end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
                buckets.set(`${d.getFullYear()}-${d.getMonth()}`, { label: d.toLocaleDateString('en-PH', { month: 'short', year: '2-digit' }), sales: 0, orders: 0 });
            }
        }
        for (const o of S.sold) {
            const key = daily ? toInput(o._date) : `${o._date.getFullYear()}-${o._date.getMonth()}`;
            const b = buckets.get(key);
            if (b) { b.sales += Number(o.total) || 0; b.orders += 1; }
        }
        return [...buckets.values()];
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [S.sold.map((o) => o.id).join(','), start.getTime(), end.getTime()]);

    const exportCsv = () => {
        const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const rows = [
            ['Fat Mama Ph - Sales Report'],
            ['Period', periodLabel],
            ['Basis', 'Completed and delivered orders'],
            ['Generated', fmtDateTime(new Date())],
            [],
            ['Net Sales', S.net.toFixed(2)], ['Product Sales', S.products.toFixed(2)], ['Delivery Fees', S.delivery.toFixed(2)],
            ['Orders', S.orders], ['Items Sold', S.items], ['Average Order Value', S.aov.toFixed(2)],
            ['Pending Orders', S.pendingCount, S.pendingValue.toFixed(2)], ['Cancelled Orders', S.cancelledCount, S.cancelledValue.toFixed(2)],
            [],
            ['Date', 'Order ID', 'Customer', 'Email', 'Status', 'Items', 'Product Sales', 'Delivery', 'Total'],
            ...current.map((o) => {
                const ps = productSales(o);
                return [fmtDateTime(o._date), o.id, o.customer, o.email, o.status,
                    (o.items || []).map((it) => `${it.name} x${itemQty(it)}`).join('; '), ps.toFixed(2), Math.max(0, (Number(o.total) || 0) - ps).toFixed(2), (Number(o.total) || 0).toFixed(2)];
            }),
            [],
            ['Top Products', 'Qty Sold', 'Sales'],
            ...topProducts.map((p) => [p.name, p.qty, p.sales.toFixed(2)]),
        ];
        const csv = '﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = `fatmama-sales-${toInput(start)}_to_${toInput(new Date(end.getTime() - 1))}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const statusPill = (s) => ({
        completed: 'bg-green-100 text-green-700', delivered: 'bg-green-100 text-green-700',
        pending: 'bg-amber-100 text-amber-700', processing: 'bg-blue-100 text-blue-700', cancelled: 'bg-red-100 text-red-700',
    }[s] || 'bg-gray-100 text-gray-600');
    const card = 'bg-white rounded-lg shadow-sm print:shadow-none print:border print:border-gray-300 p-4 sm:p-6 break-inside-avoid';

    return (<div className="p-4 sm:p-6 print:p-0 text-gray-800">
      {/* Print-only report header */}
      <div className="hidden print:block mb-5 border-b-2 border-[#2C5F4F] pb-3">
        <h1 className="text-2xl font-bold text-[#2C5F4F]">Fat Mama Ph – Sales Report</h1>
        <p className="text-sm">Villa Lourdes, Purok 4, Mataas Na Lupa, Lipa City, Batangas</p>
        <div className="mt-2 text-sm grid grid-cols-2 gap-x-6">
          <p><strong>Period:</strong> {periodLabel}</p>
          <p><strong>Basis:</strong> Completed &amp; delivered orders</p>
          <p><strong>Generated:</strong> {fmtDateTime(new Date())}</p>
          <p><strong>Prepared by:</strong> {user?.name || 'Administrator'}</p>
        </div>
      </div>

      {/* Screen header + controls */}
      <div className="mb-5 flex flex-col lg:flex-row justify-between items-start gap-3 print:hidden">
        <div>
          <h1 className="mb-1">Sales Reports</h1>
          <p className="text-gray-600 text-sm">Real sales from your orders. Only <strong>completed and delivered</strong> orders count as sales.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={exportCsv} className="border border-[#2C5F4F] text-[#2C5F4F] hover:bg-emerald-50 px-4 py-2 rounded-lg transition-colors flex items-center gap-2 text-sm font-medium">
            <Download className="w-4 h-4"/> Export CSV
          </button>
          <button onClick={() => window.print()} className="bg-[#D4A843] hover:bg-[#B8923A] text-white px-4 py-2 rounded-lg transition-colors flex items-center gap-2 text-sm font-medium">
            <Printer className="w-4 h-4"/> Print Report
          </button>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow-sm p-3 sm:p-4 mb-6 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <CalendarRange className="w-4 h-4 text-[#2C5F4F]"/>
          {PERIODS.map((p) => (<button key={p.id} onClick={() => setPeriod(p.id)} aria-pressed={period === p.id} className={`px-3 py-1.5 rounded-full text-sm border transition-colors ${period === p.id ? 'bg-[#2C5F4F] text-white border-[#2C5F4F]' : 'bg-white text-gray-700 border-gray-300 hover:border-[#2C5F4F]'}`}>{p.label}</button>))}
        </div>
        {period === 'custom' && (<div className="flex flex-wrap items-center gap-2 mt-3 text-sm">
            <label className="flex items-center gap-2">From <input type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="border border-gray-300 rounded-md px-2 py-1"/></label>
            <label className="flex items-center gap-2">To <input type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="border border-gray-300 rounded-md px-2 py-1"/></label>
          </div>)}
        <p className="text-xs text-gray-500 mt-2">Showing <strong>{periodLabel}</strong>{P ? ' · compared with the previous period of the same length' : ''}</p>
      </div>

      {/* Key figures */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 print:grid-cols-3 gap-4 mb-4">
        <Metric icon={Wallet} tint="bg-green-100 text-green-600" label="Net Sales" value={peso(S.net)} now={S.net} prev={P?.net} hint="Products + delivery fees"/>
        <Metric icon={Package} tint="bg-amber-100 text-amber-600" label="Product Sales" value={peso(S.products)} now={S.products} prev={P?.products}/>
        <Metric icon={Truck} tint="bg-sky-100 text-sky-600" label="Delivery Fees" value={peso(S.delivery)} now={S.delivery} prev={P?.delivery}/>
        <Metric icon={ShoppingCart} tint="bg-blue-100 text-blue-600" label="Orders Sold" value={S.orders.toLocaleString()} now={S.orders} prev={P?.orders}/>
        <Metric icon={Receipt} tint="bg-purple-100 text-purple-600" label="Items Sold" value={S.items.toLocaleString()} now={S.items} prev={P?.items}/>
        <Metric icon={TrendingUp} tint="bg-orange-100 text-orange-600" label="Average Order Value" value={peso(S.aov)} now={S.aov} prev={P?.aov}/>
      </div>

      {/* Status strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-4 mb-6">
        <div className="flex items-center gap-3 bg-green-50 border border-green-200 rounded-lg px-4 py-3 break-inside-avoid">
          <CheckCircle2 className="w-5 h-5 text-green-600 shrink-0"/>
          <div className="text-sm"><p className="font-semibold text-green-800">{S.orders} completed / delivered</p><p className="text-green-700">{peso(S.net)} counted as sales</p></div>
        </div>
        <div className="flex items-center gap-3 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 break-inside-avoid">
          <Clock className="w-5 h-5 text-amber-600 shrink-0"/>
          <div className="text-sm"><p className="font-semibold text-amber-800">{S.pendingCount} pending / processing</p><p className="text-amber-700">{peso(S.pendingValue)} not yet counted</p></div>
        </div>
        <div className="flex items-center gap-3 bg-red-50 border border-red-200 rounded-lg px-4 py-3 break-inside-avoid">
          <XCircle className="w-5 h-5 text-red-600 shrink-0"/>
          <div className="text-sm"><p className="font-semibold text-red-800">{S.cancelledCount} cancelled</p><p className="text-red-700">{peso(S.cancelledValue)} excluded</p></div>
        </div>
      </div>

      {S.orders === 0 ? (<div className={`${card} text-center text-gray-500 mb-6`}>
          <p className="font-medium text-gray-700">No completed sales in this period.</p>
          <p className="text-sm mt-1">Orders count as sales once they are marked <strong>completed</strong> or <strong>delivered</strong> in Order History.</p>
        </div>) : (<>
        <div className="grid grid-cols-1 lg:grid-cols-3 print:grid-cols-1 gap-6 mb-6">
          {/* Sales trend */}
          <div className={`lg:col-span-2 ${card}`}>
            <h2 className="mb-4">Sales Trend</h2>
            <div className="h-[280px] print:h-[230px]">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={trend} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb"/>
                  <XAxis dataKey="label" stroke="#6b7280" tick={{ fontSize: 11 }} interval="preserveStartEnd" minTickGap={12}/>
                  <YAxis yAxisId="s" stroke="#6b7280" tick={{ fontSize: 11 }} tickFormatter={(v) => pesoShort(v)} width={70}/>
                  <YAxis yAxisId="o" orientation="right" stroke="#6b7280" tick={{ fontSize: 11 }} allowDecimals={false} width={30}/>
                  <Tooltip formatter={(v, n) => (n === 'Sales' ? peso(v) : v)} contentStyle={{ backgroundColor: '#fff', border: '1px solid #D4A843', borderRadius: '8px' }}/>
                  <Bar yAxisId="s" dataKey="sales" name="Sales" fill="#D4A843" radius={[4, 4, 0, 0]} isAnimationActive={false}/>
                  <Line yAxisId="o" type="monotone" dataKey="orders" name="Orders" stroke="#2C5F4F" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false}/>
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <div className="flex justify-center gap-6 mt-2 text-sm text-gray-600">
              <span className="flex items-center gap-2"><span className="w-3 h-3 rounded-sm bg-[#D4A843]"/>Sales (₱)</span>
              <span className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-[#2C5F4F]"/>Orders</span>
            </div>
          </div>

          {/* Category breakdown */}
          <div className={card}>
            <h2 className="mb-4">Sales by Category</h2>
            <div className="h-[200px] print:hidden">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={categories} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80} isAnimationActive={false}>
                    {categories.map((c, i) => <Cell key={c.name} fill={COLORS[i % COLORS.length]}/>)}
                  </Pie>
                  <Tooltip formatter={(v) => peso(v)} contentStyle={{ backgroundColor: '#fff', border: '1px solid #D4A843', borderRadius: '8px' }}/>
                </PieChart>
              </ResponsiveContainer>
            </div>
            <table className="w-full text-sm mt-3">
              <tbody>
                {categories.map((c, i) => (<tr key={c.name} className="border-b border-gray-100 last:border-0">
                    <td className="py-1.5"><span className="inline-block w-3 h-3 rounded-full mr-2 align-middle" style={{ backgroundColor: COLORS[i % COLORS.length] }}/>{c.name}</td>
                    <td className="py-1.5 text-right font-medium whitespace-nowrap">{peso(c.value)}</td>
                    <td className="py-1.5 text-right text-gray-500 w-14">{S.products ? ((c.value / S.products) * 100).toFixed(1) : '0.0'}%</td>
                  </tr>))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Top products */}
        <div className={`${card} mb-6`}>
          <h2 className="mb-4">Top Selling Products</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-gray-500 border-b">
                <tr><th className="py-2 pr-2 w-10">#</th><th className="py-2 pr-2">Product</th><th className="py-2 pr-2 text-right">Qty Sold</th><th className="py-2 pr-2 text-right">Sales</th><th className="py-2 text-right">Share</th></tr>
              </thead>
              <tbody>
                {topProducts.slice(0, 15).map((p, i) => (<tr key={p.name} className="border-b border-gray-100 break-inside-avoid">
                    <td className="py-2 pr-2 text-gray-500">{i + 1}</td>
                    <td className="py-2 pr-2">{p.name}</td>
                    <td className="py-2 pr-2 text-right">{p.qty.toLocaleString()}</td>
                    <td className="py-2 pr-2 text-right font-medium whitespace-nowrap">{peso(p.sales)}</td>
                    <td className="py-2 text-right text-gray-500">{S.products ? ((p.sales / S.products) * 100).toFixed(1) : '0.0'}%</td>
                  </tr>))}
              </tbody>
            </table>
          </div>
        </div>
      </>)}

      {/* Orders in the period */}
      <div className={card}>
        <h2 className="mb-1">Orders in this Period</h2>
        <p className="text-xs text-gray-500 mb-4">All orders placed {periodLabel}. Only completed and delivered orders are added to the sales total.</p>
        {current.length === 0 ? (<p className="text-sm text-gray-500">No orders in this period.</p>) : (<div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-gray-500 border-b">
                <tr><th className="py-2 pr-2">Date</th><th className="py-2 pr-2">Order ID</th><th className="py-2 pr-2">Customer</th><th className="py-2 pr-2 text-right">Items</th><th className="py-2 pr-2">Status</th><th className="py-2 text-right">Total</th></tr>
              </thead>
              <tbody>
                {current.map((o) => (<tr key={o.id} className={`border-b border-gray-100 break-inside-avoid ${SOLD.has(o.status) ? '' : 'text-gray-400'}`}>
                    <td className="py-2 pr-2 whitespace-nowrap">{fmtDateTime(o._date)}</td>
                    <td className="py-2 pr-2 font-mono text-xs">{o.id}</td>
                    <td className="py-2 pr-2">{o.customer || '—'}</td>
                    <td className="py-2 pr-2 text-right">{(o.items || []).reduce((a, it) => a + itemQty(it), 0)}</td>
                    <td className="py-2 pr-2"><span className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize ${statusPill(o.status)}`}>{o.status}</span></td>
                    <td className="py-2 text-right whitespace-nowrap">{peso(o.total)}</td>
                  </tr>))}
              </tbody>
              <tfoot>
                <tr className="font-semibold text-[#2C5F4F]">
                  <td className="pt-3" colSpan={5}>Sales total (completed &amp; delivered: {S.orders} order{S.orders === 1 ? '' : 's'})</td>
                  <td className="pt-3 text-right whitespace-nowrap">{peso(S.net)}</td>
                </tr>
              </tfoot>
            </table>
          </div>)}
      </div>

      <p className="hidden print:block text-xs text-gray-500 mt-6 text-center">Fat Mama Ph · Smart Web Order System · Printed {fmtDateTime(new Date())}</p>
    </div>);
}
