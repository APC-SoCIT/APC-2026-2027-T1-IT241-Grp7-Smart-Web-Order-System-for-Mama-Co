import { createContext, useCallback, useContext, useMemo, useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { toast } from 'sonner';
import { INITIAL_PRODUCTS } from '../../lib/fallbackData';
import { changeStock, fetchStockRows, stockRowId, withStock } from '../../lib/stock';

const ProductContext = createContext(undefined);

// The image_url column comes from supabase/migrations/product_images.sql.
const isMissingImageColumn = (error) =>
    error?.code === 'PGRST204' || /image_url/i.test(error?.message || '');
const IMAGE_SETUP_MESSAGE =
    'Product images need a one-time database update. Run supabase/migrations/product_images.sql in the Supabase SQL Editor.';

export function ProductProvider({ children }) {
    const [rawProducts, setProducts] = useState([]);
    const [stockRows, setStockRows] = useState({}); // { [inventory row id]: row }
    const [stockError, setStockError] = useState(false);
    const [loading, setLoading] = useState(true);

    // Each product also carries: stock (null = not counted yet), lowLevel, lastRestocked, stockStatus
    const products = useMemo(
        () => rawProducts.map((p) => withStock(p, stockRows[stockRowId(p.id)])),
        [rawProducts, stockRows],
    );

    const refreshStock = useCallback(async () => {
        try {
            const rows = await fetchStockRows();
            setStockRows(Object.fromEntries(rows.map((r) => [r.id, r])));
            setStockError(false);
        } catch (error) {
            console.warn('Could not load product stock:', error);
            setStockError(true);
        }
    }, []);

    // Add to / correct a product's stock. Throws if it could not be saved.
    const saveStock = async (product, { add, set, lowLevel }) => {
        const row = await changeStock(product, (r) => {
            const now = Number(r?.current_stock) || 0;
            return { stock: set ?? now + (add || 0), lowLevel, restocked: !!add };
        });
        setStockRows((prev) => ({ ...prev, [row.id]: row }));
        return row;
    };

    useEffect(() => {
        fetchProducts();
    }, []);

    const fetchProducts = async () => {
        try {
            setLoading(true);
            await refreshStock(); // first, so the menu never briefly shows a sold-out product as available
            if (!supabase) {
                setProducts(INITIAL_PRODUCTS);
                return;
            }
            const { data, error } = await supabase.from('products').select('*');
            if (error) throw error;
            if (data && data.length > 0) {
                setProducts(data);
            } else {
                setProducts(INITIAL_PRODUCTS);
            }
        } catch (error) {
            console.warn('Note: Loaded fallback products:', error);
            setProducts(INITIAL_PRODUCTS);
        } finally {
            setLoading(false);
        }
    };

    const addProduct = async (p) => {
        try {
            const newProduct = { ...p, id: `prod-${Date.now()}` };
            if (!supabase) {
                setProducts((prev) => [...prev, newProduct]);
                toast.success('Product added successfully (Local mode)');
                return true;
            }
            const { data, error } = await supabase.from('products').insert([newProduct]).select();
            if (error) throw error;
            if (data && data[0]) {
                setProducts((prev) => [...prev, data[0]]);
                toast.success('Product added successfully');
            }
            return true;
        } catch (error) {
            console.error('Error adding product:', error);
            toast.error(isMissingImageColumn(error) ? IMAGE_SETUP_MESSAGE : 'Failed to add product');
            return false;
        }
    };

    const updateProduct = async (id, updates) => {
        try {
            if (!supabase) {
                setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, ...updates } : p)));
                toast.success('Product updated successfully (Local mode)');
                return true;
            }
            const { data, error } = await supabase.from('products').update(updates).eq('id', id).select();
            if (error) throw error;
            if (data && data[0]) {
                setProducts((prev) => prev.map((p) => (p.id === id ? data[0] : p)));
                toast.success('Product updated successfully');
            }
            return true;
        } catch (error) {
            console.error('Error updating product:', error);
            toast.error(isMissingImageColumn(error) ? IMAGE_SETUP_MESSAGE : 'Failed to update product');
            return false;
        }
    };

    const deleteProduct = async (id) => {
        try {
            if (!supabase) {
                setProducts((prev) => prev.filter((p) => p.id !== id));
                toast.success('Product deleted successfully (Local mode)');
                return;
            }
            const { error } = await supabase.from('products').delete().eq('id', id);
            if (error) throw error;
            await supabase.from('inventory').delete().eq('id', stockRowId(id)); // its stock count goes with it
            setProducts((prev) => prev.filter((p) => p.id !== id));
            toast.success('Product deleted successfully');
        } catch (error) {
            console.error('Error deleting product:', error);
            toast.error('Failed to delete product');
        }
    };

    return (
        <ProductContext.Provider value={{ products, addProduct, updateProduct, deleteProduct, loading, stockError, refreshStock, saveStock }}>
            {children}
        </ProductContext.Provider>
    );
}

export function useProducts() {
    const ctx = useContext(ProductContext);
    if (!ctx) throw new Error('useProducts must be used within a ProductProvider');
    return ctx;
}
