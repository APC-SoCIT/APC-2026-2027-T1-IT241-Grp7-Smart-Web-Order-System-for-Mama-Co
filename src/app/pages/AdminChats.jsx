import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { supabase } from '../../lib/supabase';
import { MessageCircle, RefreshCw, Search, User, Bot, Trash2, LayoutGrid, List, X, CheckCheck, Volume2, VolumeX, Globe } from 'lucide-react';
import { toast } from 'sonner';
import { useChatAlerts, isLive } from '../context/ChatAlertsContext';
import { useAuth } from '../context/AuthContext';

const VIEW_KEY = 'fatmama-chat-view';

const fmtFull = (iso) => {
    try { return new Date(iso).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }); } catch { return ''; }
};
// "2:26 PM" for today, otherwise "Nov 29"
const fmtShort = (iso) => {
    try {
        const d = new Date(iso);
        return d.toDateString() === new Date().toDateString()
            ? d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })
            : d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
    } catch { return ''; }
};

function Bubble({ m }) {
    return (<div className={`flex gap-2 ${m.sender === 'user' ? 'justify-start' : 'justify-end'}`}>
      {m.sender === 'user' && <User className="w-4 h-4 text-gray-400 mt-1 shrink-0"/>}
      <div className={`max-w-[82%] px-3 py-1.5 rounded-2xl text-sm ${m.sender === 'user' ? 'bg-white border border-gray-200 text-gray-800 rounded-tl-md' : 'bg-[#D4A843] text-white rounded-tr-md'}`}>
        <p className="whitespace-pre-wrap break-words">{m.text}</p>
        <p className={`text-[10px] mt-0.5 ${m.sender === 'user' ? 'text-gray-400' : 'text-amber-100'}`}>{fmtFull(m.created_at)}</p>
      </div>
      {m.sender === 'bot' && <Bot className="w-4 h-4 text-[#D4A843] mt-1 shrink-0"/>}
    </div>);
}

function Thread({ c }) {
    let lastSession = null;
    return (<div className="space-y-2">
      {c.messages.map((m) => {
          const header = m.session_id !== lastSession && c.sessions > 1;
          lastSession = m.session_id;
          return (<div key={m.id}>
            {header && <p className="text-center text-[11px] text-gray-400 my-2">— new chat · {fmtFull(m.created_at)} —</p>}
            <Bubble m={m}/>
          </div>);
      })}
    </div>);
}

