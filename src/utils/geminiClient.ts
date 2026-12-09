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
  type QualitativeAiPayload,
} from './geminiQualitativeSpec';
import {
  fetchScholarlyLiterature,
  formatLiteraturePromptContext,
  type AcademicReference,
  type LiteratureSearchInput,
  type LiteratureSearchResult,
} from './literatureSearch';

const GEMINI_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
const OPENAI_MODELS = ['gpt-4o', 'gpt-4o-mini'];
const CLAUDE_MODELS = ['claude-3-7-sonnet-latest', 'claude-3-5-sonnet-latest'];

export const AI_CONFIG_EVENT = 'analyticshub:ai-config-changed';
export const AI_RETRY_EVENT = 'analyticshub:ai-retry-status';
const PROVIDER_STORAGE_KEY = 'analyticshub_ai_provider';
const LEGACY_GEMINI_KEY = 'analyticshub_user_gemini_key';

export interface AiRetryStatus {
  active: boolean;
  attempt: number;
  maxRetries: number;
  waitMs: number;
  provider: AiProvider;
  reason?: string;
}

const activeAbortControllers = new Set<AbortController>();

function emitAiRetryStatus(status: AiRetryStatus): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent<AiRetryStatus>(AI_RETRY_EVENT, { detail: status }));
  } catch {
    // ignore dispatch issues
  }
}

export function abortActiveAiRetries(): void {
  for (const ctrl of activeAbortControllers) {
    try {
      ctrl.abort();
    } catch {
      // ignore abort error
    }
  }
  activeAbortControllers.clear();
  emitAiRetryStatus({
    active: false,
    attempt: 0,
    maxRetries: 0,
    waitMs: 0,
    provider: getStoredAiProvider(),
  });
}

export function isAiAbortError(err: unknown): boolean {
  if (!err) return false;
  if (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') {
    return true;
  }
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  return name === 'AbortError' || /dihentikan oleh pengguna|aborted/i.test(msg);
}

function createAiAbortError(): Error {
  const err = new Error('Auto-reload AI dihentikan oleh pengguna.');
  err.name = 'AbortError';
  return err;
}

async function cancellableSleepMs(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw createAiAbortError();
  if (ms <= 0) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAiAbortError());
    };
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

export function getProgressiveAutoRetryDelayMs(attempt: number, jitterSeed = Math.random()): number {
  const clamped = Math.max(0, Math.min(1, jitterSeed));
  const base = Math.min(5500, 1400 + Math.max(0, attempt - 1) * 900);
  return base + Math.round(clamped * 450);
}

export function isClientAutoRetryableError(err: unknown, httpStatus?: number): boolean {
  if (isAiAbortError(err)) return false;
  const msg = err instanceof Error ? err.message : String(err || '');

  // Never auto-loop on invalid API key, missing key, validation error, or exhausted account billing quota
  if (httpStatus === 400 || httpStatus === 401 || httpStatus === 403) return false;
  if (
    /api key|api_key_invalid|invalid x-api-key|incorrect api key|unauthorized|permission_denied|belum diisi|belum tersedia|wajib diisi|tidak valid|exceeded your current quota|current quota|insufficient_quota|melebihi batas unggahan|format .* tidak dikenali/i.test(
      msg
    )
  ) {
    return false;
  }

  if (
    httpStatus === 503 ||
    httpStatus === 502 ||
    httpStatus === 504 ||
    httpStatus === 500 ||
    httpStatus === 408
  ) {
    return true;
  }

  return /503|529|502|504|unavailable|high demand|overloaded|internal error|timed? ?out|econnreset|failed to fetch|networkerror|load failed|terpotong atau tidak lengkap|rate_limit|429/i.test(
    msg
  );
}

export interface AiProviderMeta {
  id: AiProvider;
  label: string;
  shortName: string;
  modelLabel: string;
  placeholder: string;
  keyPortalName: string;
  accentHex: string;
}

