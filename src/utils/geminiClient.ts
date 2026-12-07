import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  buildJsonSchemaInstructionHint,
  buildQualitativeGeminiRequest,
  formatGeminiErrorMessage,
  safeParseAiJson,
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
const PROVIDER_STORAGE_KEY = 'analyticshub_ai_provider';
const LEGACY_GEMINI_KEY = 'analyticshub_user_gemini_key';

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
    throw new Error(formatGeminiErrorMessage(lastErr, 'openai').message);
  }

  if (provider === 'claude') {
    const fullSystem = responseSchema
      ? `${systemInstruction}\n\n${buildJsonSchemaInstructionHint(responseSchema)}`
      : systemInstruction;
    let lastErr: unknown;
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

  for (const model of GEMINI_MODELS) {
    for (const attemptWithSearch of useSearchGrounding ? [true, false] : [false]) {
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
        const msg = err instanceof Error ? err.message : String(err);
        const isSearchUnsupportedOrQuota =
          attemptWithSearch &&
          /tool|search|grounding|unsupported|quota|resource_exhausted|429|400/i.test(msg);
        if (isSearchUnsupportedOrQuota) {
          continue;
        }
        const canRetryNextModel =
          err instanceof SyntaxError ||
          /503|429|quota|resource_exhausted|rate_limit|unavailable|high demand|not found|404|model|unterminated/i.test(
            msg
          );
        if (!canRetryNextModel) {
          throw new Error(formatGeminiErrorMessage(err, 'gemini', 'user').message);
        }
        break;
      }
    }
  }

  throw new Error(formatGeminiErrorMessage(lastErr, 'gemini', 'user').message);
}

/**
 * Calls the stateless backend proxy (/api/gemini/qualitative) with the active AI provider
 * (Gemini, OpenAI, or Claude). Falls back to direct browser SDK/fetch only if the server
 * returns HTML (e.g. static preview without Express).
 */
export async function invokeQualitativeGemini(
  payload: QualitativeAiPayload,
  userApiKey?: string
): Promise<Record<string, unknown>> {
  const provider: AiProvider = payload.provider ?? getStoredAiProvider();
  const trimmedKey = (userApiKey ?? getStoredAiKey(provider)).trim();
  const requestPayload: QualitativeAiPayload = { ...payload, provider };
  let backendReturnedNonJson = false;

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
    });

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
        return parsed;
      } catch (parseErr) {
        if (parseErr instanceof Error && !/json|unexpected token/i.test(parseErr.message)) {
          throw parseErr;
        }
        backendReturnedNonJson = true;
      }
    } else {
      backendReturnedNonJson = true;
    }
  } catch (networkOrHttpErr) {
    if (
      networkOrHttpErr instanceof Error &&
      !/failed to fetch|networkerror|load failed|json|unexpected token/i.test(
        networkOrHttpErr.message
      )
    ) {
      throw networkOrHttpErr;
    }
    backendReturnedNonJson = true;
  }

  if (backendReturnedNonJson) {
    if (!trimmedKey) {
      throw new Error(
        `Server AI lokal tidak merespons JSON. Masukkan API Key ${AI_PROVIDER_META[provider].shortName} Anda terlebih dahulu agar analisis AI berjalan langsung dari browser.`
      );
    }
    return executeDirectBrowserAi(provider, trimmedKey, requestPayload);
  }

  throw new Error(`Gagal memanggil ${AI_PROVIDER_META[provider].shortName} API.`);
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
