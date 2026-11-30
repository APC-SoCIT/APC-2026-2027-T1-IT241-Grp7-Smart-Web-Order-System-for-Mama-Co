import type { IncomingMessage, ServerResponse } from 'node:http';
import { GoogleGenAI, Type } from '@google/genai';

export interface ApiRequest extends IncomingMessage {
  body?: unknown;
}

export type ApiResponse = ServerResponse;

export interface DetectedDetail {
  id: string;
  label: string;
  box_2d: [number, number, number, number];
}

export interface CakeAnalysisResponse {
  icingType: 'Fondant' | 'Soft Icing';
  cakeType: 'Bento' | '1 Tier' | 'Square' | 'Rectangle' | 'Slab Cake';
  flavor: 'Chocolate' | 'Ube' | 'Vanilla' | 'Mocha';
  suggestedBasePrice: number;
  summary: string;
  originalAppearance: string;
  details: DetectedDetail[];
}

export interface GenerateRequestBody {
  imageBase64?: string;
  mimeType?: string;
  outputWidth?: number;
  outputHeight?: number;
  icingType?: string | null;
  flavor?: string | null;
  size?: string | null;
  layers?: number | null;
  colorName?: string | null;
  topper?: string | null;
  cakeText?: string;
  cakeTextPosition?: 'top' | 'center' | 'bottom';
  detailEdits?: Array<{ label: string; edit: string }>;
  instructions?: string;
}

export const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export function sendJson(res: ApiResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export async function readJsonBody<T = Record<string, unknown>>(req: ApiRequest): Promise<T> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body as T;
  }
  if (typeof req.body === 'string') {
    return (req.body.trim() ? JSON.parse(req.body) : {}) as T;
  }
  if (Buffer.isBuffer(req.body)) {
    const str = req.body.toString('utf8');
    return (str.trim() ? JSON.parse(str) : {}) as T;
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {} as T;
  return JSON.parse(raw) as T;
}

export function readSecret(name: string): string {
  const raw = process.env[name];
  if (!raw) return '';
  let trimmed = raw.trim();
  if (trimmed.startsWith(`${name}=`)) {
    trimmed = trimmed.slice(name.length + 1).trim();
  }
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  const lower = trimmed.toLowerCase();
  if (
    !trimmed ||
    trimmed.includes('...') ||
    lower.includes('your ') ||
    lower.includes('placeholder')
  ) {
    return '';
  }
  return trimmed;
}

function getGeminiClient(apiKey: string, vertexai = false): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    ...(vertexai ? { vertexai: true } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Gemini rejects request deadlines under 10 s, so per-call time limits are enforced here instead.
function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

// Fast, reliable model first; the bigger one is a fallback (it often answers 503 "high demand").
const GEMINI_VISION_MODELS = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'];

// Cloudflare Workers AI image-editing model. Only one: an aborted request is still billed, so a
// short timeout + fallback model could charge 2-3 images for one click. (flux-2-klein-4b hangs.)
const CF_IMAGE_MODELS: Array<{ model: string; timeoutMs: number }> = [
  { model: '@cf/black-forest-labs/flux-2-dev', timeoutMs: 50_000 },
];
// Whole generate request (Gemini prompt + image) must finish before Vercel's 60 s limit.
const TOTAL_BUDGET_MS = 55_000;

export function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Gemini request failed');
  if (raw.includes('API_KEY_INVALID') || raw.includes('API key not valid')) {
    return 'Your GEMINI_API_KEY is not valid. Please check or update GEMINI_API_KEY in Settings > Secrets or Vercel Environment Variables.';
  }
  if (raw.includes('PERMISSION_DENIED')) {
    return 'Gemini API permission denied. Please check your GEMINI_API_KEY in Settings > Secrets or Vercel Environment Variables.';
  }
  if (raw.includes('RESOURCE_EXHAUSTED')) {
    return 'Gemini API quota exceeded. Please check your plan or key.';
  }
  return raw;
}

function stripDataUrlPrefix(input: string): string {
  return input.includes(',') ? input.split(',')[1] : input;
}