export const AI_PROVIDER_META: Record<AiProvider, AiProviderMeta> = {
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    shortName: 'Gemini',
    modelLabel: 'Gemini 4 + Google Search',
    placeholder: 'AIzaSy...',
    keyPortalName: 'Google AI Studio',
    accentHex: '#1A73E8',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI GPT',
    shortName: 'OpenAI',
    modelLabel: 'GPT-4o / GPT-4o Mini',
    placeholder: 'sk-proj-... atau sk-...',
    keyPortalName: 'OpenAI Platform',
    accentHex: '#10A37F',
  },
  claude: {
    id: 'claude',
    label: 'Anthropic Claude',
    shortName: 'Claude',
    modelLabel: 'Claude Sonnet 3.7 / 3.5',
    placeholder: 'sk-ant-api03-...',
    keyPortalName: 'Anthropic Console',
    accentHex: '#D97757',
  },
};

export function getStoredAiProvider(): AiProvider {
  if (typeof window === 'undefined') return 'gemini';
  try {
    const raw = window.sessionStorage.getItem(PROVIDER_STORAGE_KEY);
    if (raw === 'openai' || raw === 'claude' || raw === 'gemini') return raw;
  } catch {
    // ignore storage access issues
  }
  return 'gemini';
}

export function setStoredAiProvider(provider: AiProvider): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(PROVIDER_STORAGE_KEY, provider);
    window.dispatchEvent(new CustomEvent(AI_CONFIG_EVENT));
  } catch {
    // ignore storage access issues
  }
}

export function getStoredAiKey(provider: AiProvider): string {
  if (typeof window === 'undefined') return '';
  try {
    const key = window.sessionStorage.getItem(`analyticshub_ai_key_${provider}`) || '';
    if (key) return key;
    if (provider === 'gemini') {
      return window.sessionStorage.getItem(LEGACY_GEMINI_KEY) || '';
    }
  } catch {
    // ignore storage access issues
  }
  return '';
}

export function setStoredAiKey(provider: AiProvider, key: string): void {
  if (typeof window === 'undefined') return;
  try {
    const storageKey = `analyticshub_ai_key_${provider}`;
    if (key) {
      window.sessionStorage.setItem(storageKey, key);
      if (provider === 'gemini') {
        window.sessionStorage.setItem(LEGACY_GEMINI_KEY, key);
      }
    } else {
      window.sessionStorage.removeItem(storageKey);
      if (provider === 'gemini') {
        window.sessionStorage.removeItem(LEGACY_GEMINI_KEY);
      }
    }
    window.dispatchEvent(new CustomEvent(AI_CONFIG_EVENT));
  } catch {
    // ignore storage access issues
  }
}

function extractClientGroundingSources(
  response: { candidates?: Array<{ groundingMetadata?: { groundingChunks?: Array<{ web?: { uri?: string; title?: string } }> } }> }
): { title: string; uri: string }[] {
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const out: { title: string; uri: string }[] = [];
  for (const ch of chunks) {
    const uri = ch?.web?.uri?.trim();
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    out.push({ title: ch.web?.title?.trim() || uri, uri });
  }
  return out.slice(0, 8);
}

