import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLiteratureSearchQueries,
  buildLocalLiteratureMarkdownSection,
  fetchScholarlyLiterature,
  formatApaReference,
  formatLiteraturePromptContext,
  reconstructOpenAlexAbstract,
} from './literatureSearch';
import { buildQualitativeGeminiRequest } from './geminiQualitativeSpec';

test('buildLiteratureSearchQueries extracts clean topical terms across title, prodi, aspects & codes', () => {
  const { primaryQuery, bookQuery } = buildLiteratureSearchQueries({
    studyTitle: 'Analisis Burnout Akademik Mahasiswa Magister',
    studyProgram: 'Psikologi Klinis',
    researchAspects: ['Regulasi Emosi', 'Beban Tugas'],
    keywords: ['Dukungan Sosial'],
  });
  assert.ok(primaryQuery.toLowerCase().includes('burnout'));
  assert.ok(primaryQuery.toLowerCase().includes('psikologi'));
  assert.ok(bookQuery.toLowerCase().includes('psikologi'));
});

test('reconstructOpenAlexAbstract rebuilds readable snippet in word order', () => {
  const snippet = reconstructOpenAlexAbstract({
    Academic: [0],
    burnout: [1],
    affects: [2],
    graduate: [3],
    wellbeing: [4],
  });
  assert.equal(snippet, 'Academic burnout affects graduate wellbeing');
});

test('fetchScholarlyLiterature aggregates recent journals (2021-2026), prior studies, and books with APA citations', async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('api.openalex.org') && url.includes('2021-2026')) {
      return new Response(
        JSON.stringify({
          results: [
            {
              id: 'https://openalex.org/W1',
              title: 'Graduate Student Burnout and Coping Dynamics',
              publication_year: 2024,
              type: 'article',
              cited_by_count: 18,
              doi: 'https://doi.org/10.1000/recent.2024',
              primary_location: {
                landing_page_url: 'https://doi.org/10.1000/recent.2024',
                source: { display_name: 'Journal of Higher Education Psychology' },
              },
              authorships: [{ author: { display_name: 'Sari, D. P.' } }],
              abstract_inverted_index: { Coping: [0], buffers: [1], 'burnout.': [2] },
            },
          ],
        }),
        { status: 200 }
      );
    }
    if (url.includes('api.openalex.org') && url.includes('1995-2020')) {
      return new Response(
        JSON.stringify({
          results: [
            {
              id: 'https://openalex.org/W2',
              title: 'Maslach Burnout Inventory Validation Study',
              publication_year: 2016,
              type: 'article',
              cited_by_count: 420,
              doi: 'https://doi.org/10.1000/prior.2016',
              primary_location: {
                landing_page_url: 'https://doi.org/10.1000/prior.2016',
                source: { display_name: 'Psychological Assessment' },
              },
              authorships: [
                { author: { display_name: 'Maslach, C.' } },
                { author: { display_name: 'Leiter, M. P.' } },
              ],
            },
          ],
        }),
        { status: 200 }
      );
    }
    if (url.includes('api.openalex.org') && url.includes('type:book')) {
      return new Response(
        JSON.stringify({
          results: [
            {
              id: 'https://openalex.org/W3',
              title: 'Handbook of Academic Stress and Resilience',
              publication_year: 2022,
              type: 'book',
              cited_by_count: 95,
              doi: 'https://doi.org/10.1000/book.2022',
              primary_location: {
                landing_page_url: 'https://doi.org/10.1000/book.2022',
                source: { display_name: 'Springer Academic Books' },
              },
              authorships: [{ author: { display_name: 'Schaufeli, W. B.' } }],
            },
          ],
        }),
        { status: 200 }
      );
    }
    return new Response(
      JSON.stringify({
        message: {
          items: [
            {
              DOI: '10.35760/psi.2023.1',
              URL: 'https://doi.org/10.35760/psi.2023.1',
              title: ['Burnout Akademik pada Mahasiswa Psikologi'],
              type: 'journal-article',
              'container-title': ['Jurnal Psikologi Indonesia'],
              author: [{ family: 'Pratama', given: 'Rizky' }],
              published: { 'date-parts': [[2023]] },
            },
          ],
        },
      }),
      { status: 200 }
    );
  };

  const result = await fetchScholarlyLiterature(
    {
      studyTitle: 'Burnout Mahasiswa S2',
      studyProgram: 'Psikologi Klinis',
      researchAspects: ['Regulasi Emosi'],
    },
    mockFetch
  );

  assert.equal(result.recentJournals.length, 2);
  assert.equal(result.priorStudies.length, 1);
  assert.equal(result.books.length, 1);
  assert.equal(result.allReferences.length, 4);

  const promptContext = formatLiteraturePromptContext(result);
  assert.ok(promptContext.includes('Sari, D. P. (2024)'));
  assert.ok(promptContext.includes('Maslach, C. & Leiter, M. P. (2016)'));
  assert.ok(promptContext.includes('Schaufeli, W. B. (2022)'));
  assert.ok(promptContext.includes('https://doi.org/10.35760/psi.2023.1'));

  const mdSection = buildLocalLiteratureMarkdownSection(result, 'id');
  assert.ok(mdSection.includes('Penelitian Terbaru (2021–2026)'));
  assert.ok(mdSection.includes('Penelitian Sebelumnya yang Terkait'));
  assert.ok(mdSection.includes('Buku & Monograf Rujukan Akademik'));

  // Ensure write_full_report injects verified literatureContext cleanly
  const built = buildQualitativeGeminiRequest({
    action: 'write_full_report',
    studyTitle: 'Burnout Mahasiswa S2',
    studyProgram: 'Psikologi Klinis',
    includeRecentResearch: true,
    literatureContext: promptContext,
  });
  assert.ok(built.request?.contents.includes('REFERENSI ILMIAH TERVERIFIKASI DARI INTERNET'));
  assert.ok(built.request?.contents.includes('Maslach, C. & Leiter, M. P. (2016)'));
  assert.ok(built.request?.contents.includes('Daftar Pustaka'));
});

test('formatApaReference formats journal and book references properly', () => {
  const j = formatApaReference({
    authors: ['Dewi, A.', 'Putra, B.'],
    year: 2025,
    title: 'Regulasi Emosi Mahasiswa',
    sourceType: 'journal',
    venue: 'Jurnal Psikologi Nusantara',
    url: 'https://doi.org/10.1234/jpn.2025',
  });
  assert.ok(j.includes('Dewi, A. & Putra, B. (2025). Regulasi Emosi Mahasiswa. *Jurnal Psikologi Nusantara*.'));

  const b = formatApaReference({
    authors: ['Creswell, J. W.'],
    year: 2018,
    title: 'Qualitative Inquiry and Research Design',
    sourceType: 'book',
    venue: 'SAGE Publications',
    url: 'https://doi.org/10.1234/sage.2018',
  });
  assert.ok(b.includes('Creswell, J. W. (2018). *Qualitative Inquiry and Research Design*. SAGE Publications.'));
});
