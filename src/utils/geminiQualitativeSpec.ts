import { Type, type Schema } from '@google/genai';

export type QualitativeAiAction =
  | 'suggest_codes'
  | 'code_by_codebook'
  | 'summarize_interview'
  | 'synthesize_themes'
  | 'generate_codebook'
  | 'group_codebook'
  | 'build_network'
  | 'write_full_report';

export interface CodebookDetailInput {
  name: string;
  parentName?: string;
  definition?: string;
}

export interface QualitativeAiPayload {
  action: QualitativeAiAction;
  transcriptText?: string;
  documentTitle?: string;
  chunkIndex?: number;
  totalChunks?: number;
  existingCodes?: string[];
  codebookDetails?: CodebookDetailInput[];
  codeStatsSummary?: string;
  documentGroupsSummary?: string;
  wordCountSummary?: string;
  matrixSummary?: string;
  quotationsSummary?: string;
  studyTitle?: string;
  researchFocus?: string;
  keywords?: string[];
  documentsSummary?: string;
  relationsSummary?: string;
  memosSummary?: string;
  quantAnalysesSummary?: string;
}

/**
 * Splits a full interview transcript or PDF text into overlapping paragraph-aware chunks
 * so AI reads 100% of long documents without dropping middle or ending sections.
 */
export function splitTranscriptIntoChunks(
  text: string,
  maxChunkChars = 7500,
  overlapChars = 450
): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= maxChunkChars) return [clean];

  const chunks: string[] = [];
  let start = 0;

  while (start < clean.length) {
    let end = Math.min(clean.length, start + maxChunkChars);
    if (end < clean.length) {
      // Prefer breaking on paragraph, newline, or sentence punctuation near the end of window
      const minBreak = start + Math.floor(maxChunkChars * 0.65);
      const paraBreak = clean.lastIndexOf('\n\n', end);
      const lineBreak = clean.lastIndexOf('\n', end);
      const periodBreak = clean.lastIndexOf('. ', end);

      if (paraBreak >= minBreak) {
        end = paraBreak + 2;
      } else if (lineBreak >= minBreak) {
        end = lineBreak + 1;
      } else if (periodBreak >= minBreak) {
        end = periodBreak + 2;
      }
    }

    const slice = clean.slice(start, end).trim();
    if (slice) chunks.push(slice);
    if (end >= clean.length) break;

    const nextStart = Math.max(start + 1, end - overlapChars);
    // Align overlap start to a whitespace boundary to avoid cutting a word in half
    const wsAfter = clean.indexOf(' ', nextStart);
    start = wsAfter !== -1 && wsAfter < end ? wsAfter + 1 : nextStart;
  }

  return chunks;
}

export interface BuiltGeminiRequest {
  contents: string;
  systemInstruction: string;
  responseSchema?: Schema;
  emptyJsonFallback?: Record<string, unknown>;
  resultField?: 'memoText' | 'synthesisText' | 'reportMarkdown';
}

