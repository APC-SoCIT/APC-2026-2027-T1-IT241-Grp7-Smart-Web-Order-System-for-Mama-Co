import { readJsonBody, sendJson } from './_lib/cake-ai.js';
import { sendVerificationCode } from './_lib/email-verify.js';

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const result = await sendVerificationCode(body);
    sendJson(res, result.status, result.data);
  } catch (err) {
    console.error('Send Code Error:', err);
    if (err instanceof SyntaxError) {
      sendJson(res, 400, { error: 'Invalid JSON request body.' });
      return;
    }
    sendJson(res, 500, { error: 'Could not send verification code.' });
  }
}
