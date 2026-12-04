import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  QualCode,
  QualCodeRelation,
  QualDocument,
  QualDocumentGroup,
  QualitativeWorkspaceData,
  QualQuotation,
  QualRelationType,
} from '../types/project';

const DEFAULT_CODE_PALETTE = [
  '#0F766E',
  '#D97706',
  '#2563EB',
  '#DC2626',
  '#7C3AED',
  '#059669',
  '#DB2777',
  '#0284C7',
];

export function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

export function base64ToUint8(base64: string): Uint8Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

// ============================================================================
// LOCAL DOCUMENT IMPORTERS (TXT, DOCX via mammoth, PDF visual + pdfjs-dist)
// ============================================================================

export async function extractTextFromUploadedDocument(file: File): Promise<{
  content: string;
  sourceType: 'txt' | 'docx' | 'pdf';
  pdfBase64?: string;
  pageCount?: number;
  pageTexts?: string[];
}> {
  const ext = file.name.split('.').pop()?.toLowerCase();

  if (ext === 'txt' || ext === 'md' || ext === 'csv') {
    return { content: await file.text(), sourceType: 'txt' };
  }

  if (ext === 'docx') {
    const mammoth = await import('mammoth');
    const arrayBuffer = await file.arrayBuffer();
    const res = await mammoth.extractRawText({ arrayBuffer });
    return { content: res.value.trim(), sourceType: 'docx' };
  }

  if (ext === 'pdf') {
    const pdfjsLib = await import('pdfjs-dist');
    if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
        'pdfjs-dist/build/pdf.worker.min.mjs',
        import.meta.url
      ).toString();
    }
    const arrayBuffer = await file.arrayBuffer();
    const pdfBytes = new Uint8Array(arrayBuffer);
    const pdfBase64 = uint8ToBase64(pdfBytes);
    // Pass a copy so pdf.js worker transferring buffer doesn't detach pdfBytes
    const pdf = await pdfjsLib.getDocument({ data: pdfBytes.slice() }).promise;
    const pageTexts: string[] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const text = tc.items
        .map((it) => ('str' in it ? it.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      pageTexts.push(text);
    }
    const joined = pageTexts.filter(Boolean).join('\n\n').trim();
    return {
      content: joined || `[Dokumen PDF Visual · ${pdf.numPages} halaman]`,
      sourceType: 'pdf',
      pdfBase64,
      pageCount: pdf.numPages,
      pageTexts,
    };
  }

  throw new Error(`Format dokumen .${ext ?? ''} belum didukung. Gunakan TXT, DOCX, atau PDF.`);
}

// ============================================================================
// CODEBOOK IMPORTER (XLSX, CSV, JSON) WITH HIERARCHICAL PARENT LINKING
// ============================================================================

interface RawCodebookEntry {
  name: string;
  parentName?: string;
  color?: string;
  definition?: string;
}

function normalizeHexColor(val: unknown, fallbackIdx: number): string {
  if (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim())) {
    return val.trim();
  }
  return DEFAULT_CODE_PALETTE[fallbackIdx % DEFAULT_CODE_PALETTE.length];
}

function pickField(row: Record<string, unknown>, candidates: string[]): string {
  const keys = Object.keys(row);
  for (const cand of candidates) {
    const found = keys.find((k) => k.trim().toLowerCase() === cand.toLowerCase());
    if (found && row[found] !== undefined && row[found] !== null) {
      return String(row[found]).trim();
    }
  }
  return '';
}

export function parseCodebookEntries(
  fileName: string,
  payload: ArrayBuffer | string,
  existingCodes: QualCode[]
): { codes: QualCode[]; addedCount: number; updatedCount: number } {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  let entries: RawCodebookEntry[] = [];

  if (ext === 'json') {
    const text = typeof payload === 'string' ? payload : new TextDecoder().decode(payload);
    const parsed = JSON.parse(text);
    const arr = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.codes)
        ? parsed.codes
        : Array.isArray(parsed?.codebook)
          ? parsed.codebook
          : [];
    entries = arr
      .map((item: Record<string, unknown>) => ({
        name: pickField(item, ['name', 'code', 'kode', 'label']),
        parentName: pickField(item, ['parent_code', 'parent', 'parentname', 'induk', 'group', 'category']),
        color: pickField(item, ['color', 'warna']),
        definition: pickField(item, ['definition', 'definisi', 'description', 'deskripsi']),
      }))
      .filter((e: RawCodebookEntry) => e.name.length > 0);
  } else if (ext === 'xlsx' || ext === 'xls' || ext === 'csv' || ext === 'tsv' || ext === 'txt') {
    const wb =
      typeof payload === 'string'
        ? XLSX.read(payload, { type: 'string' })
        : XLSX.read(new Uint8Array(payload), { type: 'array' });
    const preferredSheet =
      wb.SheetNames.find((s) => s.toLowerCase().includes('codebook')) ?? wb.SheetNames[0];
    if (!preferredSheet) {
      throw new Error('File codebook kosong atau tidak memiliki sheet.');
    }
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[preferredSheet], {
      defval: '',
    });
    entries = rows
      .map((row) => ({
        name: pickField(row, ['code', 'name', 'kode', 'nama', 'nama_code', 'label']),
        parentName: pickField(row, ['parent_code', 'parent', 'parent code', 'induk', 'kelompok', 'kategori', 'group']),
        color: pickField(row, ['color', 'warna', 'hex']),
        definition: pickField(row, ['definition', 'definisi', 'description', 'deskripsi', 'catatan']),
      }))
      .filter((e) => e.name.length > 0);
  } else {
    throw new Error(`Format codebook .${ext} tidak didukung. Gunakan XLSX, CSV, atau JSON.`);
  }

  if (entries.length === 0) {
    throw new Error('Tidak ditemukan kolom Code/Name yang valid di file codebook.');
  }

  const nextCodes = [...existingCodes];
  let addedCount = 0;
  let updatedCount = 0;

  const ensureCode = (name: string, colorHint?: string): QualCode => {
    const existing = nextCodes.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing;
    const created: QualCode = {
      id: `code_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      color: normalizeHexColor(colorHint, nextCodes.length),
      parentId: null,
    };
    nextCodes.push(created);
    addedCount++;
    return created;
  };

  for (const entry of entries) {
    let parentId: string | null = null;
    if (entry.parentName && entry.parentName.toLowerCase() !== entry.name.toLowerCase()) {
      const parentCode = ensureCode(entry.parentName);
      parentId = parentCode.id;
    }

    const existingIdx = nextCodes.findIndex(
      (c) => c.name.toLowerCase() === entry.name.toLowerCase()
    );
    if (existingIdx !== -1) {
      const prev = nextCodes[existingIdx];
      nextCodes[existingIdx] = {
        ...prev,
        parentId: parentId ?? prev.parentId ?? null,
        color: entry.color ? normalizeHexColor(entry.color, existingIdx) : prev.color,
        definition: entry.definition || prev.definition,
      };
      updatedCount++;
    } else {
      nextCodes.push({
        id: `code_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: entry.name,
        color: normalizeHexColor(entry.color, nextCodes.length),
        parentId,
        definition: entry.definition || undefined,
      });
      addedCount++;
    }
  }

  return { codes: nextCodes, addedCount, updatedCount };
}

export async function parseCodebookFile(
  file: File,
  existingCodes: QualCode[]
): Promise<{ codes: QualCode[]; addedCount: number; updatedCount: number }> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'json' || ext === 'csv' || ext === 'tsv' || ext === 'txt') {
    return parseCodebookEntries(file.name, await file.text(), existingCodes);
  }
  return parseCodebookEntries(file.name, await file.arrayBuffer(), existingCodes);
}

// ============================================================================
// QUALITATIVE QUERIES: CO-OCCURRENCE, FREQUENCY, SEARCH, WORD FREQUENCY & COUNT
// ============================================================================

export function computeCodeFrequencies(qual: QualitativeWorkspaceData) {
  return qual.codes
    .map((c) => {
      const count = qual.quotations.filter((q) => q.codeIds.includes(c.id)).length;
      return { code: c, count };
    })
    .sort((a, b) => b.count - a.count);
}

export function computeCodeCoOccurrence(qual: QualitativeWorkspaceData): {
  codes: { id: string; name: string; color: string }[];
  matrix: number[][];
} {
  const codes = qual.codes.map((c) => ({ id: c.id, name: c.name, color: c.color }));
  const n = codes.length;
  const matrix = Array.from({ length: n }, () => Array(n).fill(0));

  for (const q of qual.quotations) {
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (q.codeIds.includes(codes[i].id) && q.codeIds.includes(codes[j].id)) {
          matrix[i][j]++;
        }
      }
    }
  }
  return { codes, matrix };
}

export interface CodeByGroupMatrixRow {
  code: QualCode;
  countsByGroup: number[];
  rowPctsByGroup: number[];
  total: number;
}