function clampCoord(val: unknown): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(1000, Math.round(num)));
}

function clampDimension(val: unknown, fallback = 768): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.max(256, Math.min(1024, Math.round(num)));
  return Math.round(clamped / 16) * 16;
}

function sanitizeAnalysis(raw: Partial<CakeAnalysisResponse>): CakeAnalysisResponse {
  const validIcing = raw.icingType === 'Fondant' ? 'Fondant' : 'Soft Icing';
  const validTypes = ['Bento', '1 Tier', 'Square', 'Rectangle', 'Slab Cake'] as const;
  const cakeType = validTypes.includes(raw.cakeType as (typeof validTypes)[number])
    ? (raw.cakeType as CakeAnalysisResponse['cakeType'])
    : '1 Tier';
  const validFlavors = ['Chocolate', 'Ube', 'Vanilla', 'Mocha'] as const;
  const flavor = validFlavors.includes(raw.flavor as (typeof validFlavors)[number])
    ? (raw.flavor as CakeAnalysisResponse['flavor'])
    : 'Chocolate';

  const details: DetectedDetail[] = Array.isArray(raw.details)
    ? raw.details.slice(0, 6).map((d, idx) => {
        const box = Array.isArray(d?.box_2d) ? d.box_2d : [150, 150, 850, 850];
        const ymin = clampCoord(box[0]);
        const xmin = clampCoord(box[1]);
        const ymax = Math.max(ymin + 20, clampCoord(box[2]));
        const xmax = Math.max(xmin + 20, clampCoord(box[3]));
        return {
          id: String(d?.id || idx + 1),
          label: String(d?.label || `Cake Detail ${idx + 1}`).slice(0, 80),
          box_2d: [
            ymin,
            xmin,
            Math.min(1000, ymax),
            Math.min(1000, xmax),
          ],
        };
      })
    : [];

  return {
    icingType: validIcing,
    cakeType,
    flavor,
    suggestedBasePrice:
      typeof raw.suggestedBasePrice === 'number' && Number.isFinite(raw.suggestedBasePrice)
        ? Math.max(450, Math.min(10000, Math.round(raw.suggestedBasePrice)))
        : 650,
    summary: String(raw.summary || 'Custom cake ready for editing.').slice(0, 280),
    originalAppearance: String(raw.originalAppearance || '').slice(0, 600),
    details,
  };
}