export function buildQualitativeGeminiRequest(
  payload: QualitativeAiPayload
): { error?: string; request?: BuiltGeminiRequest } {
  const {
    action,
    transcriptText,
    documentTitle,
    chunkIndex,
    totalChunks,
    existingCodes,
    codebookDetails,
    codeStatsSummary,
    documentGroupsSummary,
    wordCountSummary,
    matrixSummary,
    quotationsSummary,
    studyTitle,
    researchFocus,
    keywords,
    documentsSummary,
    relationsSummary,
    memosSummary,
    quantAnalysesSummary,
  } = payload;

  if (action === 'build_network') {
    if (!existingCodes || existingCodes.length < 2) {
      return { error: 'Minimal perlu 2 kode untuk membangun relasi network.' };
    }
    const codebookFormatted =
      codebookDetails && codebookDetails.length > 0
        ? codebookDetails
            .map(
              (c, i) =>
                `${i + 1}. ${c.name}${c.parentName ? ` [Induk: ${c.parentName}]` : ''}${c.definition ? ` — Definisi: ${c.definition}` : ''}`
            )
            .join('\n')
        : existingCodes.map((c, i) => `${i + 1}. ${c}`).join('\n');

    return {
      request: {
        contents: [
          studyTitle?.trim() ? `Judul Penelitian: "${studyTitle.trim()}"` : '',
          `Daftar Kode dalam Codebook:\n${codebookFormatted}`,
          codeStatsSummary?.trim()
            ? `Statistik Frekuensi (Groundedness) & Co-occurrence Kode:\n${codeStatsSummary.slice(0, 8000)}`
            : '',
          documentGroupsSummary?.trim()
            ? `Pola Perbandingan Grup Dokumen:\n${documentGroupsSummary.slice(0, 4000)}`
            : '',
          quotationsSummary?.trim()
            ? `Ringkasan Kutipan Terkode:\n${quotationsSummary.slice(0, 14000)}`
            : '',
          `ATURAN LOGIKA PENYUSUNAN NETWORK KONSEPTUAL:
1. Perhatikan frekuensi kemunculan kode, definisi Codebook, hierarki induk-anak, dan pola co-occurrence serta isi kutipan. Akar penyebab/pemicu mengarah ke dampak; faktor pendukung meringankan hambatan atau memperkuat hasil.
2. Pilih jenis "relation" yang paling tepat & BERVARIASI secara logika riset dari tepat 7 nilai enum berikut:
   - "causes" = pemicu/penyebab yang berdampak langsung terjadinya target (mis. jarak jauh causes keterlambatan)
   - "mitigates" = solusi/dukungan yang meringankan atau meredam hambatan target (mis. bantuan kader mitigates beban biaya)
   - "supports" = faktor positif yang memperkuat/mendorong target (mis. kepercayaan warga supports kepatuhan)
   - "contradicts" = menghambat, melemahkan, atau bertentangan secara makna dengan target (mis. stigma contradicts partisipasi)
   - "is_part_of" = sub-tema yang merupakan bagian dari kategori induk target
   - "associated_with" = muncul beriringan / berkorelasi tanpa arah kausal sepihak
   - "influences" = berpengaruh membentuk dinamika target secara umum (HANYA pakai bila 6 tipe spesifik di atas kurang tepat!)
3. DILARANG KERAS memakai "influences" untuk semua relasi! Analisis perbedaan peran tiap pasangan kode sehingga jaringan mencerminkan relasi spesifik (causes, mitigates, supports, contradicts, is_part_of, associated_with, influences).
4. Isi "strength" dengan "high", "medium", atau "low" berdasarkan bukti kutipan & frekuensinya.
5. Isi "rationale" (1 kalimat Bahasa Indonesia yang jelas) yang menjelaskan bukti logika hubungan kedua kode tersebut.
6. Gunakan NAMA KODE PERSIS dari daftar Codebook di atas (maksimal 14 relasi paling bermakna & non-redundan membentuk struktur network yang rapi, hindari spaghetti graph yang semua node saling terhubung).`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        systemInstruction:
          'Anda adalah peneliti kualitatif senior ahli axial coding & pemodelan kausal (ATLAS.ti/NVivo). Bangun jaringan relasi antar-kode yang tajam, terstruktur (tidak penuh garis bertumpuk), dan menggunakan variasi tipe relasi logis yang akurat sesuai bukti.',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            relations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  sourceCodeName: { type: Type.STRING },
                  targetCodeName: { type: Type.STRING },
                  relation: {
                    type: Type.STRING,
                    enum: [
                      'causes',
                      'influences',
                      'mitigates',
                      'supports',
                      'contradicts',
                      'is_part_of',
                      'associated_with',
                    ],
                  },
                  strength: {
                    type: Type.STRING,
                    enum: ['high', 'medium', 'low'],
                  },
                  rationale: { type: Type.STRING },
                },
                required: ['sourceCodeName', 'targetCodeName', 'relation', 'strength', 'rationale'],
              },
            },
          },
          required: ['relations'],
        },
        emptyJsonFallback: { relations: [] },
      },
    };
  }

  if (action === 'write_full_report') {
    const title = studyTitle?.trim() || 'Laporan Penelitian';
    return {
      request: {
        contents: [
          `Tulislah naskah laporan hasil penelitian akademik yang lengkap, mendalam, dan siap terbit dalam format Markdown untuk penelitian berjudul "${title}".`,
          researchFocus?.trim() ? `Deskripsi / Fokus Penelitian:\n${researchFocus.trim()}` : '',
          documentsSummary?.trim()
            ? `Ringkasan Dokumen & Narasumber:\n${documentsSummary.slice(0, 10000)}`
            : '',
          documentGroupsSummary?.trim()
            ? `Grup Dokumen & Perbandingan Lintas Kelompok:\n${documentGroupsSummary.slice(0, 4000)}`
            : '',
          existingCodes && existingCodes.length > 0
            ? `Codebook (Tema & Kode): ${existingCodes.join(', ')}`
            : '',
          wordCountSummary?.trim()
            ? `Statistik Word Count (Kata Terbanyak):\n${wordCountSummary.slice(0, 4000)}`
            : '',
          matrixSummary?.trim()
            ? `Matriks Kode (Frekuensi, Co-Occurrence & Grup Dokumen):\n${matrixSummary.slice(0, 6000)}`
            : '',
          quotationsSummary?.trim()
            ? `Kutipan Verbatim Terkode:\n${quotationsSummary.slice(0, 14000)}`
            : '',
          relationsSummary?.trim()
            ? `Relasi Konseptual Network:\n${relationsSummary.slice(0, 5000)}`
            : '',
          memosSummary?.trim() ? `Memo Analitik:\n${memosSummary.slice(0, 4000)}` : '',
          quantAnalysesSummary?.trim()
            ? `Temuan Statistik Kuantitatif:\n${quantAnalysesSummary.slice(0, 6000)}`
            : '',
          'Struktur tulisan wajib mencakup: (1) Pendahuluan & Konteks Metodologis, (2) Profil Data, Grup Narasumber & Analisis Word Count (sertakan tabel Markdown kata terbanyak), (3) Hasil & Pembahasan Mendalam per Tema lengkap dengan kutipan langsung (blockquote > "..."), (4) Matriks Keterikatan Kode & Perbandingan Grup Dokumen (sertakan tabel Markdown matriks), (5) Dinamika Hubungan Kausal Antar-Tema (Network View & alasan logis tiap hubungan), dan (6) Kesimpulan serta Rekomendasi Praktis/Akademik. Tulis dalam Bahasa Indonesia akademik yang mengalir alami dan setia pada angka serta kutipan verbatim.',
        ]
          .filter(Boolean)
          .join('\n\n'),
        systemInstruction:
          'Anda adalah peneliti senior dan penulis artikel jurnal ilmiah bereputasi. Susun naskah penelitian yang koheren, analitis, dilengkapi tabel word count, matriks perbandingan grup/kode, serta logika relasi konseptual, setia pada kutipan verbatim dan angka yang diberikan tanpa mengarang data baru.',
        resultField: 'reportMarkdown',
      },
    };
  }

  if (action === 'generate_codebook') {
    const title = studyTitle?.trim() || documentTitle?.trim() || '';
    const cleanKeywords = Array.isArray(keywords)
      ? keywords.map((k) => String(k).trim()).filter(Boolean)
      : [];
    if (!title && cleanKeywords.length === 0) {
      return {
        error: 'Judul penelitian atau minimal 1 kata kunci wajib diisi untuk menyusun codebook.',
      };
    }
    return {
      request: {
        contents: [
          `Susun struktur Codebook penelitian kualitatif yang relevan dan operasional:`,
          title ? `JUDUL PENELITIAN: "${title}"` : '',
          cleanKeywords.length > 0
            ? `KATA KUNCI TOPIK PENELITIAN (${cleanKeywords.length} kata kunci): ${cleanKeywords.map((k) => `"${k}"`).join(', ')}. Pastikan seluruh kata kunci ini terakomodasi dalam kelompok tema (groupName) dan sub-kode yang tepat.`
            : '',
          researchFocus?.trim() ? `FOKUS / PERTANYAAN RISET: ${researchFocus.trim()}` : '',
          existingCodes && existingCodes.length > 0
            ? `Kode yang sudah ada saat ini: ${existingCodes.join(', ')}. Lengkapi tanpa menduplikasi secara persis.`
            : '',
          'Kelompokkan kode ke dalam 3 hingga 5 kategori induk (groupName) yang logis, masing-masing memiliki 3 hingga 4 sub-kode (codes) beserta definisi operasional singkat dalam Bahasa Indonesia.',
        ]
          .filter(Boolean)
          .join('\n\n'),
        systemInstruction:
          'Anda adalah ahli metodologi penelitian kualitatif. Susun codebook hierarkis lengkap (3-5 groups, setiap group wajib berisi array codes minimal 3 item dengan name & definition <= 15 kata, serta color hex seperti #0F766E).',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            groups: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  groupName: { type: Type.STRING },
                  color: { type: Type.STRING },
                  definition: { type: Type.STRING },
                  codes: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        name: { type: Type.STRING },
                        definition: { type: Type.STRING },
                      },
                      required: ['name', 'definition'],
                    },
                  },
                },
                required: ['groupName', 'color', 'codes'],
              },
            },
          },
          required: ['groups'],
        },
        emptyJsonFallback: { groups: [] },
      },
    };
  }

  if (action === 'group_codebook') {
    if (!existingCodes || existingCodes.length < 2) {
      return { error: 'Minimal perlu 2 kode di codebook untuk dikelompokkan.' };
    }
    return {
      request: {
        contents: [
          studyTitle?.trim() ? `Konteks judul penelitian: "${studyTitle.trim()}"` : '',
          `Kelompokkan daftar kode kualitatif berikut menjadi kategori tematik (axial coding / parent groups):`,
          existingCodes.map((c, i) => `${i + 1}. ${c}`).join('\n'),
          'Pastikan setiap kode dalam daftar masuk tepat ke satu groupName yang sesuai.',
        ]
          .filter(Boolean)
          .join('\n\n'),
        systemInstruction:
          'Anda adalah ahli analisis data kualitatif. Kelompokkan kode-kode yang ada ke dalam tema induk (code groups) yang bermakna dalam Bahasa Indonesia. Jawab ringkas.',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            groups: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  groupName: { type: Type.STRING },
                  color: { type: Type.STRING },
                  definition: { type: Type.STRING },
                  codeNames: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
        emptyJsonFallback: { groups: [] },
      },
    };
  }

  if (action === 'code_by_codebook') {
    const entries: CodebookDetailInput[] =
      codebookDetails && codebookDetails.length > 0
        ? codebookDetails
        : (existingCodes ?? []).map((name) => ({ name }));

    if (entries.length === 0) {
      return {
        error: 'Codebook masih kosong. Buat atau impor codebook terlebih dahulu sebelum melakukan auto-coding.',
      };
    }
    if (!transcriptText?.trim()) {
      return { error: 'Teks transkrip wawancara masih kosong.' };
    }

    const clipped = transcriptText.slice(0, 24000);
    const partLabel =
      totalChunks && totalChunks > 1
        ? ` (Bagian ${(chunkIndex ?? 0) + 1} dari ${totalChunks})`
        : '';
    const codebookLines = entries
      .map(
        (c, i) =>
          `${i + 1}. "${c.name}"${c.parentName ? ` (Tema Induk: ${c.parentName})` : ''}${c.definition ? ` — Definisi: ${c.definition}` : ''}`
      )
      .join('\n');

    return {
      request: {
        contents: [
          `Tugas: Lakukan deductive & interpretive coding menyeluruh pada teks "${documentTitle || 'Wawancara'}"${partLabel} dengan menelaah setiap paragraf dari awal sampai akhir, lalu mencocokkan makna tiap segmen ke CODEBOOK PENELITI.`,
          `DAFTAR CODEBOOK RESMI (GUNAKAN NAMA KODE PERSIS DARI DAFTAR INI):\n${codebookLines}`,
          `ATURAN DEDUCTIVE CODING MENDALAM:\n1. Baca SELURUH isi teks bagian ini secara urut dari kalimat pertama hingga terakhir (awal, tengah, akhir) — jangan berhenti hanya di paragraf pembuka.\n2. Gunakan LOGIKA KONSEPTUAL & INTERPRETIF (bukan sekadar pencocokan kata persis): narasumber sering menyampaikan ide, pengalaman, keluhan, sikap, atau kondisi secara tersirat tanpa menyebut istilah Codebook secara literal. Jika secara makna logis suatu pernyataan mencerminkan atau relevan dengan definisi salah satu kode, tetap coding ke kode yang paling tepat.\n3. Temukan sebanyak mungkin segmen bermakna yang benar-benar relevan di seluruh bagian teks ini (umumnya 6 hingga 20 segmen per bagian teks jika dokumen padat informasi; satu paragraf dapat dipecah menjadi beberapa kutipan atau diberi lebih dari satu kode bila mengandung dua tema berbeda).\n4. "codeName" WAJIB persis sama dengan salah satu nama di daftar Codebook resmi di atas.\n5. "exactQuote" WAJIB kutipan verbatim persis kata-per-kata yang tertulis di teks transkrip (jangan memparafrase).\n6. Isi "rationale" (1-2 kalimat ringkas Bahasa Indonesia) yang menjelaskan logika kecocokan makna antara kutipan tersebut dan kode/definisi Codebook.`,
          `TEKS DOKUMEN${partLabel}:\n${clipped}`,
        ].join('\n\n'),
        systemInstruction:
          'Anda adalah asisten peneliti kualitatif ahli deductive & interpretive coding. Telaah seluruh teks secara menyeluruh tanpa melewatkan bagian tengah/akhir, gunakan penalaran makna logis untuk memetakan pernyataan implisit maupun eksplisit ke daftar Codebook yang paling sesuai, dan kembalikan semua temuan relevan dengan exactQuote verbatim persis.',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            suggestions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  codeName: { type: Type.STRING },
                  parentCode: { type: Type.STRING },
                  definition: { type: Type.STRING },
                  exactQuote: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                },
                required: ['codeName', 'exactQuote', 'rationale'],
              },
            },
          },
          required: ['suggestions'],
        },
        emptyJsonFallback: { suggestions: [] },
      },
    };
  }

  if (action === 'suggest_codes') {
    if (!transcriptText?.trim()) {
      return { error: 'Teks transkrip wawancara masih kosong.' };
    }
    const clipped = transcriptText.slice(0, 24000);
    const partLabel =
      totalChunks && totalChunks > 1
        ? ` (Bagian ${(chunkIndex ?? 0) + 1} dari ${totalChunks})`
        : '';
    return {
      request: {
        contents: [
          `Analisis seluruh transkrip wawancara "${documentTitle || 'Wawancara'}"${partLabel} ini secara tematik dari awal hingga akhir.`,
          existingCodes && existingCodes.length > 0
            ? `Kode yang sudah ada di codebook: ${existingCodes.join(', ')}. Gunakan ulang kode yang relevan atau buat kode baru jika muncul tema baru.`
            : 'Buat daftar kode tematik yang ringkas, jelas, dan akademis dalam Bahasa Indonesia.',
          'Baca seluruh bagian teks secara menyeluruh dan pilih hingga 16 segmen paling bermakna (awal, tengah, akhir). Untuk setiap saran coding, berikan kutipan PERSIS (verbatim substring) dari transkrip agar dapat ditandai langsung di dokumen.',
          `TRANSKRIP${partLabel}:\n${clipped}`,
        ].join('\n\n'),
        systemInstruction:
          'Anda adalah asisten peneliti kualitatif ahli metodologi Grounded Theory & analisis tematik. Jawab ringkas dalam Bahasa Indonesia yang natural dan akademis.',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            suggestions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  codeName: { type: Type.STRING },
                  parentCode: { type: Type.STRING },
                  definition: { type: Type.STRING },
                  exactQuote: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                },
              },
            },
          },
        },
        emptyJsonFallback: { suggestions: [] },
      },
    };
  }

  if (action === 'summarize_interview') {
    if (!transcriptText?.trim()) {
      return { error: 'Teks transkrip wawancara masih kosong.' };
    }
    const clipped = transcriptText.slice(0, 24000);
    return {
      request: {
        contents: `Buat memo analitik terstruktur untuk transkrip wawancara "${documentTitle || 'Wawancara'}" mencakup: (1) Tema Utama, (2) Temuan Kunci & Pola Makna, (3) Ketegangan/Kontradiksi yang Muncul, dan (4) Pertanyaan Lanjutan untuk wawancara berikutnya.\n\nTRANSKRIP:\n${clipped}`,
        systemInstruction:
          'Anda adalah peneliti kualitatif senior. Tulis memo analitik yang ringkas, mendalam, dan langsung dapat dipakai dalam Bahasa Indonesia.',
        resultField: 'memoText',
      },
    };
  }

  if (action === 'synthesize_themes') {
    if (!quotationsSummary?.trim()) {
      return { error: 'Belum ada kutipan atau kode untuk disintesis.' };
    }
    return {
      request: {
        contents: `Berdasarkan kumpulan kode dan kutipan wawancara berikut, buat sintesis tema lintas narasumber dan sarankan relasi konseptual antar-kode (axial coding).\n\nDATA KODE & KUTIPAN:\n${quotationsSummary.slice(0, 24000)}`,
        systemInstruction:
          'Anda adalah peneliti kualitatif ahli. Susun sintesis lintas kasus secara terstruktur dalam Bahasa Indonesia.',
        resultField: 'synthesisText',
      },
    };
  }

  return { error: 'Action tidak dikenal.' };
}

