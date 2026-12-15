import { supabase } from './supabase';

// Product stock lives in the `inventory` table: one row per product,
// with id "product:<product id>" and category "Product".
// A product without a row has not been counted yet.

export const STOCK_CATEGORY = 'Product';
export const DEFAULT_LOW_LEVEL = 5; // "Low on stock" at or below this many, unless changed per product
export const stockRowId = (productId) => `product:${productId}`;

export const STOCK_STATUS = {
    'in-stock': { label: 'In stock', badge: 'bg-green-100 text-green-700', text: 'text-green-600' },
    'low-stock': { label: 'Low on stock', badge: 'bg-yellow-100 text-yellow-700', text: 'text-yellow-600' },
    'out-of-stock': { label: 'Out of stock', badge: 'bg-red-100 text-red-700', text: 'text-red-600' },
};

export function statusFor(stock, lowLevel) {
    if (stock <= 0) return 'out-of-stock';
    return stock <= lowLevel ? 'low-stock' : 'in-stock';
}

// Adds stock info to a product. `stock` is null while the product has not been counted:
// it then keeps its old setting (active = In stock, inactive = Out of stock).
export function withStock(product, row) {
    if (!row) {
        return {
            ...product, stock: null, lowLevel: DEFAULT_LOW_LEVEL, lastRestocked: null,
            stockStatus: product.status === 'inactive' ? 'out-of-stock' : 'in-stock',
        };
    }
    const stock = Number(row.current_stock) || 0;
    const lowLevel = Number(row.min_stock) || 0;
    return { ...product, stock, lowLevel, lastRestocked: row.last_restocked, stockStatus: statusFor(stock, lowLevel) };
}

// Cart ids are "<product id>" or "<product id>-<timestamp>" (when the item has choices or notes).
export function productIdOf(cartItemId, products) {
    const id = String(cartItemId);
    if (products.some((p) => p.id === id)) return id;
    const base = id.replace(/-\d{13}$/, '');
    return products.some((p) => p.id === base) ? base : null;
}

export async function fetchStockRows() {
    const { data, error } = await supabase.from('inventory').select('*').eq('category', STOCK_CATEGORY);
    if (error) throw error;
    return data || [];
}

const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Changes one product's stock safely: reads the latest count, then saves only if nobody
 * changed it in between (otherwise tries again with the new count).
 * `change(row)` gets the current row (or null) and returns { stock, lowLevel?, restocked? },
 * or null to leave it as it is. Returns the saved row, or null if nothing was saved.
 */
export async function changeStock(product, change) {
    const id = stockRowId(product.id);
    for (let attempt = 0; attempt < 6; attempt++) {
        const { data: row, error } = await supabase.from('inventory').select('*').eq('id', id).maybeSingle();
        if (error) throw error;
        const next = change(row);
        if (!next) return null;
        const lowLevel = next.lowLevel ?? (row ? Number(row.min_stock) || 0 : DEFAULT_LOW_LEVEL);
        const values = {
            name: product.name,
            current_stock: next.stock,
            min_stock: lowLevel,
            status: statusFor(next.stock, lowLevel),
            ...(next.restocked ? { last_restocked: today() } : {}),
        };
        if (row) {
            const { data, error: e } = await supabase.from('inventory').update(values)
                .eq('id', id).eq('current_stock', row.current_stock).select();
            if (e) throw e;
            if (data?.length) return data[0];
        } else {
            const { data, error: e } = await supabase.from('inventory')
                .insert([{ id, category: STOCK_CATEGORY, unit: 'pcs', max_stock: 0, ...values }]).select();
            if (!e) return data[0];
            if (e.code !== '23505') throw e; // someone else just created it -> try again
        }
    }
    throw new Error('The stock is being changed by someone else. Please try again.');
}

export class OutOfStockError extends Error {}

// Takes ordered quantities out of stock. `wanted` = [{ product, qty }].
// All or nothing: if one product is short, the others are put back and OutOfStockError is thrown.
// Returns { [product id]: qty taken }. Products that were never counted are skipped.
export async function takeStock(wanted) {
    const taken = [];
    try {
        for (const { product, qty } of wanted) {
            const row = await changeStock(product, (r) => {
                if (!r) {
                    if (product.status === 'inactive') throw new OutOfStockError(`${product.name} is out of stock.`);
                    return null;
                }
                const left = Number(r.current_stock) || 0;
                if (left < qty) {
                    throw new OutOfStockError(left > 0
                        ? `Only ${left} ${product.name} left. Please lower the quantity.`
                        : `${product.name} is out of stock.`);
                }
                return { stock: left - qty };
            });
            if (row) taken.push({ product, qty });
        }
    } catch (err) {
        await putBackStock(taken);
        throw err;
    }
    return Object.fromEntries(taken.map(({ product, qty }) => [product.id, qty]));
}

export async function putBackStock(list) {
    for (const { product, qty } of list) {
        try {
            await changeStock(product, (r) => (r ? { stock: (Number(r.current_stock) || 0) + qty } : null));
        } catch (err) {
            console.error(`Could not put ${qty} ${product.name} back in stock:`, err);
        }
    }
}
