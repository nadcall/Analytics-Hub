import { QualDocument } from '../types/project';

export type ReferenceImportSource = 'evernote' | 'mendeley' | 'zotero';

export interface ReferenceImportResult {
  documents: QualDocument[];
  sourceApp: ReferenceImportSource;
  formatLabel: string;
  skippedCount: number;
}

const ENTITY_MAP: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
};

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 ? String.fromCharCode(n) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) && n > 0 ? String.fromCharCode(n) : '';
    })
    .replace(/&([a-zA-Z]+);/g, (m, name) => ENTITY_MAP[name.toLowerCase()] ?? m);
}

function stripXmlTagText(raw: string): string {
  return decodeXmlEntities(raw.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function enmlOrHtmlToPlainText(raw: string): string {
  let text = decodeXmlEntities(raw);
  text = text
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<en-crypt[\s\S]*?<\/en-crypt>/gi, '[Catatan Terenkripsi Evernote]')
    .replace(/<en-todo\s+[^>]*checked\s*=\s*["']true["'][^>]*\/?>/gi, '[x] ')
    .replace(/<en-todo[^>]*\/?>/gi, '[ ] ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote|section|article)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<(td|th)[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '');

  text = decodeXmlEntities(text);
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatEvernoteIsoDate(raw?: string): string | undefined {
  if (!raw) return undefined;
  const m = raw.trim().match(/^(\d{4})(\d{2})(\d{2})T/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const iso = raw.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return iso ? iso[1] : undefined;
}

function makeDocId(prefix: string, idx: number): string {
  return `qdoc_${prefix}_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
}

function mapRefTypeToIndonesianLabel(rawType?: string): string {
  const t = (rawType || '').toLowerCase().trim();
  if (!t) return 'Referensi Ilmiah';
  if (/(jour|article|journalarticle)/.test(t)) return 'Artikel Jurnal';
  if (/(book|chap|incollection|inbook)/.test(t)) return 'Buku Akademik';
  if (/(conf|proc|inproceedings|paper)/.test(t)) return 'Prosiding Konferensi';
  if (/(thes|dissert|phdthesis|mastersthesis)/.test(t)) return 'Tesis / Disertasi';
  if (/(rprt|report|techreport)/.test(t)) return 'Laporan Penelitian';
  if (/(elec|web|blog|webpage)/.test(t)) return 'Sumber Web / Daring';
  return 'Referensi Ilmiah';
}

interface ParsedRefRecord {
  title: string;
  authors: string[];
  year?: string;
  container?: string;
  publisher?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  doi?: string;
  url?: string;
  abstract?: string;
  notes: string[];
  keywords: string[];
  refType?: string;
}

function buildReferenceDocument(
  rec: ParsedRefRecord,
  sourceApp: 'mendeley' | 'zotero',
  idx: number
): QualDocument {
  const title = rec.title.trim() || `Referensi ${sourceApp === 'mendeley' ? 'Mendeley' : 'Zotero'} #${idx + 1}`;
  const authorLine = rec.authors.filter(Boolean).join('; ');
  const caseClass = mapRefTypeToIndonesianLabel(rec.refType);
  const appLabel = sourceApp === 'mendeley' ? 'Mendeley' : 'Zotero';

  const headerLines: string[] = [
    `Judul: ${title}`,
    `Sumber Aplikasi: ${appLabel} (${caseClass})`,
  ];
  if (authorLine) headerLines.push(`Penulis: ${authorLine}`);
  if (rec.year) headerLines.push(`Tahun: ${rec.year}`);
  if (rec.container) headerLines.push(`Jurnal / Publikasi: ${rec.container}`);
  if (rec.publisher && rec.publisher !== rec.container) {
    headerLines.push(`Penerbit: ${rec.publisher}`);
  }
  const volParts = [
    rec.volume ? `Vol. ${rec.volume}` : '',
    rec.issue ? `No. ${rec.issue}` : '',
    rec.pages ? `hal. ${rec.pages}` : '',
  ]
    .filter(Boolean)
    .join(', ');
  if (volParts) headerLines.push(`Sitasi: ${volParts}`);
  if (rec.doi) headerLines.push(`DOI: ${rec.doi}`);
  if (rec.url) headerLines.push(`URL: ${rec.url}`);
  if (rec.keywords.length > 0) headerLines.push(`Kata Kunci / Tag: ${rec.keywords.join(', ')}`);

  const bodySections: string[] = [headerLines.join('\n')];
  if (rec.abstract?.trim()) {
    bodySections.push(`Abstrak:\n${rec.abstract.trim()}`);
  }
  if (rec.notes.length > 0) {
    const cleanNotes = rec.notes.map((n) => n.trim()).filter(Boolean);
    if (cleanNotes.length > 0) {
      bodySections.push(`Catatan & Anotasi (${appLabel}):\n${cleanNotes.join('\n\n')}`);
    }
  }

  return {
    id: makeDocId(sourceApp, idx),
    title,
    sourceType: sourceApp,
    content: bodySections.join('\n\n'),
    createdAt: new Date().toISOString(),
    attributes: {
      caseClassification: caseClass,
      ...(authorLine ? { participant: authorLine } : {}),
      ...(rec.container || rec.publisher ? { location: rec.container || rec.publisher } : {}),
      ...(rec.year ? { year: rec.year, interviewDate: rec.year } : {}),
      ...(rec.doi ? { doi: rec.doi } : {}),
      ...(rec.url ? { url: rec.url } : {}),
      ...(rec.keywords.length > 0 ? { tags: rec.keywords.join(', ') } : {}),
      sourceApp: appLabel,
    },
  };
}

// ============================================================================
// 1. EVERNOTE (.enex) PARSER
// ============================================================================

export function parseEvernoteEnex(xmlText: string): QualDocument[] {
  const clean = xmlText.replace(/^\uFEFF/, '');
  const noteBlocks = clean.match(/<note\b[^>]*>[\s\S]*?<\/note>/gi) ?? [];
  const docs: QualDocument[] = [];

  for (let i = 0; i < noteBlocks.length; i++) {
    const block = noteBlocks[i];
    const titleMatch = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? stripXmlTagText(titleMatch[1]) : `Catatan Evernote #${i + 1}`;

    const contentMatch = block.match(/<content\b[^>]*>([\s\S]*?)<\/content>/i);
    const bodyText = contentMatch ? enmlOrHtmlToPlainText(contentMatch[1]) : '';

    const createdMatch = block.match(/<created\b[^>]*>([\s\S]*?)<\/created>/i);
    const updatedMatch = block.match(/<updated\b[^>]*>([\s\S]*?)<\/updated>/i);
    const createdDate =
      formatEvernoteIsoDate(createdMatch?.[1]) ?? formatEvernoteIsoDate(updatedMatch?.[1]);

    const authorMatch = block.match(/<author\b[^>]*>([\s\S]*?)<\/author>/i);
    const author = authorMatch ? stripXmlTagText(authorMatch[1]) : '';

    const sourceUrlMatch = block.match(/<source-url\b[^>]*>([\s\S]*?)<\/source-url>/i);
    const sourceUrl = sourceUrlMatch ? stripXmlTagText(sourceUrlMatch[1]) : '';

    const tagMatches = Array.from(block.matchAll(/<tag\b[^>]*>([\s\S]*?)<\/tag>/gi));
    const tags = Array.from(
      new Set(tagMatches.map((m) => stripXmlTagText(m[1])).filter(Boolean))
    );

    if (!title && !bodyText) continue;

    const metaLines: string[] = [`Judul Catatan: ${title}`, 'Sumber Aplikasi: Evernote'];
    if (author) metaLines.push(`Penulis / Narasumber: ${author}`);
    if (createdDate) metaLines.push(`Tanggal Catatan: ${createdDate}`);
    if (tags.length > 0) metaLines.push(`Tag Evernote: ${tags.join(', ')}`);
    if (sourceUrl) metaLines.push(`URL Sumber: ${sourceUrl}`);

    const fullContent = bodyText ? `${metaLines.join('\n')}\n\n${bodyText}` : metaLines.join('\n');

    docs.push({
      id: makeDocId('evernote', i),
      title: title || `Catatan Evernote #${i + 1}`,
      sourceType: 'evernote',
      content: fullContent,
      createdAt: new Date().toISOString(),
      attributes: {
        caseClassification: 'Catatan Evernote',
        ...(author ? { participant: author } : {}),
        ...(createdDate ? { interviewDate: createdDate } : {}),
        ...(tags.length > 0 ? { tags: tags.join(', ') } : {}),
        ...(sourceUrl ? { url: sourceUrl } : {}),
        sourceApp: 'Evernote',
      },
    });
  }

  return docs;
}

// ============================================================================
// 2. RIS (.ris) PARSER (Zotero & Mendeley standard export)
// ============================================================================

export function parseRisReferences(
  text: string,
  sourceApp: 'mendeley' | 'zotero' = 'zotero'
): QualDocument[] {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = clean.split('\n');
  const records: ParsedRefRecord[] = [];

  let current: ParsedRefRecord | null = null;
  let lastTag = '';

  const appendTagValue = (
    rec: ParsedRefRecord,
    tag: string,
    value: string,
    isContinuation = false
  ) => {
    const val = value.trim();
    if (!val) return;

    switch (tag) {
      case 'TY':
        rec.refType = val;
        break;
      case 'TI':
      case 'T1':
      case 'CT':
        rec.title = rec.title && isContinuation ? `${rec.title} ${val}` : rec.title || val;
        break;
      case 'AU':
      case 'A1':
      case 'A2':
      case 'ED':
        if (isContinuation && rec.authors.length > 0) {
          rec.authors[rec.authors.length - 1] += ` ${val}`;
        } else {
          rec.authors.push(val);
        }
        break;
      case 'PY':
      case 'Y1':
      case 'DA': {
        const ym = val.match(/\b(19\d{2}|20\d{2})\b/);
        if (ym && !rec.year) rec.year = ym[1];
        break;
      }
      case 'JO':
      case 'JF':
      case 'JA':
      case 'T2':
      case 'J2':
        if (isContinuation && rec.container) {
          rec.container += ` ${val}`;
        } else if (!rec.container || tag === 'JO' || tag === 'JF') {
          rec.container = val;
        }
        break;
      case 'PB':
        rec.publisher = isContinuation && rec.publisher ? `${rec.publisher} ${val}` : val;
        break;
      case 'VL':
        rec.volume = val;
        break;
      case 'IS':
        rec.issue = val;
        break;
      case 'SP':
        rec.pages = rec.pages ? `${val}-${rec.pages}` : val;
        break;
      case 'EP':
        rec.pages = rec.pages && !rec.pages.includes('-') ? `${rec.pages}-${val}` : rec.pages || val;
        break;
      case 'DO':
        rec.doi = val;
        break;
      case 'UR':
      case 'L2':
        if (!rec.url) rec.url = val;
        break;
      case 'AB':
      case 'N2':
        rec.abstract = rec.abstract ? `${rec.abstract}\n${val}` : val;
        break;
      case 'N1':
        if (isContinuation && rec.notes.length > 0) {
          rec.notes[rec.notes.length - 1] += `\n${val}`;
        } else {
          rec.notes.push(enmlOrHtmlToPlainText(val));
        }
        break;
      case 'KW':
        val
          .split(/[;,]/)
          .map((k) => k.trim())
          .filter(Boolean)
          .forEach((k) => {
            if (!rec.keywords.includes(k)) rec.keywords.push(k);
          });
        break;
      default:
        break;
    }
  };

  for (const line of lines) {
    const tagMatch = line.match(/^([A-Z0-9]{2})\s{1,2}-\s?(.*)$/);
    if (tagMatch) {
      const tag = tagMatch[1].toUpperCase();
      const value = tagMatch[2];
      lastTag = tag;
      if (tag === 'ER') {
        if (current && (current.title || current.abstract || current.notes.length > 0)) {
          records.push(current);
        }
        current = null;
        lastTag = '';
        continue;
      }
      if (tag === 'TY' && current && (current.title || current.abstract)) {
        records.push(current);
        current = null;
      }
      if (!current) {
        current = { title: '', authors: [], notes: [], keywords: [] };
      }
      appendTagValue(current, tag, value, false);
    } else if (lastTag && line.trim()) {
      if (!current) {
        current = { title: '', authors: [], notes: [], keywords: [] };
      }
      appendTagValue(current, lastTag, line, true);
    }
  }

  if (current && (current.title || current.abstract || current.notes.length > 0)) {
    records.push(current);
  }

  return records.map((rec, idx) => buildReferenceDocument(rec, sourceApp, idx));
}

// ============================================================================
// 3. BIBTEX (.bib) PARSER (Zotero & Mendeley BibTeX / BibLaTeX)
// ============================================================================

function cleanBibtexValue(raw: string): string {
  return raw
    .replace(/\\&/g, '&')
    .replace(/\\%/g, '%')
    .replace(/\\_/g, '_')
    .replace(/\\[a-zA-Z"'`^~=.]{1,2}\{([a-zA-Z])\}/g, '$1')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseBibtexReferences(
  text: string,
  sourceApp: 'mendeley' | 'zotero' = 'mendeley'
): QualDocument[] {
  const clean = text.replace(/^\uFEFF/, '');
  const docs: QualDocument[] = [];
  let pos = 0;
  let idx = 0;

  while (pos < clean.length) {
    const atIdx = clean.indexOf('@', pos);
    if (atIdx === -1) break;

    const headerMatch = clean.slice(atIdx).match(/^@([a-zA-Z]+)\s*([{(])/);
    if (!headerMatch) {
      pos = atIdx + 1;
      continue;
    }

    const entryType = headerMatch[1].toLowerCase();
    const openChar = headerMatch[2];
    const closeChar = openChar === '{' ? '}' : ')';
    const bodyStart = atIdx + headerMatch[0].length;

    let depth = 1;
    let cursor = bodyStart;
    while (cursor < clean.length && depth > 0) {
      const ch = clean[cursor];
      if (ch === '\\') {
        cursor += 2;
        continue;
      }
      if (ch === openChar) depth++;
      else if (ch === closeChar) depth--;
      cursor++;
    }

    const entryBody = clean.slice(bodyStart, Math.max(bodyStart, cursor - 1));
    pos = cursor;

    if (entryType === 'comment' || entryType === 'string' || entryType === 'preamble') {
      continue;
    }

    // Strip citation key before first comma
    const firstComma = entryBody.indexOf(',');
    if (firstComma === -1) continue;
    const fieldsStr = entryBody.slice(firstComma + 1);

    const fields: Record<string, string> = {};
    let fPos = 0;
    while (fPos < fieldsStr.length) {
      while (fPos < fieldsStr.length && /[\s,]/.test(fieldsStr[fPos])) fPos++;
      if (fPos >= fieldsStr.length) break;

      const eqIdx = fieldsStr.indexOf('=', fPos);
      if (eqIdx === -1) break;
      const key = fieldsStr.slice(fPos, eqIdx).trim().toLowerCase();
      fPos = eqIdx + 1;

      while (fPos < fieldsStr.length && /\s/.test(fieldsStr[fPos])) fPos++;
      if (fPos >= fieldsStr.length) break;

      let value = '';
      const delim = fieldsStr[fPos];
      if (delim === '{') {
        let bDepth = 1;
        fPos++;
        const vStart = fPos;
        while (fPos < fieldsStr.length && bDepth > 0) {
          if (fieldsStr[fPos] === '\\') {
            fPos += 2;
            continue;
          }
          if (fieldsStr[fPos] === '{') bDepth++;
          else if (fieldsStr[fPos] === '}') bDepth--;
          fPos++;
        }
        value = fieldsStr.slice(vStart, Math.max(vStart, fPos - 1));
      } else if (delim === '"') {
        fPos++;
        const vStart = fPos;
        while (fPos < fieldsStr.length) {
          if (fieldsStr[fPos] === '\\') {
            fPos += 2;
            continue;
          }
          if (fieldsStr[fPos] === '"') {
            fPos++;
            break;
          }
          fPos++;
        }
        value = fieldsStr.slice(vStart, Math.max(vStart, fPos - 1));
      } else {
        const vStart = fPos;
        while (fPos < fieldsStr.length && fieldsStr[fPos] !== ',') fPos++;
        value = fieldsStr.slice(vStart, fPos);
      }

      if (key) {
        fields[key] = cleanBibtexValue(value);
      }
    }

    const title = fields.title || '';
    const abstract = fields.abstract || '';
    const note = fields.note || fields.annote || fields.annotation || '';
    if (!title && !abstract && !note) continue;

    const authors = (fields.author || fields.editor || '')
      .split(/\s+and\s+/i)
      .map((a) => a.trim())
      .filter(Boolean);

    const keywords = (fields.keywords || fields.keyword || '')
      .split(/[;,]/)
      .map((k) => k.trim())
      .filter(Boolean);

    const yearMatch = (fields.year || fields.date || '').match(/\b(19\d{2}|20\d{2})\b/);

    docs.push(
      buildReferenceDocument(
        {
          title,
          authors,
          year: yearMatch?.[1],
          container: fields.journal || fields.journaltitle || fields.booktitle,
          publisher: fields.publisher || fields.school || fields.institution,
          volume: fields.volume,
          issue: fields.number || fields.issue,
          pages: fields.pages?.replace(/--/g, '-'),
          doi: fields.doi,
          url: fields.url,
          abstract,
          notes: note ? [note] : [],
          keywords,
          refType: entryType,
        },
        sourceApp,
        idx++
      )
    );
  }

  return docs;
}

// ============================================================================
// 4. CSL-JSON (.json) PARSER (Zotero CSL JSON & Mendeley JSON)
// ============================================================================

export function parseCslJsonReferences(
  jsonText: string,
  sourceApp: 'mendeley' | 'zotero' = 'zotero'
): QualDocument[] {
  const clean = jsonText.replace(/^\uFEFF/, '');
  const parsed = JSON.parse(clean);
  const items: Record<string, unknown>[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.items)
      ? parsed.items
      : [];

  const docs: QualDocument[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item || typeof item !== 'object') continue;

    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const abstract = typeof item.abstract === 'string' ? item.abstract.trim() : '';
    const noteRaw = typeof item.note === 'string' ? item.note.trim() : '';
    if (!title && !abstract && !noteRaw) continue;

    const rawAuthors = Array.isArray(item.author)
      ? item.author
      : Array.isArray(item.authors)
        ? item.authors
        : Array.isArray(item.editor)
          ? item.editor
          : [];
    const authors = rawAuthors
      .map((a: unknown) => {
        if (typeof a === 'string') return a.trim();
        if (a && typeof a === 'object') {
          const obj = a as Record<string, unknown>;
          if (typeof obj.literal === 'string') return obj.literal.trim();
          const family = typeof obj.family === 'string' ? obj.family : typeof obj.last_name === 'string' ? obj.last_name : '';
          const given = typeof obj.given === 'string' ? obj.given : typeof obj.first_name === 'string' ? obj.first_name : '';
          return [family, given].filter(Boolean).join(', ');
        }
        return '';
      })
      .filter(Boolean);

    let year = '';
    const issued = item.issued as Record<string, unknown> | undefined;
    if (issued && Array.isArray(issued['date-parts']) && Array.isArray(issued['date-parts'][0])) {
      const y = issued['date-parts'][0][0];
      if (y) year = String(y);
    } else if (typeof item.year === 'string' || typeof item.year === 'number') {
      year = String(item.year);
    }

    const keywordsRaw = item.keyword ?? item.keywords ?? item.tags;
    const keywords = Array.isArray(keywordsRaw)
      ? keywordsRaw.map((k) => String(k).trim()).filter(Boolean)
      : typeof keywordsRaw === 'string'
        ? keywordsRaw
            .split(/[;,]/)
            .map((k) => k.trim())
            .filter(Boolean)
        : [];

    docs.push(
      buildReferenceDocument(
        {
          title,
          authors,
          year: year || undefined,
          container:
            typeof item['container-title'] === 'string'
              ? item['container-title']
              : typeof item.source === 'string'
                ? item.source
                : undefined,
          publisher: typeof item.publisher === 'string' ? item.publisher : undefined,
          volume: item.volume ? String(item.volume) : undefined,
          issue: item.issue ? String(item.issue) : undefined,
          pages: typeof item.page === 'string' ? item.page : typeof item.pages === 'string' ? item.pages : undefined,
          doi: typeof item.DOI === 'string' ? item.DOI : typeof item.doi === 'string' ? item.doi : undefined,
          url: typeof item.URL === 'string' ? item.URL : typeof item.url === 'string' ? item.url : undefined,
          abstract,
          notes: noteRaw ? [enmlOrHtmlToPlainText(noteRaw)] : [],
          keywords,
          refType: typeof item.type === 'string' ? item.type : undefined,
        },
        sourceApp,
        i
      )
    );
  }

  return docs;
}

// ============================================================================
// 5. ZOTERO RDF (.rdf) & MENDELEY/ENDNOTE XML (.xml) PARSER
// ============================================================================

export function parseZoteroRdfOrMendeleyXml(
  xmlText: string,
  sourceApp: 'mendeley' | 'zotero' = 'zotero'
): QualDocument[] {
  const clean = xmlText.replace(/^\uFEFF/, '');

  // Check for Zotero RDF (<rdf:RDF> with <bib:*> or <z:UserItem>)
  if (/<rdf:RDF\b/i.test(clean)) {
    const memoById = new Map<string, string>();
    const memoMatches = Array.from(
      clean.matchAll(/<bib:Memo\b[^>]*rdf:about\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/bib:Memo>/gi)
    );
    for (const m of memoMatches) {
      const valMatch = m[2].match(/<rdf:value\b[^>]*>([\s\S]*?)<\/rdf:value>/i);
      if (valMatch) {
        const plain = enmlOrHtmlToPlainText(valMatch[1]);
        if (plain) memoById.set(m[1], plain);
      }
    }

    const itemTags =
      'bib:Article|bib:Book|bib:BookSection|bib:Document|bib:Thesis|bib:Report|bib:ConferenceProceedings|z:UserItem';
    const itemRegex = new RegExp(`<(${itemTags})\\b[^>]*>[\\s\\S]*?<\\/\\1>`, 'gi');
    const blocks = clean.match(itemRegex) ?? [];
    const docs: QualDocument[] = [];

    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      const tagNameMatch = block.match(/^<([^\s>]+)/);
      const refType = tagNameMatch ? tagNameMatch[1].replace(/^[^:]+:/, '') : 'Document';

      const titleMatch = block.match(/<dc:title\b[^>]*>([\s\S]*?)<\/dc:title>/i);
      const title = titleMatch ? stripXmlTagText(titleMatch[1]) : '';
      const absMatch = block.match(/<dcterms:abstract\b[^>]*>([\s\S]*?)<\/dcterms:abstract>/i);
      const abstract = absMatch ? enmlOrHtmlToPlainText(absMatch[1]) : '';

      const personMatches = Array.from(
        block.matchAll(/<foaf:Person\b[^>]*>([\s\S]*?)<\/foaf:Person>/gi)
      );
      const authors = personMatches
        .map((pm) => {
          const sn = pm[1].match(/<foaf:surname\b[^>]*>([\s\S]*?)<\/foaf:surname>/i);
          const gn = pm[1].match(/<foaf:givenName\b[^>]*>([\s\S]*?)<\/foaf:givenName>/i);
          return [sn ? stripXmlTagText(sn[1]) : '', gn ? stripXmlTagText(gn[1]) : '']
            .filter(Boolean)
            .join(', ');
        })
        .filter(Boolean);

      const dateMatch = block.match(/<dc:date\b[^>]*>([\s\S]*?)<\/dc:date>/i);
      const yearMatch = dateMatch ? stripXmlTagText(dateMatch[1]).match(/\b(19\d{2}|20\d{2})\b/) : null;

      const partOfMatch = block.match(/<dcterms:isPartOf\b[^>]*>([\s\S]*?)<\/dcterms:isPartOf>/i);
      const containerMatch = partOfMatch?.[1].match(/<dc:title\b[^>]*>([\s\S]*?)<\/dc:title>/i);
      const container = containerMatch ? stripXmlTagText(containerMatch[1]) : undefined;

      const idMatches = Array.from(block.matchAll(/<dc:identifier\b[^>]*>([\s\S]*?)<\/dc:identifier>/gi));
      let doi = '';
      let url = '';
      for (const im of idMatches) {
        const val = stripXmlTagText(im[1]);
        if (!doi && /doi/i.test(val)) {
          doi = val.replace(/^DOI\s+/i, '').trim();
        } else if (!url && /^https?:\/\//i.test(val)) {
          url = val;
        }
      }

      const subjectMatches = Array.from(block.matchAll(/<dc:subject\b[^>]*>([\s\S]*?)<\/dc:subject>/gi));
      const keywords = subjectMatches.map((m) => stripXmlTagText(m[1])).filter(Boolean);

      const notes: string[] = [];
      const refMatches = Array.from(
        block.matchAll(/<dcterms:isReferencedBy\b[^>]*rdf:resource\s*=\s*["']([^"']+)["']/gi)
      );
      for (const rm of refMatches) {
        const noteText = memoById.get(rm[1]);
        if (noteText) notes.push(noteText);
      }

      if (!title && !abstract && notes.length === 0) continue;

      docs.push(
        buildReferenceDocument(
          {
            title,
            authors,
            year: yearMatch?.[1],
            container,
            doi: doi || undefined,
            url: url || undefined,
            abstract,
            notes,
            keywords,
            refType,
          },
          sourceApp,
          i
        )
      );
    }

    return docs;
  }

  // EndNote / Mendeley XML (<records><record>...</record></records>)
  const recordBlocks = clean.match(/<record\b[^>]*>[\s\S]*?<\/record>/gi) ?? [];
  const docs: QualDocument[] = [];
  for (let i = 0; i < recordBlocks.length; i++) {
    const recBlock = recordBlocks[i];
    const titleMatch = recBlock.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? stripXmlTagText(titleMatch[1]) : '';
    const absMatch = recBlock.match(/<abstract\b[^>]*>([\s\S]*?)<\/abstract>/i);
    const abstract = absMatch ? enmlOrHtmlToPlainText(absMatch[1]) : '';
    const notesMatch = recBlock.match(/<notes\b[^>]*>([\s\S]*?)<\/notes>/i);
    const note = notesMatch ? enmlOrHtmlToPlainText(notesMatch[1]) : '';
    if (!title && !abstract && !note) continue;

    const authorMatches = Array.from(recBlock.matchAll(/<author\b[^>]*>([\s\S]*?)<\/author>/gi));
    const authors = authorMatches.map((m) => stripXmlTagText(m[1])).filter(Boolean);
    const yearMatch = recBlock.match(/<year\b[^>]*>([\s\S]*?)<\/year>/i);
    const journalMatch = recBlock.match(/<secondary-title\b[^>]*>([\s\S]*?)<\/secondary-title>/i);
    const doiMatch = recBlock.match(/<electronic-resource-num\b[^>]*>([\s\S]*?)<\/electronic-resource-num>/i);
    const kwMatches = Array.from(recBlock.matchAll(/<keyword\b[^>]*>([\s\S]*?)<\/keyword>/gi));

    docs.push(
      buildReferenceDocument(
        {
          title,
          authors,
          year: yearMatch ? stripXmlTagText(yearMatch[1]) : undefined,
          container: journalMatch ? stripXmlTagText(journalMatch[1]) : undefined,
          doi: doiMatch ? stripXmlTagText(doiMatch[1]) : undefined,
          abstract,
          notes: note ? [note] : [],
          keywords: kwMatches.map((m) => stripXmlTagText(m[1])).filter(Boolean),
        },
        sourceApp,
        i
      )
    );
  }
  return docs;
}

// ============================================================================
// 6. ZOTERO / MENDELEY CSV PARSER
// ============================================================================

function parseCsvRows(csvText: string): string[][] {
  const clean = csvText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      if (row.some((c) => c.trim().length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim().length > 0)) rows.push(row);
  }
  return rows;
}

export function parseReferenceCsv(
  csvText: string,
  sourceApp: 'mendeley' | 'zotero' = 'zotero'
): QualDocument[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim().toLowerCase());

  const colIndex = (candidates: string[]): number => {
    for (const c of candidates) {
      const idx = headers.indexOf(c.toLowerCase());
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const iTitle = colIndex(['title', 'judul']);
  const iAuthor = colIndex(['author', 'authors', 'creator', 'penulis']);
  const iYear = colIndex(['publication year', 'year', 'date', 'tahun']);
  const iType = colIndex(['item type', 'type', 'jenis']);
  const iJournal = colIndex(['publication title', 'journal', 'container-title', 'source']);
  const iAbstract = colIndex(['abstract note', 'abstract', 'abstrak']);
  const iNotes = colIndex(['notes', 'note', 'catatan']);
  const iDoi = colIndex(['doi']);
  const iUrl = colIndex(['url']);
  const iTagsManual = colIndex(['manual tags', 'tags', 'keywords']);
  const iTagsAuto = colIndex(['automatic tags']);

  const docs: QualDocument[] = [];
  for (let r = 1; r < rows.length; r++) {
    const cols = rows[r];
    const get = (idx: number) => (idx >= 0 && idx < cols.length ? cols[idx].trim() : '');

    const title = get(iTitle);
    const abstract = get(iAbstract);
    const note = get(iNotes);
    if (!title && !abstract && !note) continue;

    const authors = get(iAuthor)
      .split(/\s*;\s*/)
      .map((a) => a.trim())
      .filter(Boolean);

    const kwRaw = [get(iTagsManual), get(iTagsAuto)].filter(Boolean).join(';');
    const keywords = Array.from(
      new Set(
        kwRaw
          .split(/[;,]/)
          .map((k) => k.trim())
          .filter(Boolean)
      )
    );

    const yearMatch = get(iYear).match(/\b(19\d{2}|20\d{2})\b/);

    docs.push(
      buildReferenceDocument(
        {
          title,
          authors,
          year: yearMatch?.[1],
          container: get(iJournal) || undefined,
          doi: get(iDoi) || undefined,
          url: get(iUrl) || undefined,
          abstract,
          notes: note ? [note] : [],
          keywords,
          refType: get(iType) || undefined,
        },
        sourceApp,
        r - 1
      )
    );
  }

  return docs;
}

// ============================================================================
// 7. UNIFIED ENTRYPOINT FOR FILE IMPORTS
// ============================================================================

export async function importReferenceOrNoteFile(
  file: File | { name: string; text: string },
  preferredSource?: ReferenceImportSource
): Promise<ReferenceImportResult> {
  const text = typeof (file as File).text === 'function' ? await (file as File).text() : (file as { text: string }).text;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const trimmed = text.replace(/^\uFEFF/, '').trim();

  if (!trimmed) {
    throw new Error(`File "${file.name}" kosong.`);
  }

  // 1. Evernote ENEX
  if (ext === 'enex' || /<en-export\b/i.test(trimmed.slice(0, 600))) {
    const documents = parseEvernoteEnex(trimmed);
    if (documents.length === 0) {
      throw new Error(`Tidak ditemukan catatan valid di file Evernote "${file.name}".`);
    }
    return {
      documents,
      sourceApp: 'evernote',
      formatLabel: 'Evernote (.enex)',
      skippedCount: 0,
    };
  }

  const refApp: 'mendeley' | 'zotero' =
    preferredSource === 'mendeley' ? 'mendeley' : 'zotero';

  // 2. RIS (.ris)
  if (ext === 'ris' || /^TY\s{1,2}-/m.test(trimmed.slice(0, 500))) {
    const documents = parseRisReferences(trimmed, refApp);
    if (documents.length === 0) {
      throw new Error(`Tidak ditemukan entri referensi valid di file RIS "${file.name}".`);
    }
    return {
      documents,
      sourceApp: refApp,
      formatLabel: 'RIS (.ris)',
      skippedCount: 0,
    };
  }

  // 3. BibTeX (.bib / .bibtex)
  if (ext === 'bib' || ext === 'bibtex' || /^@[a-zA-Z]+\s*[{(]/m.test(trimmed.slice(0, 600))) {
    const documents = parseBibtexReferences(trimmed, preferredSource === 'zotero' ? 'zotero' : 'mendeley');
    const sourceApp = preferredSource === 'zotero' || preferredSource === 'mendeley' ? preferredSource : 'mendeley';
    if (documents.length === 0) {
      throw new Error(`Tidak ditemukan entri BibTeX valid di "${file.name}".`);
    }
    return {
      documents,
      sourceApp,
      formatLabel: 'BibTeX (.bib)',
      skippedCount: 0,
    };
  }

  // 4. CSL-JSON (.json)
  if (ext === 'json' || trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const documents = parseCslJsonReferences(trimmed, refApp);
    if (documents.length === 0) {
      throw new Error(`Tidak ditemukan referensi CSL-JSON valid di "${file.name}".`);
    }
    return {
      documents,
      sourceApp: refApp,
      formatLabel: 'CSL-JSON (.json)',
      skippedCount: 0,
    };
  }

  // 5. Zotero RDF (.rdf) or EndNote/Mendeley XML (.xml)
  if (ext === 'rdf' || ext === 'xml' || /<rdf:RDF\b|<records\b/i.test(trimmed.slice(0, 600))) {
    const documents = parseZoteroRdfOrMendeleyXml(trimmed, refApp);
    if (documents.length === 0) {
      throw new Error(`Tidak ditemukan item referensi di XML/RDF "${file.name}".`);
    }
    return {
      documents,
      sourceApp: refApp,
      formatLabel: ext === 'rdf' ? 'Zotero RDF (.rdf)' : 'XML Referensi (.xml)',
      skippedCount: 0,
    };
  }

  // 6. Zotero / Mendeley CSV (.csv)
  if (ext === 'csv') {
    const documents = parseReferenceCsv(trimmed, refApp);
    if (documents.length === 0) {
      throw new Error(`Tidak ditemukan baris referensi berjudul/abstrak pada CSV "${file.name}".`);
    }
    return {
      documents,
      sourceApp: refApp,
      formatLabel: 'CSV Referensi (.csv)',
      skippedCount: 0,
    };
  }

  throw new Error(
    `Format "${file.name}" tidak dikenali. Gunakan ekspor Evernote (.enex), atau Zotero/Mendeley (.ris, .bib, .json, .rdf, .xml, .csv).`
  );
}