export async function analyzeCakePayload(body: {
  imageBase64?: unknown;
  mimeType?: unknown;
}): Promise<{ status: number; data: unknown }> {
  const apiKey = readSecret('GEMINI_API_KEY') || readSecret('API_KEY');
  if (!apiKey) {
    return {
      status: 500,
      data: {
        error:
          'Missing or placeholder GEMINI_API_KEY. Please add GEMINI_API_KEY in Settings > Secrets or Vercel Environment Variables.',
      },
    };
  }

  const { imageBase64, mimeType } = body || {};
  if (typeof imageBase64 !== 'string' || !imageBase64.trim()) {
    return { status: 400, data: { error: 'Please upload a cake image.' } };
  }

  const safeMime =
    typeof mimeType === 'string' && ALLOWED_MIME_TYPES.has(mimeType.toLowerCase())
      ? mimeType.toLowerCase()
      : 'image/jpeg';

  const cleanBase64 = stripDataUrlPrefix(imageBase64);
  if (cleanBase64.length > 14_000_000) {
    return {
      status: 400,
      data: { error: 'Uploaded image is too large. Please use a smaller photo.' },
    };
  }

  const prompt = `
Analyze this cake photo for a custom cake designer app (like Genie.ph).
Detect the cake properties AND detect 3 to 6 distinct editable visual details on the cake with accurate 2D bounding boxes (normalized coordinates 0 to 1000: [ymin, xmin, ymax, xmax]).
Examples of details: "Birthday Candles", "Top Piped Swirls", "Sprinkles Border", "Main Frosting Body", "Cake Topper", "Drizzle".

Return ONLY raw valid JSON matching the requested schema.
`.trim();

  const attempts: Array<{ vertexai: boolean; model: string }> = [
    ...GEMINI_VISION_MODELS.map((model) => ({ vertexai: false, model })),
    ...(apiKey.startsWith('AQ.')
      ? [
          { vertexai: true, model: 'gemini-2.5-flash' },
          { vertexai: true, model: 'gemini-4-hydrogen' },
        ]
      : []),
  ];

  let rawText = '';
  let lastError: unknown = null;

  for (const attempt of attempts) {
    try {
      const ai = getGeminiClient(apiKey, attempt.vertexai);
      const response = await withTimeout(ai.models.generateContent({
        model: attempt.model,
        contents: {
          parts: [
            { inlineData: { mimeType: safeMime, data: cleanBase64 } },
            { text: prompt },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              icingType: { type: Type.STRING, enum: ['Soft Icing', 'Fondant'] },
              cakeType: {
                type: Type.STRING,
                enum: ['Bento', '1 Tier', 'Square', 'Rectangle', 'Slab Cake'],
              },
              flavor: {
                type: Type.STRING,
                enum: ['Chocolate', 'Ube', 'Vanilla', 'Mocha'],
              },
              suggestedBasePrice: { type: Type.NUMBER },
              summary: { type: Type.STRING },
              originalAppearance: { type: Type.STRING },
              details: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    label: { type: Type.STRING },
                    box_2d: {
                      type: Type.ARRAY,
                      items: { type: Type.INTEGER },
                    },
                  },
                },
              },
            },
          },
        },
      }), attempts.indexOf(attempt) === 0 ? 15_000 : 7_000, `Cake scan (${attempt.model})`);

      if (response.text) {
        rawText = response.text;
        lastError = null;
        break;
      }
    } catch (err) {
      lastError = err;
      console.warn(
        `Model ${attempt.model} (vertexai=${attempt.vertexai}) failed during cake scan, trying fallback...`,
        err
      );
    }
  }

  if (!rawText) {
    // All AI models busy/failed: still let the customer customize, using general cake areas.
    console.warn('Cake scan fell back to default details:', lastError);
    return {
      status: 200,
      data: {
        ...sanitizeAnalysis({
          summary: 'Cake photo ready. Click any cake area or use the options to customize.',
          details: [
            { id: '1', label: 'Top & Topper', box_2d: [120, 260, 340, 740] },
            { id: '2', label: 'Cake Surface & Lettering', box_2d: [280, 220, 480, 780] },
            { id: '3', label: 'Main Frosting Body', box_2d: [420, 180, 730, 820] },
            { id: '4', label: 'Border & Base', box_2d: [680, 160, 870, 840] },
          ],
        }),
        fallback: true,
      },
    };
  }

  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  const parsed = JSON.parse(cleaned) as Partial<CakeAnalysisResponse>;
  return { status: 200, data: sanitizeAnalysis(parsed) };
}

