import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  buildQualitativeGeminiRequest,
  formatGeminiErrorMessage,
  safeParseAiJson,
  type QualitativeAiPayload,
} from './src/utils/geminiQualitativeSpec';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODEL_CANDIDATES = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'];

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // Stateless Gemini AI endpoint for Qualitative Analysis.
  // Uses user-supplied API key from request header (never persisted or logged)
  // or falls back to process.env.GEMINI_API_KEY if configured.
  app.post('/api/gemini/qualitative', async (req, res) => {
    const headerKey = req.header('x-user-gemini-key')?.trim();
    const envKey = process.env.GEMINI_API_KEY?.trim();
    const validEnvKey = envKey && envKey !== 'MY_GEMINI_API_KEY' ? envKey : '';
    const apiKey = headerKey || validEnvKey;

    if (!apiKey) {
      res.status(400).json({
        error:
          'API Key Gemini belum diisi. Masukkan Gemini API key Anda di panel AI Kualitatif (kunci hanya disimpan sementara di sesi browser Anda dan tidak disimpan di server).',
      });
      return;
    }

    const payload = (req.body ?? {}) as Partial<QualitativeAiPayload>;
    if (!payload.action) {
      res.status(400).json({ error: 'Parameter action wajib diisi.' });
      return;
    }

    const built = buildQualitativeGeminiRequest(payload as QualitativeAiPayload);
    if (built.error || !built.request) {
      res.status(400).json({ error: built.error || 'Permintaan tidak valid.' });
      return;
    }

    const { contents, systemInstruction, responseSchema, emptyJsonFallback, resultField } =
      built.request;

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'nothink-by-nad',
          },
        },
      });

      let lastErr: unknown;
      const needsMediumThinking =
        payload.action === 'code_by_codebook' ||
        payload.action === 'suggest_codes' ||
        payload.action === 'build_network' ||
        payload.action === 'write_full_report';
      for (const model of MODEL_CANDIDATES) {
        try {
          const isGemini4 = model.startsWith('gemini-4');
          const response = await ai.models.generateContent({
            model,
            contents,
            config: {
              systemInstruction,
              ...(isGemini4
                ? {
                    thinkingConfig: {
                      thinkingLevel: needsMediumThinking
                        ? ThinkingLevel.MEDIUM
                        : ThinkingLevel.LOW,
                    },
                  }
                : {}),
              ...(responseSchema
                ? {
                    responseMimeType: 'application/json',
                    responseSchema,
                  }
                : {}),
            },
          });

          if (resultField) {
            res.json({ [resultField]: response.text ?? '' });
            return;
          }
          const parsed = safeParseAiJson(response.text, emptyJsonFallback ?? {});
          res.json(parsed);
          return;
        } catch (err) {
          lastErr = err;
          const rawMsg = err instanceof Error ? err.message : String(err);
          const canRetryNextModel =
            err instanceof SyntaxError ||
            /503|unavailable|high demand|not found|404|model|unterminated/i.test(rawMsg);
          if (!canRetryNextModel) {
            throw err;
          }
        }
      }

      throw lastErr;
    } catch (err) {
      const formatted = formatGeminiErrorMessage(err);
      res.status(formatted.isKeyError ? 400 : 502).json({
        error: formatted.message,
      });
    }
  });

  // Never let unknown /api/* requests fall through to HTML SPA fallback
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  // Ensure JSON parse / payload-size errors on API return JSON rather than Express HTML
  app.use(
    (
      err: Error & { status?: number; statusCode?: number },
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (req.path.startsWith('/api/')) {
        const status = err.status || err.statusCode || 500;
        res.status(status).json({ error: err.message || 'Terjadi kesalahan pada server API.' });
        return;
      }
      next(err);
    }
  );

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`AnalyticsHub server running at http://localhost:${port}`);
  });
}

createApp();