async function executeDirectBrowserAi(
  provider: AiProvider,
  apiKey: string,
  payload: QualitativeAiPayload
): Promise<Record<string, unknown>> {
  let effectivePayload = payload;
  let litRefs: AcademicReference[] = [];
  if (
    effectivePayload.action === 'write_full_report' &&
    effectivePayload.includeRecentResearch !== false &&
    !effectivePayload.literatureContext?.trim()
  ) {
    try {
      const lit = await fetchScholarlyLiterature({
        studyTitle: effectivePayload.studyTitle,
        studyProgram: effectivePayload.studyProgram,
        researchAspects: effectivePayload.researchAspects,
        keywords: effectivePayload.existingCodes?.slice(0, 6),
        includeRecent: true,
        includeFoundationalAndBooks: true,
      });
      litRefs = lit.allReferences;
      const formattedLit = formatLiteraturePromptContext(lit);
      if (formattedLit) {
        effectivePayload = { ...effectivePayload, literatureContext: formattedLit };
      }
    } catch {
      // ignore direct browser literature timeout
    }
  }

  const built = buildQualitativeGeminiRequest(effectivePayload);
  if (built.error || !built.request) {
    throw new Error(built.error || 'Permintaan AI tidak valid.');
  }
  const { contents, systemInstruction, responseSchema, emptyJsonFallback, resultField } =
    built.request;

  if (provider === 'openai') {
    const fullSystem = responseSchema
      ? `${systemInstruction}\n\n${buildJsonSchemaInstructionHint(responseSchema)}`
      : systemInstruction;
    let lastErr: unknown;
    for (let round = 0; round < 2; round++) {
      if (round > 0) await sleepMs(getAiBackoffDelayMs(round));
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
          const data = (await resp.json().catch(() => ({}))) as {
            choices?: Array<{ message?: { content?: string | null } }>;
            error?: { message?: string };
          };
          if (!resp.ok) {
            throw new Error(data?.error?.message || `OpenAI API error (${resp.status})`);
          }
          const text = data.choices?.[0]?.message?.content ?? '';
          if (resultField) {
            return {
              [resultField]: text,
              ...(litRefs.length > 0 ? { literatureReferences: litRefs } : {}),
            };
          }
          return safeParseAiJson(text, emptyJsonFallback ?? {});
        } catch (err) {
          lastErr = err;
          const msg = err instanceof Error ? err.message : String(err);
          const canRetryNext =
            err instanceof SyntaxError || /404|model|unavailable|503|rate_limit|429/i.test(msg);
          if (!canRetryNext) throw new Error(formatGeminiErrorMessage(err, 'openai').message);
        }
      }
      if (!isTransientAiBusyError(lastErr)) break;
    }
    throw new Error(formatGeminiErrorMessage(lastErr, 'openai').message);
  }

  if (provider === 'claude') {
    const fullSystem = responseSchema
      ? `${systemInstruction}\n\n${buildJsonSchemaInstructionHint(responseSchema)}`
      : systemInstruction;
    let lastErr: unknown;
    for (let round = 0; round < 2; round++) {
      if (round > 0) await sleepMs(getAiBackoffDelayMs(round));
      for (const model of CLAUDE_MODELS) {
        try {
          const resp = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-api-key': apiKey,
              'anthropic-version': '2023-06-01',
              'anthropic-dangerous-direct-browser-access': 'true',
            },
            body: JSON.stringify({
              model,
              max_tokens: 8192,
              system: fullSystem,
              messages: [{ role: 'user', content: contents }],
            }),
          });
          const data = (await resp.json().catch(() => ({}))) as {
            content?: Array<{ type?: string; text?: string }>;
            error?: { message?: string };
          };
          if (!resp.ok) {
            throw new Error(data?.error?.message || `Claude API error (${resp.status})`);
          }
          const text = (data.content ?? [])
            .filter((b) => b.type === 'text' && typeof b.text === 'string')
            .map((b) => b.text ?? '')
            .join('\n');
          if (resultField) {
            return {
              [resultField]: text,
              ...(litRefs.length > 0 ? { literatureReferences: litRefs } : {}),
            };
          }
          return safeParseAiJson(text, emptyJsonFallback ?? {});
        } catch (err) {
          lastErr = err;
          const msg = err instanceof Error ? err.message : String(err);
          const canRetryNext =
            err instanceof SyntaxError || /404|model|overloaded|529|503|rate_limit|429/i.test(msg);
          if (!canRetryNext) throw new Error(formatGeminiErrorMessage(err, 'claude').message);
        }
      }
      if (!isTransientAiBusyError(lastErr)) break;
    }
    throw new Error(formatGeminiErrorMessage(lastErr, 'claude').message);
  }

  const ai = new GoogleGenAI({ apiKey });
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
              ? extractClientGroundingSources(response)
              : [];
            return {
              [resultField]: response.text ?? '',
              ...(groundingSources.length > 0 ? { groundingSources } : {}),
              ...(litRefs.length > 0 ? { literatureReferences: litRefs } : {}),
            };
          }
          return safeParseAiJson(response.text, emptyJsonFallback ?? {});
        } catch (err) {
          lastErr = err;
          if (attemptWithSearch && isSearchGroundingError(err)) {
            continue;
          }
          if (!isRetryableGeminiModelError(err)) {
            throw new Error(formatGeminiErrorMessage(err, 'gemini', 'user').message);
          }
          break;
        }
      }
    }
    if (!isTransientAiBusyError(lastErr)) {
      break;
    }
  }

  throw new Error(formatGeminiErrorMessage(lastErr, 'gemini', 'user').message);
}