export async function generateCakePayload(
  body: GenerateRequestBody
): Promise<{ status: number; data: unknown }> {
  const startedAt = Date.now();
  const geminiKey = readSecret('GEMINI_API_KEY') || readSecret('API_KEY');
  const cfAccountId = readSecret('CLOUDFLARE_ACCOUNT_ID');
  const cfToken = readSecret('CLOUDFLARE_API_TOKEN');
  const pollinationsKey = readSecret('POLLINATIONS_API_KEY');
  const hfToken = readSecret('HF_TOKEN');

  if (!hfToken && !pollinationsKey && (!cfAccountId || !cfToken)) {
    return {
      status: 500,
      data: {
        error:
          'Missing HF_TOKEN, POLLINATIONS_API_KEY or CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN in .env / Vercel Environment Variables.',
      },
    };
  }

  if (typeof body?.imageBase64 !== 'string' || !body.imageBase64.trim()) {
    return { status: 400, data: { error: 'Please upload a cake photo first.' } };
  }

  const cleanBase64 = stripDataUrlPrefix(body.imageBase64);
  if (cleanBase64.length > 14_000_000) {
    return {
      status: 400,
      data: { error: 'Uploaded image is too large. Please use a smaller photo.' },
    };
  }

  const safeMime =
    typeof body.mimeType === 'string' && ALLOWED_MIME_TYPES.has(body.mimeType.toLowerCase())
      ? body.mimeType.toLowerCase()
      : 'image/jpeg';

  const requestedChanges: string[] = [];

  if (body.flavor && body.flavor !== 'Same as Photo') {
    requestedChanges.push(
      `Change the main cake frosting color and flavor appearance to ${String(body.flavor).slice(0, 60)}`
    );
  }
  if (body.colorName && body.colorName !== 'Keep Original') {
    requestedChanges.push(
      `Make the primary frosting color ${String(body.colorName).slice(0, 40)}`
    );
  }
  if (body.icingType && body.icingType !== 'Same as Photo') {
    requestedChanges.push(
      `Use a ${String(body.icingType).slice(0, 50)} frosting finish`
    );
  }
  if (typeof body.layers === 'number' && body.layers > 1 && body.layers <= 6) {
    requestedChanges.push(
      `Make the cake taller with ${body.layers} stacked cake layers/tiers`
    );
  }
  if (body.size) {
    requestedChanges.push(
      `Adjust proportions slightly for a ${String(body.size).slice(0, 40)} cake`
    );
  }
  // Toppers arrive as "Candles ×4, Flowers ×3". Image models are bad at counting, so every
  // countable topper gets an explicit "exactly N" rule that is also re-checked after generation.
  const toppers = parseToppers(body.topper);
  if (body.topper === 'None') {
    requestedChanges.push('Remove the top cake topper/candles cleanly');
  } else if (toppers.length > 0) {
    requestedChanges.push(
      `Toppers on the cake: ${toppers.map(topperPhrase).join('; ')}. Remove any other candles or toppers from the original photo`
    );
  }
  if (typeof body.cakeText === 'string' && body.cakeText.trim() !== '') {
    const where =
      body.cakeTextPosition === 'top'
        ? 'positioned near the back (upper) edge of the top surface, not in the middle'
        : body.cakeTextPosition === 'bottom'
          ? 'positioned near the front (lower) edge of the top surface, not in the middle'
          : 'centered in the middle of the top surface';
    requestedChanges.push(
      `Pipe neat icing lettering reading "${body.cakeText.trim().slice(0, 80)}" on the top surface of the cake, ${where}`
    );
  }
  if (Array.isArray(body.detailEdits) && body.detailEdits.length > 0) {
    body.detailEdits.slice(0, 10).forEach((d) => {
      if (d?.label && d?.edit) {
        requestedChanges.push(
          `For ${String(d.label).slice(0, 60)}: ${String(d.edit).slice(0, 200)}`
        );
      }
    });
  }
  if (typeof body.instructions === 'string' && body.instructions.trim() !== '') {
    requestedChanges.push(body.instructions.trim().slice(0, 300));
  }

  const changesList =
    requestedChanges.length > 0
      ? requestedChanges.join('; ')
      : 'Subtly enhance bakery lighting while keeping the exact same cake';

  let editPrompt = `Keep the exact cake, plate, background, lighting, and camera angle from the reference photo, and only edit the following: ${changesList}. Do not invent a different cake or background.`;

  // The prompt goes straight to the image model: a Gemini rewrite added 1-15 s and sometimes changed the numbers.

  // Restate every count at the end of the prompt, where the image model weighs it most.
  const countable = toppers.filter((t) => t.countable);
  const countRules = countable.length
    ? ` COUNT EXACTLY: ${countable.map((t) => `${t.qty} (${numberWord(t.qty)}) ${t.noun}`).join(', ')} — no more, no fewer; each one clearly separate and fully visible.`
    : '';
  editPrompt = `${editPrompt.replace(/\s+$/, '')}${countRules}`;

  const imageBuffer = Buffer.from(cleanBase64, 'base64');
  const imageBlob = new Blob([imageBuffer], { type: safeMime });
  const outW = clampDimension(body.outputWidth, 768);
  const outH = clampDimension(body.outputHeight, 768);

  // First try: normal prompt. If the topper count is wrong, retry with a correction (time permitting).
  let best: { image: string; prompt: string; check: CountCheck | null; misses: number; provider: string } | null = null;
  let lastError = '';
  let prompt = editPrompt;
  // At most one retry: every image uses up part of the AI credit.
  for (let attempt = 0; attempt < 2; attempt++) {
    // Retry only if the first image was quick (so a second one surely fits and is not cut off & wasted).
    if (attempt > 0 && Date.now() - startedAt > 25_000) break;
    const result = await runPreviewImage(
      { hfToken, pollinationsKey, cfAccountId, cfToken },
      prompt, cleanBase64, safeMime, imageBlob, outW, outH, startedAt
    );
    if ('error' in result) {
      lastError = result.error;
      break;
    }
    // skip the count check if the image was slow (Vercel stops the function at 60 s)
    const check = geminiKey && countable.length && Date.now() - startedAt < 45_000
      ? await checkToppersInImage(geminiKey, result.image, countable)
      : null;
    // total count error, e.g. asked 4 candles, got 5 -> 1
    const misses = check ? check.items.reduce((s, i) => s + (i.found === null ? 0 : Math.abs(i.found - i.qty)), 0) : 0;
    if (!best || misses < best.misses) best = { image: result.image, prompt, check, misses, provider: result.provider };
    if (!check || misses === 0) break;
    const fixes = check.items
      .filter((i) => i.found !== null && i.found !== i.qty)
      .map((i) => `there must be EXACTLY ${i.qty} (${numberWord(i.qty)}) ${i.noun}, not ${i.found}`)
      .join('; ');
    console.warn(`Topper count wrong (${fixes}); regenerating`);
    prompt = `${editPrompt} IMPORTANT CORRECTION: ${fixes}. Count them carefully before finishing.`;
  }

  if (!best) {
    return {
      status: 502,
      data: { error: lastError || 'The cake image AI is busy right now. Please try again in a moment.' },
    };
  }
  return {
    status: 200,
    data: {
      generatedImage: best.image,
      promptUsed: best.prompt,
      toppersCheck: best.check?.items || null,
      provider: best.provider,
    },
  };
}

