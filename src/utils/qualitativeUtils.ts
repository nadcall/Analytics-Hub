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

export interface DocxEmbeddedImage {
  id: string;
  title: string;
  pngBytes: Uint8Array;
  widthPx: number;
  heightPx: number;
  caption?: string;
}

export interface DocxExportOptions {
  subtitle?: string;
  metadataLine?: string;
  embeddedImages?: DocxEmbeddedImage[];
}

function cleanMarkdownLinkSyntax(text: string): string {
  return text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)');
}

function makeRichDocxRuns(
  rawText: string,
  sizeHalfPt = 24,
  opts?: { forceBold?: boolean; forceItalic?: boolean; colorHex?: string }
): string {
  const normalized = cleanMarkdownLinkSyntax(rawText);
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g;
  const runs: string[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  const emitRun = (
    text: string,
    bold: boolean,
    italic: boolean,
    isCode = false
  ) => {
    if (!text) return;
    const fontTag = isCode
      ? `<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>`
      : `<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>`;
    const colorTag = opts?.colorHex
      ? `<w:color w:val="${opts.colorHex}"/>`
      : isCode
        ? `<w:color w:val="0F766E"/>`
        : '';
    runs.push(
      `<w:r><w:rPr>${fontTag}${bold ? '<w:b/>' : ''}${italic ? '<w:i/>' : ''}${colorTag}<w:sz w:val="${sizeHalfPt}"/><w:szCs w:val="${sizeHalfPt}"/></w:rPr><w:t xml:space="preserve">${escapeXml(
        text
      )}</w:t></w:r>`
    );
  };

  while ((match = tokenRegex.exec(normalized)) !== null) {
    if (match.index > cursor) {
      emitRun(
        normalized.slice(cursor, match.index),
        Boolean(opts?.forceBold),
        Boolean(opts?.forceItalic)
      );
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      emitRun(token.slice(2, -2), true, Boolean(opts?.forceItalic));
    } else if (token.startsWith('*') && token.endsWith('*')) {
      emitRun(token.slice(1, -1), Boolean(opts?.forceBold), true);
    } else if (token.startsWith('`') && token.endsWith('`')) {
      emitRun(token.slice(1, -1), Boolean(opts?.forceBold), Boolean(opts?.forceItalic), true);
    }
    cursor = match.index + token.length;
  }

  if (cursor < normalized.length) {
    emitRun(
      normalized.slice(cursor),
      Boolean(opts?.forceBold),
      Boolean(opts?.forceItalic)
    );
  }

  if (runs.length === 0) {
    return `<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="${sizeHalfPt}"/></w:rPr><w:t xml:space="preserve"></w:t></w:r>`;
  }
  return runs.join('');
}

function makeDocxParagraph(
  text: string,
  bold = false,
  sizeHalfPt = 24,
  extra?: {
    styleId?: string;
    italic?: boolean;
    colorHex?: string;
    align?: 'left' | 'center' | 'right' | 'both';
    spacingBefore?: number;
    spacingAfter?: number;
    lineSpacing?: number;
    indentLeft?: number;
    hanging?: number;
    keepNext?: boolean;
    blockquote?: boolean;
    divider?: boolean;
  }
): string {
  const pPrParts: string[] = [];
  if (extra?.styleId) pPrParts.push(`<w:pStyle w:val="${extra.styleId}"/>`);
  if (extra?.keepNext) pPrParts.push('<w:keepNext/>');
  if (extra?.blockquote) {
    pPrParts.push(
      '<w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="0F766E"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="F8FAFC"/>'
    );
  } else if (extra?.divider) {
    pPrParts.push(
      '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="CBD5E1"/></w:pBdr>'
    );
  }
  const spBefore = extra?.spacingBefore ?? 0;
  const spAfter = extra?.spacingAfter ?? (text ? 120 : 60);
  const spLine = extra?.lineSpacing ?? 320;
  pPrParts.push(
    `<w:spacing w:before="${spBefore}" w:after="${spAfter}" w:line="${spLine}" w:lineRule="auto"/>`
  );
  if (extra?.indentLeft || extra?.hanging) {
    pPrParts.push(
      `<w:ind w:left="${extra.indentLeft ?? 0}"${extra.hanging ? ` w:hanging="${extra.hanging}"` : ''}/>`
    );
  }
  if (extra?.align) {
    pPrParts.push(`<w:jc w:val="${extra.align}"/>`);
  }
  const pPr = `<w:pPr>${pPrParts.join('')}</w:pPr>`;
  if (!text) {
    return `<w:p>${pPr}</w:p>`;
  }
  return `<w:p>${pPr}${makeRichDocxRuns(text, sizeHalfPt, {
    forceBold: bold,
    forceItalic: extra?.italic,
    colorHex: extra?.colorHex,
  })}</w:p>`;
}

function buildDocxStylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>
        <w:sz w:val="24"/>
        <w:szCs w:val="24"/>
        <w:color w:val="0F172A"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:spacing w:after="120" w:line="320" w:lineRule="auto"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:qFormat/>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
    <w:pPr><w:jc w:val="center"/><w:spacing w:before="120" w:after="100"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/><w:color w:val="0F172A"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:qFormat/>
    <w:pPr><w:keepNext/><w:spacing w:before="280" w:after="120"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="30"/><w:szCs w:val="30"/><w:color w:val="0F172A"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:qFormat/>
    <w:pPr><w:keepNext/><w:spacing w:before="240" w:after="100"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="26"/><w:szCs w:val="26"/><w:color w:val="0F766E"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:qFormat/>
    <w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="24"/><w:szCs w:val="24"/><w:color w:val="0F172A"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading4">
    <w:name w:val="heading 4"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:qFormat/>
    <w:pPr><w:keepNext/><w:spacing w:before="160" w:after="60"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="22"/><w:szCs w:val="22"/><w:color w:val="334155"/></w:rPr>
  </w:style>
</w:styles>`;
}

function buildDocxPackageBytes(
  title: string,
  bodyXml: string,
  embeddedImages: DocxEmbeddedImage[] = []
): Promise<Uint8Array> {
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>
    ${bodyXml}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const docRels: string[] = [
    `<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
  ];

  const zip = new JSZip();
  embeddedImages.forEach((img, idx) => {
    const fileName = `media/chart_${idx + 1}.png`;
    docRels.push(
      `<Relationship Id="rIdImg${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${fileName}"/>`
    );
    zip.folder('word')?.file(fileName, img.pngBytes);
  });

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`
  );
  zip.folder('_rels')?.file(
    '.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`
  );
  zip.folder('docProps')?.file(
    'core.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${escapeXml(title)}</dc:title>
  <dc:creator>AnalyticsHub — nothing. by nad</dc:creator>
</cp:coreProperties>`
  );
  const wordFolder = zip.folder('word');
  wordFolder?.file('styles.xml', buildDocxStylesXml());
  wordFolder?.file('document.xml', documentXml);
  wordFolder?.folder('_rels')?.file(
    'document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${docRels.join('\n  ')}
</Relationships>`
  );

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export async function exportQualitativeToDocxBytes(
  projectName: string,
  qual: QualitativeWorkspaceData
): Promise<Uint8Array> {
  const paras: string[] = [];
  paras.push(
    makeDocxParagraph(`Laporan Analisis Kualitatif — ${projectName}`, true, 32, {
      styleId: 'Title',
      align: 'center',
      spacingAfter: 80,
    })
  );
  paras.push(
    makeDocxParagraph(
      `Disusun oleh AnalyticsHub (nothing. by nad) · ${new Date().toLocaleDateString('id-ID')}`,
      false,
      20,
      { align: 'center', colorHex: '475569', spacingAfter: 200 }
    )
  );

  paras.push(
    makeDocxParagraph('1. Daftar Codebook & Frekuensi', true, 26, {
      styleId: 'Heading2',
      keepNext: true,
    })
  );
  if (qual.codes.length === 0) {
    paras.push(makeDocxParagraph('Belum ada code yang dibuat.', false, 22));
  } else {
    const codeRows = qual.codes.map((c) => {
      const parentName = qual.codes.find((p) => p.id === c.parentId)?.name ?? 'Tema Induk';
      const freq = qual.quotations.filter((q) => q.codeIds.includes(c.id)).length;
      return [parentName, c.name, String(freq), c.definition ?? '-'];
    });
    paras.push(makeDocxTable(['Kategori Induk', 'Kode', 'Frekuensi', 'Definisi Operasional'], codeRows));
    paras.push(makeDocxParagraph(''));
  }

  paras.push(
    makeDocxParagraph('2. Kutipan Terkode (Quotations)', true, 26, {
      styleId: 'Heading2',
      keepNext: true,
    })
  );
  if (qual.quotations.length === 0) {
    paras.push(makeDocxParagraph('Belum ada kutipan terkode.', false, 22));
  } else {
    for (const q of qual.quotations) {
      const docTitle = qual.documents.find((d) => d.id === q.documentId)?.title ?? 'Dokumen';
      const codeNames = q.codeIds
        .map((id) => qual.codes.find((c) => c.id === id)?.name ?? id)
        .join(', ');
      const pageNote = q.pageNumber ? ` (Hal. ${q.pageNumber})` : '';
      paras.push(
        makeDocxParagraph(`[${docTitle}${pageNote}] Kode: ${codeNames}`, true, 21, {
          keepNext: true,
          colorHex: '0F766E',
          spacingAfter: 40,
        })
      );
      paras.push(
        makeDocxParagraph(`"${q.exactText}"`, false, 22, {
          blockquote: true,
          italic: true,
          indentLeft: 420,
          spacingAfter: q.comment ? 40 : 120,
        })
      );
      if (q.comment) {
        paras.push(
          makeDocxParagraph(`Catatan Peneliti: ${q.comment}`, false, 20, {
            colorHex: '475569',
            indentLeft: 420,
            spacingAfter: 120,
          })
        );
      }
    }
  }

  paras.push(
    makeDocxParagraph('3. Memo Analitik', true, 26, {
      styleId: 'Heading2',
      keepNext: true,
    })
  );
  if (qual.memos.length === 0) {
    paras.push(makeDocxParagraph('Belum ada memo analitik.', false, 22));
  } else {
    for (const m of qual.memos) {
      paras.push(
        makeDocxParagraph(m.title, true, 24, {
          styleId: 'Heading3',
          keepNext: true,
        })
      );
      for (const line of m.content.split('\n')) {
        if (line.trim()) paras.push(makeDocxParagraph(line.trim(), false, 22));
      }
      paras.push(makeDocxParagraph(''));
    }
  }

  return buildDocxPackageBytes(projectName, paras.join('\n    '));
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

export interface InferNetworkOptions {
  focusTerms?: string[];
  maxCrossRelations?: number;
  maxDegreePerCode?: number;
  replaceAutoRelations?: boolean;
}

export function inferLocalCodeRelations(
  qual: QualitativeWorkspaceData,
  options: InferNetworkOptions = {}
): { relations: QualCodeRelation[]; addedCount: number } {
  const {
    focusTerms = [],
    maxCrossRelations = 12,
    maxDegreePerCode = 3,
    replaceAutoRelations = false,
  } = options;

  const normalizedFocus = focusTerms
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length >= 2);

  const matchesFocus = (code: QualCode): boolean => {
    if (normalizedFocus.length === 0) return false;
    const parentName = code.parentId
      ? qual.codes.find((p) => p.id === code.parentId)?.name ?? ''
      : '';
    const hay = `${code.name} ${code.definition ?? ''} ${parentName}`.toLowerCase();
    return normalizedFocus.some((term) => hay.includes(term));
  };

  const existing = replaceAutoRelations
    ? qual.relations.filter((r) => !r.id.startsWith('rel_auto_'))
    : [...qual.relations];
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
  ): boolean => {
    if (sourceCodeId === targetCodeId) return false;
    const key = `${sourceCodeId}__${targetCodeId}__${relation}`;
    const revKey = `${targetCodeId}__${sourceCodeId}__${relation}`;
    if (seenKey.has(key) || (relation === 'associated_with' && seenKey.has(revKey))) return false;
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
    return true;
  };

  const freqMap = new Map<string, number>();
  for (const c of qual.codes) {
    freqMap.set(c.id, qual.quotations.filter((q) => q.codeIds.includes(c.id)).length);
  }

  // 1. Hierarchical relations (child is_part_of parent) — skip noisy 0-quote leaves on huge codebooks
  const idSet = new Set(qual.codes.map((c) => c.id));
  const compactHierarchy = qual.codes.length > 14;
  for (const c of qual.codes) {
    if (c.parentId && idSet.has(c.parentId)) {
      const childFreq = freqMap.get(c.id) ?? 0;
      const parentFreq = freqMap.get(c.parentId) ?? 0;
      const parentObj = qual.codes.find((p) => p.id === c.parentId);
      const focusRelevant =
        normalizedFocus.length === 0 ||
        matchesFocus(c) ||
        (parentObj ? matchesFocus(parentObj) : false);
      if (!focusRelevant) continue;
      if (compactHierarchy && childFreq === 0 && parentFreq === 0) continue;
      const pName = parentObj?.name ?? 'Induk';
      pushUnique(
        c.id,
        c.parentId,
        'is_part_of',
        `"${c.name}" merupakan sub-tema di bawah kategori induk "${pName}".`,
        'high'
      );
    }
  }

  // 2. Logic-driven cross-relations ranked by evidence strength & research-focus relevance
  const co = computeCodeCoOccurrence(qual);
  interface CandidateRel {
    sourceId: string;
    targetId: string;
    relation: QualRelationType;
    reason: string;
    strength: 'high' | 'medium' | 'low';
    score: number;
  }
  const candidates: CandidateRel[] = [];

  for (let i = 0; i < qual.codes.length; i++) {
    for (let j = i + 1; j < qual.codes.length; j++) {
      const codeA = qual.codes[i];
      const codeB = qual.codes[j];
      if (codeA.parentId === codeB.id || codeB.parentId === codeA.id) continue;

      if (normalizedFocus.length > 0 && !matchesFocus(codeA) && !matchesFocus(codeB)) {
        continue;
      }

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
      // On medium/large codebooks, avoid linking weakly co-present codes across a single shared doc unless they actually co-occur
      if (qual.codes.length > 10 && coCount === 0 && sharedDocs.length < 2 && normalizedFocus.length === 0) {
        continue;
      }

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

      const focusBonus =
        (matchesFocus(codeA) ? 4 : 0) + (matchesFocus(codeB) ? 4 : 0);
      const baseScore = coCount * 5 + sharedDocs.length * 1.5 + Math.min(freqA, freqB) * 0.6 + focusBonus;

      if (isSupportA && isBarrierB) {
        candidates.push({
          sourceId: codeA.id,
          targetId: codeB.id,
          relation: hasTensionComment ? 'contradicts' : 'mitigates',
          reason: hasTensionComment
            ? `Faktor "${codeA.name}" (${freqA}x) muncul berhadapan langsung dengan kendala "${codeB.name}" (${freqB}x) (${evidenceNote}).`
            : `Faktor pendukung "${codeA.name}" (${freqA}x) berpotensi meringankan hambatan "${codeB.name}" (${freqB}x) (${evidenceNote}).`,
          strength,
          score: baseScore + 3,
        });
      } else if (isSupportB && isBarrierA) {
        candidates.push({
          sourceId: codeB.id,
          targetId: codeA.id,
          relation: hasTensionComment ? 'contradicts' : 'mitigates',
          reason: hasTensionComment
            ? `Faktor "${codeB.name}" (${freqB}x) muncul berhadapan langsung dengan kendala "${codeA.name}" (${freqA}x) (${evidenceNote}).`
            : `Faktor pendukung "${codeB.name}" (${freqB}x) berpotensi meringankan hambatan "${codeA.name}" (${freqA}x) (${evidenceNote}).`,
          strength,
          score: baseScore + 3,
        });
      } else if (isOutcomeB && !isOutcomeA) {
        const rel: QualRelationType = isBarrierA || isCauseA ? 'causes' : isSupportA ? 'supports' : 'influences';
        candidates.push({
          sourceId: codeA.id,
          targetId: codeB.id,
          relation: rel,
          reason:
            rel === 'causes'
              ? `"${codeA.name}" (${freqA}x) menjadi pemicu langsung terhadap "${codeB.name}" (${freqB}x) (${evidenceNote}).`
              : rel === 'supports'
                ? `"${codeA.name}" (${freqA}x) memperkuat terwujudnya "${codeB.name}" (${freqB}x) (${evidenceNote}).`
                : `"${codeA.name}" (${freqA}x) berpengaruh membentuk "${codeB.name}" (${freqB}x) (${evidenceNote}).`,
          strength,
          score: baseScore + 2.5,
        });
      } else if (isOutcomeA && !isOutcomeB) {
        const rel: QualRelationType = isBarrierB || isCauseB ? 'causes' : isSupportB ? 'supports' : 'influences';
        candidates.push({
          sourceId: codeB.id,
          targetId: codeA.id,
          relation: rel,
          reason:
            rel === 'causes'
              ? `"${codeB.name}" (${freqB}x) menjadi pemicu langsung terhadap "${codeA.name}" (${freqA}x) (${evidenceNote}).`
              : rel === 'supports'
                ? `"${codeB.name}" (${freqB}x) memperkuat terwujudnya "${codeA.name}" (${freqA}x) (${evidenceNote}).`
                : `"${codeB.name}" (${freqB}x) berpengaruh membentuk "${codeA.name}" (${freqA}x) (${evidenceNote}).`,
          strength,
          score: baseScore + 2.5,
        });
      } else if (hasTensionComment) {
        const src = freqA >= freqB ? codeA : codeB;
        const tgt = freqA >= freqB ? codeB : codeA;
        candidates.push({
          sourceId: src.id,
          targetId: tgt.id,
          relation: 'contradicts',
          reason: `Ditemukan ketegangan atau kontras makna antara "${src.name}" dan "${tgt.name}" pada ${evidenceNote}.`,
          strength,
          score: baseScore + 2,
        });
      } else if (isSupportA && isSupportB) {
        const src = freqA >= freqB ? codeA : codeB;
        const tgt = freqA >= freqB ? codeB : codeA;
        candidates.push({
          sourceId: src.id,
          targetId: tgt.id,
          relation: 'supports',
          reason: `"${src.name}" dan "${tgt.name}" saling memperkuat sebagai faktor pendukung (${evidenceNote}).`,
          strength,
          score: baseScore + 1.5,
        });
      } else if ((isBarrierA || isCauseA) && isBarrierB) {
        const src = isCauseA && !isCauseB ? codeA : freqA >= freqB ? codeA : codeB;
        const tgt = src.id === codeA.id ? codeB : codeA;
        candidates.push({
          sourceId: src.id,
          targetId: tgt.id,
          relation: 'causes',
          reason: `Kendala "${src.name}" turut memicu atau memperberat "${tgt.name}" (${evidenceNote}).`,
          strength,
          score: baseScore + 1.5,
        });
      } else if (isCauseA && !isCauseB) {
        candidates.push({
          sourceId: codeA.id,
          targetId: codeB.id,
          relation: 'causes',
          reason: `Faktor pemicu "${codeA.name}" berdampak langsung pada "${codeB.name}" (${evidenceNote}).`,
          strength,
          score: baseScore + 1.5,
        });
      } else if (isCauseB && !isCauseA) {
        candidates.push({
          sourceId: codeB.id,
          targetId: codeA.id,
          relation: 'causes',
          reason: `Faktor pemicu "${codeB.name}" berdampak langsung pada "${codeA.name}" (${evidenceNote}).`,
          strength,
          score: baseScore + 1.5,
        });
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
        candidates.push({
          sourceId: dominant.id,
          targetId: secondary.id,
          relation: fallbackRel,
          reason: `"${dominant.name}" (${domFreq}x) berperan ${fallbackRel === 'supports' ? 'mendukung' : fallbackRel === 'causes' ? 'memicu' : 'membentuk'} dinamika "${secondary.name}" (${secFreq}x) (${evidenceNote}).`,
          strength,
          score: baseScore + 0.5,
        });
      } else if (coCount > 0 || sharedDocs.length > 0) {
        candidates.push({
          sourceId: codeA.id,
          targetId: codeB.id,
          relation: 'associated_with',
          reason: `"${codeA.name}" dan "${codeB.name}" muncul beriringan (${evidenceNote}).`,
          strength,
          score: baseScore,
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const degreeCount = new Map<string, number>();
  let crossAdded = 0;

  for (const cand of candidates) {
    if (crossAdded >= maxCrossRelations) break;
    const degSrc = degreeCount.get(cand.sourceId) ?? 0;
    const degTgt = degreeCount.get(cand.targetId) ?? 0;
    if (degSrc >= maxDegreePerCode || degTgt >= maxDegreePerCode) continue;
    if (pushUnique(cand.sourceId, cand.targetId, cand.relation, cand.reason, cand.strength)) {
      degreeCount.set(cand.sourceId, degSrc + 1);
      degreeCount.set(cand.targetId, degTgt + 1);
      crossAdded++;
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

export interface AcademicReportOptions {
  degreeLevel?: 'skripsi' | 'tesis' | 'disertasi';
  studyProgram?: string;
  researchAspects?: string[];
}

export function buildLocalResearchReportDraft(
  project: import('../types/project').NadProject,
  lang: import('../types/project').Language,
  options?: AcademicReportOptions
): string {
  const qual = project.qualitative;
  const analyses = project.analyses ?? [];
  const docCount = qual.documents.length;
  const codeCount = qual.codes.length;
  const quoteCount = qual.quotations.length;
  const groups = qual.documentGroups ?? [];
  const isId = lang === 'id';
  const degree = options?.degreeLevel ?? 'skripsi';
  const degreeLabel =
    degree === 'disertasi' ? 'Disertasi (S3)' : degree === 'tesis' ? 'Tesis (S2)' : 'Skripsi (S1)';
  const prodi = options?.studyProgram?.trim() || '';
  const aspects = (options?.researchAspects ?? []).map((a) => a.trim()).filter(Boolean);

  const lines: string[] = [];
  if (isId) {
    lines.push(`# BAB IV`);
    lines.push(`## HASIL PENELITIAN DAN PEMBAHASAN`);
    lines.push(`**Judul Penelitian:** ${project.manifest.name}`);
    if (prodi) {
      lines.push(`**Program Studi / Bidang Keilmuan:** ${prodi} *(Format ${degreeLabel})*`);
    } else {
      lines.push(`**Format Naskah Akademik:** ${degreeLabel}`);
    }
    if (aspects.length > 0) {
      lines.push(`**Fokus Aspek Penelitian:** ${aspects.join(' · ')}`);
    }
    lines.push(
      `*Disusun oleh ${project.manifest.author && project.manifest.author !== 'Peneliti Lokal' ? project.manifest.author : 'Tim Riset'} · ${new Date().toLocaleDateString('id-ID', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      })} · AnalyticsHub (nothing. by nad)*`
    );
  } else {
    lines.push(`# CHAPTER IV`);
    lines.push(`## RESEARCH RESULTS AND DISCUSSION`);
    lines.push(`**Study Title:** ${project.manifest.name}`);
    if (prodi) lines.push(`**Study Program:** ${prodi} *(${degreeLabel})*`);
    if (aspects.length > 0) lines.push(`**Research Aspects:** ${aspects.join(' · ')}`);
    lines.push(
      `*Prepared by ${project.manifest.author && project.manifest.author !== 'Peneliti Lokal' ? project.manifest.author : 'Research Team'} · ${new Date().toLocaleDateString('en-US')} · AnalyticsHub (nothing. by nad)*`
    );
  }
  lines.push('');

  lines.push(
    isId
      ? '### 4.1 Gambaran Umum Data, Narasumber, dan Karakteristik Korpus'
      : '### 4.1 Overview of Research Data, Informants, and Corpus Profile'
  );
  if (project.manifest.description) {
    lines.push(project.manifest.description);
    lines.push('');
  }
  lines.push(
    isId
      ? `Penelitian ${prodi ? `pada bidang **${prodi}** ` : ''}ini memadukan analisis data empiris yang terkumpul dari **${docCount} dokumen wawancara/sumber kualitatif**${groups.length > 0 ? ` yang terklasifikasi dalam **${groups.length} grup narasumber**` : ''}, terstruktur ke dalam **${codeCount} kode tematik** pada codebook, **${quoteCount} kutipan verbatim terkode**, **${qual.relations.length} relasi konseptual**, serta **${analyses.length} luaran analisis statistik kuantitatif**. Pada sub-bab ini disajikan karakteristik sumber data sebagai landasan kontekstual sebelum penafsiran tematik${aspects.length > 0 ? ` terhadap ${aspects.length} aspek penelitian (${aspects.join(', ')})` : ''}.`
      : `This research report synthesizes local findings from **${docCount} qualitative documents**${groups.length > 0 ? ` (**${groups.length} document groups**)` : ''}, **${codeCount} thematic codes**, **${quoteCount} coded quotations**, **${qual.relations.length} conceptual network links**, and **${analyses.length} saved statistical analyses**.`
  );
  lines.push('');

  if (docCount > 0) {
    lines.push(
      isId
        ? '| No | Dokumen / Sesi Wawancara | Narasumber & Peran | Grup Klasifikasi | Jumlah Kutipan |'
        : '| No | Document / Session | Informant & Role | Group | Coded Quotes |'
    );
    lines.push('| --- | --- | --- | --- | --- |');
    qual.documents.forEach((doc, idx) => {
      const qCnt = qual.quotations.filter((q) => q.documentId === doc.id).length;
      const docGroups = groups.filter((g) => g.documentIds.includes(doc.id)).map((g) => g.name);
      const subj = [
        doc.attributes.caseClassification,
        doc.attributes.participant,
        doc.attributes.role,
        doc.attributes.location,
      ]
        .filter(Boolean)
        .join(' / ') || '-';
      lines.push(
        `| ${idx + 1} | ${doc.title} | ${subj} | ${docGroups.join(', ') || '-'} | ${qCnt} |`
      );
    });
    lines.push('');
  }

  // Word Count Summary Table
  const wordStats = computeWordStats(qual, 15);
  if (wordStats.items.length > 0) {
    lines.push(
      isId
        ? '### 4.2 Analisis Frekuensi Kata (Word Count) & Penekanan Wacana'
        : '### 4.2 Word Count & Lexical Frequency Analysis'
    );
    lines.push(
      isId
        ? `Penelusuran leksikal atas seluruh korpus transkrip mengidentifikasi **${wordStats.totalTokens} kata bermakna** dengan **${wordStats.uniqueTokens} kosakata unik** setelah penyaringan kata hubung. Dominasi kata kunci teratas mencerminkan isu-isu yang paling sering muncul secara spontan dalam tuturan narasumber:`
        : `Across all documents, **${wordStats.totalTokens} meaningful tokens** (**${wordStats.uniqueTokens} unique words**) were analyzed. Top 15 keywords:`
    );
    lines.push('');
    lines.push(isId ? '| Peringkat | Kata Kunci | Frekuensi | Proporsi (%) |' : '| Rank | Word | Count | Share (%) |');
    lines.push('| --- | --- | --- | --- |');
    wordStats.items.forEach((item, idx) => {
      lines.push(`| ${idx + 1} | ${item.word} | ${item.count} | ${item.percentage.toFixed(1)}% |`);
    });
    lines.push('');
    const topWords = wordStats.items
      .slice(0, 4)
      .map((w) => `"${w.word}" (${w.count} kali)`)
      .join(', ');
    lines.push(
      isId
        ? `**Penjelasan Leksikal:** Kata ${topWords} mendominasi percakapan narasumber${prodi ? ` dan menjadi penanda empiris utama yang relevan dengan kajian **${prodi}**` : ''}. Tingginya kemunculan istilah tersebut mengindikasikan fokus pengalaman subjektif partisipan yang kemudian dikonfirmasi melalui pengkodean tematik pada sub-bab berikutnya.`
        : `**Lexical Interpretation:** Terms such as ${topWords} dominate informant narratives, signaling core empirical concerns explored further in thematic coding.`
    );
    lines.push('');
  }

  if (codeCount > 0) {
    lines.push(
      isId
        ? '### 4.3 Hasil Penelitian & Pembahasan Tematik (Codebook, Aspek & Kutipan Verbatim)'
        : '### 4.3 Thematic Findings, Research Aspects & Verbatim Evidence'
    );

    const freqs = computeCodeFrequencies(qual);
    const totalCodedTags = freqs.reduce((acc, f) => acc + f.count, 0);
    lines.push(
      isId
        ? `Tabel 4.2 merangkum sebaran frekuensi pengkodean lintas seluruh sumber wawancara (total **${totalCodedTags} kemunculan kode**), yang menjadi ukuran empiris mengenai kuatnya penekanan tiap tema:`
        : `Table 4.2 summarizes code grounding across all documents (**${totalCodedTags} coded occurrences**):`
    );
    lines.push('');
    lines.push(
      isId
        ? '| Kode / Kategori | Induk Tema | Frekuensi Kutipan | Proporsi (%) | Definisi Operasional |'
        : '| Code | Parent Theme | Count | Share (%) | Operational Definition |'
    );
    lines.push('| --- | --- | --- | --- | --- |');
    for (const { code, count } of freqs) {
      const parentName = code.parentId
        ? qual.codes.find((p) => p.id === code.parentId)?.name ?? '-'
        : '-';
      const pct = totalCodedTags > 0 ? ((count / totalCodedTags) * 100).toFixed(1) : '0.0';
      lines.push(`| ${code.name} | ${parentName} | ${count} | ${pct}% | ${code.definition || '-'} |`);
    }
    lines.push('');

    if (aspects.length > 0) {
      lines.push(
        isId
          ? `#### Pemetaan Aspek-Aspek Fokus Penelitian`
          : `#### Mapping Against Research Aspects`
      );
      aspects.forEach((asp, aIdx) => {
        const words = asp.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
        const relatedCodes = freqs.filter(({ code }) => {
          const hay = `${code.name} ${code.definition ?? ''}`.toLowerCase();
          return words.some((w) => hay.includes(w));
        });
        lines.push(
          isId
            ? `- **Aspek ${aIdx + 1}: ${asp}** — ${
                relatedCodes.length > 0
                  ? `Terkonfirmasi pada kode ${relatedCodes
                      .map((r) => `**${r.code.name}** (${r.count} kutipan)`)
                      .join(', ')}.`
                  : `Menjadi kerangka interpretasi lintas-tema yang diperdalam pada uraian pembahasan tematik dan sub-bab 4.6.`
              }`
            : `- **Aspect ${aIdx + 1}: ${asp}**`
        );
      });
      lines.push('');
    }

    const idSet = new Set(qual.codes.map((c) => c.id));
    const roots = qual.codes.filter((c) => !c.parentId || !idSet.has(c.parentId));
    roots.forEach((root, rIdx) => {
      const children = qual.codes.filter((c) => c.parentId === root.id);
      const rootQuotes = qual.quotations.filter((q) => q.codeIds.includes(root.id));
      const totalCluster =
        rootQuotes.length +
        children.reduce(
          (acc, ch) => acc + qual.quotations.filter((q) => q.codeIds.includes(ch.id)).length,
          0
        );
      lines.push(`#### 4.3.${rIdx + 1} Tema: ${root.name}`);
      lines.push(
        isId
          ? `Tema **${root.name}** mencatat akumulasi **${totalCluster} kutipan** dalam klaster hierarkinya.${root.definition ? ` Secara konseptual, tema ini merujuk pada: *${root.definition}*.` : ''}`
          : `Theme **${root.name}** accumulated **${totalCluster} coded quotations**. ${root.definition ?? ''}`
      );
      if (rootQuotes.length > 0) {
        lines.push(
          isId
            ? `Temuan empiris dari wawancara menunjukkan pola pernyataan informan sebagai berikut:`
            : `${rootQuotes.length} direct quotations support this theme:`
        );
        for (const q of rootQuotes.slice(0, 6)) {
          const docTitle = qual.documents.find((d) => d.id === q.documentId)?.title ?? 'Dokumen';
          lines.push(`> "${q.exactText}" — *(${docTitle}${q.pageNumber ? `, Hal. ${q.pageNumber}` : ''})*`);
          if (q.comment) {
            lines.push(
              isId ? `*Penjelasan Analitik:* ${q.comment}` : `*Analytic Note:* ${q.comment}`
            );
          }
        }
      }
      for (const child of children) {
        const childQuotes = qual.quotations.filter((q) => q.codeIds.includes(child.id));
        lines.push(
          `- **Sub-tema ${child.name}** (**${childQuotes.length} kutipan**)${child.definition ? `: ${child.definition}` : ''}`
        );
        for (const cq of childQuotes.slice(0, 4)) {
          const docTitle = qual.documents.find((d) => d.id === cq.documentId)?.title ?? 'Dokumen';
          lines.push(`  > "${cq.exactText}" — *(${docTitle}${cq.pageNumber ? `, Hal. ${cq.pageNumber}` : ''})*`);
          if (cq.comment) {
            lines.push(`  *Keterangan:* ${cq.comment}`);
          }
        }
      }
      lines.push('');
    });
  }

  // Matrices (Code x Document Group + Code x Document + Code x Code Co-Occurrence)
  const co = computeCodeCoOccurrence(qual);
  const groupMatrix = computeCodeByGroupMatrix(qual);
  const docMatrix = computeCodeByDocumentMatrix(qual);
  if (
    (groupMatrix.groups.length > 0 && groupMatrix.rows.length > 0) ||
    (docMatrix.documents.length > 0 && docMatrix.rows.length > 0) ||
    co.codes.length >= 2
  ) {
    lines.push(
      isId
        ? '### 4.4 Analisis Matriks Perbandingan Grup, Dokumen & Keterikatan Kode'
        : '### 4.4 Group Comparison, Document Matrix & Code Co-Occurrence Analysis'
    );
  }
  if (groupMatrix.groups.length > 0 && groupMatrix.rows.length > 0) {
    lines.push(isId ? '#### Matriks Kode × Grup Dokumen' : '#### Code × Document Group Matrix');
    lines.push(
      isId
        ? 'Matriks tabulasi silang berikut memperlihatkan variasi kemunculan kode antar-kelompok narasumber atau klasifikasi dokumen:'
        : 'Cross-tabulation of code distributions across document groups:'
    );
    lines.push('');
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

  if (docMatrix.documents.length > 0 && docMatrix.rows.length > 0) {
    lines.push(isId ? '#### Matriks Kode × Dokumen Wawancara' : '#### Code × Document Matrix');
    lines.push(
      isId
        ? 'Distribusi frekuensi kemunculan tiap kode tematik pada masing-masing dokumen atau transkrip penelitian:'
        : 'Distribution of thematic codes across individual documents:'
    );
    lines.push('');
    const maxDocs = docMatrix.documents.slice(0, 6);
    const hdr = [
      isId ? 'Kode' : 'Code',
      ...maxDocs.map((d) => d.title.slice(0, 22)),
      'Total',
    ];
    lines.push(`| ${hdr.join(' | ')} |`);
    lines.push(`| ${hdr.map(() => '---').join(' | ')} |`);
    for (const row of docMatrix.rows) {
      const cells = maxDocs.map((_, dIdx) => String(row.countsByDoc[dIdx] ?? 0));
      lines.push(`| ${row.code.name} | ${cells.join(' | ')} | ${row.total} |`);
    }
    lines.push('');
  }

  if (co.codes.length >= 2) {
    lines.push(
      isId
        ? '#### Matriks Ko-okurensi Antar-Kode (Code × Code)'
        : '#### Code × Code Co-Occurrence Matrix'
    );
    lines.push(
      isId
        ? 'Matriks ko-okurensi menunjukkan intensitas kemunculan bersama dua kode pada segmen kutipan yang sama (nilai dalam kurung siku `[n]` menandakan frekuensi total kode tunggal):'
        : 'Co-occurrence matrix showing shared coding segments across themes:'
    );
    lines.push('');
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
        ? '### 4.5 Model Konseptual & Logika Hubungan Antar-Tema (Network View)'
        : '### 4.5 Conceptual Network Model & Causal Relations'
    );
    lines.push(
      isId
        ? `Peta relasi konseptual merangkum **${qual.relations.length} keterkaitan logis** yang menjelaskan bagaimana faktor pemicu, faktor pendukung, kendala, dan luaran saling berinteraksi:`
        : `Conceptual network mapping summarizes **${qual.relations.length} analytical links**:`
    );
    lines.push('');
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
    lines.push(isId ? '### 4.6 Catatan Reflektif & Memo Analitik Peneliti' : '### 4.6 Analytic Researcher Memos');
    for (const m of qual.memos) {
      lines.push(`#### ${m.title}`);
      lines.push(m.content);
      lines.push('');
    }
  }

  if (analyses.length > 0) {
    lines.push(
      isId
        ? '### 4.7 Temuan Statistik Kuantitatif & Triangulasi (Format APA)'
        : '### 4.7 Quantitative Statistical Findings (APA Format)'
    );
    for (const a of analyses) {
      lines.push(`#### ${a.title}`);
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

  lines.push(
    isId
      ? `### 4.8 Pembahasan Komprehensif${prodi ? ` Bidang ${prodi}` : ''} & Sintesis Temuan`
      : '### 4.8 Comprehensive Discussion & Synthesis'
  );
  const topThemeNames = qual.codes.slice(0, 4).map((c) => c.name).join(', ') || 'tema temuan penelitian';
  lines.push(
    isId
      ? `Secara keseluruhan pada tingkat **${degreeLabel}**${prodi ? ` dalam lingkup keilmuan **${prodi}**` : ''}, triangulasi antar-dokumen, sebaran leksikal word count, matriks keterikatan kode, serta jejaring relasi konseptual memperlihatkan bahwa dinamika permasalahan berpusat pada **${topThemeNames}**.${
          aspects.length > 0
            ? ` Penelaahan atas aspek **${aspects.join(', ')}** menegaskan perlunya strategi intervensi maupun penguatan konseptual yang memadukan temuan lapangan dengan kerangka teori ${prodi || 'terkait'}.`
            : ''
        } Peneliti dapat menyempurnakan pembahasan literatur pembanding (Bab II) pada sub-bab ini atau menggunakan fitur **Full Power AI Bab IV** untuk menghasilkan narasi akademik yang lebih kaya.`
      : `Across documents, word frequency counts, matrices, and conceptual relations, main findings center on **${topThemeNames}**.`
  );

  return lines.join('\n');
}

export function appendMissingEmpiricalSections(
  markdown: string,
  project: import('../types/project').NadProject,
  lang: import('../types/project').Language
): string {
  const qual = project.qualitative;
  const isId = lang === 'id';
  const lower = markdown.toLowerCase();
  const extra: string[] = [];

  const wordStats = computeWordStats(qual, 15);
  const hasWordSection =
    lower.includes('word count') || lower.includes('frekuensi kata') || lower.includes('peringkat | kata');
  if (!hasWordSection && wordStats.items.length > 0) {
    extra.push(
      isId
        ? '### Lampiran Empiris A: Frekuensi Kata (Word Count Top 15)'
        : '### Empirical Appendix A: Word Count (Top 15)'
    );
    extra.push(
      isId
        ? `Total kata bermakna: **${wordStats.totalTokens}** (**${wordStats.uniqueTokens} kosakata unik**).`
        : `Total meaningful tokens: **${wordStats.totalTokens}** (**${wordStats.uniqueTokens} unique words**).`
    );
    extra.push('');
    extra.push(isId ? '| Peringkat | Kata Kunci | Frekuensi | Proporsi (%) |' : '| Rank | Word | Count | Share (%) |');
    extra.push('| --- | --- | --- | --- |');
    wordStats.items.forEach((w, idx) => {
      extra.push(`| ${idx + 1} | ${w.word} | ${w.count} | ${w.percentage.toFixed(1)}% |`);
    });
    extra.push('');
  }

  const freqs = computeCodeFrequencies(qual);
  const hasCodeTable =
    lower.includes('frekuensi kutipan') || lower.includes('distribusi codebook') || lower.includes('kode / kategori');
  if (!hasCodeTable && freqs.length > 0) {
    const totalTags = freqs.reduce((acc, f) => acc + f.count, 0);
    extra.push(
      isId
        ? '### Lampiran Empiris B: Chart & Distribusi Frekuensi Codebook'
        : '### Empirical Appendix B: Codebook Frequency Distribution'
    );
    extra.push(
      isId
        ? '| Kode / Tema | Frekuensi Kutipan | Proporsi (%) | Definisi |'
        : '| Code / Theme | Count | Share (%) | Definition |'
    );
    extra.push('| --- | --- | --- | --- |');
    for (const { code, count } of freqs) {
      const pct = totalTags > 0 ? ((count / totalTags) * 100).toFixed(1) : '0.0';
      extra.push(`| ${code.name} | ${count} | ${pct}% | ${code.definition || '-'} |`);
    }
    extra.push('');
  }

  const groupMatrix = computeCodeByGroupMatrix(qual);
  const docMatrix = computeCodeByDocumentMatrix(qual);
  const co = computeCodeCoOccurrence(qual);
  const hasMatrix =
    lower.includes('matriks kode') || lower.includes('ko-okurensi') || lower.includes('co-occurrence matrix');
  if (!hasMatrix && (groupMatrix.groups.length > 0 || docMatrix.documents.length > 0 || co.codes.length >= 2)) {
    extra.push(
      isId
        ? '### Lampiran Empiris C: Matriks Perbandingan & Ko-okurensi'
        : '### Empirical Appendix C: Comparison & Co-Occurrence Matrices'
    );
    if (groupMatrix.groups.length > 0 && groupMatrix.rows.length > 0) {
      extra.push(isId ? '#### Matriks Kode × Grup Dokumen' : '#### Code × Group Matrix');
      const hdr = [isId ? 'Kode' : 'Code', ...groupMatrix.groups.map((g) => g.name), 'Total'];
      extra.push(`| ${hdr.join(' | ')} |`);
      extra.push(`| ${hdr.map(() => '---').join(' | ')} |`);
      for (const row of groupMatrix.rows) {
        const cells = row.countsByGroup.map((cnt, idx) => `${cnt} (${row.rowPctsByGroup[idx]}%)`);
        extra.push(`| ${row.code.name} | ${cells.join(' | ')} | ${row.total} |`);
      }
      extra.push('');
    }
    if (docMatrix.documents.length > 0 && docMatrix.rows.length > 0) {
      extra.push(isId ? '#### Matriks Kode × Dokumen' : '#### Code × Document Matrix');
      const maxDocs = docMatrix.documents.slice(0, 6);
      const hdr = [isId ? 'Kode' : 'Code', ...maxDocs.map((d) => d.title.slice(0, 22)), 'Total'];
      extra.push(`| ${hdr.join(' | ')} |`);
      extra.push(`| ${hdr.map(() => '---').join(' | ')} |`);
      for (const row of docMatrix.rows) {
        const cells = maxDocs.map((_, dIdx) => String(row.countsByDoc[dIdx] ?? 0));
        extra.push(`| ${row.code.name} | ${cells.join(' | ')} | ${row.total} |`);
      }
      extra.push('');
    }
    if (co.codes.length >= 2) {
      extra.push(isId ? '#### Matriks Ko-okurensi (Code × Code)' : '#### Code × Code Co-Occurrence');
      const maxCols = co.codes.slice(0, 8);
      extra.push(`| Kode | ${maxCols.map((c) => c.name).join(' | ')} |`);
      extra.push(`| --- | ${maxCols.map(() => '---').join(' | ')} |`);
      for (let i = 0; i < maxCols.length; i++) {
        const vals = maxCols.map((_, j) => (i === j ? `[${co.matrix[i][j]}]` : String(co.matrix[i][j])));
        extra.push(`| ${maxCols[i].name} | ${vals.join(' | ')} |`);
      }
      extra.push('');
    }
  }

  const hasRelations =
    lower.includes('kode sumber | jenis hubungan') || lower.includes('network view') || lower.includes('model konseptual');
  if (!hasRelations && qual.relations.length > 0) {
    extra.push(
      isId
        ? '### Lampiran Empiris D: Hubungan Antar-Tema (Network Relations)'
        : '### Empirical Appendix D: Conceptual Network Relations'
    );
    extra.push(
      isId
        ? '| Kode Sumber | Jenis Hubungan | Kode Tujuan | Kekuatan | Alasan / Logika Analitik |'
        : '| Source Code | Relation | Target Code | Strength | Analytic Rationale |'
    );
    extra.push('| --- | --- | --- | --- | --- |');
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
      extra.push(`| **${src}** | *${relText}* | **${tgt}** | ${strengthText} | ${rel.reason || '-'} |`);
    }
    extra.push('');
  }

  if (extra.length === 0) return markdown;
  return `${markdown.trimEnd()}\n\n${extra.join('\n')}`;
}

function makeDocxTable(headers: string[], rows: string[][]): string {
  const colCount = Math.max(1, headers.length);
  const totalWidthTwips = 9026; // A4 printable width with 1-inch margins
  const colWidth = Math.floor(totalWidthTwips / colCount);
  const colWidths = Array.from({ length: colCount }, (_, i) =>
    i === colCount - 1 ? totalWidthTwips - colWidth * (colCount - 1) : colWidth
  );
  const tblGrid = `<w:tblGrid>${colWidths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
  const tblBorders = `<w:tblBorders><w:top w:val="single" w:sz="8" w:space="0" w:color="0F172A"/><w:bottom w:val="single" w:sz="8" w:space="0" w:color="0F172A"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:left w:val="none"/><w:right w:val="none"/><w:insideV w:val="none"/></w:tblBorders>`;
  const makeRow = (cells: string[], isHeader: boolean) => {
    const trPr = isHeader
      ? '<w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>'
      : '<w:trPr><w:cantSplit/></w:trPr>';
    const tcs = Array.from({ length: colCount }, (_, i) => {
      const txt = (cells[i] ?? '').trim();
      const shd = isHeader ? '<w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/>' : '';
      return `<w:tc><w:tcPr><w:tcW w:w="${colWidths[i]}" w:type="dxa"/>${shd}<w:tcMar><w:top w:w="90" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:left w:w="110" w:type="dxa"/><w:right w:w="110" w:type="dxa"/></w:tcMar></w:tcPr><w:p><w:pPr><w:spacing w:before="0" w:after="40" w:line="260" w:lineRule="auto"/></w:pPr>${makeRichDocxRuns(
        txt,
        19,
        { forceBold: isHeader }
      )}</w:p></w:tc>`;
    }).join('');
    return `<w:tr>${trPr}${tcs}</w:tr>`;
  };
  return `<w:tbl><w:tblPr><w:tblW w:w="${totalWidthTwips}" w:type="dxa"/><w:tblLayout w:type="fixed"/>${tblBorders}</w:tblPr>${tblGrid}${makeRow(
    headers,
    true
  )}${rows.map((r) => makeRow(r, false)).join('')}</w:tbl>`;
}

function makeDocxImageParagraph(
  relId: string,
  docPrId: number,
  name: string,
  widthPx: number,
  heightPx: number
): string {
  const maxWidthEmu = 5650000; // ~15.7 cm fits neatly inside A4 1-inch margins
  const rawW = Math.max(120, widthPx) * 9525;
  const rawH = Math.max(80, heightPx) * 9525;
  const scale = rawW > maxWidthEmu ? maxWidthEmu / rawW : 1;
  const cx = Math.round(rawW * scale);
  const cy = Math.round(rawH * scale);
  const safeName = escapeXml(name);
  return `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="80" w:after="100"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${docPrId}" name="${safeName}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${safeName}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}

export async function exportResearchReportToDocxBytes(
  title: string,
  markdownContent: string,
  options?: DocxExportOptions
): Promise<Uint8Array> {
  const blocks: string[] = [];

  // Formal Cover Header Block inside Word document
  blocks.push(
    makeDocxParagraph(title, true, 32, {
      styleId: 'Title',
      align: 'center',
      spacingBefore: 60,
      spacingAfter: 60,
    })
  );
  if (options?.subtitle) {
    blocks.push(
      makeDocxParagraph(options.subtitle, true, 22, {
        align: 'center',
        colorHex: '0F766E',
        spacingAfter: 40,
      })
    );
  }
  blocks.push(
    makeDocxParagraph(
      options?.metadataLine ??
        `Naskah Laporan Penelitian · Disusun di AnalyticsHub (nothing. by nad) · ${new Date().toLocaleDateString('id-ID')}`,
      false,
      19,
      {
        align: 'center',
        colorHex: '475569',
        spacingAfter: 160,
        divider: true,
      }
    )
  );

  const rawLines = markdownContent.split('\n');
  let i = 0;
  while (i < rawLines.length) {
    const rawLine = rawLines[i];
    const trimmed = rawLine.trim();
    if (!trimmed) {
      i++;
      continue;
    }

    // Horizontal divider
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(makeDocxParagraph('', false, 20, { divider: true, spacingAfter: 140 }));
      i++;
      continue;
    }

    // Parse Markdown table into real OOXML <w:tbl>
    if (
      trimmed.startsWith('|') &&
      i + 1 < rawLines.length &&
      rawLines[i + 1].trim().startsWith('|') &&
      /^\|[\s:|-]+\|/.test(rawLines[i + 1].trim())
    ) {
      const parsePipeRow = (line: string) =>
        line
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parsePipeRow(trimmed);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < rawLines.length && rawLines[i].trim().startsWith('|')) {
        bodyRows.push(parsePipeRow(rawLines[i]));
        i++;
      }
      blocks.push(makeDocxTable(headers, bodyRows));
      blocks.push(makeDocxParagraph('', false, 16, { spacingAfter: 80 }));
      continue;
    }

    if (trimmed.startsWith('# ')) {
      blocks.push(
        makeDocxParagraph(trimmed.slice(2).trim(), true, 30, {
          styleId: 'Heading1',
          keepNext: true,
          align: 'center',
          spacingBefore: 240,
          spacingAfter: 120,
        })
      );
    } else if (trimmed.startsWith('## ')) {
      blocks.push(
        makeDocxParagraph(trimmed.slice(3).trim(), true, 26, {
          styleId: 'Heading2',
          keepNext: true,
          colorHex: '0F766E',
          spacingBefore: 220,
          spacingAfter: 100,
        })
      );
    } else if (trimmed.startsWith('### ')) {
      blocks.push(
        makeDocxParagraph(trimmed.slice(4).trim(), true, 24, {
          styleId: 'Heading3',
          keepNext: true,
          spacingBefore: 180,
          spacingAfter: 80,
        })
      );
    } else if (trimmed.startsWith('#### ')) {
      blocks.push(
        makeDocxParagraph(trimmed.slice(5).trim(), true, 22, {
          styleId: 'Heading4',
          keepNext: true,
          colorHex: '334155',
          spacingBefore: 140,
          spacingAfter: 60,
        })
      );
    } else if (trimmed.startsWith('> ')) {
      blocks.push(
        makeDocxParagraph(trimmed.slice(2).trim(), false, 22, {
          blockquote: true,
          italic: true,
          indentLeft: 480,
          spacingAfter: 110,
          lineSpacing: 290,
        })
      );
    } else if (/^[-*]\s+/.test(trimmed)) {
      const indentLevel = rawLine.search(/\S/);
      blocks.push(
        makeDocxParagraph(`• ${trimmed.replace(/^[-*]\s+/, '')}`, false, 23, {
          indentLeft: indentLevel >= 2 ? 720 : 420,
          hanging: 200,
          spacingAfter: 80,
        })
      );
    } else if (/^\d+[.)]\s+/.test(trimmed)) {
      const numMatch = trimmed.match(/^(\d+[.)])\s+(.*)$/);
      const numPrefix = numMatch ? `${numMatch[1]} ` : '';
      const numBody = numMatch ? numMatch[2] : trimmed;
      blocks.push(
        makeDocxParagraph(`${numPrefix}${numBody}`, false, 23, {
          indentLeft: 420,
          hanging: 240,
          spacingAfter: 80,
        })
      );
    } else {
      blocks.push(
        makeDocxParagraph(trimmed, false, 24, {
          align: 'both',
          spacingAfter: 120,
          lineSpacing: 340,
        })
      );
    }
    i++;
  }

  const embeddedImages = options?.embeddedImages ?? [];
  if (embeddedImages.length > 0) {
    blocks.push(
      makeDocxParagraph('LAMPIRAN GAMBAR & PETA VISUAL ANALITIK', true, 26, {
        styleId: 'Heading2',
        keepNext: true,
        colorHex: '0F766E',
        spacingBefore: 260,
        spacingAfter: 120,
      })
    );
    embeddedImages.forEach((img, idx) => {
      blocks.push(
        makeDocxParagraph(img.title, true, 23, {
          styleId: 'Heading3',
          keepNext: true,
          spacingBefore: 160,
          spacingAfter: 60,
        })
      );
      blocks.push(
        makeDocxImageParagraph(`rIdImg${idx + 1}`, idx + 10, img.title, img.widthPx, img.heightPx)
      );
      if (img.caption) {
        blocks.push(
          makeDocxParagraph(img.caption, false, 19, {
            align: 'center',
            italic: true,
            colorHex: '475569',
            spacingAfter: 160,
          })
        );
      }
    });
  }

  return buildDocxPackageBytes(title, blocks.join('\n    '), embeddedImages);
}

// ============================================================================
// TRANSCRIPT SPEAKER TURN DETECTION & AUTO-BLOCK CLASSIFICATION HELPERS
// ============================================================================

export interface DetectedSpeakerSummary {
  name: string;
  turnCount: number;
  wordCount: number;
}

export interface SpeakerUtteranceSpan {
  speakerName: string;
  startOffset: number;
  endOffset: number;
  exactText: string;
}

const NON_SPEAKER_LABELS = new Set([
  'http',
  'https',
  'mailto',
  'tel',
  'catatan',
  'note',
  'notes',
  'keterangan',
  'tanggal',
  'date',
  'waktu',
  'time',
  'lokasi',
  'tempat',
  'location',
  'judul',
  'title',
  'halaman',
  'page',
  'hal',
  'bab',
  'section',
]);

function extractLineSpeakerLabel(
  line: string
): { label: string; bodyStartInLine: number } | null {
  if (!line || !line.trim()) return null;

  // Match "[Name]: utterance" or "Name: utterance"
  const colonMatch = line.match(
    /^\s*(?:\[([^\]]{1,48})\]|([A-Za-z\u00C0-\u024F][A-Za-z0-9\u00C0-\u024F\s().\/_'-]{0,46}))\s*:\s*(.*)$/
  );
  if (colonMatch) {
    const rawLabel = (colonMatch[1] ?? colonMatch[2] ?? '').trim();
    const isBracketed = Boolean(colonMatch[1]);
    const wordCount = rawLabel.split(/\s+/).filter(Boolean).length;
    if (
      rawLabel.length >= 1 &&
      (isBracketed || (wordCount <= 6 && !/^\d+$/.test(rawLabel))) &&
      !NON_SPEAKER_LABELS.has(rawLabel.toLowerCase())
    ) {
      const colonIdx = line.indexOf(':');
      let bodyIdx = colonIdx + 1;
      while (bodyIdx < line.length && (line[bodyIdx] === ' ' || line[bodyIdx] === '\t')) {
        bodyIdx++;
      }
      return { label: rawLabel, bodyStartInLine: bodyIdx };
    }
  }

  // Match "Name - utterance" / "Name — utterance" (not markdown bullet lines)
  const dashMatch = line.match(
    /^\s*([A-Za-z\u00C0-\u024F][A-Za-z0-9\u00C0-\u024F\s().\/_'-]{1,40}?)\s+[-–—]\s+(.+)$/
  );
  if (dashMatch) {
    const rawLabel = dashMatch[1].trim();
    const wordCount = rawLabel.split(/\s+/).filter(Boolean).length;
    if (
      rawLabel.length >= 2 &&
      wordCount <= 5 &&
      !NON_SPEAKER_LABELS.has(rawLabel.toLowerCase())
    ) {
      const sepMatch = line.slice(rawLabel.length).match(/\s+[-–—]\s+/);
      const bodyIdx = sepMatch && sepMatch.index !== undefined
        ? rawLabel.length + sepMatch.index + sepMatch[0].length
        : line.indexOf(dashMatch[2]);
      return { label: rawLabel, bodyStartInLine: Math.max(0, bodyIdx) };
    }
  }

  return null;
}

function splitLinesWithOffsets(content: string): { text: string; start: number; end: number }[] {
  const lines: { text: string; start: number; end: number }[] = [];
  let cursor = 0;
  while (cursor <= content.length) {
    const nlIdx = content.indexOf('\n', cursor);
    if (nlIdx === -1) {
      lines.push({
        text: content.slice(cursor),
        start: cursor,
        end: content.length,
      });
      break;
    }
    const lineEnd = nlIdx > cursor && content[nlIdx - 1] === '\r' ? nlIdx - 1 : nlIdx;
    lines.push({
      text: content.slice(cursor, lineEnd),
      start: cursor,
      end: lineEnd,
    });
    cursor = nlIdx + 1;
  }
  return lines;
}

export function detectSpeakersInTranscript(content: string): DetectedSpeakerSummary[] {
  if (!content.trim()) return [];
  const lines = splitLinesWithOffsets(content);
  const map = new Map<
    string,
    { displayName: string; turnCount: number; wordCount: number }
  >();
  let activeKey: string | null = null;

  for (const line of lines) {
    const trimmed = line.text.trim();
    if (!trimmed) continue;

    const detected = extractLineSpeakerLabel(line.text);
    if (detected) {
      const key = detected.label.toLowerCase();
      activeKey = key;
      const bodyText = line.text.slice(detected.bodyStartInLine).trim();
      const wc = bodyText ? bodyText.split(/\s+/).filter(Boolean).length : 0;
      const existing = map.get(key);
      if (existing) {
        existing.turnCount += 1;
        existing.wordCount += wc;
      } else {
        map.set(key, {
          displayName: detected.label,
          turnCount: 1,
          wordCount: wc,
        });
      }
    } else if (activeKey) {
      const existing = map.get(activeKey);
      if (existing) {
        existing.wordCount += trimmed.split(/\s+/).filter(Boolean).length;
      }
    }
  }

  return Array.from(map.values())
    .map((entry) => ({
      name: entry.displayName,
      turnCount: entry.turnCount,
      wordCount: entry.wordCount,
    }))
    .sort((a, b) => b.turnCount - a.turnCount || b.wordCount - a.wordCount);
}

export function findSpeakerUtteranceSpans(
  content: string,
  speakerName: string,
  options?: { includeSpeakerPrefix?: boolean }
): SpeakerUtteranceSpan[] {
  const query = speakerName.trim().toLowerCase();
  if (!content || !query) return [];
  const includePrefix = options?.includeSpeakerPrefix ?? true;

  const lines = splitLinesWithOffsets(content);
  const spans: SpeakerUtteranceSpan[] = [];

  const matchExplicitTargetPrefix = (
    line: string
  ): { matchedLabel: string; bodyStartInLine: number } | null => {
    const detected = extractLineSpeakerLabel(line);
    if (detected && detected.label.toLowerCase() === query) {
      return {
        matchedLabel: detected.label,
        bodyStartInLine: detected.bodyStartInLine,
      };
    }

    // Fallback: direct prefix match even if label has > 6 words or punctuation
    const trimmedStart = line.search(/\S/);
    if (trimmedStart === -1) return null;
    const rest = line.slice(trimmedStart);
    const bracketPrefix = `[${query}]`;
    const lowerRest = rest.toLowerCase();
    if (lowerRest.startsWith(bracketPrefix)) {
      const after = rest.slice(bracketPrefix.length);
      const sep = after.match(/^\s*(?::|[-–—])?\s*/);
      const sepLen = sep ? sep[0].length : 0;
      return {
        matchedLabel: rest.slice(1, bracketPrefix.length - 1),
        bodyStartInLine: trimmedStart + bracketPrefix.length + sepLen,
      };
    }
    if (lowerRest.startsWith(query)) {
      const after = rest.slice(query.length);
      const sep = after.match(/^\s*(?::|\s+[-–—]\s+)\s*/);
      if (sep) {
        return {
          matchedLabel: rest.slice(0, query.length),
          bodyStartInLine: trimmedStart + query.length + sep[0].length,
        };
      }
    }
    return null;
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const targetHit = matchExplicitTargetPrefix(line.text);
    if (!targetHit) {
      i++;
      continue;
    }

    const leadWs = line.text.search(/\S/);
    const spanStart = includePrefix
      ? line.start + Math.max(0, leadWs)
      : line.start + targetHit.bodyStartInLine;

    let lastNonEmptyLineIdx = i;
    let j = i + 1;
    while (j < lines.length) {
      const nextLine = lines[j];
      const nextTrimmed = nextLine.text.trim();
      if (nextTrimmed) {
        if (matchExplicitTargetPrefix(nextLine.text) || extractLineSpeakerLabel(nextLine.text)) {
          break;
        }
        lastNonEmptyLineIdx = j;
      }
      j++;
    }

    const lastLine = lines[lastNonEmptyLineIdx];
    const trailingSpaces = lastLine.text.length - lastLine.text.trimEnd().length;
    const spanEnd = Math.max(spanStart, lastLine.end - trailingSpaces);

    if (spanEnd > spanStart) {
      const exactText = content.slice(spanStart, spanEnd);
      if (exactText.trim().length > 0) {
        spans.push({
          speakerName: targetHit.matchedLabel,
          startOffset: spanStart,
          endOffset: spanEnd,
          exactText,
        });
      }
    }
    i = j;
  }

  return spans;
}

export interface AiCaseAttributePair {
  key: string;
  value: string;
}

export interface AiCaseClassificationItem {
  documentTitle: string;
  caseClassification: string;
  participant?: string;
  role?: string;
  location?: string;
  attributes?: AiCaseAttributePair[];
}

export interface AiCaseGroupItem {
  groupName: string;
  classificationName?: string;
  description?: string;
  color?: string;
  documentTitles: string[];
}

export interface AiCaseClassificationResult {
  cases?: AiCaseClassificationItem[];
  groups?: AiCaseGroupItem[];
}

const CASE_CLASS_PALETTE = [
  '#0F766E',
  '#B45309',
  '#4F46E5',
  '#BE123C',
  '#0369A1',
  '#047857',
  '#7C3AED',
  '#C2410C',
];

export function buildDocumentsForCaseClassification(
  documents: import('../types/project').QualDocument[]
) {
  return documents.map((d) => {
    const clean = (d.content || '').trim();
    const excerpt =
      clean.length <= 1800
        ? clean
        : `${clean.slice(0, 1400)}\n...\n${clean.slice(-350)}`;
    return {
      id: d.id,
      title: d.title,
      sourceType: d.sourceType,
      existingAttributes: d.attributes,
      excerpt,
    };
  });
}

function matchDocForClassification(
  title: string,
  documents: import('../types/project').QualDocument[]
) {
  const clean = title.trim().toLowerCase();
  if (!clean) return undefined;
  const exact = documents.find((d) => d.title.trim().toLowerCase() === clean);
  if (exact) return exact;
  const norm = clean.replace(/[^a-z0-9\u00C0-\u024F]+/g, ' ').trim();
  if (!norm) return undefined;
  const normMatch = documents.find(
    (d) =>
      d.title
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\u00C0-\u024F]+/g, ' ')
        .trim() === norm
  );
  if (normMatch) return normMatch;
  return documents.find((d) => {
    const dn = d.title
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\u00C0-\u024F]+/g, ' ')
      .trim();
    return dn.length >= 4 && (dn.includes(norm) || norm.includes(dn));
  });
}

/**
 * Deterministic local fallback for Case Classification when offline or supplementing AI output.
 * Reads common Indonesian/English transcript metadata headers and filename clues.
 */
export function inferLocalCaseClassifications(
  qual: import('../types/project').QualitativeWorkspaceData
): AiCaseClassificationResult {
  const cases: AiCaseClassificationItem[] = [];
  const bucketByRoleOrType = new Map<string, string[]>();

  for (const doc of qual.documents) {
    const headLines = (doc.content || '').split(/\r?\n/).slice(0, 30);
    const extractedAttrs: AiCaseAttributePair[] = [];
    let participant = doc.attributes.participant || '';
    let role = doc.attributes.role || '';
    let location = doc.attributes.location || '';
    let caseClassification = doc.attributes.caseClassification || '';

    for (const line of headLines) {
      const m = line.match(
        /^\s*(Narasumber|Responden|Informan|Partisipan|Nama|Participant|Subjek)\s*[:\-]\s*(.+)$/i
      );
      if (m && !participant) participant = m[2].trim().slice(0, 80);

      const rm = line.match(
        /^\s*(Peran|Jabatan|Status|Profesi|Role|Pekerjaan|Kategori)\s*[:\-]\s*(.+)$/i
      );
      if (rm && !role) role = rm[2].trim().slice(0, 80);

      const lm = line.match(
        /^\s*(Lokasi|Instansi|Kampus|Sekolah|Daerah|Kota|Location)\s*[:\-]\s*(.+)$/i
      );
      if (lm && !location) location = lm[2].trim().slice(0, 80);

      const gm = line.match(/^\s*(Jenis Kelamin|Gender)\s*[:\-]\s*(.+)$/i);
      if (gm) extractedAttrs.push({ key: 'gender', value: gm[2].trim().slice(0, 40) });

      const sm = line.match(/^\s*(Semester|Jenjang|Kelas|Tingkat)\s*[:\-]\s*(.+)$/i);
      if (sm) extractedAttrs.push({ key: sm[1].toLowerCase(), value: sm[2].trim().slice(0, 40) });
    }

    const hay = `${doc.title} ${role} ${doc.content.slice(0, 400)}`.toLowerCase();
    if (!caseClassification) {
      if (role) {
        caseClassification = role;
      } else if (/\bs3\b|disertasi|doktor/i.test(hay)) {
        caseClassification = 'Responden S3 / Doktor';
      } else if (/\bs2\b|tesis|magister|pascasarjana/i.test(hay)) {
        caseClassification = 'Mahasiswa S2';
      } else if (/\bs1\b|skripsi|sarjana/i.test(hay)) {
        caseClassification = 'Mahasiswa S1';
      } else if (/dosen|guru|pendidik|pengajar/i.test(hay)) {
        caseClassification = 'Tenaga Pendidik';
      } else if (/kader|bidan|perawat|dokter|nakes|psikolog|konselor/i.test(hay)) {
        caseClassification = 'Praktisi / Ahli';
      } else if (doc.sourceType === 'pdf' || doc.sourceType === 'docx') {
        caseClassification = 'Dokumen Pendukung / Arsip';
      } else if (doc.sourceType === 'audio' || doc.sourceType === 'video') {
        caseClassification = 'Rekaman Wawancara Media';
      } else if (doc.sourceType === 'evernote') {
        caseClassification = 'Catatan Evernote';
      } else if (doc.sourceType === 'mendeley' || doc.sourceType === 'zotero') {
        caseClassification = 'Literatur / Referensi Ilmiah';
      } else {
        caseClassification = 'Responden Wawancara';
      }
    }

    cases.push({
      documentTitle: doc.title,
      caseClassification,
      participant: participant || undefined,
      role: role || undefined,
      location: location || undefined,
      attributes: extractedAttrs,
    });

    const list = bucketByRoleOrType.get(caseClassification) ?? [];
    list.push(doc.title);
    bucketByRoleOrType.set(caseClassification, list);
  }

  const groups: AiCaseGroupItem[] = Array.from(bucketByRoleOrType.entries()).map(
    ([groupName, documentTitles], idx) => ({
      groupName,
      classificationName: 'Klasifikasi Kasus',
      description: `Kelompok dokumen otomatis dengan klasifikasi kasus "${groupName}".`,
      color: CASE_CLASS_PALETTE[idx % CASE_CLASS_PALETTE.length],
      documentTitles,
    })
  );

  return { cases, groups };
}

export function applyAiCaseClassificationToQualitative(
  qual: import('../types/project').QualitativeWorkspaceData,
  aiResult: AiCaseClassificationResult
): {
  nextQualitative: import('../types/project').QualitativeWorkspaceData;
  classifiedCount: number;
  groupsCount: number;
} {
  let classifiedCount = 0;
  const caseByDocId = new Map<string, AiCaseClassificationItem>();

  for (const item of aiResult.cases ?? []) {
    if (!item?.documentTitle?.trim()) continue;
    const matched = matchDocForClassification(item.documentTitle, qual.documents);
    if (matched && !caseByDocId.has(matched.id)) {
      caseByDocId.set(matched.id, item);
    }
  }

  const nextDocs = qual.documents.map((doc) => {
    const matchedCase = caseByDocId.get(doc.id);
    if (!matchedCase) return doc;
    classifiedCount += 1;
    const nextAttrs: import('../types/project').QualDocument['attributes'] = {
      ...doc.attributes,
    };
    if (matchedCase.caseClassification?.trim()) {
      nextAttrs.caseClassification = matchedCase.caseClassification.trim();
    }
    if (matchedCase.participant?.trim()) {
      nextAttrs.participant = matchedCase.participant.trim();
    }
    if (matchedCase.role?.trim()) {
      nextAttrs.role = matchedCase.role.trim();
    }
    if (matchedCase.location?.trim()) {
      nextAttrs.location = matchedCase.location.trim();
    }
    for (const pair of matchedCase.attributes ?? []) {
      const k = pair?.key?.trim();
      const v = pair?.value?.trim();
      if (!k || !v) continue;
      if (['caseclassification', 'participant', 'role', 'location', 'interviewdate'].includes(k.toLowerCase())) {
        continue;
      }
      nextAttrs[k] = v;
    }
    return {
      ...doc,
      attributes: nextAttrs,
    };
  });

  const existingGroups = [...(qual.documentGroups ?? [])];
  let groupsApplied = 0;

  for (let gIdx = 0; gIdx < (aiResult.groups ?? []).length; gIdx++) {
    const grp = aiResult.groups![gIdx];
    const gName = grp.groupName?.trim();
    if (!gName) continue;

    const matchedDocIds = Array.from(
      new Set(
        (grp.documentTitles ?? [])
          .map((t) => matchDocForClassification(t, nextDocs)?.id)
          .filter((id): id is string => Boolean(id))
      )
    );
    if (matchedDocIds.length === 0) continue;

    const existingIdx = existingGroups.findIndex(
      (ex) => ex.name.trim().toLowerCase() === gName.toLowerCase()
    );
    const validColor =
      grp.color && /^#[0-9a-fA-F]{6}$/.test(grp.color)
        ? grp.color
        : CASE_CLASS_PALETTE[(existingGroups.length + gIdx) % CASE_CLASS_PALETTE.length];

    if (existingIdx !== -1) {
      const prev = existingGroups[existingIdx];
      const mergedIds = Array.from(new Set([...prev.documentIds, ...matchedDocIds]));
      existingGroups[existingIdx] = {
        ...prev,
        classificationName: prev.classificationName || grp.classificationName?.trim() || undefined,
        description: prev.description || grp.description?.trim() || undefined,
        documentIds: mergedIds,
      };
    } else {
      existingGroups.push({
        id: `dgrp_case_${Date.now()}_${gIdx}_${Math.random().toString(36).slice(2, 5)}`,
        name: gName,
        color: validColor,
        classificationName: grp.classificationName?.trim() || 'Klasifikasi Kasus',
        description: grp.description?.trim() || undefined,
        documentIds: matchedDocIds,
      });
    }
    groupsApplied += 1;
  }

  return {
    nextQualitative: {
      ...qual,
      documents: nextDocs,
      documentGroups: existingGroups,
    },
    classifiedCount,
    groupsCount: groupsApplied,
  };
}


