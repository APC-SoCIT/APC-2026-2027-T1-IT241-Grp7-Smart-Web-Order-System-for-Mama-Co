import { createContext, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';

// Each account has its own cart, saved in this browser:
//   fatmama-cart:<email>   for a signed-in user
//   fatmama-cart:guest     while logged out
// Items added while logged out are moved into the account that logs in.
const LEGACY_KEY = 'fatmama-cart'; // old single cart shared by everyone on this browser
const GUEST_KEY = 'fatmama-cart:guest';
const keyFor = (email) => (email ? `fatmama-cart:${String(email).trim().toLowerCase()}` : GUEST_KEY);

const read = (key) => {
    try {
        const saved = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(saved) ? saved : [];
    } catch {
        return [];
    }
};
const write = (key, items) => {
    try {
        if (items.length) localStorage.setItem(key, JSON.stringify(items));
        else localStorage.removeItem(key);
    } catch { /* storage full / blocked */ }
};

// Same product in both carts -> add the quantities together.
function mergeItems(base, extra) {
    const out = base.map((i) => ({ ...i }));
    for (const item of extra) {
        const found = out.find((i) => i.id === item.id);
        if (found) found.quantity = (Number(found.quantity) || 0) + (Number(item.quantity) || 0);
        else out.push({ ...item });
    }
    return out;
}

// Loads the cart for `key`, moving the guest cart (and the old shared cart) into an account cart.
function loadCartFor(key) {
    let items = read(key);
    const legacy = read(LEGACY_KEY);
    if (legacy.length) {
        items = mergeItems(items, legacy);
    }
    try { localStorage.removeItem(LEGACY_KEY); } catch {}
    if (key !== GUEST_KEY) {
        const guest = read(GUEST_KEY);
        if (guest.length) {
            items = mergeItems(items, guest);
            write(GUEST_KEY, []);
        }
    }
    write(key, items);
    return items;
}

const CartContext = createContext(undefined);
export function CartProvider({ children }) {
    const { user } = useAuth();
    const key = keyFor(user?.email);
    const [cart, setCart] = useState(() => ({ key, items: loadCartFor(key) }));

    // Logged in / out or switched account: show that owner's cart right away (never the previous one).
    if (cart.key !== key) {
        setCart({ key, items: loadCartFor(key) });
    }
    const items = cart.key === key ? cart.items : [];

    useEffect(() => {
        write(cart.key, cart.items);
    }, [cart]);

    const update = (fn) => setCart((c) => ({ key: c.key, items: fn(c.items) }));
    const addItem = (item) => {
        update((prevItems) => {
            const existingItem = prevItems.find((i) => i.id === item.id);
            if (existingItem) {
                return prevItems.map((i) => i.id === item.id ? { ...i, quantity: i.quantity + 1 } : i);
            }
            return [...prevItems, { ...item, quantity: 1 }];
        });
    };
    const removeItem = (id) => {
        update((prevItems) => prevItems.filter((item) => item.id !== id));
    };
    const updateQuantity = (id, quantity) => {
        if (quantity <= 0) {
            removeItem(id);
            return;
        }
        update((prevItems) => prevItems.map((item) => item.id === id ? { ...item, quantity } : item));
    };
    const clearCart = () => {
        update(() => []);
    };
    const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);
    const totalPrice = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    return (<CartContext.Provider value={{
            items,
            addItem,
            removeItem,
            updateQuantity,
            clearCart,
            totalItems,
            totalPrice,
        }}>
      {children}
    </CartContext.Provider>);
}
export function useCart() {
    const context = useContext(CartContext);
    if (!context) {
        throw new Error('useCart must be used within a CartProvider');
    }
    return context;
}