// ── Preview image providers: Pollinations (kontext) first, Cloudflare as backup ──────────

const LIMIT_MESSAGE =
  "The AI cake preview has reached today's free limit. Please try again tomorrow — you can still submit your design for review without a preview.";
const POLLINATIONS_URL = 'https://gen.pollinations.ai/v1/images/edits';
let pollinationsOutUntil = 0; // after an "out of credit" answer, skip Pollinations for a while

let hfOutUntil = 0; // after "out of credits" from Hugging Face, skip it for a while

// Hugging Face Inference Providers: FLUX.1 Kontext (dev) photo edit via fal-ai.
async function runHuggingFaceImage(
  token: string, prompt: string, imageBlob: Blob, startedAt: number
): Promise<{ image: string } | { error: string; quota?: boolean }> {
  try {
    const { InferenceClient } = await import('@huggingface/inference');
    const client = new InferenceClient(token);
    const ms = Math.max(5_000, Math.min(45_000, TOTAL_BUDGET_MS - (Date.now() - startedAt) - 8_000));
    const out = await withTimeout(
      client.imageToImage({
        provider: 'fal-ai',
        model: 'black-forest-labs/FLUX.1-Kontext-dev',
        inputs: imageBlob,
        parameters: { prompt },
      }),
      ms,
      'Hugging Face image edit'
    );
    const buf = Buffer.from(await out.arrayBuffer());
    if (!buf.length) return { error: 'Hugging Face returned an empty image.' };
    return { image: `data:${out.type || 'image/jpeg'};base64,${buf.toString('base64')}` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('Hugging Face image edit failed:', msg.slice(0, 300));
    // 402 / "exceeded your monthly included credits" = free credits used up
    if (/402|credits|pre-paid|payment required|exceeded/i.test(msg)) return { error: LIMIT_MESSAGE, quota: true };
    if (/timed out/i.test(msg)) return { error: 'The cake image AI is busy right now. Please try again in a moment.' };
    return { error: `Hugging Face: ${msg.slice(0, 200)}` };
  }
}

async function runPreviewImage(
  keys: { hfToken: string; pollinationsKey: string; cfAccountId: string; cfToken: string },
  prompt: string, base64: string, mime: string, imageBlob: Blob, outW: number, outH: number, startedAt: number
): Promise<{ image: string; provider: string } | { error: string }> {
  let firstError = '';
  if (keys.hfToken && Date.now() > hfOutUntil) {
    const res = await runHuggingFaceImage(keys.hfToken, prompt, imageBlob, startedAt);
    if ('image' in res) return { image: res.image, provider: 'huggingface' };
    firstError = res.error;
    if (res.quota) hfOutUntil = Date.now() + 10 * 60_000;
  }
  if (keys.pollinationsKey && Date.now() > pollinationsOutUntil && TOTAL_BUDGET_MS - (Date.now() - startedAt) > 10_000) {
    const res = await runPollinationsImage(keys.pollinationsKey, prompt, base64, mime, outW, outH, startedAt);
    if ('image' in res) return { image: res.image, provider: 'pollinations' };
    if (!firstError || firstError === LIMIT_MESSAGE) firstError = res.error; // keep a more useful earlier error
    if (res.quota) pollinationsOutUntil = Date.now() + 10 * 60_000;
    console.warn('Pollinations failed, trying Cloudflare:', res.error);
  }
  if (keys.cfAccountId && keys.cfToken && TOTAL_BUDGET_MS - (Date.now() - startedAt) > 10_000) {
    const res = await runImageModels(keys.cfAccountId, keys.cfToken, prompt, imageBlob, outW, outH, startedAt);
    if ('image' in res) return { image: res.image, provider: 'cloudflare' };
    // A temporary Pollinations error is more useful than Cloudflare's "out of credit" (which locks the button).
    if (firstError && firstError !== LIMIT_MESSAGE) return { error: firstError };
    return { error: res.error };
  }
  return { error: firstError || LIMIT_MESSAGE };
}

// Pollinations "kontext" (FLUX.1 Kontext Pro) image edit, OpenAI-style /v1/images/edits.
async function runPollinationsImage(
  key: string, prompt: string, base64: string, mime: string, outW: number, outH: number, startedAt: number
): Promise<{ image: string } | { error: string; quota?: boolean }> {
  const size = `${outW}x${outH}`;
  const timeout = () => AbortSignal.timeout(Math.max(5_000, Math.min(45_000, TOTAL_BUDGET_MS - (Date.now() - startedAt) - 8_000)));
  const attempts: Array<() => RequestInit> = [
    // 1) multipart form with the photo as a file (OpenAI format)
    () => {
      const form = new FormData();
      form.append('model', 'kontext');
      form.append('prompt', prompt);
      form.append('image', new Blob([Buffer.from(base64, 'base64')], { type: mime }), 'cake.jpg');
      form.append('size', size);
      form.append('response_format', 'b64_json');
      return { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal: timeout() };
    },
    // 2) JSON with the photo as a data URI
    () => ({
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'kontext', prompt, image: `data:${mime};base64,${base64}`, size, response_format: 'b64_json' }),
      signal: timeout(),
    }),
  ];
  let lastError = '';
  for (let i = 0; i < attempts.length; i++) {
    try {
      const res = await fetch(POLLINATIONS_URL, attempts[i]());
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.startsWith('image/')) {
        return { image: `data:${contentType.split(';')[0]};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}` };
      }
      const text = await res.text();
      if (res.ok) {
        const json = JSON.parse(text || '{}') as { data?: Array<{ b64_json?: string; url?: string }> };
        const item = json.data?.[0];
        if (item?.b64_json) return { image: `data:image/jpeg;base64,${item.b64_json}` };
        if (item?.url) {
          const img = await fetch(item.url, { signal: AbortSignal.timeout(15_000) });
          const ct = (img.headers.get('content-type') || 'image/jpeg').split(';')[0];
          return { image: `data:${ct};base64,${Buffer.from(await img.arrayBuffer()).toString('base64')}` };
        }
        lastError = 'Pollinations returned no image.';
        continue;
      }
      lastError = `Pollinations (${res.status}): ${text.slice(0, 300)}`;
      // 402 INSUFFICIENT_BALANCE = no paid balance on the Pollinations account
      const quota = res.status === 402 || /INSUFFICIENT_BALANCE/.test(text);
      if (quota) console.warn('Pollinations: no balance —', text.slice(0, 200));
      if (quota) return { error: LIMIT_MESSAGE, quota: true };
      if (res.status === 401 || res.status === 403) return { error: lastError };
      // 400/415/422: this request format was not accepted -> try the next format
    } catch (err) {
      const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      lastError = timedOut ? 'The cake image AI is busy right now. Please try again in a moment.' : `Pollinations: ${err instanceof Error ? err.message : String(err)}`;
      if (timedOut) break;
    }
  }
  return { error: lastError || 'The cake image AI is busy right now. Please try again in a moment.' };
}

