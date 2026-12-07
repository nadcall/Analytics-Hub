export type AcademicSourceType = 'journal' | 'book' | 'proceeding';
export type AcademicPeriod = 'recent' | 'foundational';

export interface AcademicReference {
  id: string;
  title: string;
  authors: string[];
  year: number;
  sourceType: AcademicSourceType;
  venue: string;
  doi?: string;
  url: string;
  abstractSnippet?: string;
  period: AcademicPeriod;
  citedByCount?: number;
  apaCitation: string;
  provider: 'openalex' | 'crossref';
}

export interface LiteratureSearchInput {
  studyTitle?: string;
  studyProgram?: string;
  researchAspects?: string[];
  keywords?: string[];
  includeRecent?: boolean;
  includeFoundationalAndBooks?: boolean;
}

export interface LiteratureSearchResult {
  query: string;
  recentJournals: AcademicReference[];
  priorStudies: AcademicReference[];
  books: AcademicReference[];
  allReferences: AcademicReference[];
  fetchedAt: string;
}

interface OpenAlexAuthorship {
  author?: {
    display_name?: string;
  };
}

interface OpenAlexWork {
  id?: string;
  title?: string;
  display_name?: string;
  publication_year?: number;
  type?: string;
  cited_by_count?: number;
  doi?: string;
  primary_location?: {
    landing_page_url?: string;
    source?: {
      display_name?: string;
    };
  };
  authorships?: OpenAlexAuthorship[];
  abstract_inverted_index?: Record<string, number[]>;
}

interface CrossrefAuthor {
  given?: string;
  family?: string;
  name?: string;
}

interface CrossrefWork {
  DOI?: string;
  URL?: string;
  title?: string[];
  type?: string;
  publisher?: string;
  abstract?: string;
  'is-referenced-by-count'?: number;
  'container-title'?: string[];
  author?: CrossrefAuthor[];
  published?: {
    'date-parts'?: number[][];
  };
  'published-print'?: {
    'date-parts'?: number[][];
  };
  'published-online'?: {
    'date-parts'?: number[][];
  };
}

function stripXmlAndWhitespace(input: string): string {
  return input
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function reconstructOpenAlexAbstract(
  invertedIndex?: Record<string, number[]>,
  maxChars = 280
): string | undefined {
  if (!invertedIndex || typeof invertedIndex !== 'object') return undefined;
  const tokens: { pos: number; word: string }[] = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (typeof pos === 'number' && Number.isFinite(pos) && pos >= 0 && pos < 400) {
        tokens.push({ pos, word });
      }
    }
  }
  if (tokens.length === 0) return undefined;
  tokens.sort((a, b) => a.pos - b.pos);
  const full = stripXmlAndWhitespace(tokens.map((t) => t.word).join(' '));
  if (!full) return undefined;
  return full.length > maxChars ? `${full.slice(0, maxChars - 1).trim()}…` : full;
}

function normalizeHttpUrl(raw?: string, doiRaw?: string): string {
  const candidate = (raw ?? '').trim();
  if (/^https?:\/\//i.test(candidate)) {
    return candidate;
  }
  const cleanDoi = (doiRaw ?? '')
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
  if (cleanDoi) {
    return `https://doi.org/${cleanDoi}`;
  }
  return '';
}

function normalizeDoiString(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
  return cleaned || undefined;
}

function classifySourceType(rawType?: string): AcademicSourceType {
  const t = (rawType ?? '').trim().toLowerCase();
  if (
    t === 'book' ||
    t === 'book-chapter' ||
    t === 'monograph' ||
    t === 'edited-book' ||
    t === 'reference-book'
  ) {
    return 'book';
  }
  if (t.includes('proceeding') || t.includes('conference')) {
    return 'proceeding';
  }
  return 'journal';
}

export function formatAuthorsApa(authors: string[]): string {
  const clean = authors.map((a) => a.trim()).filter(Boolean);
  if (clean.length === 0) return 'Tim Peneliti';
  if (clean.length === 1) return clean[0];
  if (clean.length === 2) return `${clean[0]} & ${clean[1]}`;
  if (clean.length === 3) return `${clean[0]}, ${clean[1]}, & ${clean[2]}`;
  return `${clean[0]} et al.`;
}

export function formatApaReference(ref: {
  authors: string[];
  year: number;
  title: string;
  sourceType: AcademicSourceType;
  venue: string;
  url: string;
}): string {
  const authorText = formatAuthorsApa(ref.authors);
  const cleanTitle = ref.title.replace(/\.+$/, '').trim();
  const cleanVenue = ref.venue.replace(/\.+$/, '').trim();
  const linkPart = ref.url ? ` ${ref.url}` : '';
  if (ref.sourceType === 'book') {
    return `${authorText} (${ref.year}). *${cleanTitle}*. ${cleanVenue || 'Academic Press'}.${linkPart}`;
  }
  return `${authorText} (${ref.year}). ${cleanTitle}. *${cleanVenue || 'Jurnal Ilmiah'}*.${linkPart}`;
}

