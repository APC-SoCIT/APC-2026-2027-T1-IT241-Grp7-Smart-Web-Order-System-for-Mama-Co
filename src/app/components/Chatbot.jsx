import { useState, useRef, useEffect } from 'react';
import { X, Send } from 'lucide-react';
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
    const handleSend = async () => {
        const sentText = inputValue.trim();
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
    const handleQuickQuestion = (question) => {
        setInputValue(question);
    };
    return (<>
      {/* Chat Button */}
      {!isOpen && (<button onClick={() => setIsOpen(true)} className="fixed bottom-6 right-6 bg-[#D4A843] hover:bg-[#B8923A] text-white rounded-full shadow-lg transition-all hover:scale-110 z-40 overflow-hidden w-16 h-16 flex items-center justify-center">
          <img src={chatbotIcon} alt="Chat" className="w-full h-full object-cover"/>
        </button>)}

      {/* Chat Window */}
      {isOpen && (<div className="fixed inset-x-2 bottom-2 sm:inset-x-auto sm:bottom-6 sm:right-6 w-auto sm:w-[380px] h-[calc(100dvh-1rem)] sm:h-[600px] sm:max-h-[calc(100dvh-3rem)] bg-white rounded-lg shadow-2xl flex flex-col z-50 border border-gray-200">
          {/* Header */}
          <div className="bg-[#D4A843] text-white p-4 rounded-t-lg flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="bg-white rounded-full overflow-hidden w-10 h-10 flex items-center justify-center">
                <img src={chatbotIcon} alt="Mama & Co." className="w-full h-full object-cover"/>
              </div>
              <div>
                <h3 className="font-bold text-white text-base">Fat Mama Assistant</h3>
                <p className="text-xs text-amber-100">AI assistant • Fat Mama &amp; website questions</p>
              </div>
            </div>
            <button onClick={() => { sessionStorage.setItem('fatmama-chat-greeted', '1'); setIsOpen(false); }} className="hover:bg-[#B8923A] p-1 rounded transition-colors">
              <X className="w-5 h-5"/>
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-gray-50">
            {messages.map((message) => (<div key={message.id} className={`flex ${message.sender === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[80%] p-3 rounded-lg ${message.sender === 'user'
                    ? 'bg-[#D4A843] text-white'
                    : 'bg-white text-gray-800 border border-gray-200'}`}>
                  <p className="text-sm whitespace-pre-wrap break-words">{message.text}</p>
                  <p className={`text-xs mt-1 ${message.sender === 'user' ? 'text-amber-100' : 'text-gray-400'}`}>
                    {message.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
              </div>))}

            {isTyping && (<div className="flex justify-start">
                <div className="bg-white text-gray-800 p-3 rounded-lg border border-gray-200">
                  <div className="flex gap-1">
                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"></div>
                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }}></div>
                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.4s' }}></div>
                  </div>
                </div>
              </div>)}
            <div ref={messagesEndRef}/>
          </div>

          {/* Quick Questions */}
          {messages.length <= 1 && (<div className="p-4 border-t bg-white">
              <p className="text-xs text-gray-500 mb-2">Quick questions:</p>
              <div className="flex flex-wrap gap-2">
                {quickQuestions.map((question, index) => (<button key={index} onClick={() => handleQuickQuestion(question)} className="text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 px-3 py-1.5 rounded-full transition-colors">
                    {question}
                  </button>))}
              </div>
            </div>)}

          {/* Input */}
          <div className="p-4 border-t bg-white rounded-b-lg">
            <div className="flex gap-2">
              <input type="text" value={inputValue} maxLength={500} onChange={(e) => setInputValue(e.target.value)} onKeyDown={handleKeyPress} placeholder="Ask about our menu, orders, hours..." className="flex-1 border border-gray-300 rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4A843]"/>
              <button onClick={handleSend} disabled={!inputValue.trim() || isTyping} className="bg-[#D4A843] hover:bg-[#B8923A] disabled:bg-gray-300 disabled:cursor-not-allowed text-white p-2 rounded-lg transition-colors">
                <Send className="w-5 h-5"/>
              </button>
            </div>
          </div>
        </div>)}
    </>);
}