// ── Toppers: parsing, prompt wording, counting ─────────────────────────────────────────

interface ParsedTopper { name: string; qty: number; noun: string; countable: boolean }
interface CountCheck { items: Array<{ noun: string; qty: number; found: number | null }> }

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
function numberWord(n: number): string {
  return NUMBER_WORDS[n] || String(n);
}

// Things you sprinkle/brush on are not counted one by one.
const UNCOUNTABLE = /sprinkle|gold leaf|glitter|drizzle|dust/i;

// "Candles ×4, Fondant Figurines ×2" -> [{ name: 'Candles', qty: 4, ... }, ...]
export function parseToppers(raw: unknown): ParsedTopper[] {
  const text = String(raw || '').trim();
  if (!text || text === 'Keep Original' || text === 'None') return [];
  return text.split(/,(?![^()]*\))/).map((part) => part.trim()).filter(Boolean).slice(0, 10).map((part) => {
    const m = part.match(/^(.*?)\s*[×x]\s*(\d{1,3})$/i);
    const name = (m ? m[1] : part).trim().slice(0, 60) || 'topper';
    const qty = m ? Math.max(1, Math.min(50, parseInt(m[2], 10))) : 1;
    const countable = !!m && !UNCOUNTABLE.test(name);
    const lower = name.toLowerCase();
    const singular = lower.replace(/ies$/, 'y').replace(/(?<!s)s$/, '');
    const noun = qty === 1 ? (countable ? singular : lower) : lower.endsWith('s') ? lower : `${lower}s`;
    return { name, qty, noun, countable };
  });
}