function Avatar({ c, unread }) {
    return (<div className="relative shrink-0">
      <div className="w-10 h-10 rounded-full bg-[#2C5F4F] text-white flex items-center justify-center font-semibold">
        {c.guest ? <Globe className="w-5 h-5"/> : String(c.who).trim().charAt(0).toUpperCase()}
      </div>
      {unread > 0 && <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-red-500 ring-2 ring-white"/>}
      {isLive(c.last.created_at) && (<span className="absolute -bottom-0.5 -right-0.5 flex h-3 w-3" title="Active in the last 2 minutes">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
          <span className="relative inline-flex rounded-full h-3 w-3 bg-green-500 ring-2 ring-white"></span>
        </span>)}
    </div>);
}

const CountBadge = ({ n }) => (n > 0 ? (<span className="min-w-[20px] h-5 px-1.5 rounded-full bg-red-500 text-white text-[11px] font-bold flex items-center justify-center shrink-0">{n > 99 ? '99+' : n}</span>) : null);

export default function AdminChats() {
    const { conversations, unreadByKey, totalUnread, markRead, markAllRead, pingOn, setPingOn, loading, error, lastUpdated, refresh } = useChatAlerts();
    const { isAdmin } = useAuth(); // only admins may delete chat history (staff can read)
    const [view, setViewState] = useState(() => {
        try { return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'split'; } catch { return 'split'; }
    });
    const setView = (v) => { setViewState(v); try { localStorage.setItem(VIEW_KEY, v); } catch {} };
    const [selected, setSelected] = useState(null);
    const [search, setSearch] = useState('');
    const [searchParams, setSearchParams] = useSearchParams();
    const threadRef = useRef(null);      // split panel (scrolled into view on phones)
    const scrollBoxRef = useRef(null);   // message list (auto-scrolls to newest)

    const openConversation = (key) => {
        setSelected(key);
        markRead(key);
        if (view === 'split' && window.innerWidth < 1024) {
            requestAnimationFrame(() => threadRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
        }
    };

    // Opened from a "New message" toast: /admin/chats?c=<conversation key>
    useEffect(() => {
        const key = searchParams.get('c');
        if (!key || !conversations.some((c) => c.key === key)) return;
        if (view !== 'split') setView('split');
        openConversation(key);
        setSearchParams({}, { replace: true });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [searchParams, conversations]);

    const active = conversations.find((c) => c.key === selected) || null;

    // While a conversation is open, new customer messages in it count as read.
    useEffect(() => {
        if (active && unreadByKey[active.key] > 0) markRead(active.key);
    }, [active, unreadByKey, markRead]);

    // Keep the open conversation scrolled to the newest message.
    useEffect(() => {
        const box = scrollBoxRef.current;
        if (box) box.scrollTop = box.scrollHeight;
    }, [active?.key, active?.messages.length]);

    const q = search.trim().toLowerCase();
    const filtered = conversations.filter((c) => !q || c.who.toLowerCase().includes(q) || c.email.toLowerCase().includes(q) || c.messages.some((m) => String(m.text).toLowerCase().includes(q)));

    const deleteConversation = async (c) => {
        if (!window.confirm(`Delete all chats of ${c.who}? This cannot be undone.`)) return;
        const ids = [...new Set(c.messages.map((m) => m.session_id))];
        const { error: err } = await supabase.from('chat_messages').delete().in('session_id', ids);
        if (err) { toast.error(`Could not delete: ${err.message}`); return; }
        setSelected(null);
        toast.success('Chats deleted');
        refresh();
    };

    const missingTable = error && /chat_messages|relation|schema cache/i.test(error);
    const preview = (c) => `${c.last.sender === 'bot' ? 'Bot: ' : ''}${c.last.text}`;
    const btn = 'flex items-center gap-1.5 px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white hover:bg-gray-50 transition-colors';

    const ConversationHeader = ({ c, onClose }) => (<div className="px-4 py-3 border-b flex items-center justify-between gap-3 bg-white">
        <div className="flex items-center gap-3 min-w-0">
          <Avatar c={c} unread={0}/>
          <div className="min-w-0">
            <p className="font-semibold truncate">{c.who}</p>
            <p className="text-xs text-gray-500 truncate">{c.email || 'Guest visitor (not signed in)'} · {c.messages.length} message{c.messages.length === 1 ? '' : 's'}{c.sessions > 1 ? ` · ${c.sessions} chats` : ''}</p>
          </div>
        </div>
        <div className="flex gap-1 shrink-0">
          {isAdmin && <button onClick={() => deleteConversation(c)} className="p-2 text-red-500 hover:bg-red-50 rounded-lg" title="Delete chats" aria-label="Delete chats"><Trash2 className="w-4 h-4"/></button>}
          {onClose && <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-lg" aria-label="Close"><X className="w-4 h-4"/></button>}
        </div>
      </div>);

    return (<div className="p-4 sm:p-6">
      {/* Title */}
      <div className="mb-4">
        <h1 className="flex items-center gap-2 flex-wrap">
          <MessageCircle className="w-7 h-7 text-[#2C5F4F]"/> Chat Monitor
          {totalUnread > 0 && (<span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-50 border border-red-200 text-red-600 text-xs font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-red-500"/>{totalUnread} new
            </span>)}
        </h1>
        <p className="text-sm text-gray-500 mt-1">Every customer chat with the Fat Mama Assistant. Click a chat to open the full conversation.</p>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 mb-5">
        <button onClick={markAllRead} disabled={totalUnread === 0} className={`${btn} disabled:opacity-50 disabled:cursor-not-allowed`}><CheckCheck className="w-4 h-4"/> Mark all read</button>
        <button onClick={() => setPingOn(!pingOn)} aria-pressed={pingOn} title={pingOn ? 'You will be notified (sound + pop-up) when a customer sends a message' : 'Notifications are off'} className={`${btn} ${pingOn ? 'border-[#2C5F4F] text-[#2C5F4F] bg-emerald-50 hover:bg-emerald-100' : 'text-gray-500'}`}>
          {pingOn ? <Volume2 className="w-4 h-4"/> : <VolumeX className="w-4 h-4"/>} Ping {pingOn ? 'On' : 'Off'}
        </button>
        <div className="flex rounded-lg border border-gray-300 overflow-hidden text-sm">
          <button onClick={() => setView('split')} aria-pressed={view === 'split'} className={`px-3 py-2 flex items-center gap-1.5 ${view === 'split' ? 'bg-[#2C5F4F] text-white' : 'bg-white hover:bg-gray-50'}`}><List className="w-4 h-4"/> Split Panel</button>
          <button onClick={() => setView('grid')} aria-pressed={view === 'grid'} className={`px-3 py-2 flex items-center gap-1.5 border-l border-gray-300 ${view === 'grid' ? 'bg-[#2C5F4F] text-white' : 'bg-white hover:bg-gray-50'}`}><LayoutGrid className="w-4 h-4"/> Compact Grid</button>
        </div>
        <button onClick={refresh} className={btn} title="Refresh now (updates automatically every 8 seconds)"><RefreshCw className="w-4 h-4"/>{lastUpdated ? lastUpdated.toLocaleTimeString('en-PH', { timeStyle: 'short' }) : 'Refresh'}</button>
        <div className="relative w-full sm:w-auto sm:ml-auto sm:min-w-[260px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400"/>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search chats..." aria-label="Search chats" className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#2C5F4F] bg-white"/>
        </div>
      </div>

      {missingTable && (<div className="mb-6 p-4 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">The <strong>chat_messages</strong> table does not exist yet. Open Supabase → SQL Editor, run <strong>chat_messages.sql</strong>, then press Refresh.</div>)}
      {error && !missingTable && (<div className="mb-6 p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">Could not load chats: {error}</div>)}

      {loading ? (<p className="text-center text-gray-400 py-16">Loading…</p>) : filtered.length === 0 ? (<p className="text-center text-gray-400 py-16 bg-white rounded-xl shadow-sm">{q ? 'No chats match your search.' : 'No customer chats yet. They will appear here as soon as someone messages the assistant.'}</p>) : view === 'split' ? (
        /* ── Split Panel ── */
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden flex flex-col lg:flex-row lg:h-[70vh] lg:min-h-[480px]">
          <div className="lg:w-[360px] shrink-0 border-b lg:border-b-0 lg:border-r border-gray-200 max-h-[45vh] lg:max-h-none overflow-y-auto">
            {filtered.map((c) => {
                const unread = unreadByKey[c.key] || 0;
                return (<button key={c.key} onClick={() => openConversation(c.key)} className={`w-full text-left px-3 py-3 flex items-center gap-3 border-b border-gray-100 transition-colors ${selected === c.key ? 'bg-emerald-50' : unread ? 'bg-red-50/40 hover:bg-red-50/70' : 'hover:bg-gray-50'}`}>
                  <Avatar c={c} unread={unread}/>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-sm truncate ${unread ? 'font-bold text-gray-900' : 'font-medium text-gray-800'}`}>{c.who}</span>
                      <span className={`text-[11px] shrink-0 ${unread ? 'text-red-500 font-semibold' : 'text-gray-400'}`}>{fmtShort(c.last.created_at)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p className={`text-xs truncate ${unread ? 'text-gray-800' : 'text-gray-500'}`}>{preview(c)}</p>
                      <CountBadge n={unread}/>
                    </div>
                  </div>
                </button>);
            })}
          </div>
          <div ref={threadRef} className="flex-1 min-w-0 flex flex-col min-h-[360px] scroll-mt-24">
            {!active ? (<div className="flex-1 flex flex-col items-center justify-center text-center text-gray-400 p-10">
                <MessageCircle className="w-10 h-10 mb-2 text-gray-300"/>
                <p className="font-medium text-gray-600">Select a chat on the left</p>
                <p className="text-xs mt-1">Clicking a chat opens the full conversation here.</p>
              </div>) : (<>
                <ConversationHeader c={active}/>
                <div ref={scrollBoxRef} className="flex-1 min-h-0 p-4 bg-gray-50 overflow-y-auto max-h-[60vh] lg:max-h-none"><Thread c={active}/></div>
              </>)}
          </div>
        </div>
      ) : (
        /* ── Compact Grid ── */
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((c) => {
              const unread = unreadByKey[c.key] || 0;
              return (<button key={c.key} onClick={() => openConversation(c.key)} className={`text-left bg-white rounded-xl shadow-sm flex flex-col overflow-hidden border transition-shadow hover:shadow-md ${unread ? 'border-red-200' : 'border-gray-100'}`}>
                <div className="px-3 py-2.5 border-b flex items-center gap-3 w-full">
                  <Avatar c={c} unread={unread}/>
                  <div className="min-w-0 flex-1">
                    <p className={`text-sm truncate ${unread ? 'font-bold' : 'font-semibold text-gray-800'}`}>{c.who}</p>
                    <p className="text-xs text-gray-500 truncate">{c.email || 'Guest visitor'} · {fmtShort(c.last.created_at)}</p>
                  </div>
                  <CountBadge n={unread}/>
                </div>
                <div className="bg-gray-50 p-3 space-y-2 h-48 overflow-hidden w-full">
                  {c.messages.slice(-5).map((m) => <Bubble key={m.id} m={m}/>)}
                </div>
              </button>);
          })}
        </div>
      )}

      {/* Full conversation pop-up (Compact Grid) */}
      {view === 'grid' && active && (<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setSelected(null)}>
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <ConversationHeader c={active} onClose={() => setSelected(null)}/>
            <div ref={scrollBoxRef} className="flex-1 min-h-0 p-4 bg-gray-50 overflow-y-auto"><Thread c={active}/></div>
          </div>
        </div>)}
    </div>);
}