export interface InvokeAiOptions {
  maxAutoRetries?: number;
  signal?: AbortSignal;
  onRetry?: (status: AiRetryStatus) => void;
}

/**
 * Calls the stateless backend proxy (/api/gemini/qualitative) with the active AI provider
 * (Gemini, OpenAI, or Claude). Falls back to direct browser SDK/fetch only if the server
 * returns HTML (e.g. static preview without Express).
 * Automatically retries transient server errors (e.g. 503 high demand) with progressive backoff
 * until the request succeeds or the user cancels.
 */
export async function invokeQualitativeGemini(
  payload: QualitativeAiPayload,
  userApiKey?: string,
  opts?: InvokeAiOptions
): Promise<Record<string, unknown>> {
  const provider: AiProvider = payload.provider ?? getStoredAiProvider();
  const trimmedKey = (userApiKey ?? getStoredAiKey(provider)).trim();
  const requestPayload: QualitativeAiPayload = { ...payload, provider };
  const maxAutoRetries = Math.max(0, opts?.maxAutoRetries ?? 24);

  const localController = new AbortController();
  activeAbortControllers.add(localController);
  const externalSignal = opts?.signal;
  const onExternalAbort = () => localController.abort();
  if (externalSignal) {
    if (externalSignal.aborted) localController.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const signal = localController.signal;

  const invokeOnce = async (): Promise<{
    result?: Record<string, unknown>;
    lastStatus?: number;
    error?: unknown;
  }> => {
    let backendReturnedNonJson = false;
    let lastStatus: number | undefined;

    try {
      const resp = await fetch('/api/gemini/qualitative', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(trimmedKey
            ? {
                'x-user-ai-key': trimmedKey,
                ...(provider === 'gemini' ? { 'x-user-gemini-key': trimmedKey } : {}),
              }
            : {}),
        },
        body: JSON.stringify(requestPayload),
        signal,
      });

      lastStatus = resp.status;
      const rawText = await resp.text();
      const looksLikeHtml = /^\s*</.test(rawText);

      if (!looksLikeHtml && rawText.trim()) {
        try {
          const parsed = JSON.parse(rawText) as Record<string, unknown>;
          if (!resp.ok) {
            throw new Error(
              typeof parsed.error === 'string' && parsed.error
                ? parsed.error
                : `Gagal memanggil ${AI_PROVIDER_META[provider].shortName} API (status ${resp.status}).`
            );
          }
          return { result: parsed, lastStatus };
        } catch (parseErr) {
          if (parseErr instanceof Error && !/json|unexpected token/i.test(parseErr.message)) {
            return { error: parseErr, lastStatus };
          }
          backendReturnedNonJson = true;
        }
      } else {
        backendReturnedNonJson = true;
      }
    } catch (networkOrHttpErr) {
      if (isAiAbortError(networkOrHttpErr)) {
        return { error: createAiAbortError(), lastStatus };
      }
      if (
        networkOrHttpErr instanceof Error &&
        !/failed to fetch|networkerror|load failed|json|unexpected token/i.test(
          networkOrHttpErr.message
        )
      ) {
        return { error: networkOrHttpErr, lastStatus };
      }
      backendReturnedNonJson = true;
    }

    if (backendReturnedNonJson) {
      if (!trimmedKey) {
        return {
          lastStatus: 400,
          error: new Error(
            `Server AI lokal tidak merespons JSON. Masukkan API Key ${AI_PROVIDER_META[provider].shortName} Anda terlebih dahulu agar analisis AI berjalan langsung dari browser.`
          ),
        };
      }
      try {
        const directRes = await executeDirectBrowserAi(provider, trimmedKey, requestPayload);
        return { result: directRes };
      } catch (directErr) {
        return { error: directErr };
      }
    }

    return {
      lastStatus,
      error: new Error(`Gagal memanggil ${AI_PROVIDER_META[provider].shortName} API.`),
    };
  };

  try {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxAutoRetries; attempt++) {
      if (signal.aborted) {
        throw createAiAbortError();
      }
      const outcome = await invokeOnce();
      if (outcome.result !== undefined) {
        if (attempt > 0) {
          const doneStatus: AiRetryStatus = {
            active: false,
            attempt,
            maxRetries: maxAutoRetries,
            waitMs: 0,
            provider,
          };
          emitAiRetryStatus(doneStatus);
          opts?.onRetry?.(doneStatus);
        }
        return outcome.result;
      }

      lastError = outcome.error;
      if (
        attempt >= maxAutoRetries ||
        !isClientAutoRetryableError(lastError, outcome.lastStatus)
      ) {
        throw lastError instanceof Error
          ? lastError
          : new Error(`Gagal memanggil ${AI_PROVIDER_META[provider].shortName} API.`);
      }

      const nextAttempt = attempt + 1;
      const waitMs = getProgressiveAutoRetryDelayMs(nextAttempt);
      const retryStatus: AiRetryStatus = {
        active: true,
        attempt: nextAttempt,
        maxRetries: maxAutoRetries,
        waitMs,
        provider,
        reason: lastError instanceof Error ? lastError.message : undefined,
      };
      emitAiRetryStatus(retryStatus);
      opts?.onRetry?.(retryStatus);
      await cancellableSleepMs(waitMs, signal);
    }

    throw lastError instanceof Error
      ? lastError
      : new Error(`Gagal memanggil ${AI_PROVIDER_META[provider].shortName} API.`);
  } finally {
    activeAbortControllers.delete(localController);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
    emitAiRetryStatus({
      active: false,
      attempt: 0,
      maxRetries: maxAutoRetries,
      waitMs: 0,
      provider,
    });
  }
}

