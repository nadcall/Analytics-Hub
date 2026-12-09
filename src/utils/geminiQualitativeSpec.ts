import { Type, type Schema } from '@google/genai';

export type AiProvider = 'gemini' | 'openai' | 'claude';

export type QualitativeAiAction =
  | 'suggest_codes'
  | 'code_by_codebook'
  | 'summarize_interview'
  | 'synthesize_themes'
  | 'generate_codebook'
  | 'group_codebook'
  | 'build_network'
  | 'classify_cases'
  | 'write_full_report';

export interface CodebookDetailInput {
  name: string;
  parentName?: string;
  definition?: string;
}

export interface QualitativeAiPayload {
  action: QualitativeAiAction;
  provider?: AiProvider;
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
  studyProgram?: string;
  researchAspects?: string[];
  degreeLevel?: 'skripsi' | 'tesis' | 'disertasi';
  researchFocus?: string;
  keywords?: string[];
  documentsSummary?: string;
  documentsForClassification?: {
    id: string;
    title: string;
    sourceType: string;
    existingAttributes?: Record<string, string | undefined>;
    excerpt: string;
  }[];
  relationsSummary?: string;
  memosSummary?: string;
  quantAnalysesSummary?: string;
  includeRecentResearch?: boolean;
  literatureContext?: string;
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
    studyProgram,
    researchAspects,
    degreeLevel,
    researchFocus,
    keywords,
    documentsSummary,
    documentsForClassification,
    relationsSummary,
    memosSummary,
    quantAnalysesSummary,
    includeRecentResearch,
    literatureContext,
  } = payload;

  if (action === 'classify_cases') {
    const docsList = Array.isArray(documentsForClassification)
      ? documentsForClassification.filter((d) => d && (d.title || d.excerpt))
      : [];
    if (docsList.length === 0 && !documentsSummary?.trim()) {
      return { error: 'Minimal perlu 1 dokumen untuk diklasifikasikan ke dalam Case Classification.' };
    }

    const formattedDocs =
      docsList.length > 0
        ? docsList
            .map((d, idx) => {
              const attrPairs = Object.entries(d.existingAttributes ?? {})
                .filter(([, v]) => Boolean(v && String(v).trim()))
                .map(([k, v]) => `${k}=${v}`)
                .join(', ');
              return `[${idx + 1}] Judul Dokumen: "${d.title}" (Sumber: ${d.sourceType})${
                attrPairs ? ` | Atribut Awal: ${attrPairs}` : ''
              }\nCuplikan Isi:\n${String(d.excerpt ?? '').slice(0, 1800)}`;
            })
            .join('\n\n---\n\n')
        : documentsSummary!.slice(0, 16000);

    const cleanAspects = Array.isArray(researchAspects)
      ? researchAspects.map((a) => String(a).trim()).filter(Boolean)
      : [];

    return {
      request: {
        contents: [
          `Tugas: Lakukan **Case Classification & Pengelompokan Dokumen Otomatis** (ala NVivo Case Classification / ATLAS.ti Document Groups) terhadap seluruh dokumen berikut.`,
          studyTitle?.trim() ? `Judul Penelitian: "${studyTitle.trim()}"` : '',
          studyProgram?.trim() ? `Program Studi / Keilmuan: ${studyProgram.trim()}` : '',
          degreeLevel ? `Jenjang Akademik: ${degreeLevel.toUpperCase()}` : '',
          cleanAspects.length > 0 ? `Aspek Penelitian: ${cleanAspects.join(', ')}` : '',
          `DAFTAR DOKUMEN KORPUS (${docsList.length || 'ringkasan'} dokumen):\n${formattedDocs}`,
          `ATURAN KETAT KLASIFIKASI KASUS & GRUP DOKUMEN:
1. Untuk SETIAP dokumen di atas, identifikasi profil kasusnya secara akurat dalam objek array "cases":
   - "documentTitle": WAJIB persis sama dengan judul dokumen aslinya.
   - "caseClassification": Kategori klasifikasi kasus yang singkat & jelas (mis. "Mahasiswa S2", "Responden Kunci", "Tenaga Pendidik", "Informan Orang Tua", "Dokumen Kebijakan", dll.).
   - "participant": Nama / inisial narasumber atau sumber bila terdeteksi (mis. "Narasumber 1 / Ibu Sari").
   - "role": Peran / status / profesi narasumber atau jenis dokumen.
   - "location": Lokasi / instansi / unit asal bila ada di teks (kosongkan jika tidak disebutkan, jangan mengarang).
   - "attributes": Array atribut demografis/kontekstual relevan (mis. key: "gender", "jenjang", "semester", "kelompok_usia", "pengalaman", "kategori", dll. dengan value terukur dari teks).
2. Kelompokkan dokumen-dokumen tersebut ke dalam 2 hingga 6 "groups" (Grup Dokumen / Case Classification Groups) yang bermakna untuk perbandingan lintas-kelompok (Code × Group Matrix & Bab IV), misalnya berdasarkan peran, kategori responden, jenis kelamin, jenjang, lokasi, atau karakteristik topik:
   - "groupName": Nama grup yang ringkas (2–4 kata).
   - "classificationName": Nama dimensi klasifikasinya (mis. "Peran Informan", "Jenis Kelamin", "Status Akademik", "Kategori Sumber").
   - "description": 1 kalimat ringkas kriteria pengelompokan.
   - "color": Kode hex warna rapi (mis. "#0F766E", "#B45309", "#4F46E5", "#BE123C").
   - "documentTitles": Array berisi "documentTitle" persis dari dokumen yang termasuk dalam grup tersebut.`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        systemInstruction:
          `Anda adalah pakar metodologi kualitatif ahli NVivo Case Classification & ATLAS.ti Document Grouping${
            studyProgram?.trim() ? ` bidang ${studyProgram.trim()}` : ''
          }. Ekstrak atribut kasus nyata dari teks dokumen secara akurat tanpa mengarang fakta, dan kelompokkan dokumen ke dalam grup klasifikasi yang sangat berguna untuk analisis komparatif.`,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            cases: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  documentTitle: { type: Type.STRING },
                  caseClassification: { type: Type.STRING },
                  participant: { type: Type.STRING },
                  role: { type: Type.STRING },
                  location: { type: Type.STRING },
                  attributes: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        key: { type: Type.STRING },
                        value: { type: Type.STRING },
                      },
                      required: ['key', 'value'],
                    },
                  },
                },
                required: ['documentTitle', 'caseClassification'],
              },
            },
            groups: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  groupName: { type: Type.STRING },
                  classificationName: { type: Type.STRING },
                  description: { type: Type.STRING },
                  color: { type: Type.STRING },
                  documentTitles: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: ['groupName', 'documentTitles'],
              },
            },
          },
          required: ['cases', 'groups'],
        },
        emptyJsonFallback: { cases: [], groups: [] },
      },
    };
  }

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

    const cleanAspects = Array.isArray(researchAspects)
      ? researchAspects.map((a) => String(a).trim()).filter(Boolean)
      : [];

    return {
      request: {
        contents: [
          studyTitle?.trim() ? `Judul Penelitian: "${studyTitle.trim()}"` : '',
          studyProgram?.trim() ? `Program Studi / Disiplin Ilmu: ${studyProgram.trim()}` : '',
          researchFocus?.trim() ? `Fokus / Pertanyaan Penelitian Utama: ${researchFocus.trim()}` : '',
          cleanAspects.length > 0 ? `Aspek yang Diteliti: ${cleanAspects.join(', ')}` : '',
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
          `ATURAN LOGIKA & PENYARINGAN FOKUS NETWORK KONSEPTUAL:
1. SARING KODE RELEVAN SAJA: Hubungkan HANYA kode-kode yang benar-benar berkaitan langsung dengan judul, fokus/aspek yang diteliti, dan memiliki bukti kutipan/frekuensi kuat. JANGAN memaksakan kode yang kurang relevan atau terpisah dari fokus penelitian masuk ke jaringan!
2. Perhatikan frekuensi kemunculan kode, definisi Codebook, dan pola co-occurrence serta isi kutipan. Akar penyebab/pemicu mengarah ke dampak; faktor pendukung meringankan hambatan atau memperkuat hasil.
3. Pilih jenis "relation" yang paling tepat & BERVARIASI secara logika riset dari tepat 7 nilai enum berikut:
   - "causes" = pemicu/penyebab yang berdampak langsung terjadinya target (mis. jarak jauh causes keterlambatan)
   - "mitigates" = solusi/dukungan yang meringankan atau meredam hambatan target (mis. bantuan kader mitigates beban biaya)
   - "supports" = faktor positif yang memperkuat/mendorong target (mis. kepercayaan warga supports kepatuhan)
   - "contradicts" = menghambat, melemahkan, atau bertentangan secara makna dengan target (mis. stigma contradicts partisipasi)
   - "is_part_of" = sub-tema yang merupakan bagian dari kategori induk target (gunakan hemat hanya bila sangat inti!)
   - "associated_with" = muncul beriringan / berkorelasi tanpa arah kausal sepihak
   - "influences" = berpengaruh membentuk dinamika target secara umum (HANYA pakai bila 6 tipe spesifik di atas kurang tepat!)
4. DILARANG KERAS memakai "influences" untuk semua relasi, dan DILARANG membuat spaghetti graph!
5. Isi "strength" dengan "high", "medium", atau "low" berdasarkan bukti kutipan & frekuensinya.
6. Isi "rationale" (1 kalimat Bahasa Indonesia yang jelas) yang menjelaskan bukti logika hubungan kedua kode tersebut.
7. Gunakan NAMA KODE PERSIS dari daftar Codebook di atas, batasi MAKSIMAL 8 hingga 12 relasi paling inti dan tidak redundan agar peta mudah dibaca (maksimal ~2–3 garis per kotak).`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        systemInstruction:
          'Anda adalah peneliti kualitatif senior ahli axial coding & pemodelan kausal (ATLAS.ti/NVivo). Bangun jaringan relasi antar-kode yang ringkas, fokus hanya pada tema yang relevan dengan fokus penelitian (tidak memasukkan kode yang tidak berkaitan), bebas dari garis kusut, dan mudah dibaca.',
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
    const title = studyTitle?.trim() || 'Penelitian Kualitatif & Analitik';
    const degreeLabel =
      degreeLevel === 'disertasi'
        ? 'Disertasi (S3)'
        : degreeLevel === 'tesis'
          ? 'Tesis (S2)'
          : 'Skripsi (S1)';
    const depthGuidance =
      degreeLevel === 'disertasi'
        ? 'Kedalaman level Disertasi (S3): tuntut sintesis epistemologis/teoretis mendalam, identifikasi kontradiksi kasus, proposisi konseptual baru, serta implikasi kebaruan keilmuan.'
        : degreeLevel === 'tesis'
          ? 'Kedalaman level Tesis (S2): tuntut analisis interpretatif lintas-kasus, relasi proposisional antar-tema, serta pengaitan analitis dengan literatur bidang keilmuan.'
          : 'Kedalaman level Skripsi (S1): sistematis, jernih, menguraikan fakta empiris kutipan wawancara secara runtut dan membahas makna temuan secara operasional.';
    const cleanAspects = Array.isArray(researchAspects)
      ? researchAspects.map((a) => String(a).trim()).filter(Boolean)
      : [];

    return {
      request: {
        contents: [
          `Susunlah naskah lengkap **BAB IV HASIL PENELITIAN DAN PEMBAHASAN** standar ${degreeLabel} dalam format Markdown akademik Bahasa Indonesia yang sistematis, mendalam, dan siap pakai untuk penelitian berjudul "${title}".`,
          studyProgram?.trim()
            ? `PROGRAM STUDI / BIDANG KEILMUAN: **${studyProgram.trim()}**. Selaraskan istilah, kerangka pembahasan, sudut pandang analisis, serta rekomendasi praktis/teoretis dengan disiplin ilmu ${studyProgram.trim()}.`
            : '',
          cleanAspects.length > 0
            ? `ASPEK-ASPEK PENELITIAN YANG WAJIB DIURAIKAN (${cleanAspects.length} aspek): ${cleanAspects
                .map((a, idx) => `${idx + 1}. ${a}`)
                .join('; ')}. Pastikan Sub-bab 4.3 & 4.6 membedah temuan serta penjelasan setiap aspek ini secara terstruktur.`
            : '',
          researchFocus?.trim() ? `Rumusan Fokus / Pertanyaan Riset:\n${researchFocus.trim()}` : '',
          documentsSummary?.trim()
            ? `Ringkasan Dokumen & Narasumber:\n${documentsSummary.slice(0, 10000)}`
            : '',
          documentGroupsSummary?.trim()
            ? `Grup Dokumen & Perbandingan Lintas Kelompok:\n${documentGroupsSummary.slice(0, 4000)}`
            : '',
          existingCodes && existingCodes.length > 0
            ? `Codebook (Tema & Sub-kode): ${existingCodes.join(', ')}`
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
          `FORMAT WAJIB BAB IV (${degreeLabel}) & PANDUAN PENJELASAN:
Mulai dengan judul:
# BAB IV
## HASIL PENELITIAN DAN PEMBAHASAN

Susun sub-bab bernomor berikut secara berurutan dan kaya penjelasan:
### 4.1 Gambaran Umum Data, Narasumber, dan Karakteristik Korpus
(Sertakan tabel profil sumber data/grup narasumber + paragraf narasi penjelasan metodologis & kejenuhan data).
### 4.2 Analisis Sebaran Leksikal dan Frekuensi Kata Kunci (Word Count)
(Sertakan tabel Markdown peringkat kata kunci terbanyak + paragraf penjelasan makna dominasi kata dalam konteks penelitian).
### 4.3 Paparan Hasil Penelitian Berdasarkan Aspek dan Tema Tematik
(Sajikan tabel distribusi frekuensi kode, lalu bedah tiap ${cleanAspects.length > 0 ? 'Aspek Penelitian & ' : ''}Tema Utama beserta Sub-tema secara mendalam; wajib sertakan kutipan wawancara langsung format \`> "..."\` lengkap dengan penjelasan analitis peneliti sebelum & sesudah kutipan).
### 4.4 Analisis Matriks Perbandingan Grup dan Keterikatan Antar-Kode
(Sertakan tabel Markdown Matriks Grup Dokumen bila tersedia & Matriks Co-Occurrence antar-kode, diikuti paragraf interpretasi pola keterikatan).
### 4.5 Model Konseptual dan Dinamika Hubungan Kausal (Network View)
(Sertakan tabel Markdown relasi sumber–hubungan–tujuan–alasan logis + penjelasan mendalam alur kausal/mitigasi/dukungan antar-konsep).
${quantAnalysesSummary?.trim() ? '### 4.6 Integrasi Temuan Statistik Kuantitatif (Triangulasi Mixed-Methods)\n(Uraikan tabel APA statistik & konvergensi dengan temuan kualitatif).\n### 4.7' : '### 4.6'} Pembahasan Akademik & Implikasi Bidang ${studyProgram?.trim() || 'Terkait'}
(${depthGuidance} Uraikan sintesis konseptual terhadap ${cleanAspects.length > 0 ? 'setiap aspek penelitian' : 'seluruh temuan utama'}, keterbatasan, dan implikasi praktis/kebijakan).`,

          literatureContext?.trim()
            ? `REFERENSI ILMIAH TERVERIFIKASI DARI INTERNET (HASIL PENCARIAN JURNAL & BUKU REAL-TIME — WAJIB DIRUJUK):\n${literatureContext.slice(0, 9000)}`
            : '',
          includeRecentResearch !== false
            ? `DUKUNGAN PENELITIAN TERBARU (2021–2026), PENELITIAN TERDAHULU & BUKU RUJUKAN: Pada sub-bab Pembahasan (${quantAnalysesSummary?.trim() ? '4.7' : '4.6'}), WAJIB kaitkan, bandingkan, dan dukung temuan lapangan dengan:\n1) Artikel jurnal / penelitian empiris terbaru (tahun 2021–2026)${studyProgram?.trim() ? ` di bidang ${studyProgram.trim()}` : ''},\n2) Penelitian sebelumnya yang terkait (studi terdahulu relevan sebagai pembanding historis/empiris),\n3) Buku atau monograf teori rujukan yang sesuai dengan fokus penelitian.\nGunakan referensi terverifikasi yang tersedia di atas (cantumkan sitasi in-text Penulis, Tahun, fokus temuan, serta bagaimana riset/buku tersebut menguatkan atau membedakan hasil penelitian ini). Akhiri dengan sub-bab ### Daftar Pustaka / Referensi Pendukung berisi daftar sitasi format APA lengkap beserta tautan/DOI asli dari daftar di atas — DILARANG mengarang nama penulis, judul jurnal/buku, atau DOI palsu.`
            : '',

          'PATUHI ATURAN KETAT: Gunakan angka persis dan kutipan verbatim yang ada di atas tanpa mengarang responden atau angka fiktif.',
        ]
          .filter(Boolean)
          .join('\n\n'),
        systemInstruction:
          `Anda adalah guru besar pembimbing metodologi penelitian ${degreeLabel}${studyProgram?.trim() ? ` di bidang ${studyProgram.trim()}` : ''}. Susun BAB IV Hasil Penelitian dan Pembahasan berstandar jurnal/skripsi/tesis/disertasi Indonesia dengan paragraf naratif mengalir, penjelasan analitik di setiap tabel & kutipan, serta kesetiaan mutlak pada data empiris yang tersedia.`,
        resultField: 'reportMarkdown',
      },
    };
  }

  if (action === 'generate_codebook') {
    const title = studyTitle?.trim() || documentTitle?.trim() || '';
    const cleanKeywords = Array.isArray(keywords)
      ? keywords.map((k) => String(k).trim()).filter(Boolean)
      : [];
    const cleanAspects = Array.isArray(researchAspects)
      ? researchAspects.map((a) => String(a).trim()).filter(Boolean)
      : [];
    const cleanProdi = studyProgram?.trim() || '';
    const degreeLabel =
      degreeLevel === 'disertasi'
        ? 'Disertasi (S3)'
        : degreeLevel === 'tesis'
          ? 'Tesis (S2)'
          : degreeLevel === 'skripsi'
            ? 'Skripsi (S1)'
            : '';
    if (!title && !cleanProdi && cleanKeywords.length === 0 && cleanAspects.length === 0) {
      return {
        error: 'Judul penelitian, jurusan/prodi, aspek, atau minimal 1 kata kunci wajib diisi untuk menyusun codebook.',
      };
    }
    const degreeDepthPrompt =
      degreeLevel === 'disertasi'
        ? 'Jenjang S3 (Disertasi): susun konstruk teoretis mendalam, dimensi epistemologis/mekanistik, serta sub-kode konseptual tingkat lanjut.'
        : degreeLevel === 'tesis'
          ? 'Jenjang S2 (Tesis): susun konstruk analitik menengah-lanjut yang siap memetakan dinamika antar-variabel/tema dan proposisi lintas kasus.'
          : degreeLevel === 'skripsi'
            ? 'Jenjang S1 (Skripsi): susun kode tematik yang operasional, jelas indikator empirisnya di wawancara, dan runtut.'
            : '';
    return {
      request: {
        contents: [
          `Susun struktur Codebook penelitian kualitatif yang komprehensif, terklasifikasi secara keilmuan, dan operasional:`,
          title ? `JUDUL PENELITIAN: "${title}"` : '',
          cleanProdi
            ? `JURUSAN / PROGRAM STUDI: "${cleanProdi}". WAJIB gunakan perspektif, teori, dan terminologi konstruk ilmiah khas bidang ${cleanProdi} (contoh: jika Psikologi, klasifikasikan semua aspek afektif, kognitif, perilaku, regulasi emosi, koping, dukungan sosial, resiliensi, efikasi diri, motivasi, dll. yang relevan dengan topik ke dalam Codebook).`
            : '',
          degreeLabel ? `JENJANG KULIAH: ${degreeLabel}. ${degreeDepthPrompt}` : '',
          cleanAspects.length > 0
            ? `ASPEK PENELITIAN UTAMA (${cleanAspects.length} aspek): ${cleanAspects.map((a) => `"${a}"`).join(', ')}. Jadikan aspek-aspek ini sebagai tema induk atau pastikan setiap aspek tercakup penuh.`
            : '',
          cleanKeywords.length > 0
            ? `KATA KUNCI TOPIK PENELITIAN (${cleanKeywords.length} kata kunci): ${cleanKeywords.map((k) => `"${k}"`).join(', ')}. Pastikan seluruh kata kunci ini terakomodasi dalam kelompok tema (groupName) dan sub-kode yang tepat.`
            : '',
          researchFocus?.trim() ? `FOKUS / PERTANYAAN RISET: ${researchFocus.trim()}` : '',
          existingCodes && existingCodes.length > 0
            ? `Kode yang sudah ada saat ini: ${existingCodes.join(', ')}. Lengkapi tanpa menduplikasi secara persis.`
            : '',
          `Kelompokkan kode ke dalam 3 hingga 6 kategori induk (groupName) yang mencerminkan klasifikasi disiplin ilmu${cleanProdi ? ` ${cleanProdi}` : ''}, masing-masing memiliki 3 hingga 4 sub-kode (codes) beserta definisi operasional singkat dalam Bahasa Indonesia.`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        systemInstruction:
          `Anda adalah pakar metodologi penelitian kualitatif${cleanProdi ? ` dan guru besar jurusan ${cleanProdi}` : ''}${degreeLabel ? ` untuk jenjang ${degreeLabel}` : ''}. Susun codebook hierarkis lengkap (3-6 groups sesuai klasifikasi keilmuan, setiap group wajib berisi array codes minimal 3 item dengan name & definition <= 16 kata yang siap dipakai untuk mengklasifikasikan wawancara, serta color hex seperti #0F766E).`,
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
          `Tugas: Lakukan deductive & interpretive coding menyeluruh pada teks "${documentTitle || 'Wawancara'}"${partLabel} dengan menelaah setiap paragraf dari awal sampai akhir, lalu mencocokkan makna tiap segmen ke CODEBOOK PENELITI${studyProgram?.trim() ? ` menggunakan lensa keilmuan Jurusan ${studyProgram.trim()}` : ''}${degreeLevel ? ` (jenjang ${degreeLevel.toUpperCase()})` : ''}.`,
          `DAFTAR CODEBOOK RESMI (GUNAKAN NAMA KODE PERSIS DARI DAFTAR INI):\n${codebookLines}`,
          `ATURAN DEDUCTIVE CODING MENDALAM:\n1. Baca SELURUH isi teks bagian ini secara urut dari kalimat pertama hingga terakhir (awal, tengah, akhir) — jangan berhenti hanya di paragraf pembuka.\n2. Gunakan LOGIKA KONSEPTUAL & INTERPRETIF${studyProgram?.trim() ? ` sesuai kerangka teori jurusan ${studyProgram.trim()}` : ''} (bukan sekadar pencocokan kata persis): narasumber sering menyampaikan ide, pengalaman, dinamika, atau sikap secara tersirat tanpa menyebut istilah Codebook secara literal. Jika secara makna logis suatu pernyataan mencerminkan atau relevan dengan definisi salah satu kode, tetap coding ke kode yang paling tepat.\n3. Temukan sebanyak mungkin segmen bermakna yang benar-benar relevan di seluruh bagian teks ini (umumnya 6 hingga 20 segmen per bagian teks jika dokumen padat informasi; satu paragraf dapat dipecah menjadi beberapa kutipan atau diberi lebih dari satu kode bila mengandung dua tema berbeda).\n4. "codeName" WAJIB persis sama dengan salah satu nama di daftar Codebook resmi di atas.\n5. "exactQuote" WAJIB kutipan verbatim persis kata-per-kata yang tertulis di teks transkrip (jangan memparafrase).\n6. Isi "rationale" (1-2 kalimat ringkas Bahasa Indonesia) yang menjelaskan logika kecocokan makna antara kutipan tersebut dan kode/definisi Codebook.`,
          `TEKS DOKUMEN${partLabel}:\n${clipped}`,
        ].join('\n\n'),
        systemInstruction:
          `Anda adalah asisten peneliti kualitatif ahli deductive & interpretive coding${studyProgram?.trim() ? ` bidang ${studyProgram.trim()}` : ''}. Telaah seluruh teks secara menyeluruh tanpa melewatkan bagian tengah/akhir, gunakan penalaran makna logis untuk memetakan pernyataan implisit maupun eksplisit ke daftar Codebook yang paling sesuai, dan kembalikan semua temuan relevan dengan exactQuote verbatim persis.`,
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
          `Analisis seluruh transkrip wawancara "${documentTitle || 'Wawancara'}"${partLabel} ini secara tematik dari awal hingga akhir${studyProgram?.trim() ? ` dengan fokus klasifikasi ilmu ${studyProgram.trim()}` : ''}${degreeLevel ? ` (level ${degreeLevel.toUpperCase()})` : ''}.`,
          existingCodes && existingCodes.length > 0
            ? `Kode yang sudah ada di codebook: ${existingCodes.join(', ')}. Gunakan ulang kode yang relevan atau buat kode baru jika muncul tema baru.`
            : `Buat daftar kode tematik yang ringkas, jelas, dan akademis dalam Bahasa Indonesia${studyProgram?.trim() ? ` sesuai terminologi bidang ${studyProgram.trim()}` : ''}.`,
          'Baca seluruh bagian teks secara menyeluruh dan pilih hingga 16 segmen paling bermakna (awal, tengah, akhir). Untuk setiap saran coding, berikan kutipan PERSIS (verbatim substring) dari transkrip agar dapat ditandai langsung di dokumen.',
          `TRANSKRIP${partLabel}:\n${clipped}`,
        ].join('\n\n'),
        systemInstruction:
          `Anda adalah asisten peneliti kualitatif ahli metodologi Grounded Theory & analisis tematik${studyProgram?.trim() ? ` bidang ${studyProgram.trim()}` : ''}. Jawab ringkas dalam Bahasa Indonesia yang natural dan akademis.`,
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

function describeSchemaNode(schema: Schema, depth = 0): unknown {
  if (!schema || depth > 5) return 'any';
  const t = String(schema.type || '').toUpperCase();
  if (t === 'OBJECT' && schema.properties) {
    const out: Record<string, unknown> = {};
    for (const [key, prop] of Object.entries(schema.properties)) {
      out[key] = describeSchemaNode(prop, depth + 1);
    }
    return out;
  }
  if (t === 'ARRAY' && schema.items) {
    return [describeSchemaNode(schema.items, depth + 1)];
  }
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return `enum(${schema.enum.join(' | ')})`;
  }
  if (t === 'STRING') return 'string';
  if (t === 'NUMBER' || t === 'INTEGER') return 'number';
  if (t === 'BOOLEAN') return 'boolean';
  return 'string';
}

/**
 * Converts a Gemini @google/genai Schema into a strict JSON shape instruction
 * for OpenAI and Anthropic Claude requests so structured JSON outputs remain consistent.
 */
export function buildJsonSchemaInstructionHint(schema: Schema): string {
  const shape = describeSchemaNode(schema);
  return [
    'ATURAN FORMAT OUTPUT JSON KETAT:',
    'Kembalikan HANYA objek JSON valid tanpa teks pengantar, tanpa penjelasan tambahan, dan tanpa blok markdown.',
    `Gunakan struktur JSON persis seperti skema berikut:\n${JSON.stringify(shape, null, 2)}`,
  ].join('\n');
}

const PROVIDER_DISPLAY_NAME: Record<AiProvider, string> = {
  gemini: 'Gemini',
  openai: 'OpenAI',
  claude: 'Claude',
};

export function formatGeminiErrorMessage(
  err: unknown,
  provider: AiProvider = 'gemini',
  keySource?: 'user' | 'server'
): { isKeyError: boolean; isQuotaError: boolean; isBusyError: boolean; message: string } {
  const label = PROVIDER_DISPLAY_NAME[provider] || 'AI';
  let raw = err instanceof Error ? err.message : String(err || `Gagal menghubungi ${label} API.`);
  let extractedCode: number | undefined;
  let extractedStatus = '';

  for (let pass = 0; pass < 2; pass++) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed) as {
          error?: { message?: string; code?: number; status?: string; type?: string };
          message?: string;
          code?: number;
          status?: string;
        };
        if (typeof parsed?.error?.code === 'number') extractedCode = parsed.error.code;
        else if (typeof parsed?.code === 'number') extractedCode = parsed.code;
        if (typeof parsed?.error?.status === 'string') extractedStatus = parsed.error.status;
        else if (typeof parsed?.status === 'string') extractedStatus = parsed.status;
        if (parsed?.error?.message) raw = parsed.error.message;
        else if (parsed?.message) raw = parsed.message;
      } catch {
        break;
      }
    }
  }

  const combined = `${extractedCode ?? ''} ${extractedStatus} ${raw}`;
  const isKeyError =
    extractedCode === 401 ||
    extractedCode === 403 ||
    /api key|api_key_invalid|invalid x-api-key|incorrect api key|authentication_error|unauthorized|permission_denied|401|403/i.test(
      combined
    );
  const isServerBusy =
    extractedCode === 503 ||
    extractedCode === 529 ||
    /503|529|unavailable|high demand|overloaded|service unavailable/i.test(combined);
  const isRateLimited =
    extractedCode === 429 ||
    /exceeded your current quota|current quota|quota|resource_exhausted|rate_limit|insufficient_quota|429/i.test(
      combined
    );

  if (isKeyError) {
    return {
      isKeyError: true,
      isQuotaError: false,
      isBusyError: false,
      message:
        keySource === 'server'
          ? `Kunci API ${label} server tidak tersedia/tidak valid. Buka tombol API (${label}) lalu masukkan API Key pribadi Anda.`
          : `API Key ${label} pribadi Anda tidak valid atau belum memiliki akses. Periksa kembali API Key ${label} Anda.`,
    };
  }
  if (isRateLimited) {
    const portalHint =
      provider === 'openai'
        ? 'OpenAI Platform'
        : provider === 'claude'
          ? 'Anthropic Console'
          : 'Google AI Studio (aistudio.google.com)';
    return {
      isKeyError: false,
      isQuotaError: true,
      isBusyError: false,
      message:
        keySource === 'server'
          ? `Kuota API ${label} bawaan server sedang habis (429), sedangkan API Key pribadi Anda di sesi tab ini belum terisi. Klik tombol "API: ${label}" lalu tempel API Key dari akun Anda (atau pilih OpenAI / Claude).`
          : `Kuota / rate-limit API Key ${label} yang Anda masukkan sedang terlampaui (429). Kemungkinan batas free-tier akun tersebut sedang penuh atau butuh billing aktif di ${portalHint} — coba tunggu 1 menit, gunakan key proyek lain, atau pilih OpenAI / Claude.`,
    };
  }
  if (isServerBusy) {
    return {
      isKeyError: false,
      isQuotaError: false,
      isBusyError: true,
      message:
        provider === 'gemini'
          ? 'Server model Google Gemini sedang mengalami antrean beban tinggi (503) setelah beberapa kali percobaan ulang otomatis. Error 503 berasal dari kapasitas server model Google (bukan kesalahan atau kuota API Key Anda, sehingga ganti Gemini API key tetap mengenai antrean yang sama). Tunggu 10–30 detik lalu coba lagi, atau beralih sementara ke OpenAI / Claude di panel API.'
          : `Server ${label} sedang sibuk sementara (503/529) setelah percobaan ulang otomatis. Error ini berasal dari kapasitas server penyedia (bukan API Key Anda). Tunggu sebentar lalu coba lagi, atau ganti provider sementara di panel API.`,
    };
  }
  const isJsonParseErr =
    err instanceof SyntaxError ||
    /in JSON at position|Expected ',' or ']'|Unterminated string|Unexpected end of JSON|Unexpected token/i.test(
      raw
    );
  if (isJsonParseErr) {
    return {
      isKeyError: false,
      isQuotaError: false,
      isBusyError: false,
      message: `Respons JSON dari ${label} terpotong atau tidak lengkap karena teks terlalu panjang. Silakan coba jalankan ulang proses ini (atau ganti model/provider di panel API).`,
    };
  }
  return { isKeyError: false, isQuotaError: false, isBusyError: false, message: raw };
}

