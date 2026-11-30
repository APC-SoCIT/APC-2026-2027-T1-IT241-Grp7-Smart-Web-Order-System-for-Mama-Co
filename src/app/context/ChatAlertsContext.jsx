import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { supabase } from '../../lib/supabase';

// Watches the Fat Mama Assistant chats for the whole admin panel:
// - loads chat_messages every few seconds (on every admin page, not only Chat Monitor)
// - groups them into conversations and tracks which ones the admin has read
// - "pings" the admin (sound + toast + browser notification) when a customer sends a new message

const POLL_MS = 8000;
const READ_KEY = 'fatmama-chat-read';   // { [conversationKey]: lastReadISO, '*': baselineISO }
const PING_KEY = 'fatmama-chat-ping';   // '1' | '0'

const ChatAlertsContext = createContext(null);

export const conversationKey = (r) => (r.user_email ? `email:${r.user_email.toLowerCase()}` : `guest:${r.session_id}`);
export const isLive = (iso) => Date.now() - new Date(iso).getTime() < 2 * 60 * 1000;

function loadReadMap() {
    try {
        const saved = JSON.parse(localStorage.getItem(READ_KEY) || 'null');
        if (saved && typeof saved === 'object') return saved;
    } catch {}
    // First time on this browser: treat everything up to now as already read.
    const fresh = { '*': new Date().toISOString() };
    try { localStorage.setItem(READ_KEY, JSON.stringify(fresh)); } catch {}
    return fresh;
}

// Short two-tone "ding" made with the Web Audio API (no sound file needed).
let audioCtx = null;
function getAudio() {
    if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        audioCtx = new Ctx();
    }
    return audioCtx;
}
function playDing() {
    const ctx = getAudio();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    [[880, 0], [1318.5, 0.14]].forEach(([freq, delay]) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, now + delay);
        gain.gain.exponentialRampToValueAtTime(0.25, now + delay + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.35);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now + delay);
        osc.stop(now + delay + 0.4);
    });
}

