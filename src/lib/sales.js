// Sales calculations shared by the Admin Dashboard and Sales Reports, so both always show the same numbers.
// A "sale" = an order whose status is completed or delivered.
// Pending / processing are not counted yet; cancelled orders are excluded.

export const SOLD = new Set(['completed', 'delivered']);
export const PENDING = new Set(['pending', 'processing']);

export const peso = (n) => `₱${(Math.round((n || 0) * 100) / 100).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const pesoShort = (n) => `₱${Math.round(n || 0).toLocaleString('en-PH')}`;
export const fmtDateTime = (d) => d.toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

// Order dates are ISO in the database; copies saved on this device may hold a readable date string.
export function parseDate(v) {
    if (!v) return null;
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) return d;
    const d2 = new Date(String(v).replace(/,(?=[^,]*$)/, ''));
    return Number.isNaN(d2.getTime()) ? null : d2;
}
export const itemQty = (it) => Math.max(0, Number(it.quantity) || 0);
export const itemLine = (it) => (Number(it.price) || 0) * itemQty(it);
export const productSales = (o) => (o.items || []).reduce((s, it) => s + itemLine(it), 0);
export const orderQty = (o) => (o.items || []).reduce((a, it) => a + itemQty(it), 0);

// Orders with a usable date (as _date), without duplicates, newest first
export function datedOrders(orders) {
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
}

export function summarize(list) {
    const sum = (l) => l.reduce((s, o) => s + (Number(o.total) || 0), 0);
    const sold = list.filter((o) => SOLD.has(o.status));
    const net = sum(sold);
    const products = sold.reduce((s, o) => s + productSales(o), 0);
    const items = sold.reduce((s, o) => s + orderQty(o), 0);
    const pending = list.filter((o) => PENDING.has(o.status));
    const cancelled = list.filter((o) => o.status === 'cancelled');
    return {
        sold, net, products, delivery: Math.max(0, net - products), items,
        orders: sold.length, aov: sold.length ? net / sold.length : 0,
        pendingCount: pending.length, pendingValue: sum(pending),
        cancelledCount: cancelled.length, cancelledValue: sum(cancelled),
    };
}

// [{ name, qty, sales }] of the given sold orders, best seller first
export function topProductsOf(sold) {
    const prod = new Map();
    for (const o of sold) {
        for (const it of o.items || []) {
            const name = String(it.name || 'Item').trim();
            const p = prod.get(name) || { name, qty: 0, sales: 0 };
            p.qty += itemQty(it);
            p.sales += itemLine(it);
            prod.set(name, p);
        }
    }
    return [...prod.values()].sort((a, b) => b.sales - a.sales || b.qty - a.qty);
}
