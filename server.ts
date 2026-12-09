import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  buildJsonSchemaInstructionHint,
  buildQualitativeGeminiRequest,
  formatGeminiErrorMessage,
  getAiBackoffDelayMs,
  isRetryableGeminiModelError,
  isSearchGroundingError,
  isTransientAiBusyError,
  safeParseAiJson,
  sleepMs,
  type AiProvider,
  type BuiltGeminiRequest,
  type QualitativeAiPayload,
} from './src/utils/geminiQualitativeSpec';
import {
  fetchScholarlyLiterature,
  formatLiteraturePromptContext,
  type AcademicReference,
  type LiteratureSearchResult,
} from './src/utils/literatureSearch';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const GEMINI_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
const OPENAI_MODELS = ['gpt-4o', 'gpt-4o-mini'];
const CLAUDE_MODELS = ['claude-3-7-sonnet-latest', 'claude-3-5-sonnet-latest'];

function extractGroundingSources(
  response: { candidates?: Array<{ groundingMetadata?: { groundingChunks?: Array<{ web?: { uri?: string; title?: string } }> } }> }
): { title: string; uri: string }[] {
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const out: { title: string; uri: string }[] = [];
  for (const ch of chunks) {
    const uri = ch?.web?.uri?.trim();
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    out.push({
      title: ch.web?.title?.trim() || uri,
      uri,
    });
  }
  return out.slice(0, 8);
}

function resolveServerEnvKey(provider: AiProvider): string {
  if (provider === 'openai') {
    const k = process.env.OPENAI_API_KEY?.trim() || '';
    return k && k !== 'MY_OPENAI_API_KEY' ? k : '';
  }
  if (provider === 'claude') {
    const k = process.env.ANTHROPIC_API_KEY?.trim() || '';
    return k && k !== 'MY_ANTHROPIC_API_KEY' ? k : '';
  }
  const k = process.env.GEMINI_API_KEY?.trim() || '';
  return k && k !== 'MY_GEMINI_API_KEY' ? k : '';
}

async function runOpenAiRequest(
  apiKey: string,
  payload: Partial<QualitativeAiPayload>,
  builtReq: BuiltGeminiRequest
): Promise<Record<string, unknown>> {
  const { contents, systemInstruction, responseSchema, emptyJsonFallback, resultField } = builtReq;
  const fullSystem = responseSchema
    ? `${systemInstruction}\n\n${buildJsonSchemaInstructionHint(responseSchema)}`
    : systemInstruction;

  let lastErr: unknown;
  for (let round = 0; round < 2; round++) {
    if (round > 0) {
      await sleepMs(getAiBackoffDelayMs(round));
    }
    for (const model of OPENAI_MODELS) {
      try {
        const resp = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: fullSystem },
              { role: 'user', content: contents },
            ],
            temperature: payload.action === 'write_full_report' ? 0.35 : 0.2,
            ...(responseSchema ? { response_format: { type: 'json_object' } } : {}),
          }),
        });
        const rawText = await resp.text();
        let data: {
          choices?: Array<{ message?: { content?: string | null } }>;
          error?: { message?: string };
        } = {};
        try {
          data = JSON.parse(rawText) as typeof data;
        } catch {
          // non-JSON response handled below
        }
        if (!resp.ok) {
          throw new Error(data?.error?.message || `OpenAI API error (${resp.status})`);
        }
        const text = data.choices?.[0]?.message?.content ?? '';
        if (resultField) {
          return { [resultField]: text };
        }
        return safeParseAiJson(text, emptyJsonFallback ?? {});
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        const canRetryNext =
          err instanceof SyntaxError || /404|model|unavailable|503|rate_limit|429/i.test(msg);
        if (!canRetryNext) throw err;
      }
    }
    if (!isTransientAiBusyError(lastErr)) break;
  }
  throw lastErr;
}