export function formatGeminiErrorMessage(err: unknown): { isKeyError: boolean; message: string } {
  let raw = err instanceof Error ? err.message : String(err || 'Gagal menghubungi Gemini API.');
  for (let pass = 0; pass < 2; pass++) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed) as { error?: { message?: string; code?: number }; message?: string };
        if (parsed?.error?.message) raw = parsed.error.message;
        else if (parsed?.message) raw = parsed.message;
      } catch {
        break;
      }
    }
  }
  const isKeyError = /api key|api_key_invalid|unauthorized|permission|401|403/i.test(raw);
  const isOverloaded = /503|unavailable|high demand|overloaded|resource_exhausted|429/i.test(raw);
  if (isKeyError) {
    return {
      isKeyError: true,
      message: 'API Key Gemini tidak valid atau belum memiliki akses. Periksa kembali API Key Anda.',
    };
  }
  if (isOverloaded) {
    return {
      isKeyError: false,
      message: 'Server Gemini sedang sibuk sementara (503). Silakan coba klik ulang beberapa detik lagi.',
    };
  }
  return { isKeyError: false, message: raw };
}

export function safeParseAiJson(
  rawText: string | undefined,
  fallback: Record<string, unknown> = {}
): Record<string, unknown> {
  if (!rawText || !rawText.trim()) return fallback;
  let cleaned = rawText.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
  }
  return JSON.parse(cleaned) as Record<string, unknown>;
}
