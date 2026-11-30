import { createContext, useContext, useState, useEffect, useRef } from 'react';
import { supabase, authClient } from '../../lib/supabase';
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

// ── Email verification (Supabase Auth) ──────────────────────────────────────
// Supabase Auth sends the confirmation email. While the customer confirms it,
// we remember what to do once it's verified: create the account (signup) or
// finish logging in (login). The customer's password is kept so this tab can
// detect the confirmation (signing in only works after the email is confirmed).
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

const verifyRedirectUrl = () => `${window.location.origin}/verify-email`;

// Turns Supabase Auth errors into messages a customer can act on.
function describeAuthError(error) {
    const code = error?.code || '';
    const msg = error?.message || '';
    if (code === 'email_address_not_authorized' || /not authorized/i.test(msg)) {
        return "We can't send a confirmation email to this address yet. (The store's free email service only delivers to its team members.) Please use a different email or contact the store.";
    }
    if (code === 'over_email_send_rate_limit' || error?.status === 429 || /rate limit/i.test(msg)) {
        return 'Too many confirmation emails were sent recently. Please wait a while and try again.';
    }
    if (code === 'email_address_invalid' || /invalid/i.test(msg) && /email/i.test(msg)) {
        return 'This email address looks invalid. Please check it and try again.';
    }
    if (code === 'weak_password' || /password/i.test(msg) && /(weak|at least|characters)/i.test(msg)) {
        return 'Your password is too weak for email verification. Please use at least 6 characters.';
    }
    if (code === 'otp_expired' || /expired/i.test(msg)) {
        return 'This code has expired. Please request a new one.';
    }
    return msg || 'Something went wrong with email verification. Please try again.';
}