async function runClaudeRequest(
  apiKey: string,
  builtReq: BuiltGeminiRequest
): Promise<Record<string, unknown>> {
  const { contents, systemInstruction, responseSchema, emptyJsonFallback, resultField } = builtReq;
  const fullSystem = responseSchema
    ? `${systemInstruction}\n\n${buildJsonSchemaInstructionHint(responseSchema)}`
    : systemInstruction;

  let lastErr: unknown;
  for (let round = 0; round < 2; round++) {
    if (round > 0) {
      await sleepMs(getAiBackoffDelayMs(round));
    }
    for (const model of CLAUDE_MODELS) {
      try {
        const resp = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model,
            max_tokens: 8192,
            system: fullSystem,
            messages: [{ role: 'user', content: contents }],
          }),
        });
        const rawText = await resp.text();
        let data: {
          content?: Array<{ type?: string; text?: string }>;
          error?: { message?: string };
        } = {};
        try {
          data = JSON.parse(rawText) as typeof data;
        } catch {
          // non-JSON response handled below
        }
        if (!resp.ok) {
          throw new Error(data?.error?.message || `Claude API error (${resp.status})`);
        }
        const text = (data.content ?? [])
          .filter((block) => block.type === 'text' && typeof block.text === 'string')
          .map((block) => block.text ?? '')
          .join('\n');
        if (resultField) {
          return { [resultField]: text };
        }
        return safeParseAiJson(text, emptyJsonFallback ?? {});
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        const canRetryNext =
          err instanceof SyntaxError || /404|model|overloaded|529|503|rate_limit|429/i.test(msg);
        if (!canRetryNext) throw err;
      }
    }
    if (!isTransientAiBusyError(lastErr)) break;
  }
  throw lastErr;
}

function inferMediaMimeFromName(fileName: string, rawMime: string): string {
  const cleanMime = rawMime.split(';')[0].trim().toLowerCase();
  if (cleanMime.startsWith('audio/') || cleanMime.startsWith('video/')) {
    return cleanMime;
  }
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    mp3: 'audio/mp3',
    wav: 'audio/wav',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    ogg: 'audio/ogg',
    oga: 'audio/ogg',
    flac: 'audio/flac',
    weba: 'audio/webm',
    mp4: 'video/mp4',
    m4v: 'video/mp4',
    mov: 'video/quicktime',
    webm: 'video/webm',
    mkv: 'video/x-matroska',
    avi: 'video/x-msvideo',
  };
  return map[ext] || '';
}

