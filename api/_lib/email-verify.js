// Email verification codes for sign-up / login.
//
// Stateless: the server never stores codes. When a code is sent, the client
// receives a token "<expiry>.<signature>" where the signature is an HMAC of
// (email, code, expiry) keyed with a server-only secret. To verify, the client
// sends back email + code + token and the server recomputes the HMAC.
//
// Emails go out over SMTP, so they reach any inbox provider (Gmail, Outlook,
// Yahoo, school mail...). Configure with environment variables:
//   SMTP_USER, SMTP_PASS        required (e.g. Gmail address + App Password)
//   SMTP_HOST, SMTP_PORT        optional, default smtp.gmail.com:465
//   SMTP_FROM                   optional, e.g. "Mama & Co. <you@gmail.com>"
//   EMAIL_CODE_SECRET           recommended, any long random string
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { readSecret } from './cake-ai.js';

const CODE_TTL_MS = 10 * 60 * 1000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isProd = process.env.NODE_ENV === 'production';

// Only used in local dev when no secret is configured (single long-lived process).
const devSecret = crypto.randomBytes(32).toString('hex');

function getSmtpConfig() {
  const user = readSecret('SMTP_USER');
  const host = readSecret('SMTP_HOST') || 'smtp.gmail.com';
  // Google shows App Passwords as "abcd efgh ijkl mnop"; the spaces aren't part of it.
  let pass = readSecret('SMTP_PASS');
  if (host.includes('gmail')) pass = pass.replace(/\s+/g, '');
  if (!user || !pass) return null;
  const port = Number(readSecret('SMTP_PORT')) || 465;
  const from = readSecret('SMTP_FROM') || `Mama & Co. <${user}>`;
  return { host, port, secure: port === 465, auth: { user, pass }, from };
}

function getSecret() {
  const configured = readSecret('EMAIL_CODE_SECRET');
  if (configured) return configured;
  const pass = readSecret('SMTP_PASS');
  if (pass) return crypto.createHash('sha256').update(`mama-co-email-code:${pass}`).digest('hex');
  return devSecret;
}

const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

function sign(email, code, exp) {
  return crypto.createHmac('sha256', getSecret()).update(`${email}|${code}|${exp}`).digest('hex');
}

function buildEmail(code) {
  const text = [
    `Your Mama & Co. verification code is ${code}.`,
    '',
    'Enter this code on the verification page to continue. It expires in 10 minutes.',
    "If you didn't request this, you can ignore this email.",
  ].join('\n');

  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f9fafb;font-family:Arial,Helvetica,sans-serif;color:#111827">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:8px;padding:32px">
    <tr><td>
      <h1 style="margin:0 0 8px;font-size:22px;color:#B8923A">Mama &amp; Co.</h1>
      <p style="margin:0 0 24px;font-size:15px">Use this code to verify your email address:</p>
      <p style="margin:0 0 24px;font-size:34px;font-weight:bold;letter-spacing:8px;text-align:center;background:#FBF6EA;border-radius:6px;padding:16px">${code}</p>
      <p style="margin:0 0 8px;font-size:13px;color:#4b5563">This code expires in 10 minutes.</p>
      <p style="margin:0;font-size:13px;color:#4b5563">If you didn't request this, you can ignore this email.</p>
    </td></tr>
  </table>
</body></html>`;

  return { text, html };
}

// Returns { status, data } like the cake-ai helpers.
export async function sendVerificationCode(body) {
  const email = normalizeEmail(body?.email);
  if (!EMAIL_RE.test(email)) {
    return { status: 400, data: { error: 'Please enter a valid email address.' } };
  }

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const exp = Date.now() + CODE_TTL_MS;
  const token = `${exp}.${sign(email, code, exp)}`;

  const smtp = getSmtpConfig();
  if (!smtp) {
    if (!isProd) {
      // Local testing without an email account: hand the code back so it can be shown on screen.
      console.warn(`[email-verify] SMTP not configured; dev code for ${email}: ${code}`);
      return { status: 200, data: { token, devCode: code } };
    }
    return {
      status: 503,
      data: { error: 'Email sending is not set up yet. Please contact the store or try again later.' },
    };
  }

  const { text, html } = buildEmail(code);
  try {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: smtp.auth,
    });
    await transporter.sendMail({
      from: smtp.from,
      to: email,
      subject: `${code} is your Mama & Co. verification code`,
      text,
      html,
    });
  } catch (err) {
    console.error('[email-verify] sendMail failed:', err?.message || err);
    return {
      status: 502,
      data: { error: 'We could not send the verification email. Please check the address and try again.' },
    };
  }

  return { status: 200, data: { token } };
}

export function checkVerificationCode(body) {
  const email = normalizeEmail(body?.email);
  const code = String(body?.code || '').trim();
  const [expStr, sig] = String(body?.token || '').split('.');
  const exp = Number(expStr);

  if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(code) || !exp || !sig) {
    return { status: 400, data: { ok: false, error: 'Invalid verification request.' } };
  }
  if (Date.now() > exp) {
    return { status: 400, data: { ok: false, error: 'This code has expired. Please request a new one.' } };
  }

  const expected = Buffer.from(sign(email, code, exp), 'hex');
  const given = Buffer.from(sig, 'hex');
  const ok = given.length === expected.length && crypto.timingSafeEqual(given, expected);
  if (!ok) {
    return { status: 400, data: { ok: false, error: 'Incorrect code. Please try again.' } };
  }
  return { status: 200, data: { ok: true } };
}
