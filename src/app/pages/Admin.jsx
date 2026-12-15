import { Link } from 'react-router';
import { Wallet, ShoppingCart, Users, Hourglass, Package, Archive, TrendingUp, Cake, MessageCircle, MessageSquare, ClipboardList } from 'lucide-react';
import { ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { useAuth } from '../context/AuthContext';
import { useOrders } from '../context/OrderContext';
import { useProducts } from '../context/ProductContext';
import { useInquiries } from '../context/InquiryContext';
import { useCakeDesign } from '../context/CakeDesignContext';
import { useChatAlerts } from '../context/ChatAlertsContext';
import { OrderBadge, Panel, StockAlerts, TaskCard, needsStock, useLiveDashboard } from '../components/DashboardParts';
import { SOLD, datedOrders, fmtDateTime, orderQty, peso, pesoShort, summarize, topProductsOf } from '../../lib/sales';

const MONTHS_SHOWN = 6;

function Stat({ icon: Icon, tint, label, value, hint }) {
    return (<div className="bg-white rounded-lg shadow-sm p-4 sm:p-5 min-w-0">
      <div className="flex items-center gap-3 mb-3">
        <div className={`p-2.5 rounded-lg ${tint}`}><Icon className="w-5 h-5"/></div>
        <h3 className="text-gray-600 text-sm">{label}</h3>
      </div>
      <p className="text-2xl font-bold text-[#2C5F4F] break-words">{value}</p>
      <p className="text-xs text-gray-500 mt-1">{hint}</p>
    </div>);
}

export default function Admin() {
    useLiveDashboard();
    const { user } = useAuth();
    const { orders: allOrders } = useOrders();
    const { products } = useProducts();
    const { inquiries } = useInquiries();
    const { requests } = useCakeDesign();
    const { totalUnread } = useChatAlerts();

    const orders = datedOrders(allOrders);
    const now = new Date();
    // Sales of one calendar month, counted back from this one (0 = this month)
    const month = (back) => {
        const start = new Date(now.getFullYear(), now.getMonth() - back, 1);
        const end = new Date(now.getFullYear(), now.getMonth() - back + 1, 1);
        const list = orders.filter((o) => o._date >= start && o._date < end);
        return { start, placed: list.length, ...summarize(list) };
    };
    const thisMonth = month(0);
    const lastMonth = month(1);
    const all = summarize(orders);
    const customers = new Set(orders.map((o) => String(o.email || '').toLowerCase()).filter(Boolean)).size;

    const trend = Array.from({ length: MONTHS_SHOWN }, (_, i) => month(MONTHS_SHOWN - 1 - i)).map((m) => ({
        label: m.start.toLocaleDateString('en-PH', { month: 'short', year: '2-digit' }), sales: m.net, orders: m.orders,
    }));
    const hasTrend = trend.some((m) => m.orders > 0);
    const top = topProductsOf(orders.filter((o) => SOLD.has(o.status))).slice(0, 5);

    return (<div className="p-4 sm:p-6 space-y-6">
      <div>
        <h1 className="mb-1">Dashboard</h1>
        <p className="text-gray-600">Welcome back, {user?.name}! Today is {now.toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}.</p>
      </div>

      <section>
        <h2 className="text-lg font-semibold text-[#2C5F4F] mb-3">Needs your attention</h2>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
          <TaskCard icon={ClipboardList} label="Pending orders" count={orders.filter((o) => o.status === 'pending').length} to="/admin/orders"/>
          <TaskCard icon={Archive} label="Low or out of stock" count={needsStock(products).length} to="/admin/stock"/>
          <TaskCard icon={MessageCircle} label="Unread chat messages" count={totalUnread} to="/admin/chats"/>
          <TaskCard icon={Cake} label="Design requests to review" count={requests.filter((r) => r.status === 'pending').length} to="/admin/designs"/>
          <TaskCard icon={MessageSquare} label="New inquiries" count={inquiries.filter((i) => i.status === 'new').length} to="/staff/inquiries"/>
        </div>
      </section>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Stat icon={Wallet} tint="bg-green-100 text-green-600" label="Sales this month" value={peso(thisMonth.net)} hint={`Last month: ${peso(lastMonth.net)}`}/>
        <Stat icon={ShoppingCart} tint="bg-blue-100 text-blue-600" label="Orders placed this month" value={thisMonth.placed} hint={`Last month: ${lastMonth.placed}`}/>
        <Stat icon={Hourglass} tint="bg-orange-100 text-orange-600" label="Not yet completed" value={peso(all.pendingValue)} hint={`${all.pendingCount} pending or processing order${all.pendingCount === 1 ? '' : 's'}`}/>
        <Stat icon={Users} tint="bg-purple-100 text-purple-600" label="Customers who ordered" value={customers} hint="All time"/>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Panel title={`Sales, last ${MONTHS_SHOWN} months`} link="/admin/sales" linkLabel="Sales Reports" className="xl:col-span-2">
          {hasTrend ? (<>
              <div className="h-[260px]">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={trend} margin={{ top: 5, right: 0, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" vertical={false}/>
                    <XAxis dataKey="label" stroke="#6b7280" tick={{ fontSize: 12 }}/>
                    <YAxis yAxisId="s" stroke="#6b7280" tick={{ fontSize: 11 }} tickFormatter={pesoShort} width={60}/>
                    <YAxis yAxisId="o" orientation="right" stroke="#6b7280" tick={{ fontSize: 11 }} allowDecimals={false} width={28}/>
                    <Tooltip formatter={(v, n) => (n === 'Sales' ? peso(v) : v)} contentStyle={{ backgroundColor: '#fff', border: '1px solid #D4A843', borderRadius: '8px' }}/>
                    <Bar yAxisId="s" dataKey="sales" name="Sales" fill="#D4A843" radius={[4, 4, 0, 0]} maxBarSize={56} isAnimationActive={false}/>
                    <Line yAxisId="o" type="linear" dataKey="orders" name="Orders sold" stroke="#2C5F4F" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false}/>
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-wrap justify-center gap-x-6 gap-y-1 mt-3 text-sm text-gray-600">
                <span className="flex items-center gap-2"><span className="w-3 h-3 rounded-sm bg-[#D4A843]"/>Sales (₱)</span>
                <span className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-[#2C5F4F]"/>Orders sold</span>
              </div>
            </>) : <p className="text-sm text-gray-600">No completed sales in this period yet.</p>}
          <p className="text-xs text-gray-500 mt-3">Only completed and delivered orders count as sales.</p>
        </Panel>
        <StockAlerts base="/admin"/>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Panel title="Recent orders" link="/admin/orders" className="xl:col-span-2">
          {orders.length === 0 ? <p className="text-sm text-gray-600">No orders yet.</p> : (<div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-gray-500 border-b">
                  <tr><th className="py-2 pr-4 font-medium">Order</th><th className="py-2 pr-4 font-medium">Customer</th><th className="py-2 pr-4 font-medium text-right">Items</th><th className="py-2 pr-4 font-medium text-right">Total</th><th className="py-2 font-medium">Status</th></tr>
                </thead>
                <tbody>
                  {orders.slice(0, 6).map((o) => (<tr key={o.id} className="border-b border-gray-100 last:border-0">
                      <td className="py-3 pr-4 whitespace-nowrap"><span className="font-medium">{o.id}</span><span className="block text-xs text-gray-500">{fmtDateTime(o._date)}</span></td>
                      <td className="py-3 pr-4">{o.customer}</td>
                      <td className="py-3 pr-4 text-right">{orderQty(o)}</td>
                      <td className="py-3 pr-4 text-right font-medium whitespace-nowrap">{peso(o.total)}</td>
                      <td className="py-3"><OrderBadge status={o.status}/></td>
                    </tr>))}
                </tbody>
              </table>
            </div>)}
        </Panel>
        <Panel title="Best sellers, all time">
          {top.length === 0 ? <p className="text-sm text-gray-600">No completed sales yet.</p> : (<ol className="space-y-4">
              {top.map((p) => (<li key={p.name}>
                  <div className="flex justify-between gap-3 text-sm mb-1.5">
                    <span className="min-w-0"><span className="font-medium">{p.name}</span><span className="block text-xs text-gray-500">{p.qty} sold</span></span>
                    <span className="font-semibold whitespace-nowrap">{peso(p.sales)}</span>
                  </div>
                  <div className="h-2 rounded-full bg-gray-100"><div className="h-2 rounded-full bg-[#D4A843]" style={{ width: `${(p.sales / top[0].sales) * 100}%` }}/></div>
                </li>))}
            </ol>)}
        </Panel>
      </div>

      <Panel title="Quick actions">
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
          {[
            ['/admin/products', Package, 'Manage Products'], ['/admin/stock', Archive, 'Stock Tracker'],
            ['/admin/orders', ShoppingCart, 'View All Orders'], ['/admin/customers', Users, 'Customer List'],
            ['/admin/sales', TrendingUp, 'Sales Reports'],
        ].map(([to, Icon, label]) => (<Link key={to} to={to} className="p-4 border-2 border-gray-200 rounded-lg hover:border-[#D4A843] hover:bg-[#D4A843]/5 transition-all text-center">
              <Icon className="w-6 h-6 mx-auto mb-2 text-[#2C5F4F]"/>
              <span className="text-sm font-medium">{label}</span>
            </Link>))}
        </div>
      </Panel>
    </div>);
}
