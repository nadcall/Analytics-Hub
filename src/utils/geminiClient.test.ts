import assert from 'node:assert/strict';
import test from 'node:test';
import { Type } from '@google/genai';
import {
  buildJsonSchemaInstructionHint,
  buildQualitativeGeminiRequest,
  formatGeminiErrorMessage,
  getAiBackoffDelayMs,
  isRetryableGeminiModelError,
  isSearchGroundingError,
  isTransientAiBusyError,
  safeParseAiJson,
  splitTranscriptIntoChunks,
} from './geminiQualitativeSpec';
import {
  getProgressiveAutoRetryDelayMs,
  invokeQualitativeGemini,
  isClientAutoRetryableError,
} from './geminiClient';

test('buildQualitativeGeminiRequest builds multi-keyword codebook prompt and validates missing inputs', () => {
  const errRes = buildQualitativeGeminiRequest({
    action: 'generate_codebook',
    studyTitle: '',
    keywords: [],
  });
  assert.ok(errRes.error);

  const okRes = buildQualitativeGeminiRequest({
    action: 'generate_codebook',
    studyTitle: '',
    keywords: ['kader posyandu', 'kepercayaan warga'],
  });
  assert.equal(okRes.error, undefined);
  assert.ok(okRes.request?.contents.includes('"kader posyandu"'));
  assert.ok(okRes.request?.contents.includes('"kepercayaan warga"'));
});

test('formatGeminiErrorMessage unwraps nested Gemini JSON error strings cleanly', () => {
  const nested = new Error(
    JSON.stringify({
      error: {
        code: 503,
        message: 'This model is currently experiencing high demand.',
        status: 'UNAVAILABLE',
      },
    })
  );
  const formatted = formatGeminiErrorMessage(nested);
  assert.equal(formatted.isKeyError, false);
  assert.equal(formatted.isBusyError, true);
  assert.ok(formatted.message.includes('503'));
  assert.ok(formatted.message.includes('bukan kesalahan atau kuota API Key'));

  const keyErr = formatGeminiErrorMessage(new Error('API_KEY_INVALID: bad key'));
  assert.equal(keyErr.isKeyError, true);
  assert.equal(keyErr.isBusyError, false);
});

