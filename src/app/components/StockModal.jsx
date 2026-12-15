import { useState } from 'react';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { useProducts } from '../context/ProductContext';
import { useSubmitLock } from '../hooks/useSubmitLock';
import { STOCK_STATUS, statusFor } from '../../lib/stock';

const isWhole = (v) => /^\d+$/.test(String(v).trim());

export function StockBadge({ status }) {
    const s = STOCK_STATUS[status] || STOCK_STATUS['in-stock'];
    return <span className={`inline-flex px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap ${s.badge}`}>{s.label}</span>;
}

// Add stock to a product, or correct its count. Used by the Stock Tracker and Manage Products.
export default function StockModal({ product, onClose }) {
    const { saveStock } = useProducts();
    const counted = product.stock !== null;
    const [mode, setMode] = useState('add');
    const [amount, setAmount] = useState('');
    const [lowLevel, setLowLevel] = useState(String(product.lowLevel));
    const [error, setError] = useState('');

    const lowChanged = isWhole(lowLevel) && Number(lowLevel) !== product.lowLevel;
    const amountValid = isWhole(amount);
    const after = amountValid ? (mode === 'add' ? (product.stock || 0) + Number(amount) : Number(amount)) : product.stock;

    const [handleSave, saving] = useSubmitLock(async (e) => {
        e.preventDefault();
        if (!isWhole(lowLevel)) return setError('Enter a whole number for the low stock level.');
        if (amount.trim() === '' ? !(counted && lowChanged) : !amountValid || (mode === 'add' && Number(amount) === 0)) {
            return setError(mode === 'add' ? 'Enter how many to add (1 or more).' : 'Enter the correct count (0 or more).');
        }
        setError('');
        try {
            const saved = await saveStock(product, {
                add: mode === 'add' && amount ? Number(amount) : undefined,
                set: mode === 'set' && amount ? Number(amount) : undefined,
                lowLevel: lowChanged ? Number(lowLevel) : undefined, // unchanged: keep what is saved
            });
            toast.success(`${product.name}: ${saved.current_stock} in stock`);
            onClose();
        } catch (err) {
            console.error('Stock not saved:', err);
            setError('Could not save the stock. Please check your connection and try again.');
        }
    });

    const inputCls = 'w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2C5F4F] text-sm';
    return (<div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={saving ? undefined : onClose}/>
      <form onSubmit={handleSave} role="dialog" aria-label={`Stock of ${product.name}`} className="relative bg-white rounded-2xl shadow-xl w-full max-w-sm p-4 sm:p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-gray-800">{product.name}</h2>
            <p className="text-sm text-gray-500">{counted ? `${product.stock} in stock now` : 'Stock not counted yet'}</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className="p-1.5 hover:bg-gray-100 rounded-full">
            <X className="w-5 h-5"/>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 mb-4">
          {[['add', 'Add stock'], ['set', 'Correct the count']].map(([id, label]) => (<button key={id} type="button" aria-pressed={mode === id} onClick={() => { setMode(id); setError(''); }} className={`py-2 rounded-lg border-2 text-sm font-medium transition-colors ${mode === id ? 'border-[#D4A843] bg-amber-50 text-[#2C5F4F]' : 'border-gray-200 text-gray-600 hover:border-gray-300'}`}>
              {label}
            </button>))}
        </div>

        <div className="space-y-4">
          <div>
            <label htmlFor="stock-amount" className="block text-sm font-medium text-gray-700 mb-1">{mode === 'add' ? 'How many to add' : 'Actual count'}</label>
            <input id="stock-amount" type="number" inputMode="numeric" min="0" step="1" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 20" className={inputCls}/>
          </div>
          <div>
            <label htmlFor="stock-low" className="block text-sm font-medium text-gray-700 mb-1">Show "Low on stock" at</label>
            <input id="stock-low" type="number" inputMode="numeric" min="0" step="1" value={lowLevel} onChange={(e) => setLowLevel(e.target.value)} className={inputCls}/>
            <p className="text-xs text-gray-500 mt-1">This many left, or fewer.</p>
          </div>
        </div>

        {after !== null && isWhole(lowLevel) && (<div className="mt-4 flex items-center justify-between bg-gray-50 rounded-lg px-3 py-2.5 text-sm">
            <span className="text-gray-600">After saving: <strong className="text-gray-800">{after}</strong></span>
            <StockBadge status={statusFor(after, Number(lowLevel))}/>
          </div>)}
        {error && <p role="alert" className="text-red-600 text-sm mt-3">{error}</p>}

        <div className="flex gap-3 mt-5">
          <button type="button" onClick={onClose} disabled={saving} className="flex-1 py-2.5 border border-gray-300 rounded-lg text-sm font-medium hover:bg-gray-50 disabled:opacity-50">Cancel</button>
          <button type="submit" disabled={saving} className="flex-1 py-2.5 bg-[#D4A843] hover:bg-[#B8923A] text-white rounded-lg text-sm font-medium transition-colors disabled:opacity-60">
            {saving ? 'Saving…' : mode === 'add' && amount ? 'Add Stock' : 'Save'}
          </button>
        </div>
      </form>
    </div>);
}
