import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams, Navigate } from 'react-router';
import { MailCheck, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import { useAuth, getPendingVerification } from '../context/AuthContext';
import { usePrivacy } from '../context/PrivacyContext';
import { useSubmitLock } from '../hooks/useSubmitLock';
import { toast } from 'sonner';

const RESEND_COOLDOWN = 60;
const POLL_INTERVAL_MS = 4000;

// When the customer clicks the link in the email, Supabase sends them here with
// details in the URL hash (#access_token=...&type=signup, or #error=...).
function readLinkResult() {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (hash.get('error') || hash.get('error_code')) {
        return { kind: 'error', message: hash.get('error_description') || 'This confirmation link is invalid or has expired.' };
    }
    if (hash.get('access_token') || ['signup', 'email', 'magiclink'].includes(hash.get('type'))) {
        return { kind: 'confirmed' };
    }
    return null;
}

export default function VerifyEmail() {
    const [searchParams] = useSearchParams();
    const email = (searchParams.get('email') || '').trim().toLowerCase();
    const redirect = searchParams.get('redirect');
    const redirectTo = redirect ? `/${redirect.replace(/^\/+/, '')}` : '/';
    const backToAccount = redirect ? `/account?${new URLSearchParams({ redirect })}` : '/account';

    // Set by signup()/login() in AuthContext right before sending the customer here.
    const [pending] = useState(() => getPendingVerification());
    const [linkResult] = useState(() => readLinkResult());
    const isLogin = pending?.pending?.type === 'login';
    const hasPending = !!(email && pending && pending.email === email);

    const [code, setCode] = useState('');
    const [cooldown, setCooldown] = useState(RESEND_COOLDOWN);
    const navigate = useNavigate();
    const { verifyEmail, checkEmailConfirmed, resendVerification } = useAuth();
    const { hasConsented, setShowConsentModal } = usePrivacy();
    const done = useRef(false);
    const checking = useRef(false);

    const onVerified = () => {
        done.current = true;
        navigate(redirectTo, { replace: true });
        if (!hasConsented) {
            setTimeout(() => setShowConsentModal(true), 500);
        }
    };

    useEffect(() => {
        if (cooldown <= 0) return;
        const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
        return () => clearTimeout(t);
    }, [cooldown]);

    // Keep checking in the background whether the link in the email has been clicked.
    const pollOnce = async () => {
        if (done.current || checking.current) return null;
        checking.current = true;
        try {
            const res = await checkEmailConfirmed(email);
            if (res.success) onVerified();
            else if (res.expired) navigate(backToAccount, { replace: true });
            return res;
        } finally {
            checking.current = false;
        }
    };

    useEffect(() => {
        if (!hasPending) return;
        const id = setInterval(pollOnce, POLL_INTERVAL_MS);
        return () => clearInterval(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hasPending, email]);

    const [handleVerifyCode, verifying] = useSubmitLock(async () => {
        if (code.length < 6 || done.current) return;
        const res = await verifyEmail(email, code);
        if (res.success) {
            onVerified();
        } else if (res.expired) {
            navigate(backToAccount, { replace: true });
        } else if (!res.busy) {
            setCode('');
        }
    });

    const [handleCheckNow, checkingNow] = useSubmitLock(async () => {
        const res = await pollOnce();
        if (res && res.waiting) {
            toast.info("Not confirmed yet. Open the email and click the confirmation link, then try again.");
        }
    });

    const [handleResend, resending] = useSubmitLock(async () => {
        const res = await resendVerification(email);
        if (res.success) setCooldown(RESEND_COOLDOWN);
    });

    // Opened from the link in the email (usually a new tab, without the signup details).
    if (!hasPending && linkResult) {
        const ok = linkResult.kind === 'confirmed';
        return (<div className="min-h-screen flex items-center justify-center py-12 px-4 bg-gray-50">
          <div className="max-w-md w-full bg-white p-5 sm:p-8 rounded-lg shadow-md text-center space-y-4">
            <div className="flex justify-center">
              <div className={`${ok ? 'bg-green-600' : 'bg-red-500'} p-3 rounded-full`}>
                {ok ? <CheckCircle2 className="w-8 h-8 text-white"/> : <AlertTriangle className="w-8 h-8 text-white"/>}
              </div>
            </div>
            <h2 className="text-3xl font-bold">{ok ? 'Email Confirmed!' : 'Link Not Valid'}</h2>
            <p className="text-gray-600">
              {ok
                ? 'Go back to the tab where you signed up. It will continue automatically in a few seconds. You can close this tab.'
                : `${linkResult.message} Go back to the tab where you signed up and press "Resend email".`}
            </p>
            <Link to="/account" className="inline-block text-sm text-[#D4A843] font-medium hover:underline">
              Go to Sign In
            </Link>
          </div>
        </div>);
    }

    // Nothing waiting to be verified (page opened directly, or the tab was reopened).
    if (!hasPending) return <Navigate to={backToAccount} replace />;

    return (<div className="min-h-screen flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8 bg-gray-50">
      <div className="max-w-md w-full space-y-8">
        <div className="text-center">
          <div className="flex justify-center mb-4">
            <div className="bg-[#D4A843] p-3 rounded-full">
              <MailCheck className="w-8 h-8 text-white"/>
            </div>
          </div>
          <h2 className="text-3xl sm:text-4xl font-bold mb-2">Check Your Email</h2>
          <p className="text-gray-600">
            We sent a confirmation email to <span className="font-semibold text-gray-900 break-all">{email}</span>.
            {isLogin ? ' Confirm it to finish signing in.' : ' Confirm it to create your account.'}
          </p>
        </div>

        <div className="bg-white p-5 sm:p-8 rounded-lg shadow-md space-y-6">
          <div className="flex items-start gap-3 text-sm text-gray-700 bg-[#FBF6EA] rounded-md p-4">
            <Loader2 className="w-5 h-5 text-[#B8923A] animate-spin shrink-0 mt-0.5"/>
            <p>
              <span className="font-semibold">Open the email and click the confirmation link.</span>{' '}
              Keep this page open. It continues automatically once you've confirmed.
            </p>
          </div>

          <button type="button" onClick={handleCheckNow} disabled={checkingNow} className="w-full bg-[#D4A843] hover:bg-[#B8923A] text-white py-3 rounded-md transition-colors font-medium disabled:opacity-50">
            {checkingNow ? 'Checking...' : "I've confirmed, continue"}
          </button>

          <form onSubmit={handleVerifyCode} className="pt-4 border-t border-gray-100 space-y-3">
            <label htmlFor="code" className="block text-sm text-gray-600 text-center">
              Does your email show a code instead? Enter it here:
            </label>
            <div className="flex gap-2">
              <input id="code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" className="flex-1 min-w-0 px-4 py-2 border border-gray-300 rounded-md text-center text-lg tracking-[0.3em] focus:ring-2 focus:ring-[#D4A843] focus:border-transparent outline-none"/>
              <button type="submit" disabled={verifying || code.length < 6} className="px-4 py-2 border border-[#D4A843] text-[#B8923A] rounded-md font-medium hover:bg-[#FBF6EA] disabled:opacity-50">
                {verifying ? 'Verifying...' : 'Verify'}
              </button>
            </div>
          </form>

          <div className="text-center text-sm text-gray-600">
            Didn't get the email? Check your Spam or Junk folder, or{' '}
            <button type="button" onClick={handleResend} disabled={resending || cooldown > 0} className="font-medium text-[#D4A843] hover:underline disabled:text-gray-400 disabled:no-underline disabled:cursor-not-allowed">
              {cooldown > 0 ? `resend email in ${cooldown}s` : resending ? 'sending...' : 'resend email'}
            </button>
          </div>
        </div>

        <div className="text-center">
          <Link to={backToAccount} className="text-sm text-gray-600 hover:text-gray-900">
            ← Use a different email
          </Link>
        </div>
      </div>
    </div>);
}