export async function fetchLiveScholarlyLiterature(
  input: LiteratureSearchInput
): Promise<LiteratureSearchResult> {
  try {
    const resp = await fetch('/api/research/literature', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const raw = await resp.text();
    if (!/^\s*</.test(raw) && raw.trim()) {
      const parsed = JSON.parse(raw) as LiteratureSearchResult & { error?: string };
      if (!resp.ok) {
        throw new Error(parsed.error || 'Gagal mencari literatur ilmiah.');
      }
      if (Array.isArray(parsed.allReferences)) {
        return parsed;
      }
    }
  } catch (err) {
    if (err instanceof Error && !/failed to fetch|networkerror|json|unexpected token/i.test(err.message)) {
      throw err;
    }
  }
  return fetchScholarlyLiterature(input);
}

function inferBrowserMediaMime(file: File): string {
  const raw = (file.type || '').split(';')[0].trim().toLowerCase();
  if (raw.startsWith('audio/') || raw.startsWith('video/')) return raw;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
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

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function transcribeMediaFile(
  file: File,
  opts?: { lang?: 'id' | 'en'; studyProgram?: string; userApiKey?: string; maxAutoRetries?: number }
): Promise<{
  transcript: string;
  sourceType: 'audio' | 'video';
  mimeType: string;
}> {
  const activeProvider = getStoredAiProvider();
  const activeKey = (opts?.userApiKey ?? getStoredAiKey(activeProvider)).trim();

  // Audio/Video transcription supports Gemini and OpenAI Whisper.
  // If user selected Claude (text-only) or left active key blank, reuse any stored Gemini/OpenAI key.
  let provider: AiProvider = activeProvider === 'openai' ? 'openai' : 'gemini';
  let trimmedKey = '';
  if (activeProvider === 'openai' || activeProvider === 'gemini') {
    if (activeKey) {
      provider = activeProvider;
      trimmedKey = activeKey;
    } else {
      const other: AiProvider = activeProvider === 'gemini' ? 'openai' : 'gemini';
      const otherKey = getStoredAiKey(other).trim();
      if (otherKey) {
        provider = other;
        trimmedKey = otherKey;
      }
    }
  } else {
    const gemKey = getStoredAiKey('gemini').trim();
    const oaiKey = getStoredAiKey('openai').trim();
    if (gemKey) {
      provider = 'gemini';
      trimmedKey = gemKey;
    } else if (oaiKey) {
      provider = 'openai';
      trimmedKey = oaiKey;
    }
  }

  const mimeType = inferBrowserMediaMime(file);
  if (!mimeType) {
    throw new Error(
      `Format ${file.name} tidak dikenali sebagai audio/video. Gunakan MP3, WAV, M4A, OGG, MP4, MOV, atau WEBM.`
    );
  }
  if (file.size > 44 * 1024 * 1024) {
    throw new Error(
      `Ukuran file "${file.name}" (${Math.round(file.size / 1024 / 1024)} MB) melebihi batas unggahan 44 MB. Kompres audio/video terlebih dahulu.`
    );
  }

  const buffer = await file.arrayBuffer();
  const maxAutoRetries = Math.max(0, opts?.maxAutoRetries ?? 16);
  const localController = new AbortController();
  activeAbortControllers.add(localController);
  const signal = localController.signal;

  const attemptTranscribe = async (): Promise<{
    result?: { transcript: string; sourceType: 'audio' | 'video'; mimeType: string };
    lastStatus?: number;
    error?: unknown;
  }> => {
    let backendReturnedNonJson = false;
    let lastStatus: number | undefined;

    try {
      const resp = await fetch('/api/media/transcribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-media-filename': encodeURIComponent(file.name),
          'x-media-mime': mimeType,
          'x-media-lang': opts?.lang === 'en' ? 'en' : 'id',
          'x-ai-provider': provider,
          ...(opts?.studyProgram ? { 'x-study-program': encodeURIComponent(opts.studyProgram) } : {}),
          ...(trimmedKey ? { 'x-user-ai-key': trimmedKey } : {}),
        },
        body: buffer,
        signal,
      });
      lastStatus = resp.status;
      const raw = await resp.text();
      if (!/^\s*</.test(raw) && raw.trim()) {
        const parsed = JSON.parse(raw) as {
          transcript?: string;
          sourceType?: 'audio' | 'video';
          mimeType?: string;
          error?: string;
        };
        if (!resp.ok) {
          throw new Error(parsed.error || `Gagal mentranskripsi media (${resp.status}).`);
        }
        if (parsed.transcript?.trim()) {
          return {
            lastStatus,
            result: {
              transcript: parsed.transcript.trim(),
              sourceType:
                parsed.sourceType ?? (mimeType.startsWith('video/') ? 'video' : 'audio'),
              mimeType: parsed.mimeType ?? mimeType,
            },
          };
        }
      } else {
        backendReturnedNonJson = true;
      }
    } catch (err) {
      if (isAiAbortError(err)) {
        return { error: createAiAbortError(), lastStatus };
      }
      if (
        err instanceof Error &&
        !/failed to fetch|networkerror|load failed|json|unexpected token/i.test(err.message)
      ) {
        return { error: err, lastStatus };
      }
      backendReturnedNonJson = true;
    }

    if (backendReturnedNonJson) {
      if (!trimmedKey) {
        return {
          lastStatus: 400,
          error: new Error(
            'Server transkripsi lokal tidak merespons. Masukkan API Key Gemini atau OpenAI di panel AI untuk mentranskripsi file audio/video.'
          ),
        };
      }
      const isVideo = mimeType.startsWith('video/');
      if (provider === 'openai') {
        try {
          const form = new FormData();
          form.append('file', new Blob([buffer], { type: mimeType }), file.name);
          form.append('model', 'whisper-1');
          const resp = await fetch('https://api.openai.com/v1/audio/transcriptions', {
            method: 'POST',
            headers: { Authorization: `Bearer ${trimmedKey}` },
            body: form,
            signal,
          });
          const data = (await resp.json().catch(() => ({}))) as {
            text?: string;
            error?: { message?: string };
          };
          if (!resp.ok) {
            throw new Error(data?.error?.message || `OpenAI Whisper error (${resp.status})`);
          }
          return {
            result: {
              transcript: (data.text ?? '').trim(),
              sourceType: isVideo ? 'video' : 'audio',
              mimeType,
            },
          };
        } catch (err) {
          return { error: err };
        }
      }

      if (provider === 'gemini') {
        const ai = new GoogleGenAI({ apiKey: trimmedKey });
        const b64 = arrayBufferToBase64(buffer);
        const initialModels = isVideo
          ? ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']
          : ['gemini-3.5-transcribe', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
        const retryModels = isVideo
          ? ['gemini-3.1-flash-lite', 'gemini-4-hydrogen']
          : ['gemini-3.1-flash-lite', 'gemini-3.5-transcribe', 'gemini-4-hydrogen'];
        let lastMediaErr: unknown;
        for (let round = 0; round < 3; round++) {
          if (round > 0) {
            await sleepMs(getAiBackoffDelayMs(round));
          }
          const models = round === 0 ? initialModels : retryModels;
          for (const model of models) {
            try {
              const response = await ai.models.generateContent({
                model,
                contents: {
                  parts: [
                    { inlineData: { mimeType, data: b64 } },
                    {
                      text: `Transkripsikan rekaman ${isVideo ? 'video' : 'audio'} ini secara verbatim dengan format [MM:SS] Pembicara: teks.`,
                    },
                  ],
                },
              });
              if (response.text?.trim()) {
                return {
                  result: {
                    transcript: response.text.trim(),
                    sourceType: isVideo ? 'video' : 'audio',
                    mimeType,
                  },
                };
              }
            } catch (err) {
              lastMediaErr = err;
              if (!isRetryableGeminiModelError(err)) {
                return { error: new Error(formatGeminiErrorMessage(err, 'gemini', 'user').message) };
              }
            }
          }
          if (!isTransientAiBusyError(lastMediaErr)) break;
        }
        if (lastMediaErr) {
          return { error: new Error(formatGeminiErrorMessage(lastMediaErr, 'gemini', 'user').message) };
        }
      }
    }

    return { error: new Error('Gagal mentranskripsi file audio/video.') };
  };

  try {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxAutoRetries; attempt++) {
      if (signal.aborted) throw createAiAbortError();
      const outcome = await attemptTranscribe();
      if (outcome.result) {
        if (attempt > 0) {
          emitAiRetryStatus({
            active: false,
            attempt,
            maxRetries: maxAutoRetries,
            waitMs: 0,
            provider,
          });
        }
        return outcome.result;
      }
      lastError = outcome.error;
      if (attempt >= maxAutoRetries || !isClientAutoRetryableError(lastError, outcome.lastStatus)) {
        throw lastError instanceof Error
          ? lastError
          : new Error('Gagal mentranskripsi file audio/video.');
      }
      const nextAttempt = attempt + 1;
      const waitMs = getProgressiveAutoRetryDelayMs(nextAttempt);
      emitAiRetryStatus({
        active: true,
        attempt: nextAttempt,
        maxRetries: maxAutoRetries,
        waitMs,
        provider,
        reason: lastError instanceof Error ? lastError.message : undefined,
      });
      await cancellableSleepMs(waitMs, signal);
    }
    throw lastError instanceof Error ? lastError : new Error('Gagal mentranskripsi file audio/video.');
  } finally {
    activeAbortControllers.delete(localController);
    emitAiRetryStatus({
      active: false,
      attempt: 0,
      maxRetries: maxAutoRetries,
      waitMs: 0,
      provider,
    });
  }
}