// e.g. "exactly 4 (four) candles standing upright in one even ring on top of the cake:
//       candle 1, candle 2, candle 3, candle 4 — no other candles anywhere"
export function topperPhrase(t: ParsedTopper): string {
  if (!t.countable) return `add ${t.name.toLowerCase()}`;
  const one = t.noun.replace(/s$/, '');
  const isCandle = /candle/i.test(t.name);
  const where = t.qty === 1
    ? (isCandle ? 'standing upright in the center of the top of the cake' : 'placed neatly on the cake')
    : isCandle
      ? 'standing upright in one even ring on top of the cake, spaced apart so each one is clearly separate'
      : 'placed neatly on the cake, spaced apart so each one is clearly separate';
  const roll = t.qty <= 12 ? `: ${Array.from({ length: t.qty }, (_, i) => `${one} ${i + 1}`).join(', ')}` : '';
  return `exactly ${t.qty} (${numberWord(t.qty)}) ${t.noun} ${where}${roll} — no other ${t.noun} anywhere`;
}

// Ask Gemini how many of each topper the generated image actually shows.
async function checkToppersInImage(apiKey: string, dataUrl: string, toppers: ParsedTopper[]): Promise<CountCheck | null> {
  const [meta, b64] = dataUrl.split(',');
  const mimeType = /image\/png/.test(meta) ? 'image/png' : 'image/jpeg';
  const question = `Look at this cake photo and count carefully, one by one.
${toppers.map((t, i) => `${i + 1}. How many ${t.noun} are on the cake?`).join('\n')}
Reply ONLY with JSON: {"counts":[${toppers.map(() => '<number>').join(',')}]} in the same order. Use -1 if you cannot tell.`;
  // Only the fast model: it counts accurately (tested), the larger one is usually over quota/busy.
  for (const model of [GEMINI_VISION_MODELS[0]]) {
    try {
      const ai = getGeminiClient(apiKey);
      const res = await withTimeout(ai.models.generateContent({
        model,
        contents: { parts: [{ inlineData: { mimeType, data: b64 } }, { text: question }] },
        config: {
          responseMimeType: 'application/json',
          responseSchema: { type: Type.OBJECT, properties: { counts: { type: Type.ARRAY, items: { type: Type.INTEGER } } } },
        },
      }), 12_000, `Topper count (${model})`);
      const counts = (JSON.parse(res.text || '{}') as { counts?: number[] }).counts || [];
      return {
        items: toppers.map((t, i) => {
          const n = Number(counts[i]);
          return { noun: t.noun, qty: t.qty, found: Number.isFinite(n) && n >= 0 ? n : null };
        }),
      };
    } catch (err) {
      console.warn(`Topper count check (${model}) failed:`, err);
    }
  }
  return null;
}

