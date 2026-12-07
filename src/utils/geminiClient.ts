import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  buildQualitativeGeminiRequest,
  formatGeminiErrorMessage,
  safeParseAiJson,
  type QualitativeAiPayload,
} from './geminiQualitativeSpec';

const MODEL_CANDIDATES = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];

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

async function executeDirectBrowserGemini(
  apiKey: string,
  payload: QualitativeAiPayload
): Promise<Record<string, unknown>> {
  const built = buildQualitativeGeminiRequest(payload);
  if (built.error || !built.request) {
    throw new Error(built.error || 'Permintaan AI tidak valid.');
  }
  const { contents, systemInstruction, responseSchema, emptyJsonFallback, resultField } =
    built.request;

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

  for (const model of MODEL_CANDIDATES) {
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
          };
        }
        return safeParseAiJson(response.text, emptyJsonFallback ?? {});
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        const isSearchUnsupported =
          attemptWithSearch && /tool|search|grounding|unsupported|400/i.test(msg);
        if (isSearchUnsupported) {
          continue;
        }
        const canRetryNextModel =
          err instanceof SyntaxError ||
          /503|unavailable|high demand|not found|404|model|unterminated/i.test(msg);
        if (!canRetryNextModel) {
          throw new Error(formatGeminiErrorMessage(err).message);
        }
        break;
      }
    }
  }

  throw new Error(formatGeminiErrorMessage(lastErr).message);
}

/**
 * Calls the stateless backend proxy (/api/gemini/qualitative) first.
 * If the environment returns HTML (e.g. <!doctype html> in static/PWA shared previews without Express)
 * or fails due to non-JSON response, seamlessly falls back to direct browser @google/genai
 * using the user's own API key (zero server storage).
 */
export async function invokeQualitativeGemini(
  payload: QualitativeAiPayload,
  userGeminiKey?: string
): Promise<Record<string, unknown>> {
  const trimmedKey = userGeminiKey?.trim() ?? '';
  let backendReturnedNonJson = false;

  try {
    const resp = await fetch('/api/gemini/qualitative', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(trimmedKey ? { 'x-user-gemini-key': trimmedKey } : {}),
      },
      body: JSON.stringify(payload),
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
              : `Gagal memanggil Gemini API (status ${resp.status}).`
          );
        }
        return parsed;
      } catch (parseErr) {
        // Re-throw if parsed.error was already extracted above
        if (parseErr instanceof Error && !/json|unexpected token/i.test(parseErr.message)) {
          throw parseErr;
        }
        backendReturnedNonJson = true;
      }
    } else {
      backendReturnedNonJson = true;
    }
  } catch (networkOrHttpErr) {
    // Only fall back on transport/non-JSON issues; re-throw real API errors (400/401/403/502 JSON)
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
        'Server AI lokal tidak merespons JSON. Masukkan Gemini API Key Anda terlebih dahulu agar analisis AI berjalan langsung dari browser.'
      );
    }
    return executeDirectBrowserGemini(trimmedKey, payload);
  }

  throw new Error('Gagal memanggil Gemini API.');
}
