import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeCakePayload, generateCakePayload, formatGeminiError } from './api/_lib/cake-ai.ts';
import { answerChat } from './api/_lib/chat-ai.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = 3000;
const isProd = process.env.NODE_ENV === 'production';
async function startServer() {
  const app = express();

  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // AI cake designer: same code as the Vercel functions (api/analyze-cake.ts, api/generate-cake.ts)
  app.post('/api/analyze-cake', async (req: Request, res: Response) => {
    try {
      const result = await analyzeCakePayload(req.body || {});
      res.status(result.status).json(result.data);
    } catch (err) {
      console.error('Analyze Cake Error:', err);
      res.status(500).json({ error: formatGeminiError(err) });
    }
  });

  app.post('/api/generate-cake', async (req: Request, res: Response) => {
    try {
      const result = await generateCakePayload(req.body || {});
      res.status(result.status).json(result.data);
    } catch (err) {
      console.error('Generate Cake Error:', err);
      const message = err instanceof Error ? err.message : 'Failed to generate custom cake';
      res.status(500).json({ error: message });
    }
  });

  // AI FAQ chatbot (same logic as the Vercel function api/chat.ts)
  app.post('/api/chat', async (req: Request, res: Response) => {
    try {
      const result = await answerChat(req.body);
      res.status(result.status).json(result.data);
    } catch (err) {
      console.error('Chat Error:', err);
      res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const errObj = err as {
      status?: number;
      statusCode?: number;
      type?: string;
      message?: string;
    };
    const status = errObj?.status || errObj?.statusCode || 500;
    if (req.path.startsWith('/api')) {
      const message =
        errObj?.type === 'entity.too.large' || status === 413
          ? 'Uploaded image payload is too large. Please try a smaller photo.'
          : errObj?.message || 'Internal server error.';
      res.status(status).json({ error: message });
      return;
    }
    next(err);
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      root: __dirname,
      server: {
        middlewareMode: true,
        hmr: false,
        host: '0.0.0.0',
        port: PORT,
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Fat Mama server listening on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
