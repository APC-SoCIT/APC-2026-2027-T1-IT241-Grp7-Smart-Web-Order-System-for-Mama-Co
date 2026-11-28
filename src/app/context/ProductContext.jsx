import { createContext, useContext, useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { toast } from 'sonner';
import { INITIAL_PRODUCTS } from '../../lib/fallbackData';

const ProductContext = createContext(undefined);

// The image_url column comes from supabase/migrations/product_images.sql.
const isMissingImageColumn = (error) =>
    error?.code === 'PGRST204' || /image_url/i.test(error?.message || '');
const IMAGE_SETUP_MESSAGE =
    'Product images need a one-time database update. Run supabase/migrations/product_images.sql in the Supabase SQL Editor.';

export function ProductProvider({ children }) {
    const [products, setProducts] = useState([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        fetchProducts();
    }, []);

    const fetchProducts = async () => {
        try {
            setLoading(true);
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
            setProducts((prev) => prev.filter((p) => p.id !== id));
            toast.success('Product deleted successfully');
        } catch (error) {
            console.error('Error deleting product:', error);
            toast.error('Failed to delete product');
        }
    };

    return (
        <ProductContext.Provider value={{ products, addProduct, updateProduct, deleteProduct, loading }}>
            {children}
        </ProductContext.Provider>
    );
}

export function useProducts() {
    const ctx = useContext(ProductContext);
    if (!ctx) throw new Error('useProducts must be used within a ProductProvider');
    return ctx;
}