export function sleepMs(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getAiBackoffDelayMs(round: number, jitterSeed = Math.random()): number {
  if (round <= 0) return 0;
  const clampedSeed = Math.max(0, Math.min(1, jitterSeed));
  if (round === 1) return 900 + Math.round(clampedSeed * 350);
  if (round === 2) return 2100 + Math.round(clampedSeed * 500);
  return 3400 + Math.round(clampedSeed * 600);
}

export function isTransientAiBusyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /503|529|502|504|500|unavailable|high demand|overloaded|internal error|deadline|timed? ?out|econnreset/i.test(
    msg
  );
}

export function isSearchGroundingError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /tool|search|grounding|unsupported|quota|resource_exhausted|429|400|503|529|unavailable|high demand|overloaded/i.test(
    msg
  );
}

export function isRetryableGeminiModelError(err: unknown): boolean {
  if (err instanceof SyntaxError) return true;
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    isTransientAiBusyError(err) ||
    /429|quota|resource_exhausted|rate_limit|not found|404|model|unterminated|Expected ',' or ']'/i.test(
      msg
    )
  );
}

function normalizeAndRepairJson(raw: string): string {
  // Character-level state machine that:
  // 1) Escapes raw control characters (\n, \r, \t) inside string literals
  // 2) Inserts missing commas between adjacent values/array elements or object properties
  // 3) Strips trailing commas before } or ]
  const out: string[] = [];
  const stack: ('{' | '[')[] = [];
  let inString = false;
  let escaped = false;
  let expectingCommaOrClose = false;
  let lastWordBuf = '';

  const flushWordBoundary = () => {
    if (lastWordBuf) {
      if (lastWordBuf === 'true' || lastWordBuf === 'false' || lastWordBuf === 'null' || /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(lastWordBuf)) {
        expectingCommaOrClose = true;
      }
      lastWordBuf = '';
    }
  };

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        out.push(ch);
        escaped = false;
      } else if (ch === '\\') {
        out.push(ch);
        escaped = true;
      } else if (ch === '"') {
        out.push(ch);
        inString = false;
        expectingCommaOrClose = true;
      } else if (ch === '\n') {
        out.push('\\n');
      } else if (ch === '\r') {
        out.push('\\r');
      } else if (ch === '\t') {
        out.push('\\t');
      } else {
        out.push(ch);
      }
      continue;
    }

    if (/\s/.test(ch)) {
      flushWordBoundary();
      out.push(ch);
      continue;
    }

    if (ch === ',' || ch === ':') {
      flushWordBoundary();
      // Drop duplicate comma or trailing comma immediately preceding } or ]
      if (ch === ',') {
        let k = i + 1;
        while (k < raw.length && /\s/.test(raw[k])) k++;
        if (k < raw.length && (raw[k] === ']' || raw[k] === '}')) {
          expectingCommaOrClose = false;
          continue;
        }
      }
      out.push(ch);
      expectingCommaOrClose = false;
      continue;
    }

    if (ch === '}' || ch === ']') {
      flushWordBoundary();
      // Remove any trailing comma already emitted before this closing bracket
      for (let p = out.length - 1; p >= 0; p--) {
        if (/\s/.test(out[p])) continue;
        if (out[p] === ',') out[p] = '';
        break;
      }
      out.push(ch);
      stack.pop();
      expectingCommaOrClose = stack.length > 0;
      continue;
    }

    if (ch === '{' || ch === '[' || ch === '"') {
      flushWordBoundary();
      if (expectingCommaOrClose && stack.length > 0) {
        out.push(',');
        expectingCommaOrClose = false;
      }
      out.push(ch);
      if (ch === '{' || ch === '[') {
        stack.push(ch);
        expectingCommaOrClose = false;
      } else {
        inString = true;
      }
      continue;
    }

    // Primitive literal character (number, true, false, null)
    if (expectingCommaOrClose && !lastWordBuf && stack.length > 0) {
      out.push(',');
      expectingCommaOrClose = false;
    }
    lastWordBuf += ch;
    out.push(ch);
  }

  return out.join('');
}

