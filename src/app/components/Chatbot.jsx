import { useState, useRef, useEffect } from 'react';
import { X, Send, ZoomIn, ZoomOut } from 'lucide-react';
import { useLocation } from 'react-router';
import chatbotIcon from '../../imports/image-13.png';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../context/AuthContext';

// One conversation id per visitor; a new one starts after 12 hours of silence.
const SESSION_KEY = 'fatmama-chat-session';
function getChatSessionId() {
    try {
        const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
        if (saved && Date.now() - saved.t < 12 * 60 * 60 * 1000) {
            localStorage.setItem(SESSION_KEY, JSON.stringify({ id: saved.id, t: Date.now() }));
            return saved.id;
        }
    } catch {}
    const id = `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    try { localStorage.setItem(SESSION_KEY, JSON.stringify({ id, t: Date.now() })); } catch {}
    return id;
}
export default function Chatbot() {
    const location = useLocation();
    const { user } = useAuth();
    // Save every message so the admin can monitor chats in the dashboard (Admin → Chat Monitor)
    const logMessage = async (sender, text) => {
        try {
            const { error } = await supabase.from('chat_messages').insert([{
                session_id: getChatSessionId(),
                sender,
                text,
                user_email: user?.email || null,
                user_name: user?.name || null,
            }]);
            if (error) console.warn('Chat message not logged:', error.message);
        } catch (e) {
            console.warn('Chat message not logged:', e);
        }
    };
    const [isOpen, setIsOpen] = useState(false);
    // "Magnify" mode: bigger window and text, remembered on this device.
    const [large, setLarge] = useState(() => {
        try { return localStorage.getItem('fatmama-chat-large') === '1'; } catch { return false; }
    });
    const toggleLarge = () => {
        setLarge((v) => {
            try { localStorage.setItem('fatmama-chat-large', v ? '0' : '1'); } catch {}
            return !v;
        });
    };
    const closeChat = () => {
        sessionStorage.setItem('fatmama-chat-greeted', '1');
        setIsOpen(false);
    };
    useEffect(() => {
        // greet visitors once per browser session; after that the assistant stays closed until they click it
        if (location.pathname === '/' && !sessionStorage.getItem('fatmama-chat-greeted')) {
            const timer = setTimeout(() => {
                setIsOpen(true);
                sessionStorage.setItem('fatmama-chat-greeted', '1');
            }, 800);
            return () => clearTimeout(timer);
        }
    }, [location.pathname]);
    const [messages, setMessages] = useState([
        {
            id: '1',
            text: "Hi! I'm your Fat Mama Assistant. How can I help you today?",
            sender: 'bot',
            timestamp: new Date(),
        },
    ]);
    const [inputValue, setInputValue] = useState('');
    const [isTyping, setIsTyping] = useState(false);
    const messagesEndRef = useRef(null);
    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    };
    useEffect(() => {
        scrollToBottom();
    }, [messages]);
    // Built-in FAQ answers, used only when the AI assistant can't be reached.
    const getBotResponse = (userMessage) => {
        const m = userMessage.toLowerCase();
        const has = (...words) => words.some((w) => m.includes(w));
        if (has('delivery fee', 'shipping', 'magkano delivery', 'deliver')) {
            return "Delivery has a flat fee of ₱50, added at checkout. Just add items to your cart and enter your delivery details on the Checkout page.";
        }
        if (has('pay', 'gcash', 'maya', 'cod', 'cash')) {
            return "We accept Cash on Delivery (COD), GCash, and PayMaya. You can choose your payment method on the Checkout page.";
        }
        if (has('menu', 'what do you have', 'food', 'drinks', 'coffee', 'breakfast', 'silog', 'halo')) {
            return "We serve all-day breakfast (silog meals), cakes & pastries, cheesecakes, Filipino desserts like Halo-Halo and Mais Con Yelo, coffee and other drinks. See the Products page for the full menu with prices.";
        }
        if (has('price', 'cost', 'how much', 'magkano')) {
            return "Prices depend on the item. You'll find the current price of every item on the Products page.";
        }
        if (has('hour', 'open', 'close', 'bukas', 'sarado', 'schedule', 'time')) {
            return "Our store hours:\n• Mon–Thu: 12:00 AM – 11:59 PM\n• Fri: 12:00 AM – 4:00 PM, then 6:15 PM – 11:59 PM\n• Sat–Sun: 12:00 AM – 11:59 PM";
        }
        if (has('location', 'where', 'address', 'branch', 'saan')) {
            return "We're at Fat Mama Ph – Villa Lourdes, Purok 4, Mataas Na Lupa, Lipa City, Batangas. More branches are coming soon! See the Branches page for details.";
        }
        if (has('custom', 'design', 'birthday', 'wedding', 'cake')) {
            return "You can design your own cake on the Design page! Submit your design, our staff will review it and set a price, then you can order it from My Orders.";
        }
        if (has('track', 'my order', 'status')) {
            return "You can see and track your orders on the My Orders page (you need to be signed in).";
        }
        if (has('order', 'buy', 'checkout')) {
            return "To order: browse the Products page, add items to your cart, then go to Checkout. You'll need to sign in and accept our privacy policy first.";
        }
        if (has('contact', 'phone', 'call', 'email', 'number')) {
            return "You can call us at 0997 811 4442 or email fatmama.ph@gmail.com. For special requests, you can also use the Inquiries page.";
        }
        if (has('account', 'sign up', 'signup', 'register', 'login', 'log in', 'verify')) {
            return "Create an account on the Account page with your first name, last name, email and password, then confirm your email using the link we send you.";
        }
        if (has('who made', 'who built', 'who created', 'developer', 'website made', 'this website', 'this system')) {
            return "This website, the Smart Web Order System for Mama & Co., was built as a student project by APC IT241 Group 7: Nathaniel Villaflor, Ashton Brian Garcia, John Carlo Baracena and Charlize Jacee Garcia.";
        }
        if (has('owner', 'founder', 'who owns', 'may-ari')) {
            return "Mama & Co (formerly Fat Mama) was founded by Teodoro \"TJ\" Lamang Jr. together with his family. You can read more on our Our Story page.";
        }
        if (has('ben & mama', 'ben and mama', '15th street', 'tikim takam', 'urbanica', 'brand')) {
            return "Mama & Co is a multi-brand food company. Besides Fat Mama, its concepts include Ben & Mama (comfort food, with our first dine-in restaurant), 15th Street Kitchen, Tikim Takam and Urbanica.";
        }
        if (has('story', 'history', 'start', 'began', 'about', 'since')) {
            return "Fat Mama began in 2020, during the pandemic, as a home-based baking concept in Lipa City, starting with foil cakes and dream cakes. It has since grown into Mama & Co, a multi-brand food company. Read the full story on our Our Story page!";
        }
        if (has('thank', 'salamat')) {
            return "You're very welcome! Let me know if you have any other questions about Fat Mama. 😊";
        }
        if (/\b(hi|hello|hey|good (morning|afternoon|evening))\b/.test(m)) {
            return "Hello! Welcome to Fat Mama! Ask me about our menu, store hours, location, delivery, payment or custom cakes.";
        }
        return "Sorry, I can only help with questions about Fat Mama and this website — like our menu, orders, custom cakes, hours, location, or our story. 😊";
    };

    // Asks the AI assistant (server: api/chat). Returns null if it isn't available.
    const askAssistant = async (text, history) => {
        try {
            const res = await fetch('/api/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: text, history }),
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok && typeof data.answer === 'string' && data.answer) return data.answer;
            if (res.status === 400 && data.error) return data.error;
            return null;
        } catch {
            return null;
        }
    };
    // Sends the typed message, or `preset` text (used by the quick-question pills).
    const handleSend = async (preset) => {
        const sentText = (typeof preset === 'string' ? preset : inputValue).trim();
        if (!sentText || isTyping)
            return;
        const userMessage = {
            id: Date.now().toString(),
            text: sentText,
            sender: 'user',
            timestamp: new Date(),
        };
        // Recent conversation (without the greeting) so the assistant understands follow-up questions.
        const history = messages
            .filter((msg) => msg.id !== '1')
            .slice(-6)
            .map((msg) => ({ role: msg.sender === 'user' ? 'user' : 'assistant', text: msg.text }));
        setMessages((prev) => [...prev, userMessage]);
        setInputValue('');
        setIsTyping(true);
        logMessage('user', sentText);
        const botText = (await askAssistant(sentText, history)) ?? getBotResponse(sentText);
        logMessage('bot', botText);
        setMessages((prev) => [...prev, {
            id: (Date.now() + 1).toString(),
            text: botText,
            sender: 'bot',
            timestamp: new Date(),
        }]);
        setIsTyping(false);
    };
    const handleKeyPress = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSend();
        }
    };
    const quickQuestions = [
        "What's on the menu?",
        "What are your store hours?",
        "How much is delivery?",
        "How do I order a custom cake?",
    ];
    // Normal vs. magnified ("large") sizes for the window and its text.
    const s = large
        ? {
            panel: 'h-[calc(100dvh-7rem)] sm:w-[440px] sm:h-[640px]',
            title: 'text-base', subtitle: 'text-sm', avatar: 'w-11 h-11',
            text: 'text-base sm:text-lg', time: 'text-xs', bubble: 'px-4 py-3',
            pill: 'text-sm px-3.5 py-1.5', input: 'text-base sm:text-lg py-3', send: 'w-12 h-12', icon: 'w-5 h-5', footer: 'text-xs',
        }
        : {
            panel: 'h-[min(520px,calc(100dvh-7rem))] sm:w-[340px] sm:h-[480px]',
            title: 'text-sm', subtitle: 'text-[11px]', avatar: 'w-9 h-9',
            text: 'text-sm', time: 'text-[11px]', bubble: 'px-3.5 py-2.5',
            pill: 'text-xs px-3 py-1', input: 'text-sm py-2.5', send: 'w-10 h-10', icon: 'w-4 h-4', footer: 'text-[11px]',
        };
    return (<>
      {/* Launcher: the Fat Mama chat icon when closed, a close (X) button when open */}
      <button onClick={() => (isOpen ? closeChat() : setIsOpen(true))} aria-label={isOpen ? 'Close chat' : 'Open chat'} className={`fixed bottom-5 right-5 w-14 h-14 rounded-full shadow-lg z-40 overflow-hidden flex items-center justify-center transition-all hover:scale-105 ${isOpen ? 'bg-[#D4A843] hover:bg-[#B8923A] text-white' : 'bg-[#D4A843]'}`}>
        {isOpen ? <X className="w-6 h-6"/> : <img src={chatbotIcon} alt="Chat" className="w-full h-full object-cover"/>}
      </button>

      {/* Chat Window (sits above the launcher) */}
      {isOpen && (<div role="dialog" aria-label="Fat Mama Assistant chat" className={`fixed inset-x-3 sm:inset-x-auto sm:right-5 bottom-[5.5rem] max-h-[calc(100dvh-7rem)] ${s.panel} bg-white rounded-2xl shadow-2xl flex flex-col z-50 border border-gray-200 overflow-hidden`}>
          {/* Header */}
          <div className="bg-[#D4A843] text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className={`bg-white rounded-full overflow-hidden ${s.avatar} shrink-0`}>
                <img src={chatbotIcon} alt="" className="w-full h-full object-cover"/>
              </div>
              <div className="min-w-0">
                <h3 className={`font-semibold text-white leading-tight truncate ${s.title}`}>Fat Mama Assistant</h3>
                <p className={`text-amber-50 flex items-center gap-1.5 ${s.subtitle}`}>
                  <span className="w-1.5 h-1.5 rounded-full bg-green-300"/>Typically replies instantly
                </p>
              </div>
            </div>
            <div className="flex items-center shrink-0">
              <button onClick={toggleLarge} aria-pressed={large} aria-label={large ? 'Make text smaller' : 'Make text bigger'} title={large ? 'Make text smaller' : 'Make text bigger'} className="p-2 rounded-lg hover:bg-[#B8923A] transition-colors">
                {large ? <ZoomOut className="w-5 h-5"/> : <ZoomIn className="w-5 h-5"/>}
              </button>
              <button onClick={closeChat} aria-label="Close chat" title="Close chat" className="p-2 rounded-lg hover:bg-[#B8923A] transition-colors">
                <X className="w-5 h-5"/>
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-3 bg-gray-50">
            {messages.map((message) => (<div key={message.id} className={`flex ${message.sender === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-2xl ${s.bubble} ${message.sender === 'user'
                    ? 'bg-[#D4A843] text-white rounded-br-md'
                    : 'bg-white text-gray-800 border border-gray-200 rounded-bl-md'}`}>
                  <p className={`whitespace-pre-wrap break-words leading-relaxed ${s.text}`}>{message.text}</p>
                  <p className={`mt-1 ${s.time} ${message.sender === 'user' ? 'text-amber-100' : 'text-gray-400'}`}>
                    {message.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
              </div>))}

            {isTyping && (<div className="flex justify-start">
                <div className="bg-white px-4 py-3 rounded-2xl rounded-bl-md border border-gray-200">
                  <div className="flex gap-1">
                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"></div>
                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }}></div>
                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.4s' }}></div>
                  </div>
                </div>
              </div>)}

            {/* Quick questions (outlined pills; tapping one sends it) */}
            {messages.length <= 1 && !isTyping && (<div className="flex flex-wrap gap-2 pt-1">
                {quickQuestions.map((question) => (<button key={question} onClick={() => handleSend(question)} className={`border border-[#D4A843]/60 text-[#B8923A] bg-white hover:bg-amber-50 rounded-full transition-colors ${s.pill}`}>
                    {question}
                  </button>))}
              </div>)}
            <div ref={messagesEndRef}/>
          </div>

          {/* Input */}
          <div className="px-3 pt-3 pb-2 border-t bg-white shrink-0">
            <div className="flex gap-2 items-center">
              <input type="text" value={inputValue} maxLength={500} onChange={(e) => setInputValue(e.target.value)} onKeyDown={handleKeyPress} placeholder="Ask me anything about Fat Mama..." aria-label="Type your message" className={`flex-1 min-w-0 border border-gray-300 rounded-xl px-3.5 focus:outline-none focus:ring-2 focus:ring-[#D4A843] focus:border-transparent ${s.input}`}/>
              <button onClick={handleSend} disabled={!inputValue.trim() || isTyping} aria-label="Send message" className={`shrink-0 ${s.send} flex items-center justify-center bg-[#D4A843] hover:bg-[#B8923A] disabled:bg-gray-300 disabled:cursor-not-allowed text-white rounded-xl transition-colors`}>
                <Send className={s.icon}/>
              </button>
            </div>
            <p className={`text-center text-gray-400 mt-2 ${s.footer}`}>Fat Mama AI Assistant · answers about Fat Mama only</p>
          </div>
        </div>)}
    </>);
}