test('invokeQualitativeGemini handles HTML <!doctype response gracefully instead of throwing JSON SyntaxError', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response('<!doctype html><html><body>SPA Fallback</body></html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
    })) as typeof fetch;

  try {
    await assert.rejects(
      () =>
        invokeQualitativeGemini(
          { action: 'generate_codebook', studyTitle: 'Tes', keywords: ['uji'] },
          ''
        ),
      (err: Error) => {
        assert.ok(!/Unexpected token/i.test(err.message));
        assert.ok(err.message.includes('API Key'));
        return true;
      }
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('buildQualitativeGeminiRequest builds deductive code_by_codebook prompt from codebookDetails', () => {
  const emptyErr = buildQualitativeGeminiRequest({
    action: 'code_by_codebook',
    transcriptText: 'Wawancara peserta',
    codebookDetails: [],
    existingCodes: [],
  });
  assert.ok(emptyErr.error);

  const okRes = buildQualitativeGeminiRequest({
    action: 'code_by_codebook',
    documentTitle: 'Wawancara Bidan 01',
    transcriptText: 'Ibu sering menunda pemeriksaan karena jarak ke puskesmas jauh.',
    codebookDetails: [
      {
        name: 'Hambatan Akses Geografis',
        parentName: 'Kendala Layanan',
        definition: 'Kesulitan jarak tempuh atau transportasi menuju faskes.',
      },
    ],
  });
  assert.equal(okRes.error, undefined);
  assert.ok(okRes.request?.contents.includes('Hambatan Akses Geografis'));
  assert.ok(okRes.request?.contents.includes('Kendala Layanan'));
  assert.ok(okRes.request?.contents.includes('Kesulitan jarak tempuh'));
  assert.ok(okRes.request?.contents.includes('WAJIB persis sama'));
});

test('splitTranscriptIntoChunks covers 100% of long transcripts without cutting words and labels chunk numbers', () => {
  const paragraph = 'Ibu kader posyandu menjelaskan kondisi kesehatan balita di dusun dan kendala akses transportasi saat musim hujan tiba. ';
  const longText = Array.from({ length: 180 }, (_, idx) => `[Baris ${idx + 1}] ${paragraph}`).join('\n');
  const chunks = splitTranscriptIntoChunks(longText, 7500, 450);

  assert.ok(chunks.length >= 3, `Expected >= 3 chunks, got ${chunks.length}`);
  assert.ok(chunks[0].includes('[Baris 1]'));
  assert.ok(chunks[chunks.length - 1].includes('[Baris 180]'));

  const req = buildQualitativeGeminiRequest({
    action: 'code_by_codebook',
    documentTitle: 'Wawancara Panjang',
    chunkIndex: 1,
    totalChunks: chunks.length,
    transcriptText: chunks[1],
    codebookDetails: [{ name: 'Kendala Akses' }],
  });
  assert.ok(req.request?.contents.includes(`(Bagian 2 dari ${chunks.length})`));
});

test('buildQualitativeGeminiRequest builds logic-driven build_network prompt with frequencies & causal types', () => {
  const netReq = buildQualitativeGeminiRequest({
    action: 'build_network',
    studyTitle: 'Studi Layanan Kesehatan',
    existingCodes: ['Hambatan Biaya', 'Dukungan Kader'],
    codebookDetails: [
      { name: 'Hambatan Biaya', definition: 'Kendala ongkos ke puskesmas' },
      { name: 'Dukungan Kader', definition: 'Pendampingan kader desa' },
    ],
    codeStatsSummary: '- "Hambatan Biaya" (frekuensi: 5 kutipan)\n- "Dukungan Kader" (frekuensi: 3 kutipan)',
    documentGroupsSummary: 'Perempuan: 4 vs Laki-laki: 4',
    quotationsSummary: '[Wawancara 01] "Kader membantu mengurangi beban biaya warga"',
  });
  assert.equal(netReq.error, undefined);
  assert.ok(netReq.request?.contents.includes('influences'));
  assert.ok(netReq.request?.contents.includes('mitigates'));
  assert.ok(netReq.request?.contents.includes('Hambatan Biaya'));
  assert.ok(netReq.request?.contents.includes('Kendala ongkos ke puskesmas'));
  assert.ok(netReq.request?.contents.includes('Perempuan: 4'));
  const schemaProps = netReq.request?.responseSchema?.properties?.relations?.items?.properties as Record<string, { enum?: string[] }> | undefined;
  assert.ok(schemaProps?.relation?.enum?.includes('mitigates'));
  assert.ok(schemaProps?.relation?.enum?.includes('contradicts'));
});

test('buildQualitativeGeminiRequest classifies codebook & coding by Jurusan (studyProgram) and Jenjang (degreeLevel)', () => {
  const cbReq = buildQualitativeGeminiRequest({
    action: 'generate_codebook',
    studyTitle: 'Resiliensi Mahasiswa Rantau',
    studyProgram: 'Psikologi',
    degreeLevel: 'tesis',
    keywords: ['regulasi emosi', 'dukungan sosial'],
  });
  assert.equal(cbReq.error, undefined);
  assert.ok(cbReq.request?.contents.includes('Psikologi'));
  assert.ok(cbReq.request?.contents.includes('Tesis (S2)'));
  assert.ok(cbReq.request?.systemInstruction.includes('Psikologi'));

  const codeReq = buildQualitativeGeminiRequest({
    action: 'code_by_codebook',
    documentTitle: 'Wawancara Mahasiswa 01',
    transcriptText: 'Saya sering merasa cemas saat jauh dari keluarga, lalu mencoba menenangkan diri.',
    studyProgram: 'Psikologi',
    degreeLevel: 'disertasi',
    codebookDetails: [{ name: 'Regulasi Emosi', definition: 'Strategi mengelola emosi negatif' }],
  });
  assert.equal(codeReq.error, undefined);
  assert.ok(codeReq.request?.contents.includes('Psikologi'));
  assert.ok(codeReq.request?.contents.includes('DISERTASI'));
});

test('buildQualitativeGeminiRequest includes recent research (2021-2026) directive when includeRecentResearch is enabled', () => {
  const repReq = buildQualitativeGeminiRequest({
    action: 'write_full_report',
    studyTitle: 'Dinamika Coping Stres Akademik',
    studyProgram: 'Psikologi',
    degreeLevel: 'skripsi',
    includeRecentResearch: true,
    existingCodes: ['Regulasi Emosi'],
  });
  assert.equal(repReq.error, undefined);
  assert.ok(repReq.request?.contents.includes('2021–2026'));
  assert.ok(repReq.request?.contents.includes('Psikologi'));

  const repNoRecent = buildQualitativeGeminiRequest({
    action: 'write_full_report',
    studyTitle: 'Dinamika Coping Stres Akademik',
    studyProgram: 'Psikologi',
    degreeLevel: 'skripsi',
    includeRecentResearch: false,
    existingCodes: ['Regulasi Emosi'],
  });
  assert.equal(repNoRecent.error, undefined);
  assert.ok(!repNoRecent.request?.contents.includes('DUKUNGAN PENELITIAN TERBARU'));
});

test('buildJsonSchemaInstructionHint & safeParseAiJson handle OpenAI/Claude structured JSON reliably', () => {
  const hint = buildJsonSchemaInstructionHint({
    type: Type.OBJECT,
    properties: {
      relations: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            relation: { type: Type.STRING, enum: ['causes', 'mitigates'] },
          },
        },
      },
    },
  });
  assert.ok(hint.includes('causes'));
  assert.ok(hint.includes('mitigates'));

  const parsedFenced = safeParseAiJson(
    'Berikut hasil JSON:\n```json\n{"groups":[{"groupName":"Regulasi Emosi"}]}\n```\nSemoga membantu!'
  );
  assert.equal((parsedFenced.groups as Array<{ groupName: string }>)[0].groupName, 'Regulasi Emosi');
});