function formatMediaTimestamp(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

async function createApp() {
  const app = express();

  // Audio & Video transcription endpoint (raw binary up to 45 MB, mounted before express.json)
  app.post(
    '/api/media/transcribe',
    express.raw({ type: () => true, limit: '45mb' }),
    async (req, res) => {
      const safeDecode = (val: string | undefined, fallback: string) => {
        if (!val) return fallback;
        try {
          return decodeURIComponent(val);
        } catch {
          return val;
        }
      };
      const rawName = safeDecode(req.header('x-media-filename'), 'rekaman').slice(0, 180);
      const rawMime = req.header('x-media-mime') || '';
      const mimeType = inferMediaMimeFromName(rawName, rawMime);
      const lang = req.header('x-media-lang') === 'en' ? 'en' : 'id';
      const studyProgram = safeDecode(req.header('x-study-program'), '').slice(0, 140);

      if (!mimeType || (!mimeType.startsWith('audio/') && !mimeType.startsWith('video/'))) {
        res.status(400).json({
          error:
            'Format media tidak didukung. Gunakan file audio (.mp3, .wav, .m4a, .ogg, .aac, .flac) atau video (.mp4, .mov, .webm, .mkv).',
        });
        return;
      }

      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buffer.length === 0) {
        res.status(400).json({ error: 'File media kosong atau gagal dibaca.' });
        return;
      }

      const rawProvider = req.header('x-ai-provider')?.trim().toLowerCase();
      const requestedProvider: AiProvider =
        rawProvider === 'openai' || rawProvider === 'claude' ? rawProvider : 'gemini';
      const userKey = req.header('x-user-ai-key')?.trim() || '';

      // Claude does not provide an audio/video transcription API; use server Gemini key if available
      let effectiveProvider: AiProvider = requestedProvider;
      let keySource: 'user' | 'server' = userKey ? 'user' : 'server';
      let apiKey = userKey || resolveServerEnvKey(effectiveProvider);

      if (effectiveProvider === 'claude') {
        const serverGem = resolveServerEnvKey('gemini');
        if (serverGem) {
          effectiveProvider = 'gemini';
          apiKey = serverGem;
          keySource = 'server';
        } else {
          res.status(400).json({
            error:
              'Transkripsi audio/video membutuhkan Gemini atau OpenAI API Key (pilih Gemini atau OpenAI di panel API).',
            keySource: 'user',
          });
          return;
        }
      }

      if (!apiKey) {
        const pLabel = effectiveProvider === 'openai' ? 'OpenAI' : 'Gemini';
        res.status(400).json({
          error: `API Key ${pLabel} belum tersedia untuk transkripsi audio/video. Masukkan API Key ${pLabel} di panel AI.`,
          keySource,
        });
        return;
      }

      try {
        if (effectiveProvider === 'openai') {
          const form = new FormData();
          form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), rawName);
          form.append('model', 'whisper-1');
          form.append('response_format', 'verbose_json');
          if (lang === 'id') form.append('language', 'id');

          const resp = await fetch('https://api.openai.com/v1/audio/transcriptions', {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}` },
            body: form,
          });
          const data = (await resp.json().catch(() => ({}))) as {
            text?: string;
            segments?: { start?: number; text?: string }[];
            error?: { message?: string };
          };
          if (!resp.ok) {
            throw new Error(data?.error?.message || `OpenAI Whisper error (${resp.status})`);
          }
          const formatted =
            Array.isArray(data.segments) && data.segments.length > 0
              ? data.segments
                  .map((seg) => {
                    const ts = formatMediaTimestamp(Number(seg.start ?? 0));
                    return `[${ts}] ${(seg.text ?? '').trim()}`;
                  })
                  .filter(Boolean)
                  .join('\n')
              : (data.text ?? '').trim();

          res.json({
            transcript: formatted,
            sourceType: mimeType.startsWith('video/') ? 'video' : 'audio',
            mimeType,
          });
          return;
        }

        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });

        const isVideo = mimeType.startsWith('video/');
        const prompt =
          lang === 'id'
            ? `Transkripsikan rekaman ${isVideo ? 'video' : 'audio'} wawancara/riset ini secara verbatim dan akurat dalam Bahasa Indonesia (atau sesuai bahasa asli pembicara bila berbahasa Inggris/daerah).${
                studyProgram ? ` Konteks disiplin ilmu: ${studyProgram}.` : ''
              }
ATURAN FORMAT WAJIB:
1. Sertakan penanda waktu [MM:SS] dan label pembicara di setiap pergantian giliran bicara (misal: [00:00] Pewawancara: ... dan [00:14] Narasumber: ...).
2. Jika lebih dari satu responden, bedakan konsisten sebagai Narasumber 1, Narasumber 2, dst.
3. Jangan meringkas atau membuang kalimat bermakna—tulis lengkap kata demi kata.${
                isVideo
                  ? '\n4. Jika ada ekspresi wajah, gestur penting, atau teks/slide di layar video yang relevan dengan makna wawancara, sisipkan singkat dalam tanda kurung siku [Visual: ...].'
                  : ''
              }`
            : `Transcribe this ${isVideo ? 'video' : 'audio'} research recording verbatim with [MM:SS] timestamps and consistent speaker labels (e.g., [00:00] Interviewer: ..., [00:12] Participant: ...).${
                isVideo ? ' Include concise [Visual: ...] cues for key slides or non-verbal reactions if relevant.' : ''
              }`;

        const candidateModels = isVideo
          ? ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']
          : ['gemini-3.5-transcribe', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'];

        let mediaPart:
          | { inlineData: { mimeType: string; data: string } }
          | { fileData: { mimeType: string; fileUri: string } };
        let uploadedFileName: string | undefined;

        if (buffer.byteLength <= 15 * 1024 * 1024) {
          mediaPart = {
            inlineData: {
              mimeType,
              data: buffer.toString('base64'),
            },
          };
        } else {
          const uploaded = await ai.files.upload({
            file: new Blob([new Uint8Array(buffer)], { type: mimeType }),
            config: { mimeType, displayName: rawName },
          });
          uploadedFileName = uploaded.name;
          let activeFile = uploaded;
          const deadline = Date.now() + 60_000;
          while (activeFile.state === 'PROCESSING' && Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 1500));
            if (!activeFile.name) break;
            activeFile = await ai.files.get({ name: activeFile.name });
          }
          if (activeFile.state === 'FAILED' || !activeFile.uri) {
            throw new Error('Gagal memproses file media berukuran besar di Gemini File API.');
          }
          mediaPart = {
            fileData: {
              mimeType: activeFile.mimeType || mimeType,
              fileUri: activeFile.uri,
            },
          };
        }

        try {
          let lastErr: unknown;
          const retryModels = isVideo
            ? ['gemini-3.1-flash-lite', 'gemini-4-hydrogen']
            : ['gemini-3.1-flash-lite', 'gemini-3.5-transcribe', 'gemini-4-hydrogen'];
          for (let round = 0; round < 3; round++) {
            if (round > 0) {
              await sleepMs(getAiBackoffDelayMs(round));
            }
            const modelsToTry = round === 0 ? candidateModels : retryModels;
            for (const model of modelsToTry) {
              try {
                const response = await ai.models.generateContent({
                  model,
                  contents: {
                    parts: [mediaPart, { text: prompt }],
                  },
                });
                const transcript = (response.text ?? '').trim();
                if (!transcript) {
                  throw new Error('Model tidak menghasilkan teks transkrip dari media.');
                }
                res.json({
                  transcript,
                  sourceType: isVideo ? 'video' : 'audio',
                  mimeType,
                });
                return;
              } catch (err) {
                lastErr = err;
                if (!isRetryableGeminiModelError(err)) throw err;
              }
            }
            if (!isTransientAiBusyError(lastErr)) break;
          }
          throw lastErr;
        } finally {
          if (uploadedFileName) {
            ai.files.delete({ name: uploadedFileName }).catch(() => {});
          }
        }
      } catch (err) {
        const formatted = formatGeminiErrorMessage(err, effectiveProvider, keySource);
        res
          .status(
            formatted.isKeyError ? 400 : formatted.isQuotaError ? 429 : formatted.isBusyError ? 503 : 502
          )
          .json({
            error: formatted.message,
            keySource,
          });
      }
    }
  );

  app.use(express.json({ limit: '4mb' }));

  // Stateless multi-provider AI endpoint for Qualitative Analysis (Gemini, OpenAI, Claude).
  // Uses user-supplied API key from request header (never persisted or logged)
  // or falls back to process.env.*_API_KEY if configured.
  const handleQualitativeAi: express.RequestHandler = async (req, res) => {
    const payload = (req.body ?? {}) as Partial<QualitativeAiPayload>;
    const provider: AiProvider =
      payload.provider === 'openai' || payload.provider === 'claude' ? payload.provider : 'gemini';

    const headerKey =
      req.header('x-user-ai-key')?.trim() ||
      (provider === 'gemini' ? req.header('x-user-gemini-key')?.trim() : '') ||
      '';
    const keySource: 'user' | 'server' = headerKey ? 'user' : 'server';
    const apiKey = headerKey || resolveServerEnvKey(provider);

    if (!apiKey) {
      const providerTitle =
        provider === 'openai' ? 'OpenAI' : provider === 'claude' ? 'Claude' : 'Gemini';
      res.status(400).json({
        error: `API Key ${providerTitle} belum diisi. Masukkan API Key ${providerTitle} Anda di panel AI (kunci hanya disimpan sementara di sesi browser Anda dan tidak disimpan di server).`,
        keySource,
      });
      return;
    }

    if (!payload.action) {
      res.status(400).json({ error: 'Parameter action wajib diisi.' });
      return;
    }

    // Enrich Bab IV report generation with real live scholarly literature (recent journals, prior studies & books)
    // across ALL providers (Gemini, OpenAI, Claude) when includeRecentResearch is active.
    let effectivePayload: QualitativeAiPayload = payload as QualitativeAiPayload;
    let fetchedLiterature: LiteratureSearchResult | null = null;
    if (
      effectivePayload.action === 'write_full_report' &&
      effectivePayload.includeRecentResearch !== false &&
      !effectivePayload.literatureContext?.trim()
    ) {
      try {
        fetchedLiterature = await fetchScholarlyLiterature({
          studyTitle: effectivePayload.studyTitle,
          studyProgram: effectivePayload.studyProgram,
          researchAspects: effectivePayload.researchAspects,
          keywords: effectivePayload.existingCodes?.slice(0, 6),
          includeRecent: true,
          includeFoundationalAndBooks: true,
        });
        const formattedLit = formatLiteraturePromptContext(fetchedLiterature);
        if (formattedLit) {
          effectivePayload = {
            ...effectivePayload,
            literatureContext: formattedLit,
          };
        }
      } catch {
        // Non-fatal: continue AI synthesis even if external scholarly API times out
      }
    }

    const built = buildQualitativeGeminiRequest(effectivePayload);
    if (built.error || !built.request) {
      res.status(400).json({ error: built.error || 'Permintaan tidak valid.' });
      return;
    }

    const { contents, systemInstruction, responseSchema, emptyJsonFallback, resultField } =
      built.request;
    const litRefs: AcademicReference[] = fetchedLiterature?.allReferences ?? [];

    try {
      if (provider === 'openai') {
        const result = await runOpenAiRequest(apiKey, effectivePayload, built.request);
        res.json({
          ...result,
          ...(litRefs.length > 0 ? { literatureReferences: litRefs } : {}),
        });
        return;
      }

      if (provider === 'claude') {
        const result = await runClaudeRequest(apiKey, built.request);
        res.json({
          ...result,
          ...(litRefs.length > 0 ? { literatureReferences: litRefs } : {}),
        });
        return;
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      let lastErr: unknown;
      const needsMediumThinking =
        payload.action === 'code_by_codebook' ||
        payload.action === 'suggest_codes' ||
        payload.action === 'build_network' ||
        payload.action === 'write_full_report';
      const useSearchGrounding =
        payload.action === 'write_full_report' &&
        payload.includeRecentResearch !== false &&
        !responseSchema;

      const fallbackModels = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'];
      for (let round = 0; round < 3; round++) {
        if (round > 0) {
          await sleepMs(getAiBackoffDelayMs(round));
        }
        const modelsForRound = round === 0 ? GEMINI_MODELS : fallbackModels;
        const allowSearchThisRound = round === 0 && useSearchGrounding;

        for (const model of modelsForRound) {
          for (const attemptWithSearch of allowSearchThisRound ? [true, false] : [false]) {
            try {
              const isGemini4 = model.startsWith('gemini-4');
              const effectiveThinkingLevel =
                round === 0 && needsMediumThinking ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW;
              const response = await ai.models.generateContent({
                model,
                contents,
                config: {
                  systemInstruction,
                  maxOutputTokens: 16384,
                  ...(isGemini4
                    ? {
                        thinkingConfig: {
                          thinkingLevel: effectiveThinkingLevel,
                        },
                      }
                    : {}),
                  ...(attemptWithSearch ? { tools: [{ googleSearch: {} }] } : {}),
                  ...(responseSchema
                    ? {
                        responseMimeType: 'application/json',
                        responseSchema,
                      }
                    : {}),
                },
              });

              if (resultField) {
                const groundingSources = attemptWithSearch
                  ? extractGroundingSources(response)
                  : [];
                res.json({
                  [resultField]: response.text ?? '',
                  ...(groundingSources.length > 0 ? { groundingSources } : {}),
                  ...(litRefs.length > 0 ? { literatureReferences: litRefs } : {}),
                });
                return;
              }
              const parsed = safeParseAiJson(response.text, emptyJsonFallback ?? {});
              res.json(parsed);
              return;
            } catch (err) {
              lastErr = err;
              if (attemptWithSearch && isSearchGroundingError(err)) {
                continue;
              }
              if (!isRetryableGeminiModelError(err)) {
                throw err;
              }
              break;
            }
          }
        }
        if (!isTransientAiBusyError(lastErr)) {
          break;
        }
      }

      throw lastErr;
    } catch (err) {
      const formatted = formatGeminiErrorMessage(err, provider, keySource);
      res
        .status(
          formatted.isKeyError ? 400 : formatted.isQuotaError ? 429 : formatted.isBusyError ? 503 : 502
        )
        .json({
          error: formatted.message,
          keySource,
        });
    }
  };

  app.post('/api/gemini/qualitative', handleQualitativeAi);
  app.post('/api/ai/qualitative', handleQualitativeAi);

  app.post('/api/research/literature', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const studyTitle = typeof body.studyTitle === 'string' ? body.studyTitle.slice(0, 220) : '';
      const studyProgram = typeof body.studyProgram === 'string' ? body.studyProgram.slice(0, 140) : '';
      const researchAspects = Array.isArray(body.researchAspects)
        ? body.researchAspects.filter((x): x is string => typeof x === 'string').slice(0, 8)
        : [];
      const keywords = Array.isArray(body.keywords)
        ? body.keywords.filter((x): x is string => typeof x === 'string').slice(0, 8)
        : [];
      const includeRecent = body.includeRecent !== false;
      const includeFoundationalAndBooks = body.includeFoundationalAndBooks !== false;

      if (!studyTitle.trim() && !studyProgram.trim() && researchAspects.length === 0 && keywords.length === 0) {
        res.status(400).json({ error: 'Judul, Program Studi, atau kata kunci penelitian wajib diisi.' });
        return;
      }

      const result = await fetchScholarlyLiterature({
        studyTitle,
        studyProgram,
        researchAspects,
        keywords,
        includeRecent,
        includeFoundationalAndBooks,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mencari literatur ilmiah.';
      res.status(502).json({ error: msg });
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