// True once the customer has clicked the confirmation link (or entered the code).
async function isEmailConfirmedInAuth(email, password) {
    const { error } = await authClient.auth.signInWithPassword({ email, password });
    if (!error) {
        await authClient.auth.signOut().catch(() => {});
        return { confirmed: true };
    }
    return { confirmed: false, error };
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
                        return startLoginVerification(userData, pwd);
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
                return startLoginVerification(userData, pwd);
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

    // ── Email verification (Supabase Auth) ────────────────────────────────────
    // Asks Supabase to email a confirmation to `email`.
    // Returns { success: true } when an email was sent, or
    // { success: true, alreadyConfirmed: true, current } when the address was confirmed before.
    const requestVerification = async (email, password, pending) => {
        const current = { email, password, pending };
        try {
            const { data, error } = await authClient.auth.signUp({
                email,
                password,
                options: { emailRedirectTo: verifyRedirectUrl() },
            });

            const alreadyInAuth =
                (error && (error.code === 'user_already_exists' || /already registered/i.test(error.message || ''))) ||
                (!error && data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0);

            if (error && !alreadyInAuth) {
                toast.error(describeAuthError(error));
                return { success: false };
            }

            if (!alreadyInAuth) {
                if (data?.session) {
                    // Project auto-confirms emails: nothing to wait for.
                    await authClient.auth.signOut().catch(() => {});
                    return { success: true, alreadyConfirmed: true, current };
                }
                setPendingVerification(current);
                toast.success(`We sent a confirmation email to ${email}`);
                return { success: true };
            }

            // This email went through verification before: confirmed already, or still waiting?
            const check = await isEmailConfirmedInAuth(email, password);
            if (check.confirmed) return { success: true, alreadyConfirmed: true, current };
            if (check.error?.code === 'email_not_confirmed' || /not confirmed/i.test(check.error?.message || '')) {
                const { error: resendError } = await authClient.auth.resend({
                    type: 'signup',
                    email,
                    options: { emailRedirectTo: verifyRedirectUrl() },
                });
                if (resendError) {
                    toast.error(describeAuthError(resendError));
                    return { success: false };
                }
                setPendingVerification(current);
                toast.success(`We sent a confirmation email to ${email}`);
                return { success: true };
            }
            toast.error('This email was verified before with a different password. Please use that password, or contact the store.');
            return { success: false };
        } catch (err) {
            console.error('Email verification request failed:', err);
            toast.error('Could not reach the email service. Please check your connection and try again.');
            return { success: false };
        }
    };

    // Customer found at login but hasn't verified their email yet.
    const startLoginVerification = async (userData, password) => {
        const email = String(userData.email || '').trim().toLowerCase();
        const res = await requestVerification(email, password, { type: 'login', user: userData });
        if (res.alreadyConfirmed) return finishVerification(res.current);
        return { success: false, needsVerification: res.success, email };
    };

    const resendVerification = async (email) => {
        const current = getPendingVerification();
        if (!current || current.email !== email) {
            toast.error('Your verification session expired. Please start again.');
            return { success: false };
        }
        try {
            const { error } = await authClient.auth.resend({
                type: 'signup',
                email,
                options: { emailRedirectTo: verifyRedirectUrl() },
            });
            if (error) {
                toast.error(describeAuthError(error));
                return { success: false };
            }
            toast.success(`We sent another confirmation email to ${email}`);
            return { success: true };
        } catch {
            toast.error('Could not reach the email service. Please try again.');
            return { success: false };
        }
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
                    toast.success('Email verified, and your account has been created!', { id: 'auth-login' });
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
        toast.success('Email verified, and your account has been created!', { id: 'auth-login' });
        return { success: true, user: newCustomerObj, role: 'customer' };
    };

    // Email is confirmed: create the account (signup) or finish logging in (login).
    const finishingRef = useRef(false);
    const finishVerification = async (current) => {
        if (finishingRef.current) return { success: false, busy: true };
        finishingRef.current = true;
        try {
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
            toast.dismiss('auth-logout');
            toast.success('Email verified! Welcome back.', { id: 'auth-login' });
            return { success: true, user: u, role: u.role || 'customer' };
        } finally {
            finishingRef.current = false;
        }
    };

    // Called repeatedly by the verify page: has the customer clicked the link in the email yet?
    // Silent (no toasts) while still waiting.
    const checkEmailConfirmed = async (email) => {
        const current = getPendingVerification();
        if (!current || current.email !== email) return { success: false, expired: true };
        try {
            const check = await isEmailConfirmedInAuth(current.email, current.password);
            if (!check.confirmed) return { success: false, waiting: true };
        } catch {
            return { success: false, waiting: true };
        }
        return finishVerification(current);
    };

    // The customer typed the code from the email (only shown if the Supabase email template includes {{ .Token }}).
    const verifyEmail = async (email, code) => {
        const current = getPendingVerification();
        if (!current || current.email !== email) {
            toast.error('Your verification session expired. Please start again.');
            return { success: false, expired: true };
        }
        try {
            const { error } = await authClient.auth.verifyOtp({ email, token: code, type: 'signup' });
            if (error) {
                // The link may have been clicked already, which makes the code unusable; check that first.
                const check = await isEmailConfirmedInAuth(current.email, current.password);
                if (!check.confirmed) {
                    toast.error(/expired/i.test(error.message || '') || error.code === 'otp_expired'
                        ? 'This code is incorrect or has expired. Please check the latest email or resend.'
                        : describeAuthError(error));
                    return { success: false };
                }
            } else {
                await authClient.auth.signOut().catch(() => {});
            }
        } catch {
            toast.error('Could not reach the email service. Please try again.');
            return { success: false };
        }
        return finishVerification(current);
    };

    // Step 1 of signup: check the email is free, then send the confirmation email.
    // The account itself is only created once the email is confirmed (finishVerification).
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

        const res = await requestVerification(cleanEmail, userData.password, {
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
        // Email was confirmed in an earlier attempt: create the account right away.
        if (res.alreadyConfirmed) return finishVerification(res.current);
        return { success: false, needsVerification: res.success, email: cleanEmail };
    };

    // The only "logged out" pop-up in the app (layouts must not show their own).
    const logout = () => {
        setUser(null);
        toast.dismiss('auth-login');
        toast.success("Logged out successfully", { id: 'auth-logout' });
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
            checkEmailConfirmed,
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