test('formatGeminiErrorMessage formats OpenAI and Claude key/quota errors accurately', () => {
  const openaiKeyErr = formatGeminiErrorMessage(new Error('Incorrect API key provided'), 'openai');
  assert.equal(openaiKeyErr.isKeyError, true);
  assert.ok(openaiKeyErr.message.includes('OpenAI'));

  const claudeKeyErr = formatGeminiErrorMessage(new Error('invalid x-api-key'), 'claude');
  assert.equal(claudeKeyErr.isKeyError, true);
  assert.ok(claudeKeyErr.message.includes('Claude'));

  const quotaServerErr = formatGeminiErrorMessage(
    new Error('You exceeded your current quota, please check your plan and billing details.'),
    'gemini',
    'server'
  );
  assert.equal(quotaServerErr.isQuotaError, true);
  assert.ok(quotaServerErr.message.includes('bawaan server'));

  const quotaUserErr = formatGeminiErrorMessage(
    new Error('You exceeded your current quota, please check your plan and billing details.'),
    'gemini',
    'user'
  );
  assert.equal(quotaUserErr.isQuotaError, true);
  assert.ok(quotaUserErr.message.includes('yang Anda masukkan'));
});

test('invokeQualitativeGemini forwards selected provider (openai/claude) and x-user-ai-key header', async () => {
  const origFetch = globalThis.fetch;
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};

  globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
    capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    return new Response(JSON.stringify({ groups: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    await invokeQualitativeGemini(
      {
        action: 'generate_codebook',
        provider: 'claude',
        studyTitle: 'Studi Kopi',
        keywords: ['kualitas'],
      },
      'sk-ant-test-key'
    );
    assert.equal(capturedBody.provider, 'claude');
    assert.equal(capturedHeaders['x-user-ai-key'], 'sk-ant-test-key');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('buildQualitativeGeminiRequest builds classify_cases prompt and schema for Case Classification & Groups', () => {
  const errRes = buildQualitativeGeminiRequest({
    action: 'classify_cases',
    documentsForClassification: [],
  });
  assert.ok(errRes.error);

  const okRes = buildQualitativeGeminiRequest({
    action: 'classify_cases',
    studyTitle: 'Burnout Mahasiswa S2',
    studyProgram: 'Psikologi Klinis',
    degreeLevel: 'tesis',
    documentsForClassification: [
      {
        id: 'd1',
        title: 'Wawancara R1 - Dina',
        sourceType: 'interview',
        excerpt: 'Narasumber: Dina\nPeran: Mahasiswa S2 Semester 4\nLokasi: Yogyakarta\nTugas tesis cukup berat.',
      },
    ],
  });
  assert.equal(okRes.error, undefined);
  assert.ok(okRes.request?.contents.includes('Case Classification'));
  assert.ok(okRes.request?.contents.includes('Wawancara R1 - Dina'));
  assert.ok(okRes.request?.contents.includes('Psikologi Klinis'));
  assert.ok(okRes.request?.responseSchema?.properties?.cases);
  assert.ok(okRes.request?.responseSchema?.properties?.groups);
});

test('safeParseAiJson recovers from missing commas, trailing commas, unescaped inner quotes, and truncated arrays', () => {
  // 1. Missing comma between array items + trailing comma
  const missingComma = `{
    "suggestions": [
      {"codeName": "Stres", "exactQuote": "lelah sekali"}
      {"codeName": "Koping", "exactQuote": "cari dukungan"},
    ]
  }`;
  const res1 = safeParseAiJson(missingComma) as { suggestions: { codeName: string }[] };
  assert.equal(res1.suggestions.length, 2);
  assert.equal(res1.suggestions[1].codeName, 'Koping');

  // 2. Truncated output mid-array after previous complete item
  const truncated = `{
    "suggestions": [
      {"codeName": "Stres", "exactQuote": "tugas menumpuk"},
      {"codeName": "Insomnia", "exactQuote": "tidak bisa tidur`;
  const res2 = safeParseAiJson(truncated) as { suggestions: { codeName: string }[] };
  assert.equal(res2.suggestions.length, 1);
  assert.equal(res2.suggestions[0].codeName, 'Stres');

  // 3. Unescaped double quotes inside verbatim quote text
  const innerQuotes = `{"suggestions":[{"codeName":"Komunikasi","exactQuote":"Dosen bilang "perbaiki bab empat" kemarin"}]}`;
  const res3 = safeParseAiJson(innerQuotes) as { suggestions: { exactQuote: string }[] };
  assert.equal(res3.suggestions.length, 1);
  assert.ok(res3.suggestions[0].exactQuote.includes('perbaiki bab empat'));

  // 4. Friendly error message when JSON SyntaxError cannot be parsed
  const fmt = formatGeminiErrorMessage(
    new SyntaxError("Expected ',' or ']' after array element in JSON at position 23227 (line 38 column 8)"),
    'gemini'
  );
  assert.ok(fmt.message.includes('terpotong atau tidak lengkap'));
});

test('backoff delay, grounding 503 bypass, and transient busy detection handle 503 spikes cleanly', () => {
  assert.equal(getAiBackoffDelayMs(0, 0.5), 0);
  assert.ok(getAiBackoffDelayMs(1, 0) >= 900);
  assert.ok(getAiBackoffDelayMs(2, 1) > getAiBackoffDelayMs(1, 1));

  const err503 = new Error('503 UNAVAILABLE: This model is currently experiencing high demand.');
  assert.equal(isTransientAiBusyError(err503), true);
  assert.equal(isSearchGroundingError(err503), true);
  assert.equal(isRetryableGeminiModelError(err503), true);

  const authErr = new Error('401 API_KEY_INVALID');
  assert.equal(isTransientAiBusyError(authErr), false);
  assert.equal(isRetryableGeminiModelError(authErr), false);
});

test('invokeQualitativeGemini auto-reloads on consecutive 503 errors until response succeeds and skips retry on 400 key errors', async () => {
  const origFetch = globalThis.fetch;
  let calls = 0;

  globalThis.fetch = (async () => {
    calls += 1;
    if (calls < 3) {
      return new Response(
        JSON.stringify({ error: 'Server model Google Gemini sedang sibuk (503).' }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ groups: [{ groupName: 'Pulih Otomatis' }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const retryAttempts: number[] = [];
    const res = (await invokeQualitativeGemini(
      { action: 'generate_codebook', studyTitle: 'Uji Auto Reload', keywords: ['uji'] },
      'AIza-test-key',
      {
        maxAutoRetries: 4,
        onRetry: (st) => {
          if (st.active) retryAttempts.push(st.attempt);
        },
      }
    )) as { groups: { groupName: string }[] };
    assert.equal(calls, 3);
    assert.deepEqual(retryAttempts, [1, 2]);
    assert.equal(res.groups[0].groupName, 'Pulih Otomatis');
  } finally {
    globalThis.fetch = origFetch;
  }

  // Non-retryable 400 key error must fail fast in 1 attempt
  let keyCalls = 0;
  globalThis.fetch = (async () => {
    keyCalls += 1;
    return new Response(JSON.stringify({ error: 'API Key Gemini pribadi Anda tidak valid.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    await assert.rejects(() =>
      invokeQualitativeGemini(
        { action: 'generate_codebook', studyTitle: 'Uji Bad Key', keywords: ['uji'] },
        'bad-key',
        { maxAutoRetries: 5 }
      )
    );
    assert.equal(keyCalls, 1);
  } finally {
    globalThis.fetch = origFetch;
  }

  assert.ok(getProgressiveAutoRetryDelayMs(1, 0) >= 1400);
  assert.equal(isClientAutoRetryableError(new Error('503 UNAVAILABLE'), 503), true);
  assert.equal(isClientAutoRetryableError(new Error('You exceeded your current quota'), 429), false);
});