export function computeCodeByGroupMatrix(qual: QualitativeWorkspaceData): {
  groups: QualDocumentGroup[];
  rows: CodeByGroupMatrixRow[];
  totalsByGroup: number[];
} {
  const groups = qual.documentGroups ?? [];
  const docSets = groups.map((g) => new Set(g.documentIds));
  const totalsByGroup = groups.map(() => 0);

  const rows: CodeByGroupMatrixRow[] = qual.codes.map((code) => {
    const codeQuotes = qual.quotations.filter((q) => q.codeIds.includes(code.id));
    const countsByGroup = groups.map((_, gIdx) => {
      const c = codeQuotes.filter((q) => docSets[gIdx].has(q.documentId)).length;
      totalsByGroup[gIdx] += c;
      return c;
    });
    const sumAcrossGroups = countsByGroup.reduce((a, b) => a + b, 0);
    const rowPctsByGroup = countsByGroup.map((cnt) =>
      sumAcrossGroups > 0 ? Math.round((cnt / sumAcrossGroups) * 1000) / 10 : 0
    );
    return {
      code,
      countsByGroup,
      rowPctsByGroup,
      total: codeQuotes.length,
    };
  });

  rows.sort((a, b) => b.total - a.total);
  return { groups, rows, totalsByGroup };
}

export interface CodeByDocumentMatrixRow {
  code: QualCode;
  countsByDoc: number[];
  total: number;
}

export function computeCodeByDocumentMatrix(qual: QualitativeWorkspaceData): {
  documents: QualDocument[];
  rows: CodeByDocumentMatrixRow[];
  totalsByDoc: number[];
} {
  const documents = qual.documents;
  const totalsByDoc = documents.map(() => 0);

  const rows: CodeByDocumentMatrixRow[] = qual.codes.map((code) => {
    const codeQuotes = qual.quotations.filter((q) => q.codeIds.includes(code.id));
    const countsByDoc = documents.map((doc, dIdx) => {
      const c = codeQuotes.filter((q) => q.documentId === doc.id).length;
      totalsByDoc[dIdx] += c;
      return c;
    });
    return {
      code,
      countsByDoc,
      total: codeQuotes.length,
    };
  });

  rows.sort((a, b) => b.total - a.total);
  return { documents, rows, totalsByDoc };
}

export interface CodePairLinkageResult {
  codeA: QualCode;
  codeB: QualCode;
  freqA: number;
  freqB: number;
  coOccurrenceQuotes: QualQuotation[];
  sharedDocuments: {
    document: QualDocument;
    quotesA: QualQuotation[];
    quotesB: QualQuotation[];
  }[];
  jaccardPct: number;
  existingRelations: QualCodeRelation[];
}