// Calls the Cloudflare image models in order; returns a data URL or an error message.
async function runImageModels(
  cfAccountId: string, cfToken: string, prompt: string, imageBlob: Blob, outW: number, outH: number, startedAt: number
): Promise<{ image: string } | { error: string }> {
  let lastError = '';
  for (const { model, timeoutMs } of CF_IMAGE_MODELS) {
    const remaining = TOTAL_BUDGET_MS - (Date.now() - startedAt);
    if (remaining < 8_000) break;
    try {
      const form = new FormData();
      form.append('prompt', prompt);
      form.append('input_image_0', imageBlob, 'cake.jpg');
      form.append('width', String(outW));
      form.append('height', String(outH));
      const res = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfAccountId)}/ai/run/${model}`,
        { method: 'POST', headers: { Authorization: `Bearer ${cfToken}` }, body: form, signal: AbortSignal.timeout(Math.min(timeoutMs, remaining)) }
      );
      if (!res.ok) {
        const errText = (await res.text()).slice(0, 300);
        console.warn(`${model} failed (${res.status}):`, errText);
        // Free Cloudflare plan: the daily image allowance is shared by all models, so stop here.
        if (res.status === 429 && /daily free allocation|neurons/i.test(errText)) {
          return { error: "The AI cake preview has reached today's free limit. Please try again tomorrow — you can still submit your design for review without a preview." };
        }
        lastError = `Cloudflare AI Error (${res.status}): ${errText || 'Empty error response'}`;
        continue;
      }
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const json = JSON.parse((await res.text()) || '{}') as { result?: { image?: string }; errors?: Array<{ message: string }> };
        if (json.result?.image) return { image: `data:image/jpeg;base64,${json.result.image}` };
        lastError = json.errors?.[0]?.message || 'Cloudflare did not return an image.';
        continue;
      }
      const buf = await res.arrayBuffer();
      if (buf.byteLength > 0) return { image: `data:image/png;base64,${Buffer.from(buf).toString('base64')}` };
      lastError = 'Cloudflare AI returned an empty image response.';
    } catch (err) {
      const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      lastError = timedOut
        ? 'The cake image AI is busy right now. Please try again in a moment.'
        : `Could not reach the cake image AI: ${err instanceof Error ? err.message : String(err)}`;
      console.warn(`${model} failed:`, err);
    }
  }
  return { error: lastError || 'The cake image AI is busy right now. Please try again in a moment.' };
}