export function buildLiteratureSearchQueries(input: LiteratureSearchInput): {
  primaryQuery: string;
  bookQuery: string;
} {
  const stopWords = new Set([
    'analisis',
    'studi',
    'pengaruh',
    'hubungan',
    'penelitian',
    'kualitatif',
    'kuantitatif',
    'tentang',
    'pada',
    'dalam',
    'terhadap',
    'yang',
    'dan',
    'untuk',
    'dengan',
    'berbasis',
    'kasus',
    'pendekatan',
    'the',
    'and',
    'for',
    'with',
    'study',
    'analysis',
    'of',
    'in',
    'on',
  ]);

  const rawTokens = [
    input.studyTitle ?? '',
    input.studyProgram ?? '',
    ...(input.researchAspects ?? []).slice(0, 3),
    ...(input.keywords ?? []).slice(0, 4),
  ]
    .join(' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !stopWords.has(w.toLowerCase()));

  const uniqueTokens: string[] = [];
  const seen = new Set<string>();
  for (const tok of rawTokens) {
    const low = tok.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    uniqueTokens.push(tok);
    if (uniqueTokens.length >= 7) break;
  }

  const fallback =
    (input.studyProgram ?? '').trim() ||
    (input.studyTitle ?? '').trim() ||
    'qualitative research methodology';
  const primaryQuery = (uniqueTokens.join(' ') || fallback).slice(0, 160);

  const coreBookTerms = uniqueTokens.slice(0, 4).join(' ') || primaryQuery;
  const bookQuery = `${coreBookTerms}${input.studyProgram?.trim() ? ` ${input.studyProgram.trim()}` : ''}`.slice(
    0,
    160
  );

  return { primaryQuery, bookQuery };
}

async function safeFetchJson<T>(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs = 5000
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'AnalyticsHub-NothingByNad/1.0 (mailto:research@analyticshub.local)',
      },
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    return (await resp.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function mapOpenAlexWork(work: OpenAlexWork): AcademicReference | null {
  const title = stripXmlAndWhitespace(work.title || work.display_name || '');
  const year = Number(work.publication_year);
  if (!title || !Number.isFinite(year) || year < 1950 || year > 2027) return null;

  const doi = normalizeDoiString(work.doi);
  const url = normalizeHttpUrl(work.primary_location?.landing_page_url, work.doi) ||
    normalizeHttpUrl(work.id, work.doi);
  if (!url) return null;

  const authors = (work.authorships ?? [])
    .map((a) => a.author?.display_name?.trim() ?? '')
    .filter(Boolean)
    .slice(0, 5);
  const sourceType = classifySourceType(work.type);
  const venue =
    stripXmlAndWhitespace(work.primary_location?.source?.display_name || '') ||
    (sourceType === 'book' ? 'Monograf / Buku Akademik' : 'Jurnal Ilmiah Internasional');
  const abstractSnippet = reconstructOpenAlexAbstract(work.abstract_inverted_index);
  const period: AcademicPeriod = year >= 2021 ? 'recent' : 'foundational';

  const base = {
    id: `oa_${doi || title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20)}_${year}`,
    title,
    authors: authors.length > 0 ? authors : ['Tim Peneliti'],
    year,
    sourceType,
    venue,
    doi,
    url,
    abstractSnippet,
    period,
    citedByCount: typeof work.cited_by_count === 'number' ? work.cited_by_count : undefined,
    provider: 'openalex' as const,
  };
  return {
    ...base,
    apaCitation: formatApaReference(base),
  };
}

function mapCrossrefWork(item: CrossrefWork): AcademicReference | null {
  const title = stripXmlAndWhitespace(item.title?.[0] || '');
  const year = Number(
    item.published?.['date-parts']?.[0]?.[0] ??
      item['published-print']?.['date-parts']?.[0]?.[0] ??
      item['published-online']?.['date-parts']?.[0]?.[0]
  );
  if (!title || !Number.isFinite(year) || year < 1950 || year > 2027) return null;

  const doi = normalizeDoiString(item.DOI);
  const url = normalizeHttpUrl(item.URL, item.DOI);
  if (!url) return null;

  const authors = (item.author ?? [])
    .map((a) => {
      if (a.family && a.given) {
        const initials = a.given
          .split(/\s+/)
          .filter(Boolean)
          .map((p) => `${p[0].toUpperCase()}.`)
          .join(' ');
        return `${a.family}, ${initials}`;
      }
      return (a.family || a.name || '').trim();
    })
    .filter(Boolean)
    .slice(0, 5);

  const sourceType = classifySourceType(item.type);
  const venue =
    stripXmlAndWhitespace(item['container-title']?.[0] || item.publisher || '') ||
    (sourceType === 'book' ? 'Penerbit Akademik' : 'Jurnal Ilmiah');
  const abstractSnippet = item.abstract
    ? stripXmlAndWhitespace(item.abstract).slice(0, 280)
    : undefined;
  const period: AcademicPeriod = year >= 2021 ? 'recent' : 'foundational';

  const base = {
    id: `cr_${doi || title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20)}_${year}`,
    title,
    authors: authors.length > 0 ? authors : ['Tim Peneliti'],
    year,
    sourceType,
    venue,
    doi,
    url,
    abstractSnippet,
    period,
    citedByCount:
      typeof item['is-referenced-by-count'] === 'number'
        ? item['is-referenced-by-count']
        : undefined,
    provider: 'crossref' as const,
  };
  return {
    ...base,
    apaCitation: formatApaReference(base),
  };
}

function deduplicateReferences(items: AcademicReference[]): AcademicReference[] {
  const seenKeys = new Set<string>();
  const out: AcademicReference[] = [];
  for (const item of items) {
    const doiKey = item.doi ? `doi:${item.doi.toLowerCase()}` : '';
    const titleKey = `t:${item.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60)}`;
    if ((doiKey && seenKeys.has(doiKey)) || seenKeys.has(titleKey)) continue;
    if (doiKey) seenKeys.add(doiKey);
    seenKeys.add(titleKey);
    out.push(item);
  }
  return out;
}

/**
 * Fetches live scholarly literature from OpenAlex & Crossref over HTTPS:
 * 1) Recent empirical studies (2021-2026)
 * 2) Prior / foundational studies (<= 2020)
 * 3) Academic books, edited volumes & monographs
 */
export async function fetchScholarlyLiterature(
  input: LiteratureSearchInput,
  fetchImpl: typeof fetch = fetch
): Promise<LiteratureSearchResult> {
  const { primaryQuery, bookQuery } = buildLiteratureSearchQueries(input);
  const includeRecent = input.includeRecent !== false;
  const includeFoundational = input.includeFoundationalAndBooks !== false;

  const encPrimary = encodeURIComponent(primaryQuery);
  const encBooks = encodeURIComponent(bookQuery);

  const recentOpenAlexUrl = `https://api.openalex.org/works?search=${encPrimary}&filter=publication_year:2021-2026&sort=relevance_score:desc&per-page=7`;
  const priorOpenAlexUrl = `https://api.openalex.org/works?search=${encPrimary}&filter=publication_year:1995-2020&sort=cited_by_count:desc&per-page=6`;
  const booksOpenAlexUrl = `https://api.openalex.org/works?search=${encBooks}&filter=type:book|book-chapter|monograph,publication_year:1990-2026&sort=cited_by_count:desc&per-page=6`;
  const crossrefJournalUrl = `https://api.crossref.org/works?query=${encPrimary}&rows=7&select=DOI,URL,title,type,publisher,container-title,author,published,published-print,published-online,is-referenced-by-count,abstract`;

  const [oaRecent, oaPrior, oaBooks, crGeneral] = await Promise.all([
    includeRecent
      ? safeFetchJson<{ results?: OpenAlexWork[] }>(recentOpenAlexUrl, fetchImpl)
      : Promise.resolve(null),
    includeFoundational
      ? safeFetchJson<{ results?: OpenAlexWork[] }>(priorOpenAlexUrl, fetchImpl)
      : Promise.resolve(null),
    includeFoundational
      ? safeFetchJson<{ results?: OpenAlexWork[] }>(booksOpenAlexUrl, fetchImpl)
      : Promise.resolve(null),
    safeFetchJson<{ message?: { items?: CrossrefWork[] } }>(crossrefJournalUrl, fetchImpl),
  ]);

  const rawAll: AcademicReference[] = [];
  for (const w of oaRecent?.results ?? []) {
    const mapped = mapOpenAlexWork(w);
    if (mapped) rawAll.push(mapped);
  }
  for (const w of crGeneral?.message?.items ?? []) {
    const mapped = mapCrossrefWork(w);
    if (mapped) rawAll.push(mapped);
  }
  for (const w of oaPrior?.results ?? []) {
    const mapped = mapOpenAlexWork(w);
    if (mapped) rawAll.push(mapped);
  }
  for (const w of oaBooks?.results ?? []) {
    const mapped = mapOpenAlexWork(w);
    if (mapped) rawAll.push(mapped);
  }

  const deduped = deduplicateReferences(rawAll);

  const books = deduped.filter((r) => r.sourceType === 'book').slice(0, 5);
  const recentJournals = deduped
    .filter((r) => r.sourceType !== 'book' && r.year >= 2021)
    .slice(0, 6);
  const priorStudies = deduped
    .filter((r) => r.sourceType !== 'book' && r.year <= 2020)
    .sort((a, b) => (b.citedByCount ?? 0) - (a.citedByCount ?? 0))
    .slice(0, 5);

  const allReferences = deduplicateReferences([
    ...recentJournals,
    ...priorStudies,
    ...books,
  ]);

  return {
    query: primaryQuery,
    recentJournals,
    priorStudies,
    books,
    allReferences,
    fetchedAt: new Date().toISOString(),
  };
}

export function formatLiteraturePromptContext(result: LiteratureSearchResult): string {
  if (result.allReferences.length === 0) return '';

  const formatGroup = (label: string, list: AcademicReference[]) => {
    if (list.length === 0) return '';
    const rows = list.map((ref, idx) => {
      const abstractPart = ref.abstractSnippet ? `\n   Ringkasan temuan: ${ref.abstractSnippet}` : '';
      const citePart =
        typeof ref.citedByCount === 'number' && ref.citedByCount > 0
          ? ` | Sitasi: ${ref.citedByCount}`
          : '';
      return `${idx + 1}. ${ref.apaCitation} [${ref.sourceType === 'book' ? 'Buku/Bab Buku' : 'Artikel Jurnal'}${citePart}]${abstractPart}`;
    });
    return `### ${label}\n${rows.join('\n')}`;
  };

  return [
    `KATA KUNCI PENCARIAN LITERATUR: "${result.query}"`,
    formatGroup('A. Penelitian & Artikel Jurnal Terbaru (2021–2026)', result.recentJournals),
    formatGroup('B. Penelitian Terdahulu yang Relevan (≤ 2020)', result.priorStudies),
    formatGroup('C. Buku & Monograf Rujukan Teoretis', result.books),
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function buildLocalLiteratureMarkdownSection(
  result: LiteratureSearchResult,
  lang: 'id' | 'en' = 'id'
): string {
  if (result.allReferences.length === 0) return '';
  const sections: string[] = [];

  sections.push(
    lang === 'id'
      ? '### Kajian Literatur Pendukung: Penelitian Terbaru, Penelitian Terdahulu & Buku Rujukan'
      : '### Supporting Literature: Recent Studies, Prior Research & Academic Books'
  );
  sections.push(
    lang === 'id'
      ? `Berikut adalah referensi ilmiah terverifikasi yang ditelusuri secara langsung (kata kunci: *${result.query}*) untuk mendukung pembahasan empiris, komparasi temuan penelitian sebelumnya, dan landasan konseptual dari buku akademik:`
      : `Below are verified scholarly references retrieved for *${result.query}* covering recent studies, foundational prior research, and academic books:`
  );

  if (result.recentJournals.length > 0) {
    sections.push(
      lang === 'id'
        ? '#### Penelitian Terbaru (2021–2026)'
        : '#### Recent Empirical Studies (2021–2026)'
    );
    result.recentJournals.forEach((ref, idx) => {
      sections.push(
        `- ${idx + 1}. ${ref.apaCitation}${ref.abstractSnippet ? ` — *Fokus:* ${ref.abstractSnippet}` : ''}`
      );
    });
  }

  if (result.priorStudies.length > 0) {
    sections.push(
      lang === 'id'
        ? '#### Penelitian Sebelumnya yang Terkait (≤ 2020)'
        : '#### Related Prior Studies (≤ 2020)'
    );
    result.priorStudies.forEach((ref, idx) => {
      sections.push(
        `- ${idx + 1}. ${ref.apaCitation}${ref.abstractSnippet ? ` — *Fokus:* ${ref.abstractSnippet}` : ''}`
      );
    });
  }

  if (result.books.length > 0) {
    sections.push(
      lang === 'id'
        ? '#### Buku & Monograf Rujukan Akademik'
        : '#### Reference Books & Monographs'
    );
    result.books.forEach((ref, idx) => {
      sections.push(
        `- ${idx + 1}. ${ref.apaCitation}${ref.abstractSnippet ? ` — *Bahasan:* ${ref.abstractSnippet}` : ''}`
      );
    });
  }

  return sections.join('\n');
}