function recoverTruncatedJson(repaired: string): string | null {
  // Scan repaired JSON to find stack state at the end and trim back to last safe boundary if cut off
  const stack: ('{' | '[')[] = [];
  let inString = false;
  let escaped = false;
  let lastCompleteElemEnd = -1;

  for (let i = 0; i < repaired.length; i++) {
    const ch = repaired[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      stack.push(ch);
    } else if (ch === '}' || ch === ']') {
      stack.pop();
      // If we just closed an object/array inside an outer array or root object, remember it
      if (stack.length >= 1) {
        lastCompleteElemEnd = i + 1;
      }
    }
  }

  if (!inString && stack.length === 0) return null;

  let base =
    lastCompleteElemEnd > 0
      ? repaired.slice(0, lastCompleteElemEnd)
      : repaired.replace(/,\s*$/, '');

  // Recompute remaining unclosed stack on `base`
  const remStack: ('{' | '[')[] = [];
  inString = false;
  escaped = false;
  for (let i = 0; i < base.length; i++) {
    const ch = base[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{' || ch === '[') remStack.push(ch);
    else if (ch === '}' || ch === ']') remStack.pop();
  }

  if (inString) {
    base += '"';
  }
  base = base.replace(/,\s*$/, '');
  while (remStack.length > 0) {
    const open = remStack.pop();
    base += open === '{' ? '}' : ']';
  }
  return base;
}

function escapeUnescapedInnerQuotes(raw: string): string {
  const out: string[] = [];
  let inString = false;
  let escaped = false;
  let expectKeyOrValue = true;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        out.push(ch);
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        out.push(ch);
        escaped = true;
        continue;
      }
      if (ch === '"') {
        // Look ahead past whitespace to see if this legitimately closes the string
        let k = i + 1;
        while (k < raw.length && (raw[k] === ' ' || raw[k] === '\t' || raw[k] === '\n' || raw[k] === '\r')) {
          k++;
        }
        const nextSig = k < raw.length ? raw[k] : '';
        const isLegitClose =
          nextSig === '' ||
          nextSig === ',' ||
          nextSig === ':' ||
          nextSig === '}' ||
          nextSig === ']';
        if (isLegitClose) {
          out.push('"');
          inString = false;
          expectKeyOrValue = false;
        } else {
          // Unescaped inner quote inside verbatim quote text
          out.push('\\"');
        }
        continue;
      }
      out.push(ch);
      continue;
    }

    out.push(ch);
    if (ch === '"' && expectKeyOrValue) {
      inString = true;
    } else if (ch === '{' || ch === '[' || ch === ',' || ch === ':') {
      expectKeyOrValue = true;
    } else if (ch === '}' || ch === ']') {
      expectKeyOrValue = false;
    }
  }
  return out.join('');
}