export function computeCodePairLinkage(
  qual: QualitativeWorkspaceData,
  codeAId: string,
  codeBId: string
): CodePairLinkageResult | null {
  const codeA = qual.codes.find((c) => c.id === codeAId);
  const codeB = qual.codes.find((c) => c.id === codeBId);
  if (!codeA || !codeB || codeA.id === codeB.id) return null;

  const quotesA = qual.quotations.filter((q) => q.codeIds.includes(codeA.id));
  const quotesB = qual.quotations.filter((q) => q.codeIds.includes(codeB.id));
  const coOccurrenceQuotes = qual.quotations.filter(
    (q) => q.codeIds.includes(codeA.id) && q.codeIds.includes(codeB.id)
  );

  const docsA = new Set(quotesA.map((q) => q.documentId));
  const docsB = new Set(quotesB.map((q) => q.documentId));
  const sharedDocIds = Array.from(docsA).filter((id) => docsB.has(id));
  const sharedDocuments = sharedDocIds
    .map((docId) => {
      const document = qual.documents.find((d) => d.id === docId);
      if (!document) return null;
      return {
        document,
        quotesA: quotesA.filter((q) => q.documentId === docId),
        quotesB: quotesB.filter((q) => q.documentId === docId),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const unionQuoteIds = new Set([...quotesA.map((q) => q.id), ...quotesB.map((q) => q.id)]);
  const jaccardPct =
    unionQuoteIds.size > 0
      ? Math.round((coOccurrenceQuotes.length / unionQuoteIds.size) * 1000) / 10
      : 0;

  const existingRelations = qual.relations.filter(
    (r) =>
      (r.sourceCodeId === codeA.id && r.targetCodeId === codeB.id) ||
      (r.sourceCodeId === codeB.id && r.targetCodeId === codeA.id)
  );

  return {
    codeA,
    codeB,
    freqA: quotesA.length,
    freqB: quotesB.length,
    coOccurrenceQuotes,
    sharedDocuments,
    jaccardPct,
    existingRelations,
  };
}

export function buildCodeStatsSummaryForAi(qual: QualitativeWorkspaceData): string {
  const freqs = computeCodeFrequencies(qual);
  const co = computeCodeCoOccurrence(qual);
  const groupMatrix = computeCodeByGroupMatrix(qual);

  const lines: string[] = [];
  lines.push('Frekuensi & Definisi Code (diurutkan dari yang paling dominan):');
  for (const { code, count } of freqs) {
    const parentName = code.parentId
      ? qual.codes.find((p) => p.id === code.parentId)?.name
      : undefined;
    lines.push(
      `- "${code.name}" (frekuensi: ${count} kutipan${parentName ? `, induk: ${parentName}` : ''})${code.definition ? ` — ${code.definition}` : ''}`
    );
  }

  const coPairs: string[] = [];
  for (let i = 0; i < co.codes.length; i++) {
    for (let j = i + 1; j < co.codes.length; j++) {
      const c = co.matrix[i][j];
      if (c > 0) {
        coPairs.push(`${co.codes[i].name} ↔ ${co.codes[j].name} (${c} kutipan bersama)`);
      }
    }
  }
  if (coPairs.length > 0) {
    lines.push('');
    lines.push('Pasangan Kode yang Muncul Bersamaan (Co-Occurrence):');
    coPairs.forEach((p) => lines.push(`- ${p}`));
  }

  if (groupMatrix.groups.length > 0) {
    lines.push('');
    lines.push('Distribusi per Grup Dokumen:');
    for (const row of groupMatrix.rows) {
      const breakdown = groupMatrix.groups
        .map((g, gi) => `${g.name}: ${row.countsByGroup[gi]} (${row.rowPctsByGroup[gi]}%)`)
        .join(', ');
      lines.push(`- ${row.code.name}: ${breakdown}`);
    }
  }

  return lines.join('\n');
}

const STOPWORDS_ID_EN = new Set([
  'yang', 'dan', 'di', 'ke', 'dari', 'ini', 'itu', 'untuk', 'dengan', 'pada', 'adalah',
  'atau', 'juga', 'tidak', 'saya', 'kami', 'kita', 'mereka', 'ada', 'sudah', 'akan',
  'bisa', 'dalam', 'karena', 'jadi', 'kalau', 'ya', 'lagi', 'sama', 'tapi', 'namun',
  'masih', 'belum', 'lebih', 'sangat', 'seperti', 'oleh', 'agar', 'saat', 'ketika',
  'the', 'and', 'to', 'of', 'a', 'in', 'is', 'that', 'it', 'for', 'as', 'with',
  'was', 'are', 'be', 'this', 'have', 'from', 'or', 'not', 'but', 'they', 'we',
  'narasumber', 'pewawancara', 'interviewer', 'respondent', 'informan',
]);

export interface WordFrequencyItem {
  word: string;
  count: number;
  percentage: number;
}

export function computeWordStats(
  qual: QualitativeWorkspaceData,
  topN = 100,
  options?: { filterStopwords?: boolean; minLength?: number; documentId?: string }
): { totalTokens: number; uniqueTokens: number; items: WordFrequencyItem[] } {
  const filterStopwords = options?.filterStopwords ?? true;
  const minLength = options?.minLength ?? 3;
  const freq = new Map<string, number>();
  let totalTokens = 0;

  const docs = options?.documentId
    ? qual.documents.filter((d) => d.id === options.documentId)
    : qual.documents;

  for (const doc of docs) {
    const words = doc.content
      .toLowerCase()
      .replace(/[^a-zA-Z0-9\u00C0-\u024F\s-]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= minLength && (!filterStopwords || !STOPWORDS_ID_EN.has(w)));
    for (const w of words) {
      totalTokens++;
      freq.set(w, (freq.get(w) ?? 0) + 1);
    }
  }

  const items = Array.from(freq.entries())
    .map(([word, count]) => ({
      word,
      count,
      percentage: totalTokens > 0 ? (count / totalTokens) * 100 : 0,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, topN);

  return {
    totalTokens,
    uniqueTokens: freq.size,
    items,
  };
}

export function computeWordFrequencies(
  qual: QualitativeWorkspaceData,
  topN = 100
): WordFrequencyItem[] {
  return computeWordStats(qual, topN).items;
}

export interface PackedWordNode {
  word: string;
  count: number;
  percentage: number;
  x: number;
  y: number;
  boxWidth: number;
  boxHeight: number;
  fontSize: number;
  fontWeight: number;
  rotate: 0 | -90;
  colorIndex: number;
}

/**
 * Deterministic collision-free rectangular/square word-cloud packer.
 * Distributes dominant + supporting words edge-to-edge inside [0..width] x [0..height]
 * using a rectangular spiral followed by uniform box-fill scaling so the full frame is utilized.
 */
export function packWordCloudLayout(
  items: WordFrequencyItem[],
  width = 640,
  height = 460
): PackedWordNode[] {
  const top = items.slice(0, 110);
  if (top.length === 0) return [];

  const maxCount = Math.max(1, top[0].count);
  const minCount = Math.max(1, top[top.length - 1].count);
  const denom = Math.max(1, maxCount - minCount);

  const densityBoost = top.length < 18 ? 1.38 : top.length < 40 ? 1.18 : 1.04;
  const maxFont = Math.min(54, Math.round(42 * densityBoost));
  const minFont = Math.min(20, Math.round(11 * densityBoost));

  const cx = width / 2;
  const cy = height / 2;
  const aspectX = (width / Math.max(1, height)) * 1.15;
  const padMargin = 8;

  const placed: PackedWordNode[] = [];

  const fitsBox = (x: number, y: number, bw: number, bh: number): boolean => {
    const left = x - bw / 2;
    const right = x + bw / 2;
    const topEdge = y - bh / 2;
    const bottomEdge = y + bh / 2;
    if (
      left < padMargin ||
      right > width - padMargin ||
      topEdge < padMargin ||
      bottomEdge > height - padMargin
    ) {
      return false;
    }
    for (let i = 0; i < placed.length; i++) {
      const p = placed[i];
      if (
        Math.abs(x - p.x) < (bw + p.boxWidth) / 2 &&
        Math.abs(y - p.y) < (bh + p.boxHeight) / 2
      ) {
        return false;
      }
    }
    return true;
  };

  for (let idx = 0; idx < top.length; idx++) {
    const item = top[idx];
    const norm = denom > 0 ? (item.count - minCount) / denom : 1 - idx / Math.max(1, top.length);
    let fontSize = Math.round(minFont + Math.pow(norm, 0.72) * (maxFont - minFont));
    const fontWeight = norm > 0.62 ? 800 : norm > 0.28 ? 700 : 600;

    // Top 3 remain horizontal for instant readability; ~25% of remaining words rotate vertically
    const preferVertical = idx >= 3 && item.word.length <= 13 && idx % 4 === 1;
    let rotate: 0 | -90 = preferVertical ? -90 : 0;

    let placedThis = false;
    for (let shrinkPass = 0; shrinkPass < 3 && !placedThis; shrinkPass++) {
      const textW = Math.ceil(item.word.length * fontSize * 0.62) + 8;
      const textH = Math.ceil(fontSize * 1.12) + 4;
      const orientations: (0 | -90)[] = preferVertical ? [-90, 0] : [0, -90];

      for (const tryRot of orientations) {
        if (idx < 3 && tryRot !== 0) continue;
        const bw = tryRot === -90 ? textH : textW;
        const bh = tryRot === -90 ? textW : textH;
        const startTheta = idx * 2.3999632; // Golden-angle spiral seed

        for (let step = 0; step < 520; step++) {
          const t = step * 0.42;
          const theta = startTheta + step * 0.31;
          // Superellipse modulation pushes placement into rectangular corners cleanly
          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);
          const rectStretch = 1 / Math.max(Math.abs(cosT), Math.abs(sinT), 0.72);
          const rx = t * 2.1 * aspectX * (0.72 + 0.28 * rectStretch);
          const ry = t * 2.1 * (0.72 + 0.28 * rectStretch);
          const candX = Math.round(cx + rx * cosT);
          const candY = Math.round(cy + ry * sinT);

          if (fitsBox(candX, candY, bw, bh)) {
            rotate = tryRot;
            placed.push({
              word: item.word,
              count: item.count,
              percentage: item.percentage,
              x: candX,
              y: candY,
              boxWidth: bw,
              boxHeight: bh,
              fontSize,
              fontWeight,
              rotate,
              colorIndex: (item.word.length + idx) % 7,
            });
            placedThis = true;
            break;
          }
        }
        if (placedThis) break;
      }

      if (!placedThis) {
        fontSize = Math.max(9, Math.round(fontSize * 0.82));
      }
    }
  }

  // Uniformly expand packed cluster so words fill the full rectangular box edge-to-edge
  if (placed.length >= 4) {
    let minL = Infinity;
    let maxR = -Infinity;
    let minT = Infinity;
    let maxB = -Infinity;
    for (const p of placed) {
      minL = Math.min(minL, p.x - p.boxWidth / 2);
      maxR = Math.max(maxR, p.x + p.boxWidth / 2);
      minT = Math.min(minT, p.y - p.boxHeight / 2);
      maxB = Math.max(maxB, p.y + p.boxHeight / 2);
    }
    const usedW = Math.max(1, maxR - minL);
    const usedH = Math.max(1, maxB - minT);
    const clusterMidX = (minL + maxR) / 2;
    const clusterMidY = (minT + maxB) / 2;

    const targetW = width - 20;
    const targetH = height - 20;
    const scaleX = Math.min(1.85, Math.max(1, targetW / usedW));
    const scaleY = Math.min(1.85, Math.max(1, targetH / usedH));
    const fontScale = Math.min(scaleX, scaleY) * 0.94;

    const expanded: PackedWordNode[] = placed.map((p) => {
      const nextFont = Math.max(10, Math.round(p.fontSize * fontScale));
      const textW = Math.ceil(p.word.length * nextFont * 0.62) + 8;
      const textH = Math.ceil(nextFont * 1.12) + 4;
      const bw = p.rotate === -90 ? textH : textW;
      const bh = p.rotate === -90 ? textW : textH;
      const nx = Math.round(cx + (p.x - clusterMidX) * scaleX);
      const ny = Math.round(cy + (p.y - clusterMidY) * scaleY);
      return {
        ...p,
        x: Math.max(padMargin + bw / 2, Math.min(width - padMargin - bw / 2, nx)),
        y: Math.max(padMargin + bh / 2, Math.min(height - padMargin - bh / 2, ny)),
        boxWidth: bw,
        boxHeight: bh,
        fontSize: nextFont,
      };
    });

    // Verify expansion didn't introduce any rounding overlap before committing
    let hasOverlap = false;
    for (let i = 0; i < expanded.length && !hasOverlap; i++) {
      for (let j = i + 1; j < expanded.length; j++) {
        const a = expanded[i];
        const b = expanded[j];
        if (
          Math.abs(a.x - b.x) < (a.boxWidth + b.boxWidth) / 2 &&
          Math.abs(a.y - b.y) < (a.boxHeight + b.boxHeight) / 2
        ) {
          hasOverlap = true;
          break;
        }
      }
    }
    if (!hasOverlap) {
      return expanded;
    }
  }

  return placed;
}

// ============================================================================
// EXPORTS: CODEBOOK TO XLSX & QUALITATIVE REPORT TO DOCX (Pure JSZip OOXML)
// ============================================================================

export function exportCodebookToXlsxBytes(qual: QualitativeWorkspaceData): Uint8Array {
  const wb = XLSX.utils.book_new();

  const codeRows = qual.codes.map((c) => {
    const parent = qual.codes.find((p) => p.id === c.parentId)?.name ?? '';
    const freq = qual.quotations.filter((q) => q.codeIds.includes(c.id)).length;
    return {
      Code: c.name,
      Parent_Code: parent,
      Color: c.color,
      Frequency: freq,
      Definition: c.definition ?? '',
    };
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(codeRows), 'Codebook');

  const quoteRows = qual.quotations.map((q) => {
    const docTitle = qual.documents.find((d) => d.id === q.documentId)?.title ?? q.documentId;
    const codeNames = q.codeIds
      .map((id) => qual.codes.find((c) => c.id === id)?.name ?? id)
      .join(', ');
    return {
      Document: docTitle,
      Page: q.pageNumber ?? '',
      Codes: codeNames,
      Quotation: q.exactText,
      Comment: q.comment ?? '',
      CreatedAt: q.createdAt,
    };
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(quoteRows), 'Quotations');

  const memoRows = qual.memos.map((m) => ({
    Title: m.title,
    Content: m.content,
    UpdatedAt: m.updatedAt,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(memoRows), 'Memos');

  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function makeDocxParagraph(text: string, bold = false, sizeHalfPt = 22): string {
  return `<w:p><w:r><w:rPr>${bold ? '<w:b/>' : ''}<w:sz w:val="${sizeHalfPt}"/></w:rPr><w:t xml:space="preserve">${escapeXml(
    text
  )}</w:t></w:r></w:p>`;
}

export async function exportQualitativeToDocxBytes(
  projectName: string,
  qual: QualitativeWorkspaceData
): Promise<Uint8Array> {
  const paras: string[] = [];
  paras.push(makeDocxParagraph(`Laporan Analisis Kualitatif — ${projectName}`, true, 32));
  paras.push(
    makeDocxParagraph(
      `Dibuat oleh AnalyticsHub (nothink by nad) · ${new Date().toLocaleDateString('id-ID')}`,
      false,
      18
    )
  );
  paras.push(makeDocxParagraph(''));

  paras.push(makeDocxParagraph('1. Daftar Codebook', true, 26));
  if (qual.codes.length === 0) {
    paras.push(makeDocxParagraph('Belum ada code yang dibuat.'));
  } else {
    for (const c of qual.codes) {
      const parentName = qual.codes.find((p) => p.id === c.parentId)?.name;
      const freq = qual.quotations.filter((q) => q.codeIds.includes(c.id)).length;
      paras.push(
        makeDocxParagraph(
          `• ${parentName ? `${parentName} › ` : ''}${c.name} (${freq} kutipan)${c.definition ? ` — ${c.definition}` : ''}`,
          false,
          21
        )
      );
    }
  }
  paras.push(makeDocxParagraph(''));

  paras.push(makeDocxParagraph('2. Kutipan Terkode (Quotations)', true, 26));
  if (qual.quotations.length === 0) {
    paras.push(makeDocxParagraph('Belum ada kutipan terkode.'));
  } else {
    for (const q of qual.quotations) {
      const docTitle = qual.documents.find((d) => d.id === q.documentId)?.title ?? 'Dokumen';
      const codeNames = q.codeIds
        .map((id) => qual.codes.find((c) => c.id === id)?.name ?? id)
        .join(', ');
      const pageNote = q.pageNumber ? ` (Hal. ${q.pageNumber})` : '';
      paras.push(makeDocxParagraph(`[${docTitle}${pageNote}] Kode: ${codeNames}`, true, 20));
      paras.push(makeDocxParagraph(`"${q.exactText}"`, false, 20));
      if (q.comment) paras.push(makeDocxParagraph(`Catatan: ${q.comment}`, false, 18));
      paras.push(makeDocxParagraph(''));
    }
  }

  paras.push(makeDocxParagraph('3. Memo Analitik', true, 26));
  for (const m of qual.memos) {
    paras.push(makeDocxParagraph(m.title, true, 22));
    for (const line of m.content.split('\n')) {
      paras.push(makeDocxParagraph(line, false, 20));
    }
    paras.push(makeDocxParagraph(''));
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paras.join('\n    ')}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>
  </w:body>
</w:document>`;

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );
  zip.folder('_rels')?.file(
    '.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );
  zip.folder('word')?.file('document.xml', documentXml);

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

// ============================================================================
// NETWORK VIEW AUTO-LAYOUT & AUTOMATIC LOCAL RELATION INFERENCE
// ============================================================================

export interface NetworkLayoutBounds {
  width: number;
  height: number;
  paddingX?: number;
  paddingY?: number;
}

export function computeAutoNetworkLayout(
  codes: QualCode[],
  relations: QualCodeRelation[] = [],
  bounds?: NetworkLayoutBounds
): Record<string, { x: number; y: number }> {
  const positions: Record<string, { x: number; y: number }> = {};
  if (codes.length === 0) return positions;

  const isWide = Boolean(bounds && bounds.width > 700);
  const MIN_X = bounds ? (bounds.paddingX ?? 116) : 88;
  const MAX_X = bounds ? bounds.width - (bounds.paddingX ?? 116) : 552;
  const MIN_Y = bounds ? (bounds.paddingY ?? 64) : 34;
  const MAX_Y = bounds ? bounds.height - (bounds.paddingY ?? 64) : 346;
  const MIN_DX = isWide ? 206 : 172;
  const MIN_DY = isWide ? 78 : 56;

  const clamp = (val: number, min: number, max: number) =>
    Math.round(Math.max(min, Math.min(max, val)));

  const usableW = Math.max(120, MAX_X - MIN_X);
  const usableH = Math.max(100, MAX_Y - MIN_Y);
  const cxCenter = MIN_X + usableW / 2;
  const cyCenter = MIN_Y + usableH / 2;

  if (codes.length === 1) {
    positions[codes[0].id] = { x: Math.round(cxCenter), y: Math.round(cyCenter) };
    return positions;
  }

  const idSet = new Set(codes.map((c) => c.id));
  const codeById = new Map(codes.map((c) => [c.id, c]));

  // Build effective directed + undirected edges from both relations and parentId links
  const outNeighbors = new Map<string, Set<string>>();
  const inNeighbors = new Map<string, Set<string>>();
  const allNeighbors = new Map<string, Set<string>>();

  for (const c of codes) {
    outNeighbors.set(c.id, new Set());
    inNeighbors.set(c.id, new Set());
    allNeighbors.set(c.id, new Set());
  }

  const addEdge = (fromId: string, toId: string, directed = true) => {
    if (fromId === toId || !idSet.has(fromId) || !idSet.has(toId)) return;
    allNeighbors.get(fromId)!.add(toId);
    allNeighbors.get(toId)!.add(fromId);
    if (directed) {
      outNeighbors.get(fromId)!.add(toId);
      inNeighbors.get(toId)!.add(fromId);
    }
  };

  for (const rel of relations) {
    if (rel.relation === 'associated_with') {
      addEdge(rel.sourceCodeId, rel.targetCodeId, false);
    } else if (rel.relation === 'is_part_of') {
      // Parent anchors sub-themes
      addEdge(rel.targetCodeId, rel.sourceCodeId, true);
    } else {
      addEdge(rel.sourceCodeId, rel.targetCodeId, true);
    }
  }

  for (const c of codes) {
    if (c.parentId && idSet.has(c.parentId)) {
      addEdge(c.parentId, c.id, true);
    }
  }

  const connectedNodes = codes.filter((c) => (allNeighbors.get(c.id)?.size ?? 0) > 0);
  const isolatedNodes = codes.filter((c) => (allNeighbors.get(c.id)?.size ?? 0) === 0);

  // Assign topological/causal layers to connected nodes so networks flow left-to-right or hub-outward
  const nodeLayer = new Map<string, number>();
  const numLayers =
    connectedNodes.length <= 3 ? Math.max(2, connectedNodes.length) : connectedNodes.length <= 8 ? 3 : 4;

  if (connectedNodes.length > 0) {
    const hasDirected = connectedNodes.some(
      (c) => (outNeighbors.get(c.id)?.size ?? 0) > 0 || (inNeighbors.get(c.id)?.size ?? 0) > 0
    );

    if (hasDirected) {
      // Compute longest-path depth from pure sources (in-degree 0 or highest out - in balance)
      const depthMap = new Map<string, number>();
      const sources = connectedNodes
        .filter((c) => (inNeighbors.get(c.id)?.size ?? 0) === 0)
        .map((c) => c.id);

      const queue: string[] = [...sources];
      for (const s of sources) depthMap.set(s, 0);

      // Guard against cycles with bounded iterations
      let steps = 0;
      const maxSteps = connectedNodes.length * connectedNodes.length + 10;
      while (queue.length > 0 && steps < maxSteps) {
        steps++;
        const curr = queue.shift()!;
        const currD = depthMap.get(curr) ?? 0;
        for (const nxt of outNeighbors.get(curr) ?? []) {
          const nextD = Math.min(numLayers - 1, currD + 1);
          if ((depthMap.get(nxt) ?? -1) < nextD && nextD <= numLayers - 1) {
            depthMap.set(nxt, nextD);
            queue.push(nxt);
          }
        }
      }

      for (const c of connectedNodes) {
        if (!depthMap.has(c.id)) {
          const outDeg = outNeighbors.get(c.id)?.size ?? 0;
          const inDeg = inNeighbors.get(c.id)?.size ?? 0;
          if (outDeg > inDeg) depthMap.set(c.id, 0);
          else if (inDeg > outDeg) depthMap.set(c.id, numLayers - 1);
          else depthMap.set(c.id, Math.floor((numLayers - 1) / 2));
        }
        nodeLayer.set(c.id, Math.min(numLayers - 1, depthMap.get(c.id) ?? 0));
      }
    } else {
      // Pure undirected network: place highest-degree hubs in center layer, spokes flanking left/right
      const sortedByDeg = [...connectedNodes].sort(
        (a, b) => (allNeighbors.get(b.id)?.size ?? 0) - (allNeighbors.get(a.id)?.size ?? 0)
      );
      const midLayer = Math.floor(numLayers / 2);
      sortedByDeg.forEach((c, idx) => {
        if (idx === 0 || (sortedByDeg.length > 4 && idx === 1)) {
          nodeLayer.set(c.id, midLayer);
        } else {
          nodeLayer.set(c.id, idx % 2 === 0 ? 0 : numLayers - 1);
        }
      });
    }

    // Group into layers & perform barycenter vertical ordering to minimize edge crossings
    const layers: string[][] = Array.from({ length: numLayers }, () => []);
    for (const c of connectedNodes) {
      const l = nodeLayer.get(c.id) ?? 0;
      layers[l].push(c.id);
    }

    // Remove completely empty layers cleanly
    const activeLayers = layers.filter((arr) => arr.length > 0);
    const layerCount = activeLayers.length;

    // Initial vertical placement
    activeLayers.forEach((layerIds, lIdx) => {
      const xRatio = layerCount === 1 ? 0.5 : lIdx / (layerCount - 1);
      const lx = MIN_X + xRatio * usableW;
      const verticalSpread = isolatedNodes.length > 0 ? usableH * 0.78 : usableH;
      const topOffset = MIN_Y + (usableH - verticalSpread) * 0.25;
      layerIds.forEach((id, rIdx) => {
        const yRatio = layerIds.length === 1 ? 0.5 : (rIdx + 0.5) / layerIds.length;
        // Stagger slightly per column so horizontal edges don't overlap labels
        const stagger = layerCount > 2 && lIdx % 2 === 1 ? (isWide ? 18 : 10) : 0;
        positions[id] = {
          x: clamp(lx, MIN_X, MAX_X),
          y: clamp(topOffset + yRatio * verticalSpread + stagger, MIN_Y, MAX_Y),
        };
      });
    });

    // 4-pass Sugiyama barycenter sweep
    for (let pass = 0; pass < 4; pass++) {
      for (let lIdx = 0; lIdx < layerCount; lIdx++) {
        const layerIds = activeLayers[lIdx];
        if (layerIds.length <= 1) continue;
        layerIds.sort((aId, bId) => {
          const avgNeighborY = (id: string) => {
            const nbrs = Array.from(allNeighbors.get(id) ?? []).filter((n) => positions[n]);
            if (nbrs.length === 0) return positions[id].y;
            return nbrs.reduce((sum, n) => sum + positions[n].y, 0) / nbrs.length;
          };
          return avgNeighborY(aId) - avgNeighborY(bId);
        });
        const verticalSpread = isolatedNodes.length > 0 ? usableH * 0.78 : usableH;
        const topOffset = MIN_Y + (usableH - verticalSpread) * 0.25;
        layerIds.forEach((id, rIdx) => {
          const yRatio = (rIdx + 0.5) / layerIds.length;
          positions[id].y = clamp(topOffset + yRatio * verticalSpread, MIN_Y, MAX_Y);
        });
      }
    }
  }

  // Place isolated (unlinked) codes in a peripheral arc / bottom zone so connected network remains clear
  if (isolatedNodes.length > 0) {
    if (connectedNodes.length === 0) {
      // No relations yet: organize by hierarchy clusters radially instead of a sequential codebook list
      const roots = codes.filter((c) => !c.parentId || !idSet.has(c.parentId));
      const kidsByParent = new Map<string, QualCode[]>();
      for (const c of codes) {
        if (c.parentId && idSet.has(c.parentId)) {
          const list = kidsByParent.get(c.parentId) ?? [];
          list.push(c);
          kidsByParent.set(c.parentId, list);
        }
      }

      const rootCount = Math.max(1, roots.length);
      const radiusX = usableW * (rootCount <= 2 ? 0.3 : 0.36);
      const radiusY = usableH * (rootCount <= 2 ? 0.2 : 0.32);

      roots.forEach((root, idx) => {
        const angle = (idx / rootCount) * Math.PI * 2 - Math.PI / 2;
        const rx =
          rootCount === 1
            ? cxCenter
            : clamp(cxCenter + Math.cos(angle) * radiusX, MIN_X, MAX_X);
        const ry =
          rootCount === 1
            ? MIN_Y + usableH * 0.24
            : clamp(cyCenter + Math.sin(angle) * radiusY, MIN_Y, MAX_Y);
        positions[root.id] = { x: Math.round(rx), y: Math.round(ry) };

        const children = kidsByParent.get(root.id) ?? [];
        children.forEach((child, cIdx) => {
          const spreadAngle =
            angle + ((cIdx - (children.length - 1) / 2) * 0.55);
          const distX = isWide ? 195 : 155;
          const distY = isWide ? 115 : 95;
          const cx = clamp(rx + Math.cos(spreadAngle) * distX * (rootCount === 1 ? 0.9 : 0.7), MIN_X, MAX_X);
          const cy = clamp(
            ry + (rootCount === 1 ? 110 : Math.sin(spreadAngle) * distY),
            MIN_Y,
            MAX_Y
          );
          positions[child.id] = { x: Math.round(cx), y: Math.round(cy) };
        });
      });
    } else {
      // Tuck unlinked nodes cleanly along bottom peripheral shelf
      const perRow = Math.max(1, Math.min(isolatedNodes.length, Math.floor(usableW / MIN_DX) || 2));
      isolatedNodes.forEach((node, idx) => {
        const col = idx % perRow;
        const row = Math.floor(idx / perRow);
        const itemsInRow = Math.min(perRow, isolatedNodes.length - row * perRow);
        const xStart = cxCenter - ((itemsInRow - 1) * MIN_DX) / 2;
        positions[node.id] = {
          x: clamp(xStart + col * MIN_DX, MIN_X, MAX_X),
          y: clamp(MAX_Y - row * (MIN_DY + 8), MIN_Y, MAX_Y),
        };
      });
    }
  }

  // Spring-attraction refinement for connected neighbors (keeps linked nodes cohesive)
  if (connectedNodes.length >= 2) {
    const idealLen = isWide ? 270 : 185;
    for (let step = 0; step < 32; step++) {
      const disp = new Map<string, { dx: number; dy: number }>();
      for (const c of connectedNodes) disp.set(c.id, { dx: 0, dy: 0 });

      for (const c of connectedNodes) {
        const p1 = positions[c.id];
        for (const nbrId of allNeighbors.get(c.id) ?? []) {
          const p2 = positions[nbrId];
          if (!p1 || !p2) continue;
          const vx = p2.x - p1.x;
          const vy = p2.y - p1.y;
          const dist = Math.hypot(vx, vy) || 1;
          if (dist > idealLen) {
            const pull = ((dist - idealLen) / dist) * 0.08;
            disp.get(c.id)!.dx += vx * pull;
            disp.get(c.id)!.dy += vy * pull;
          }
        }
      }

      for (const c of connectedNodes) {
        const d = disp.get(c.id)!;
        // Preserve horizontal causal direction mostly, refine Y & slight X
        const code = codeById.get(c.id);
        const pullX = code && (outNeighbors.get(c.id)?.size ?? 0) > 0 && (inNeighbors.get(c.id)?.size ?? 0) === 0 ? 0.3 : 0.55;
        positions[c.id] = {
          x: clamp(positions[c.id].x + d.dx * pullX, MIN_X, MAX_X),
          y: clamp(positions[c.id].y + d.dy * 0.75, MIN_Y, MAX_Y),
        };
      }
    }
  }

  // Deterministic bounding-box collision resolution pass (zero overlapping cards)
  const keys = Object.keys(positions);
  for (let iter = 0; iter < 100; iter++) {
    let moved = false;
    for (let i = 0; i < keys.length; i++) {
      for (let j = i + 1; j < keys.length; j++) {
        const a = positions[keys[i]];
        const b = positions[keys[j]];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const ox = MIN_DX - Math.abs(dx);
        const oy = MIN_DY - Math.abs(dy);
        if (ox > 0 && oy > 0) {
          moved = true;
          if (ox < oy * 2.1) {
            const dir = dx === 0 ? (i % 2 === 0 ? 1 : -1) : Math.sign(dx);
            const push = ox / 2 + 1;
            a.x = clamp(a.x - dir * push, MIN_X, MAX_X);
            b.x = clamp(b.x + dir * push, MIN_X, MAX_X);
          } else {
            const dir = dy === 0 ? (i % 2 === 0 ? 1 : -1) : Math.sign(dy);
            const push = oy / 2 + 1;
            a.y = clamp(a.y - dir * push, MIN_Y, MAX_Y);
            b.y = clamp(b.y + dir * push, MIN_Y, MAX_Y);
          }
        }
      }
    }
    if (!moved) break;
  }

  return positions;
}

const BARRIER_CUES =
  /(hambatan|kendala|masalah|biaya|antrean|jarak|jauh|mahal|susah|sulit|stigma|keluhan|kekhawatiran|risiko|kurang|terbatas|minim|lambat|lemah|barrier|cost|delay|lack|burden)/i;
const CAUSE_CUES =
  /(penyebab|pemicu|faktor|akar|akibat|trigger|driver|karena|memicu|menyebabkan|kemiskinan|beban|tekanan)/i;
const SUPPORT_CUES =
  /(dukungan|dukung|kader|ramah|solusi|bantuan|edukasi|peran|kepercayaan|akses|kualitas|layanan|fasilitas|mitigasi|kolaborasi|pelatihan|support|trust|friendly|care|assist|enable|positif|bagus|strategi|program)/i;
const OUTCOME_CUES =
  /(kepatuhan|keputusan|perilaku|dampak|hasil|kepuasan|keterlibatan|partisipasi|minat|adopsi|keberhasilan|kesembuhan|outcome|decision|behavior|compliance|impact|adherence)/i;
const TENSION_CUES =
  /(kontras|meski|namun|tetapi|walau|bertentangan|menghambat|konflik|issue|tension|contrast|despite|however|contradict)/i;

export function inferLocalCodeRelations(
  qual: QualitativeWorkspaceData
): { relations: QualCodeRelation[]; addedCount: number } {
  const existing = [...qual.relations];
  const seenKey = new Set(
    existing.map((r) => `${r.sourceCodeId}__${r.targetCodeId}__${r.relation}`)
  );
  let addedCount = 0;

  const pushUnique = (
    sourceCodeId: string,
    targetCodeId: string,
    relation: QualRelationType,
    reason?: string,
    strength: 'high' | 'medium' | 'low' = 'medium'
  ) => {
    if (sourceCodeId === targetCodeId) return;
    const key = `${sourceCodeId}__${targetCodeId}__${relation}`;
    const revKey = `${targetCodeId}__${sourceCodeId}__${relation}`;
    if (seenKey.has(key) || (relation === 'associated_with' && seenKey.has(revKey))) return;
    seenKey.add(key);
    existing.push({
      id: `rel_auto_${Date.now()}_${addedCount}_${Math.random().toString(36).slice(2, 5)}`,
      sourceCodeId,
      targetCodeId,
      relation,
      reason,
      strength,
    });
    addedCount++;
  };

  // 1. Hierarchical relations (child is_part_of parent)
  const idSet = new Set(qual.codes.map((c) => c.id));
  for (const c of qual.codes) {
    if (c.parentId && idSet.has(c.parentId)) {
      const pName = qual.codes.find((p) => p.id === c.parentId)?.name ?? 'Induk';
      pushUnique(
        c.id,
        c.parentId,
        'is_part_of',
        `"${c.name}" merupakan sub-tema di bawah kategori induk "${pName}".`,
        'high'
      );
    }
  }

  // 2. Logic-driven relations from frequency, semantic polarity, causal role & co-occurrence
  const freqMap = new Map<string, number>();
  for (const c of qual.codes) {
    freqMap.set(c.id, qual.quotations.filter((q) => q.codeIds.includes(c.id)).length);
  }
  const co = computeCodeCoOccurrence(qual);

  for (let i = 0; i < qual.codes.length; i++) {
    for (let j = i + 1; j < qual.codes.length; j++) {
      const codeA = qual.codes[i];
      const codeB = qual.codes[j];
      if (codeA.parentId === codeB.id || codeB.parentId === codeA.id) continue;

      const coIdxA = co.codes.findIndex((c) => c.id === codeA.id);
      const coIdxB = co.codes.findIndex((c) => c.id === codeB.id);
      const coCount = coIdxA !== -1 && coIdxB !== -1 ? co.matrix[coIdxA][coIdxB] : 0;

      const sharedDocs = qual.documents.filter(
        (d) =>
          qual.quotations.some((q) => q.documentId === d.id && q.codeIds.includes(codeA.id)) &&
          qual.quotations.some((q) => q.documentId === d.id && q.codeIds.includes(codeB.id))
      );

      if (coCount === 0 && sharedDocs.length === 0) continue;

      const freqA = freqMap.get(codeA.id) ?? 0;
      const freqB = freqMap.get(codeB.id) ?? 0;
      const textA = `${codeA.name} ${codeA.definition ?? ''}`;
      const textB = `${codeB.name} ${codeB.definition ?? ''}`;

      const isBarrierA = BARRIER_CUES.test(textA);
      const isBarrierB = BARRIER_CUES.test(textB);
      const isCauseA = CAUSE_CUES.test(textA);
      const isCauseB = CAUSE_CUES.test(textB);
      const isSupportA = SUPPORT_CUES.test(textA);
      const isSupportB = SUPPORT_CUES.test(textB);
      const isOutcomeA = OUTCOME_CUES.test(textA);
      const isOutcomeB = OUTCOME_CUES.test(textB);

      const pairQuotes = qual.quotations.filter(
        (q) => q.codeIds.includes(codeA.id) && q.codeIds.includes(codeB.id)
      );
      const hasTensionComment = pairQuotes.some(
        (q) => TENSION_CUES.test(q.comment ?? '') || TENSION_CUES.test(q.exactText)
      );

      const strength: 'high' | 'medium' | 'low' =
        coCount >= 2 || sharedDocs.length >= 2 ? 'high' : coCount >= 1 ? 'medium' : 'low';

      const evidenceNote =
        coCount > 0
          ? `${coCount} kutipan bersama & ${sharedDocs.length} dokumen`
          : `muncul bersama di ${sharedDocs.length} dokumen`;

      // Determine diversified, non-uniform logical relation type & direction
      if (isSupportA && isBarrierB) {
        pushUnique(
          codeA.id,
          codeB.id,
          hasTensionComment ? 'contradicts' : 'mitigates',
          hasTensionComment
            ? `Faktor "${codeA.name}" (${freqA}x) muncul berhadapan langsung dengan kendala "${codeB.name}" (${freqB}x) (${evidenceNote}).`
            : `Faktor pendukung "${codeA.name}" (${freqA}x) berpotensi meringankan hambatan "${codeB.name}" (${freqB}x) (${evidenceNote}).`,
          strength
        );
      } else if (isSupportB && isBarrierA) {
        pushUnique(
          codeB.id,
          codeA.id,
          hasTensionComment ? 'contradicts' : 'mitigates',
          hasTensionComment
            ? `Faktor "${codeB.name}" (${freqB}x) muncul berhadapan langsung dengan kendala "${codeA.name}" (${freqA}x) (${evidenceNote}).`
            : `Faktor pendukung "${codeB.name}" (${freqB}x) berpotensi meringankan hambatan "${codeA.name}" (${freqA}x) (${evidenceNote}).`,
          strength
        );
      } else if (isOutcomeB && !isOutcomeA) {
        const rel: QualRelationType = isBarrierA || isCauseA ? 'causes' : isSupportA ? 'supports' : 'influences';
        pushUnique(
          codeA.id,
          codeB.id,
          rel,
          rel === 'causes'
            ? `"${codeA.name}" (${freqA}x) menjadi pemicu langsung terhadap "${codeB.name}" (${freqB}x) (${evidenceNote}).`
            : rel === 'supports'
              ? `"${codeA.name}" (${freqA}x) memperkuat terwujudnya "${codeB.name}" (${freqB}x) (${evidenceNote}).`
              : `"${codeA.name}" (${freqA}x) berpengaruh membentuk "${codeB.name}" (${freqB}x) (${evidenceNote}).`,
          strength
        );
      } else if (isOutcomeA && !isOutcomeB) {
        const rel: QualRelationType = isBarrierB || isCauseB ? 'causes' : isSupportB ? 'supports' : 'influences';
        pushUnique(
          codeB.id,
          codeA.id,
          rel,
          rel === 'causes'
            ? `"${codeB.name}" (${freqB}x) menjadi pemicu langsung terhadap "${codeA.name}" (${freqA}x) (${evidenceNote}).`
            : rel === 'supports'
              ? `"${codeB.name}" (${freqB}x) memperkuat terwujudnya "${codeA.name}" (${freqA}x) (${evidenceNote}).`
              : `"${codeB.name}" (${freqB}x) berpengaruh membentuk "${codeA.name}" (${freqA}x) (${evidenceNote}).`,
          strength
        );
      } else if (hasTensionComment) {
        const src = freqA >= freqB ? codeA : codeB;
        const tgt = freqA >= freqB ? codeB : codeA;
        pushUnique(
          src.id,
          tgt.id,
          'contradicts',
          `Ditemukan ketegangan atau kontras makna antara "${src.name}" dan "${tgt.name}" pada ${evidenceNote}.`,
          strength
        );
      } else if (isSupportA && isSupportB) {
        const src = freqA >= freqB ? codeA : codeB;
        const tgt = freqA >= freqB ? codeB : codeA;
        pushUnique(
          src.id,
          tgt.id,
          'supports',
          `"${src.name}" dan "${tgt.name}" saling memperkuat sebagai faktor pendukung (${evidenceNote}).`,
          strength
        );
      } else if ((isBarrierA || isCauseA) && isBarrierB) {
        const src = isCauseA && !isCauseB ? codeA : freqA >= freqB ? codeA : codeB;
        const tgt = src.id === codeA.id ? codeB : codeA;
        pushUnique(
          src.id,
          tgt.id,
          'causes',
          `Kendala "${src.name}" turut memicu atau memperberat "${tgt.name}" (${evidenceNote}).`,
          strength
        );
      } else if (isCauseA && !isCauseB) {
        pushUnique(
          codeA.id,
          codeB.id,
          'causes',
          `Faktor pemicu "${codeA.name}" berdampak langsung pada "${codeB.name}" (${evidenceNote}).`,
          strength
        );
      } else if (isCauseB && !isCauseA) {
        pushUnique(
          codeB.id,
          codeA.id,
          'causes',
          `Faktor pemicu "${codeB.name}" berdampak langsung pada "${codeA.name}" (${evidenceNote}).`,
          strength
        );
      } else if (freqA !== freqB && Math.max(freqA, freqB) >= 2) {
        const dominant = freqA >= freqB ? codeA : codeB;
        const secondary = freqA >= freqB ? codeB : codeA;
        const domFreq = Math.max(freqA, freqB);
        const secFreq = Math.min(freqA, freqB);
        const domText = dominant.id === codeA.id ? textA : textB;
        const fallbackRel: QualRelationType = SUPPORT_CUES.test(domText)
          ? 'supports'
          : BARRIER_CUES.test(domText)
            ? 'causes'
            : 'influences';
        pushUnique(
          dominant.id,
          secondary.id,
          fallbackRel,
          `"${dominant.name}" (${domFreq}x) berperan ${fallbackRel === 'supports' ? 'mendukung' : fallbackRel === 'causes' ? 'memicu' : 'membentuk'} dinamika "${secondary.name}" (${secFreq}x) (${evidenceNote}).`,
          strength
        );
      } else if (coCount > 0 || sharedDocs.length > 0) {
        pushUnique(
          codeA.id,
          codeB.id,
          'associated_with',
          `"${codeA.name}" dan "${codeB.name}" muncul beriringan (${evidenceNote}).`,
          strength
        );
      }
    }
  }

  return { relations: existing, addedCount };
}

const REPORT_RELATION_LABEL_ID: Record<QualRelationType, string> = {
  causes: 'berdampak pada',
  influences: 'berpengaruh pada',
  mitigates: 'meringankan / meredam',
  supports: 'memperkuat',
  contradicts: 'menghambat / bertentangan dengan',
  is_part_of: 'bagian dari',
  associated_with: 'terkait dengan',
};

// ============================================================================
// FULL RESEARCH REPORT GENERATOR (QUALITATIVE + QUANTITATIVE) & DOCX EXPORTER
// ============================================================================

export function buildLocalResearchReportDraft(
  project: import('../types/project').NadProject,
  lang: import('../types/project').Language
): string {
  const qual = project.qualitative;
  const analyses = project.analyses ?? [];
  const docCount = qual.documents.length;
  const codeCount = qual.codes.length;
  const quoteCount = qual.quotations.length;
  const groups = qual.documentGroups ?? [];
  const isId = lang === 'id';

  const lines: string[] = [];
  lines.push(`# ${project.manifest.name}`);
  lines.push(
    isId
      ? `*Disusun oleh ${project.manifest.author} · ${new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })} · AnalyticsHub (nothink by nad)*`
      : `*Prepared by ${project.manifest.author} · ${new Date().toLocaleDateString('en-US')} · AnalyticsHub (nothink by nad)*`
  );
  lines.push('');

  lines.push(isId ? '## 1. Ringkasan Penelitian & Metodologi' : '## 1. Research Overview & Methodology');
  if (project.manifest.description) {
    lines.push(project.manifest.description);
    lines.push('');
  }
  lines.push(
    isId
      ? `Laporan penelitian ini menyajikan sintesis temuan berbasis data lokal dari ${docCount} dokumen wawancara/sumber kualitatif${groups.length > 0 ? ` (${groups.length} grup dokumen)` : ''}, ${codeCount} kode tematik dalam codebook, ${quoteCount} kutipan verbatim terkode, ${qual.relations.length} relasi konseptual, serta ${analyses.length} hasil analisis statistik kuantitatif.`
      : `This research report synthesizes local findings from ${docCount} qualitative documents${groups.length > 0 ? ` (${groups.length} document groups)` : ''}, ${codeCount} thematic codes, ${quoteCount} coded quotations, ${qual.relations.length} conceptual network links, and ${analyses.length} saved statistical analyses.`
  );
  lines.push('');

  // Word Count Summary Table
  const wordStats = computeWordStats(qual, 15);
  if (wordStats.items.length > 0) {
    lines.push(
      isId
        ? '## 2. Analisis Frekuensi Kata (Word Count)'
        : '## 2. Word Count & Lexical Frequency'
    );
    lines.push(
      isId
        ? `Dari seluruh korpus dokumen teridentifikasi **${wordStats.totalTokens} kata bermakna** dengan **${wordStats.uniqueTokens} kosakata unik** (setelah penyaringan kata tugas). Berikut 15 kata yang paling dominan muncul:`
        : `Across all documents, **${wordStats.totalTokens} meaningful tokens** (**${wordStats.uniqueTokens} unique words**) were analyzed. Top 15 words:`
    );
    lines.push('');
    lines.push(isId ? '| Peringkat | Kata Kunci | Frekuensi | Proporsi (%) |' : '| Rank | Word | Count | Share (%) |');
    lines.push('| --- | --- | --- | --- |');
    wordStats.items.forEach((item, idx) => {
      lines.push(`| ${idx + 1} | ${item.word} | ${item.count} | ${item.percentage.toFixed(1)}% |`);
    });
    lines.push('');
  }

  if (docCount > 0) {
    lines.push(
      isId
        ? '## 3. Profil Dokumen & Grup Narasumber'
        : '## 3. Qualitative Data Sources & Document Groups'
    );
    if (groups.length > 0) {
      lines.push(isId ? '**Pengelompokan Grup Dokumen:**' : '**Document Group Mapping:**');
      for (const grp of groups) {
        const memberNames = grp.documentIds
          .map((id) => qual.documents.find((d) => d.id === id)?.title)
          .filter(Boolean);
        lines.push(
          `- **${grp.name}** (${memberNames.length} dokumen): ${memberNames.join(', ') || '-'}${grp.description ? ` — *${grp.description}*` : ''}`
        );
      }
      lines.push('');
    }
    for (const doc of qual.documents) {
      const docQuotes = qual.quotations.filter((q) => q.documentId === doc.id);
      const docGroups = groups.filter((g) => g.documentIds.includes(doc.id)).map((g) => g.name);
      const attrs = [
        doc.attributes.participant ? `Narasumber: ${doc.attributes.participant}` : '',
        doc.attributes.role ? `Peran: ${doc.attributes.role}` : '',
        doc.attributes.location ? `Lokasi: ${doc.attributes.location}` : '',
        docGroups.length > 0 ? `Grup: ${docGroups.join(', ')}` : '',
        `Sumber: ${doc.sourceType.toUpperCase()}`,
      ]
        .filter(Boolean)
        .join(' · ');
      lines.push(`### ${doc.title}`);
      lines.push(
        isId
          ? `${attrs}. Pada dokumen ini teridentifikasi ${docQuotes.length} segmen kutipan penting.`
          : `${attrs}. Identified ${docQuotes.length} coded quotations in this document.`
      );
      if (docQuotes.length > 0) {
        for (const q of docQuotes) {
          const cNames = q.codeIds
            .map((cid) => qual.codes.find((c) => c.id === cid)?.name ?? cid)
            .join(', ');
          const pageNote = q.pageNumber ? ` (Hal. ${q.pageNumber})` : '';
          lines.push(`- **[${cNames}]**${pageNote}: "${q.exactText}"${q.comment ? ` — *${q.comment}*` : ''}`);
        }
      }
      lines.push('');
    }
  }

  if (codeCount > 0) {
    lines.push(
      isId
        ? '## 4. Hasil & Pembahasan Tematik (Codebook & Distribusi)'
        : '## 4. Thematic Findings & Code Frequency Distribution'
    );
    const freqs = computeCodeFrequencies(qual);
    const totalCodedTags = freqs.reduce((acc, f) => acc + f.count, 0);
    lines.push(isId ? '| Kode | Induk Tema | Frekuensi Kutipan | Proporsi (%) |' : '| Code | Parent | Count | Share (%) |');
    lines.push('| --- | --- | --- | --- |');
    for (const { code, count } of freqs) {
      const parentName = code.parentId
        ? qual.codes.find((p) => p.id === code.parentId)?.name ?? '-'
        : '-';
      const pct = totalCodedTags > 0 ? ((count / totalCodedTags) * 100).toFixed(1) : '0.0';
      lines.push(`| ${code.name} | ${parentName} | ${count} | ${pct}% |`);
    }
    lines.push('');

    const idSet = new Set(qual.codes.map((c) => c.id));
    const roots = qual.codes.filter((c) => !c.parentId || !idSet.has(c.parentId));
    for (const root of roots) {
      const children = qual.codes.filter((c) => c.parentId === root.id);
      const rootQuotes = qual.quotations.filter((q) => q.codeIds.includes(root.id));
      lines.push(`### Tema: ${root.name}`);
      if (root.definition) {
        lines.push(root.definition);
      }
      if (rootQuotes.length > 0) {
        lines.push(
          isId
            ? `Ditemukan ${rootQuotes.length} kutipan langsung yang mengonfirmasi tema ini:`
            : `${rootQuotes.length} direct quotations support this theme:`
        );
        for (const q of rootQuotes.slice(0, 6)) {
          const docTitle = qual.documents.find((d) => d.id === q.documentId)?.title ?? 'Dokumen';
          lines.push(`> "${q.exactText}" — *(${docTitle})*`);
        }
      }
      for (const child of children) {
        const childQuotes = qual.quotations.filter((q) => q.codeIds.includes(child.id));
        lines.push(
          `- **Sub-tema ${child.name}** (${childQuotes.length} kutipan)${child.definition ? `: ${child.definition}` : ''}`
        );
        for (const cq of childQuotes.slice(0, 4)) {
          const docTitle = qual.documents.find((d) => d.id === cq.documentId)?.title ?? 'Dokumen';
          lines.push(`  > "${cq.exactText}" — *(${docTitle})*`);
        }
      }
      lines.push('');
    }
  }

  // Matrices (Code x Document Group + Code x Code Co-Occurrence)
  const co = computeCodeCoOccurrence(qual);
  const groupMatrix = computeCodeByGroupMatrix(qual);
  if (groupMatrix.groups.length > 0 && groupMatrix.rows.length > 0) {
    lines.push(
      isId
        ? '## 5. Matriks Perbandingan Grup Dokumen & Keterikatan Kode'
        : '## 5. Document Group Comparison & Code Matrix'
    );
    lines.push(
      isId
        ? '### Matriks Kode × Grup Dokumen'
        : '### Code × Document Group Matrix'
    );
    const hdr = [
      isId ? 'Kode' : 'Code',
      ...groupMatrix.groups.map((g) => g.name),
      'Total',
    ];
    lines.push(`| ${hdr.join(' | ')} |`);
    lines.push(`| ${hdr.map(() => '---').join(' | ')} |`);
    for (const row of groupMatrix.rows) {
      const cells = row.countsByGroup.map(
        (cnt, idx) => `${cnt} (${row.rowPctsByGroup[idx]}%)`
      );
      lines.push(`| ${row.code.name} | ${cells.join(' | ')} | ${row.total} |`);
    }
    lines.push('');
  }

  if (co.codes.length >= 2) {
    if (groupMatrix.groups.length === 0) {
      lines.push(
        isId
          ? '## 5. Matriks Keterikatan Antar-Kode (Co-Occurrence)'
          : '## 5. Code Co-Occurrence Matrix'
      );
    } else {
      lines.push(
        isId
          ? '### Matriks Ko-okurensi Antar-Kode (Code × Code)'
          : '### Code × Code Co-Occurrence Matrix'
      );
    }
    const maxCols = co.codes.slice(0, 8);
    lines.push(`| Kode | ${maxCols.map((c) => c.name).join(' | ')} |`);
    lines.push(`| --- | ${maxCols.map(() => '---').join(' | ')} |`);
    for (let i = 0; i < maxCols.length; i++) {
      const vals = maxCols.map((_, j) => (i === j ? `[${co.matrix[i][j]}]` : String(co.matrix[i][j])));
      lines.push(`| ${maxCols[i].name} | ${vals.join(' | ')} |`);
    }
    lines.push('');
  }

  if (qual.relations.length > 0) {
    lines.push(
      isId
        ? '## 6. Model Konseptual & Logika Hubungan Antar-Tema (Network View)'
        : '## 6. Conceptual Network Model & Causal Relations'
    );
    lines.push(
      isId
        ? '| Kode Sumber | Jenis Hubungan | Kode Tujuan | Kekuatan | Alasan / Logika Analitik |'
        : '| Source Code | Relation | Target Code | Strength | Analytic Rationale |'
    );
    lines.push('| --- | --- | --- | --- | --- |');
    for (const rel of qual.relations) {
      const src = qual.codes.find((c) => c.id === rel.sourceCodeId)?.name ?? rel.sourceCodeId;
      const tgt = qual.codes.find((c) => c.id === rel.targetCodeId)?.name ?? rel.targetCodeId;
      const relText = isId ? REPORT_RELATION_LABEL_ID[rel.relation] : rel.relation.replace(/_/g, ' ');
      const strengthText =
        rel.strength === 'high'
          ? isId ? 'Tinggi' : 'High'
          : rel.strength === 'low'
            ? isId ? 'Rendah' : 'Low'
            : isId ? 'Sedang' : 'Medium';
      lines.push(`| **${src}** | *${relText}* | **${tgt}** | ${strengthText} | ${rel.reason || '-'} |`);
    }
    lines.push('');
  }

  if (qual.memos.length > 0) {
    lines.push(isId ? '## 7. Memo Analitik Peneliti' : '## 7. Analytic Memos');
    for (const m of qual.memos) {
      lines.push(`### ${m.title}`);
      lines.push(m.content);
      lines.push('');
    }
  }

  if (analyses.length > 0) {
    lines.push(
      isId
        ? '## 8. Temuan Statistik Kuantitatif (Format APA)'
        : '## 8. Quantitative Statistical Findings (APA Format)'
    );
    for (const a of analyses) {
      lines.push(`### ${a.title}`);
      lines.push(isId ? a.interpretationId : a.interpretationEn);
      for (const tbl of a.tables) {
        lines.push('');
        lines.push(`**${tbl.title}**`);
        lines.push(`| ${tbl.headers.join(' | ')} |`);
        lines.push(`| ${tbl.headers.map(() => '---').join(' | ')} |`);
        for (const r of tbl.rows) {
          lines.push(`| ${r.map((cell) => String(cell)).join(' | ')} |`);
        }
      }
      lines.push('');
    }
  }

  lines.push(isId ? '## 9. Kesimpulan & Rekomendasi' : '## 9. Conclusion & Recommendations');
  lines.push(
    isId
      ? `Berdasarkan triangulasi seluruh dokumen, distribusi word count, matriks keterikatan kode, serta peta logika hubungan konseptual, temuan utama berpusat pada ${qual.codes
          .slice(0, 4)
          .map((c) => c.name)
          .join(', ') || 'tema yang diidentifikasi peneliti'}. Peneliti dapat menyempurnakan pembahasan dan implikasi kebijakan di bagian ini atau menggunakan Asisten Gemini AI untuk memperkaya narasi akademik.`
      : `Based on cross-document triangulation, word counts, code matrices, and conceptual network relations, the main findings center on ${qual.codes
          .slice(0, 4)
          .map((c) => c.name)
          .join(', ') || 'the identified themes'}.`
  );

  return lines.join('\n');
}

export async function exportResearchReportToDocxBytes(
  title: string,
  markdownContent: string
): Promise<Uint8Array> {
  const paras: string[] = [];
  const rawLines = markdownContent.split('\n');

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      paras.push(makeDocxParagraph(''));
      continue;
    }
    if (trimmed.startsWith('# ')) {
      paras.push(makeDocxParagraph(trimmed.slice(2).replace(/\*\*/g, ''), true, 32));
    } else if (trimmed.startsWith('## ')) {
      paras.push(makeDocxParagraph(trimmed.slice(3).replace(/\*\*/g, ''), true, 26));
    } else if (trimmed.startsWith('### ')) {
      paras.push(makeDocxParagraph(trimmed.slice(4).replace(/\*\*/g, ''), true, 23));
    } else if (trimmed.startsWith('> ')) {
      paras.push(makeDocxParagraph(`"${trimmed.slice(2).replace(/\*/g, '')}"`, false, 20));
    } else {
      const clean = trimmed.replace(/\*\*/g, '').replace(/\*/g, '');
      paras.push(makeDocxParagraph(clean, false, 21));
    }
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paras.join('\n    ')}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>
  </w:body>
</w:document>`;

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );
  zip.folder('_rels')?.file(
    '.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );
  zip.folder('word')?.file('document.xml', documentXml);
  zip.file('title.txt', title);

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