// basePath: '/admin' or '/staff' (where the toast's "Open" button takes you)
export function ChatAlertsProvider({ children, basePath = '/admin' }) {
    const navigate = useNavigate();
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [lastUpdated, setLastUpdated] = useState(null);
    const [readMap, setReadMap] = useState(loadReadMap);
    const [pingOn, setPingOnState] = useState(() => {
        try { return localStorage.getItem(PING_KEY) !== '0'; } catch { return true; }
    });
    const pingOnRef = useRef(pingOn);
    pingOnRef.current = pingOn;
    const maxIdRef = useRef(null);   // highest message id already seen (null until the first load)
    const inFlight = useRef(false);

    const saveReadMap = (updater) => {
        setReadMap((prev) => {
            const next = updater(prev);
            try { localStorage.setItem(READ_KEY, JSON.stringify(next)); } catch {}
            return next;
        });
    };

    const ping = useCallback((newMsgs) => {
        const latest = newMsgs[newMsgs.length - 1];
        const who = latest.user_name || latest.user_email || 'A guest visitor';
        const key = conversationKey(latest);
        const preview = String(latest.text || '').slice(0, 90);
        const more = newMsgs.length > 1 ? ` (+${newMsgs.length - 1} more)` : '';
        const openChat = () => navigate(`${basePath}/chats?c=${encodeURIComponent(key)}`);
        window.__lastChatPing = { at: Date.now(), count: newMsgs.length, who };

        playDing();
        toast(`💬 New message from ${who}${more}`, {
            description: preview,
            duration: 8000,
            action: { label: 'Open', onClick: openChat },
        });
        if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
            try {
                const n = new Notification(`New chat from ${who}`, { body: preview, tag: 'fatmama-chat' });
                n.onclick = () => { window.focus(); openChat(); n.close(); };
            } catch {}
        }
    }, [navigate, basePath]);

    const load = useCallback(async () => {
        if (inFlight.current) return;
        inFlight.current = true;
        try {
            const { data, error: err } = await supabase
                .from('chat_messages')
                .select('*')
                .order('created_at', { ascending: false })
                .limit(2000);
            if (err) { setError(err.message); return; }
            const list = data || [];
            setError('');
            setRows(list);
            setLastUpdated(new Date());

            const maxId = list.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
            if (maxIdRef.current === null) {
                maxIdRef.current = maxId; // first load: remember where we are, don't ping for old messages
            } else if (maxId > maxIdRef.current) {
                const newCustomerMsgs = list
                    .filter((r) => r.sender === 'user' && Number(r.id) > maxIdRef.current)
                    .sort((a, b) => a.id - b.id);
                maxIdRef.current = maxId;
                if (newCustomerMsgs.length && pingOnRef.current) ping(newCustomerMsgs);
            }
        } finally {
            inFlight.current = false;
            setLoading(false);
        }
    }, [ping]);

    useEffect(() => {
        load();
        const t = setInterval(load, POLL_MS);
        return () => clearInterval(t);
    }, [load]);

    // Browsers block sound until the user interacts with the page; unlock it on the first click/tap.
    useEffect(() => {
        const unlock = () => { const ctx = getAudio(); if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {}); };
        window.addEventListener('pointerdown', unlock, { once: true });
        return () => window.removeEventListener('pointerdown', unlock);
    }, []);

    const setPingOn = (on) => {
        setPingOnState(on);
        try { localStorage.setItem(PING_KEY, on ? '1' : '0'); } catch {}
        if (on) {
            playDing(); // confirms it works (and unlocks audio)
            if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
        }
    };

    // One conversation per signed-in customer (by email), or per guest chat session.
    const conversations = useMemo(() => {
        const map = new Map();
        for (const r of rows) {
            const key = conversationKey(r);
            if (!map.has(key)) map.set(key, []);
            map.get(key).push(r);
        }
        return [...map.entries()].map(([key, msgs]) => {
            const sorted = [...msgs].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
            const named = sorted.find((m) => m.user_email);
            return {
                key,
                messages: sorted,
                sessions: new Set(sorted.map((m) => m.session_id)).size,
                who: named ? (named.user_name || named.user_email) : 'Guest visitor',
                email: named?.user_email || '',
                guest: !named,
                last: sorted[sorted.length - 1],
            };
        }).sort((a, b) => new Date(b.last.created_at) - new Date(a.last.created_at));
    }, [rows]);

    const unreadByKey = useMemo(() => {
        const out = {};
        for (const c of conversations) {
            const since = new Date(readMap[c.key] || readMap['*'] || 0).getTime();
            out[c.key] = c.messages.filter((m) => m.sender === 'user' && new Date(m.created_at).getTime() > since).length;
        }
        return out;
    }, [conversations, readMap]);
    const totalUnread = Object.values(unreadByKey).reduce((a, b) => a + b, 0);

    const markRead = useCallback((key) => {
        const c = conversations.find((x) => x.key === key);
        if (!c) return;
        const lastIso = c.last.created_at;
        saveReadMap((prev) => (prev[key] && new Date(prev[key]) >= new Date(lastIso) ? prev : { ...prev, [key]: lastIso }));
    }, [conversations]);

    const markAllRead = useCallback(() => {
        saveReadMap((prev) => {
            const next = { ...prev, '*': new Date().toISOString() };
            for (const c of conversations) next[c.key] = c.last.created_at;
            return next;
        });
    }, [conversations]);

    // Show the unread count in the browser tab title, e.g. "(3) Fat Mama".
    useEffect(() => {
        const base = document.title.replace(/^\(\d+\+?\)\s*/, '');
        document.title = totalUnread > 0 ? `(${totalUnread > 99 ? '99+' : totalUnread}) ${base}` : base;
    }, [totalUnread]);
    useEffect(() => () => { document.title = document.title.replace(/^\(\d+\+?\)\s*/, ''); }, []);

    const value = {
        rows, loading, error, lastUpdated, refresh: load,
        conversations, unreadByKey, totalUnread, markRead, markAllRead,
        pingOn, setPingOn,
    };
    return <ChatAlertsContext.Provider value={value}>{children}</ChatAlertsContext.Provider>;
}

export function useChatAlerts() {
    const ctx = useContext(ChatAlertsContext);
    if (!ctx) throw new Error('useChatAlerts must be used inside ChatAlertsProvider (AdminLayout / StaffLayout)');
    return ctx;
}