export function safeParseAiJson(
  rawText: string | undefined,
  fallback: Record<string, unknown> = {}
): Record<string, unknown> {
  if (!rawText || !rawText.trim()) return fallback;
  let cleaned = rawText.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
  }

  const tryParseCandidate = (candidate: string): Record<string, unknown> | null => {
    try {
      return JSON.parse(candidate) as Record<string, unknown>;
    } catch {
      return null;
    }
  };

  const direct = tryParseCandidate(cleaned);
  if (direct) return direct;

  const firstBrace = cleaned.indexOf('{');
  const candidateFromBrace = firstBrace !== -1 ? cleaned.slice(firstBrace) : cleaned;
  const lastBrace = candidateFromBrace.lastIndexOf('}');
  if (lastBrace > 0) {
    const slicedOk = tryParseCandidate(candidateFromBrace.slice(0, lastBrace + 1));
    if (slicedOk) return slicedOk;
  }

  for (const variant of [candidateFromBrace, escapeUnescapedInnerQuotes(candidateFromBrace)]) {
    const repaired = normalizeAndRepairJson(variant);
    const parsedRepaired = tryParseCandidate(repaired);
    if (parsedRepaired) return parsedRepaired;

    const recovered = recoverTruncatedJson(repaired);
    if (recovered) {
      const parsedRecovered = tryParseCandidate(recovered);
      if (parsedRecovered) return parsedRecovered;
    }
  }

  return JSON.parse(cleaned) as Record<string, unknown>;
}


