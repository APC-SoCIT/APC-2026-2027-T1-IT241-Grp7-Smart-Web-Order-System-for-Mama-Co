import { createContext, useContext, useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { toast } from 'sonner';

const AuthContext = createContext(undefined);

const LOCAL_CUSTOMERS_KEY = 'mama-co-customers-db';

function getLocalCustomers() {
    try {
        return JSON.parse(localStorage.getItem(LOCAL_CUSTOMERS_KEY) || '[]');
    } catch {
        return [];
    }
}

function saveLocalCustomer(customer) {
    const list = getLocalCustomers();
    const idx = list.findIndex(c => c.email.toLowerCase() === customer.email.toLowerCase());
    if (idx >= 0) {
        list[idx] = { ...list[idx], ...customer };
    } else {
        list.push(customer);
    }
    localStorage.setItem(LOCAL_CUSTOMERS_KEY, JSON.stringify(list));
}

// ilike treats "_" and "%" as wildcards; escape them so e.g. john_doe@x.com only matches itself
const escapeLike = (v) => String(v).replace(/[\\%_]/g, '\\$&');

// Splits an old single "name" into first/last (last word = last name).
export function splitName(full) {
    const parts = String(full || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length <= 1) return { firstName: parts[0] || '', lastName: '' };
    return { firstName: parts.slice(0, -1).join(' '), lastName: parts[parts.length - 1] };
}

// ── Email verification state ────────────────────────────────────────────────
// While a customer is entering their emailed code, we remember what to do once
// it's verified: create the account (signup) or finish logging in (login).
const PENDING_VERIFICATION_KEY = 'mama-co-pending-verification';

export function getPendingVerification() {
    try {
        return JSON.parse(sessionStorage.getItem(PENDING_VERIFICATION_KEY) || 'null');
    } catch {
        return null;
    }
}
const setPendingVerification = (v) => sessionStorage.setItem(PENDING_VERIFICATION_KEY, JSON.stringify(v));
const clearPendingVerification = () => sessionStorage.removeItem(PENDING_VERIFICATION_KEY);

async function postJson(url, body) {
    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        return { ok: res.ok, data };
    } catch {
        return { ok: false, data: { error: 'Could not reach the server. Please check your connection.' } };
    }
}

// Accounts with these ids only exist in this browser, not in Supabase.
const isLocalOnlyId = (id) => !id || String(id).startsWith('cust-') || String(id).startsWith('CUST-');

// PostgREST error when a column doesn't exist yet (the SQL migration hasn't been run).
const isMissingColumnError = (error) =>
    error?.code === 'PGRST204' ||
    (/column/i.test(error?.message || '') && /schema cache|does not exist/i.test(error?.message || ''));
const NEW_CUSTOMER_COLUMNS = ['first_name', 'last_name', 'email_verified'];
const withoutNewColumns = (obj) => Object.fromEntries(Object.entries(obj).filter(([k]) => !NEW_CUSTOMER_COLUMNS.includes(k)));

