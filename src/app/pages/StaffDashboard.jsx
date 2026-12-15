import { useState } from 'react';
import { Archive, Cake, ClipboardList, CookingPot, MessageCircle, MessageSquare, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { useOrders } from '../context/OrderContext';
import { useProducts } from '../context/ProductContext';
import { useInquiries } from '../context/InquiryContext';
import { useCakeDesign } from '../context/CakeDesignContext';
import { useChatAlerts } from '../context/ChatAlertsContext';
import { OrderBadge, Panel, StockAlerts, TaskCard, needsStock, useLiveDashboard } from '../components/DashboardParts';
import { PENDING, datedOrders, fmtDateTime, itemQty, peso } from '../../lib/sales';

const NEXT_STEP = {
    pending: { status: 'processing', label: 'Start processing', style: 'bg-blue-600 hover:bg-blue-700' },
    processing: { status: 'completed', label: 'Mark completed', style: 'bg-green-700 hover:bg-green-800' },
};
const ORDERS_SHOWN = 8;

export default function StaffDashboard() {
    useLiveDashboard();
    const { user } = useAuth();
    const { orders: allOrders, updateOrderStatus } = useOrders();
    const { products } = useProducts();
    const { inquiries } = useInquiries();
    const { requests } = useCakeDesign();
    const { totalUnread } = useChatAlerts();
    const [savingId, setSavingId] = useState(null);

    const orders = datedOrders(allOrders);
    const toDo = orders.filter((o) => PENDING.has(o.status)).reverse(); // oldest first: they have waited longest
    const count = (status) => orders.filter((o) => o.status === status).length;

    const advance = async (order) => {
        const next = NEXT_STEP[order.status];
        setSavingId(order.id);
        const saved = await updateOrderStatus(order.id, next.status);
        setSavingId(null);
        if (saved) toast.success(`Order ${order.id} is now ${next.status}`);
    };

    return (<div className="p-4 sm:p-6 space-y-6">
      <div>
        <h1 className="mb-1">Welcome, {user?.name}!</h1>
        <p className="text-gray-600">Here's what needs your attention on {new Date().toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' })}.</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        <TaskCard icon={ClipboardList} label="Pending orders" count={count('pending')} to="/staff/orders"/>
        <TaskCard icon={CookingPot} label="Orders being processed" count={count('processing')} to="/staff/orders"/>
        <TaskCard icon={Archive} label="Low or out of stock" count={needsStock(products).length} to="/staff/stock"/>
        <TaskCard icon={MessageSquare} label="New inquiries" count={inquiries.filter((i) => i.status === 'new').length} to="/staff/inquiries"/>
        <TaskCard icon={MessageCircle} label="Unread chat messages" count={totalUnread} to="/staff/chats"/>
        <TaskCard icon={Cake} label="Design requests to review" count={requests.filter((r) => r.status === 'pending').length} to="/staff/designs"/>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        <Panel title="Orders to work on" link="/staff/orders" linkLabel="All orders" className="xl:col-span-2">
          {toDo.length === 0 ? (<p className="flex items-center gap-2 text-sm text-gray-600"><CheckCircle2 className="w-5 h-5 text-green-600 shrink-0"/>All orders are done.</p>) : (<>
              <p className="text-xs text-gray-500 -mt-2 mb-2">Oldest first</p>
              <ul className="divide-y divide-gray-100">
                {toDo.slice(0, ORDERS_SHOWN).map((o) => (<li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0 flex-1 basis-56">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm font-semibold">{o.customer}</span><OrderBadge status={o.status}/>
                      </div>
                      <p className="text-sm text-gray-700 mt-1">{o.items.map((it) => `${itemQty(it)}× ${it.name}`).join(', ')}</p>
                      <p className="text-xs text-gray-500 mt-0.5">{o.id} · {fmtDateTime(o._date)} · {peso(o.total)}</p>
                    </div>
                    <button onClick={() => advance(o)} disabled={savingId === o.id} className={`text-sm font-medium text-white px-3 py-2 rounded-lg transition-colors disabled:opacity-60 ${NEXT_STEP[o.status].style}`}>
                      {savingId === o.id ? 'Saving…' : NEXT_STEP[o.status].label}
                    </button>
                  </li>))}
              </ul>
              {toDo.length > ORDERS_SHOWN && <p className="text-sm text-gray-500 mt-2">and {toDo.length - ORDERS_SHOWN} more</p>}
            </>)}
        </Panel>
        <StockAlerts base="/staff"/>
      </div>
    </div>);
}