export function AuthProvider({ children }) {
    const [user, setUser] = useState(() => {
        // Load user from localStorage on initialization for session persistence
        const savedUser = localStorage.getItem('mama-co-user');
        return savedUser ? JSON.parse(savedUser) : null;
    });

    // Save user to localStorage whenever it changes to keep them logged in
    useEffect(() => {
        if (user) {
            localStorage.setItem('mama-co-user', JSON.stringify(user));
        } else {
            localStorage.removeItem('mama-co-user');
        }
    }, [user]);

    // Custom Login function connecting to Supabase with seamless local fallback
    const login = async (emailOrUser, password) => {
        // Support direct user object pass (e.g. from quick buttons or AccountPage)
        if (typeof emailOrUser === 'object' && emailOrUser !== null) {
            const role = emailOrUser.role || (emailOrUser.email?.includes('admin') ? 'admin' : emailOrUser.email?.includes('staff') ? 'staff' : 'customer');
            const formatted = { ...emailOrUser, role };
            setUser(formatted);
            saveLocalCustomer(formatted);
            return { success: true, user: formatted, role };
        }

        const rawEmail = String(emailOrUser || '').trim();
        const cleanEmail = rawEmail.toLowerCase();
        const pwd = String(password || '');

        // 1. Default Hardcoded Admin for easy testing
        const adminPwd = localStorage.getItem('mama-co-admin-password') || 'admin123';
        if ((cleanEmail === 'admin@fatmama.ph' || cleanEmail === 'admin' || cleanEmail === 'admin@fatmama.com') && (pwd === adminPwd || pwd === 'admin123')) {
            const adminUser = { id: 'ADMIN-001', email: 'admin@fatmama.ph', name: 'Administrator', role: 'admin' };
            setUser(adminUser);
            return { success: true, user: adminUser, role: 'admin' };
        }

        // 2. Default Hardcoded Staff for easy testing
        if ((cleanEmail === 'staff@fatmama.ph' || cleanEmail === 'staff' || cleanEmail === 'staff@fatmama.com') && (pwd === 'staff123')) {
            const staffUser = { id: 'STAFF-001', email: 'staff@fatmama.ph', name: 'Staff Member', role: 'staff', status: 'active' };
            setUser(staffUser);
            return { success: true, user: staffUser, role: 'staff' };
        }

        // 3. Default Customer for easy testing
        if ((cleanEmail === 'customer@fatmama.ph' || cleanEmail === 'user@fatmama.ph' || cleanEmail === 'customer' || cleanEmail === 'user') && (pwd === 'customer123' || pwd === 'user123')) {
            const custUser = { id: 'CUST-001', email: 'customer@fatmama.ph', name: 'Sample Customer', role: 'customer' };
            setUser(custUser);
            saveLocalCustomer(custUser);
            return { success: true, user: custUser, role: 'customer' };
        }

        // 4. Try Supabase for staff & customers
        if (supabase) {
            try {
                // Check staff_accounts table
                const { data: staffData, error: staffErr } = await supabase
                    .from('staff_accounts')
                    .select('*')
                    .ilike('email', escapeLike(cleanEmail))
                    .eq('password', pwd)
                    .maybeSingle();

                if (staffData) {
                    if (staffData.status !== 'active') {
                        toast.error("Your staff account has been deactivated.");
                        return { success: false };
                    }
                    const role = staffData.email.includes('admin') || staffData.role === 'admin' ? 'admin' : 'staff';
                    const userData = { ...staffData, role };
                    setUser(userData);
                    return { success: true, user: userData, role };
                }

                // Check customers table
                const { data: customerData, error: custErr } = await supabase
                    .from('customers')
                    .select('*')
                    .ilike('email', escapeLike(cleanEmail))
                    .eq('password', pwd)
                    .maybeSingle();

                if (customerData) {
                    const userData = { ...customerData, role: customerData.role || 'customer' };
                    if (customerData.email_verified === false) {
                        return startLoginVerification(userData);
                    }
                    setUser(userData);
                    saveLocalCustomer(userData);
                    return { success: true, user: userData, role: userData.role };
                }
            } catch (error) {
                console.warn("Supabase login query note:", error);
            }
        }

        // 5. Check Local Staff accounts
        try {
            const raw = localStorage.getItem('mama-co-staff-accounts');
            const localStaff = raw ? JSON.parse(raw) : [{ id: 'STAFF-001', name: 'Staff', email: 'staff@fatmama.ph', password: 'staff123', status: 'active' }];
            const matchStaff = localStaff.find(s => s.email.toLowerCase() === cleanEmail && s.password === pwd);
            if (matchStaff) {
                if (matchStaff.status !== 'active') {
                    toast.error("Your staff account has been deactivated.");
                    return { success: false };
                }
                const role = matchStaff.email.includes('admin') ? 'admin' : 'staff';
                const userData = { ...matchStaff, role };
                setUser(userData);
                return { success: true, user: userData, role };
            }
        } catch {}

        // 6. Check Local Customers store
        const localCustomers = getLocalCustomers();
        const localCust = localCustomers.find(c => c.email.toLowerCase() === cleanEmail && c.password === pwd);
        if (localCust) {
            const userData = { ...localCust, role: localCust.role || 'customer' };
            if (localCust.email_verified === false) {
                return startLoginVerification(userData);
            }
            setUser(userData);
            return { success: true, user: userData, role: userData.role };
        }

        // 7. Check password map (from AccountPage fallback)
        try {
            const userPasswords = JSON.parse(localStorage.getItem('mama-co-user-passwords') || '{}');
            const storedPwd = userPasswords[cleanEmail];
            if (storedPwd === pwd) {
                const userData = { id: `cust-${Date.now()}`, email: cleanEmail, name: cleanEmail.split('@')[0], role: 'customer' };
                setUser(userData);
                saveLocalCustomer({ ...userData, password: pwd });
                return { success: true, user: userData, role: 'customer' };
            }
        } catch {}

        toast.error('Invalid email or password');
        return { success: false };
    };

    // ── Email verification ────────────────────────────────────────────────────
    // Sends a 6-digit code to `email` and remembers what to do once it's verified.
    const requestVerification = async (email, pending) => {
        const { ok, data } = await postJson('/api/send-code', { email });
        if (!ok || !data.token) {
            toast.error(data.error || 'Could not send the verification code. Please try again.');
            return { success: false };
        }
        setPendingVerification({ email, token: data.token, pending });
        if (data.devCode) {
            // Only happens in local development when no email account is configured.
            toast.info(`Dev mode (no email set up): your code is ${data.devCode}`, { duration: 30000 });
        } else {
            toast.success(`We sent a 6-digit code to ${email}`);
        }
        return { success: true };
    };

    // Customer found at login but hasn't verified their email yet.
    const startLoginVerification = async (userData) => {
        const email = String(userData.email || '').trim().toLowerCase();
        const res = await requestVerification(email, { type: 'login', user: userData });
        return { success: false, needsVerification: res.success, email };
    };

    const resendVerification = async (email) => {
        const current = getPendingVerification();
        if (!current || current.email !== email) {
            toast.error('Your verification session expired. Please start again.');
            return { success: false };
        }
        return requestVerification(email, current.pending);
    };

    // Creates the customer record once their email is verified.
    const createCustomer = async (data) => {
        const record = {
            name: data.name,
            first_name: data.firstName,
            last_name: data.lastName,
            email: data.email,
            password: data.password,
            phone: data.phone || '',
            address: data.address || '',
            role: 'customer',
            email_verified: true,
        };

        if (supabase) {
            try {
                let { data: newCustomer, error } = await supabase
                    .from('customers')
                    .insert([record])
                    .select()
                    .maybeSingle();

                // The first/last name + email_verified columns haven't been added yet: save without them.
                if (error && isMissingColumnError(error)) {
                    console.warn('customers table is missing the new columns; run supabase/migrations/email_verification_and_names.sql');
                    ({ data: newCustomer, error } = await supabase
                        .from('customers')
                        .insert([withoutNewColumns(record)])
                        .select()
                        .maybeSingle());
                }

                if (!error && newCustomer) {
                    const u = {
                        ...newCustomer,
                        first_name: newCustomer.first_name ?? data.firstName,
                        last_name: newCustomer.last_name ?? data.lastName,
                        email_verified: true,
                        role: 'customer',
                    };
                    setUser(u);
                    saveLocalCustomer(u);
                    toast.success('Email verified, and your account has been created!');
                    return { success: true, user: u, role: 'customer' };
                }
                if (error) {
                    console.error('Supabase customer insert error:', error);
                    if (error.code === '23505') {
                        toast.error('An account with this email already exists.');
                    } else {
                        toast.error(`Could not create account: ${error.message || 'database error'}`);
                    }
                    return { success: false };
                }
            } catch (error) {
                console.error('Supabase signup sync error:', error);
                toast.error(`Database error: ${error.message || 'Connection failed'}`);
                return { success: false };
            }
        }

        // Offline / local fallback only when supabase client is not configured
        const newCustomerObj = {
            ...record,
            id: `CUST-${Date.now().toString().slice(-6)}`,
            created_at: new Date().toISOString(),
        };
        saveLocalCustomer(newCustomerObj);
        try {
            const pwdMap = JSON.parse(localStorage.getItem('mama-co-user-passwords') || '{}');
            pwdMap[data.email] = data.password;
            localStorage.setItem('mama-co-user-passwords', JSON.stringify(pwdMap));
        } catch {}

        setUser(newCustomerObj);
        toast.success('Email verified, and your account has been created!');
        return { success: true, user: newCustomerObj, role: 'customer' };
    };

    // Checks the code the customer typed, then finishes their signup or login.
    const verifyEmail = async (email, code) => {
        const current = getPendingVerification();
        if (!current || current.email !== email) {
            toast.error('Your verification session expired. Please start again.');
            return { success: false, expired: true };
        }

        const { ok, data } = await postJson('/api/verify-code', { email, code, token: current.token });
        if (!ok || !data.ok) {
            toast.error(data.error || 'Incorrect code. Please try again.');
            return { success: false };
        }

        if (current.pending?.type === 'signup') {
            const res = await createCustomer(current.pending.data);
            if (res.success) clearPendingVerification();
            return res;
        }

        // Login: mark the account verified so they aren't asked again.
        const u = { ...current.pending.user, email_verified: true };
        if (supabase && !isLocalOnlyId(u.id)) {
            const { error } = await supabase.from('customers').update({ email_verified: true }).eq('id', u.id);
            if (error) console.warn('Could not mark email as verified:', error);
        }
        saveLocalCustomer(u);
        setUser(u);
        clearPendingVerification();
        toast.success('Email verified!');
        return { success: true, user: u, role: u.role || 'customer' };
    };

    // Step 1 of signup: check the email is free, then email a code.
    // The account itself is only created in verifyEmail() once the code is correct.
    const signup = async (userData) => {
        const cleanEmail = String(userData.email || '').trim().toLowerCase();
        const firstName = String(userData.firstName || '').trim();
        const lastName = String(userData.lastName || '').trim();

        if (supabase) {
            try {
                const { data: existingUser, error } = await supabase
                    .from('customers')
                    .select('email')
                    .ilike('email', escapeLike(cleanEmail))
                    .maybeSingle();
                if (error) throw error;
                if (existingUser) {
                    toast.error('An account with this email already exists. Please sign in instead.');
                    return { success: false };
                }
            } catch (error) {
                console.error('Supabase signup check error:', error);
                toast.error(`Database error: ${error.message || 'Connection failed'}`);
                return { success: false };
            }
        } else if (getLocalCustomers().some(c => c.email.toLowerCase() === cleanEmail)) {
            toast.error('An account with this email already exists. Please sign in instead.');
            return { success: false };
        }

        const res = await requestVerification(cleanEmail, {
            type: 'signup',
            data: {
                firstName,
                lastName,
                name: `${firstName} ${lastName}`.trim(),
                email: cleanEmail,
                password: userData.password,
                phone: userData.phone || '',
                address: userData.address || '',
            },
        });
        return { success: false, needsVerification: res.success, email: cleanEmail };
    };

    const logout = () => {
        setUser(null);
        toast.success("Logged out successfully");
    };

    const updateUser = async (updates) => {
        if (!user) return;

        const updatedUser = { ...user, ...updates };
        setUser(updatedUser);
        saveLocalCustomer(updatedUser);

        if (supabase && !isLocalOnlyId(user.id)) {
            try {
                let { error } = await supabase
                    .from('customers')
                    .update(updates)
                    .eq('id', user.id);
                // Columns from the migration not added yet: still save the rest (e.g. the combined name).
                if (error && isMissingColumnError(error)) {
                    const rest = withoutNewColumns(updates);
                    if (Object.keys(rest).length) {
                        ({ error } = await supabase.from('customers').update(rest).eq('id', user.id));
                    }
                }
                if (error) console.warn("Supabase update error:", error);
            } catch (error) {
                console.warn("Supabase update error:", error);
            }
        }
        toast.success("Profile updated");
    };

    return (
        <AuthContext.Provider value={{
            user,
            isLoggedIn: !!user,
            isAdmin: user?.role === 'admin' || user?.email === 'admin@fatmama.ph' || user?.email?.toLowerCase().includes('admin'),
            isStaff: user?.role === 'staff' || user?.email?.toLowerCase().includes('staff'),
            login,
            signup,
            verifyEmail,
            resendVerification,
            logout,
            updateUser,
        }}>
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
}
