import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { QualitativeWorkspaceData } from '../types/project';
import {
  base64ToUint8,
  buildCodeStatsSummaryForAi,
  buildLocalResearchReportDraft,
  computeAutoNetworkLayout,
  computeCodeByDocumentMatrix,
  computeCodeByGroupMatrix,
  computeCodeCoOccurrence,
  computeCodeFrequencies,
  computeCodePairLinkage,
  computeWordFrequencies,
  computeWordStats,
  detectSpeakersInTranscript,
  exportCodebookToXlsxBytes,
  exportQualitativeToDocxBytes,
  exportResearchReportToDocxBytes,
  findSpeakerUtteranceSpans,
  inferLocalCaseClassifications,
  inferLocalCodeRelations,
  applyAiCaseClassificationToQualitative,
  packWordCloudLayout,
  parseCodebookEntries,
  uint8ToBase64,
} from './qualitativeUtils';
import { migrateNadProject } from './nadFormat';

const sampleQual: QualitativeWorkspaceData = {
  documents: [
    {
      id: 'doc1',
      title: 'Wawancara Narasumber 01 (Ibu Sari)',
      sourceType: 'interview',
      content:
        'Pewawancara: Bagaimana pengalaman akses layanan kesehatan?\nIbu Sari: Antrean panjang dan biaya transportasi cukup memberatkan keluarga kami, meski petugas puskesmas sangat ramah.',
      createdAt: '2026-10-01T09:00:00.000Z',
      attributes: { participant: 'Ibu Sari', role: 'Warga', location: 'Bandung' },
    },
  ],
  codes: [
    { id: 'c1', name: 'Hambatan Biaya', color: '#0F766E', parentId: null, definition: 'Kendala finansial & transport' },
    { id: 'c2', name: 'Kualitas Layanan', color: '#D97706', parentId: null, definition: 'Sikap dan respons petugas' },
  ],
  quotations: [
    {
      id: 'q1',
      documentId: 'doc1',
      startOffset: 60,
      endOffset: 130,
      exactText: 'Antrean panjang dan biaya transportasi cukup memberatkan keluarga kami',
      codeIds: ['c1', 'c2'],
      comment: 'Co-occurring issue between access barrier and service quality',
      createdAt: '2026-10-01T09:05:00.000Z',
    },
    {
      id: 'q2',
      documentId: 'doc1',
      startOffset: 138,
      endOffset: 168,
      exactText: 'petugas puskesmas sangat ramah',
      codeIds: ['c2'],
      createdAt: '2026-10-01T09:06:00.000Z',
    },
  ],
  memos: [
    {
      id: 'm1',
      title: 'Memo Awal Wawancara 01',
      content: 'Terdapat kontras antara biaya transportasi tinggi dan keramahan petugas.',
      linkedDocIds: ['doc1'],
      linkedCodeIds: ['c1', 'c2'],
      linkedQuotationIds: ['q1'],
      createdAt: '2026-10-01T09:10:00.000Z',
      updatedAt: '2026-10-01T09:10:00.000Z',
    },
  ],
  relations: [
    {
      id: 'r1',
      sourceCodeId: 'c1',
      targetCodeId: 'c2',
      relation: 'contradicts',
      reason: 'Kendala biaya tetap muncul meskipun layanan petugas ramah.',
      strength: 'high',
    },
  ],
};

test('computeCodeFrequencies & computeCodeCoOccurrence calculate accurate counts', () => {
  const freqs = computeCodeFrequencies(sampleQual);
  assert.equal(freqs[0].code.id, 'c2');
  assert.equal(freqs[0].count, 2);
  assert.equal(freqs[1].code.id, 'c1');
  assert.equal(freqs[1].count, 1);

  const co = computeCodeCoOccurrence(sampleQual);
  assert.equal(co.codes.length, 2);
  assert.equal(co.matrix[0][1], 1);
  assert.equal(co.matrix[1][0], 1);
});

test('computeCodeByGroupMatrix, computeCodeByDocumentMatrix, computeCodePairLinkage & migration work accurately', () => {
  const groupedQual: QualitativeWorkspaceData = {
    documents: [
      ...sampleQual.documents,
      {
        id: 'doc2',
        title: 'Wawancara Narasumber 02 (Pak Budi)',
        sourceType: 'interview',
        content: 'Pak Budi: Biaya transportasi sangat mahal dan jadwal puskesmas bentrok kerja.',
        createdAt: '2026-10-02T09:00:00.000Z',
        attributes: { participant: 'Pak Budi' },
      },
    ],
    documentGroups: [
      { id: 'g_p', name: 'Perempuan', color: '#DB2777', documentIds: ['doc1'] },
      { id: 'g_l', name: 'Laki-laki', color: '#2563EB', documentIds: ['doc2'] },
    ],
    codes: sampleQual.codes,
    quotations: [
      ...sampleQual.quotations,
      {
        id: 'q3',
        documentId: 'doc2',
        startOffset: 10,
        endOffset: 45,
        exactText: 'Biaya transportasi sangat mahal',
        codeIds: ['c1'],
        createdAt: '2026-10-02T09:05:00.000Z',
      },
    ],
    memos: sampleQual.memos,
    relations: sampleQual.relations,
  };

  const grpMatrix = computeCodeByGroupMatrix(groupedQual);
  assert.equal(grpMatrix.groups.length, 2);
  const c1Row = grpMatrix.rows.find((r) => r.code.id === 'c1');
  assert.ok(c1Row);
  assert.deepEqual(c1Row?.countsByGroup, [1, 1]);
  assert.deepEqual(c1Row?.rowPctsByGroup, [50, 50]);

  const docMatrix = computeCodeByDocumentMatrix(groupedQual);
  assert.equal(docMatrix.documents.length, 2);
  assert.deepEqual(docMatrix.totalsByDoc, [3, 1]);

  const linkage = computeCodePairLinkage(groupedQual, 'c1', 'c2');
  assert.ok(linkage);
  assert.equal(linkage?.coOccurrenceQuotes.length, 1);
  assert.equal(linkage?.sharedDocuments.length, 1);
  assert.equal(linkage?.jaccardPct, 33.3);
  assert.equal(linkage?.existingRelations.length, 1);

  const statsStr = buildCodeStatsSummaryForAi(groupedQual);
  assert.ok(statsStr.includes('Perempuan: 1'));
  assert.ok(statsStr.includes('Laki-laki: 1'));

  const migrated = migrateNadProject({ qualitative: groupedQual });
  assert.equal(migrated.qualitative.documentGroups?.length, 2);
  assert.equal(migrated.qualitative.documentGroups?.[0].name, 'Perempuan');
});

test('computeWordFrequencies and computeWordStats filter stopwords and calculate percentages', () => {
  const words = computeWordFrequencies(sampleQual, 30);
  assert.ok(words.length > 0);
  assert.ok(!words.some((w) => w.word === 'dan' || w.word === 'pewawancara'));
  assert.ok(words.some((w) => w.word === 'puskesmas'));

  const stats = computeWordStats(sampleQual, 50);
  assert.ok(stats.totalTokens > 0);
  assert.ok(stats.uniqueTokens >= stats.items.length);
  assert.ok(stats.items.every((i) => i.percentage > 0 && i.percentage <= 100));
});

test('exportCodebookToXlsxBytes and parseCodebookEntries roundtrip hierarchical codes', async () => {
  const xlsxBytes = exportCodebookToXlsxBytes(sampleQual);
  assert.ok(xlsxBytes.length > 100);
  const xlsxZip = await JSZip.loadAsync(xlsxBytes);
  assert.ok(xlsxZip.file('[Content_Types].xml'));

  // Import exported XLSX into fresh codebook
  const importedXlsx = parseCodebookEntries('codebook.xlsx', xlsxBytes.buffer as ArrayBuffer, []);
  assert.equal(importedXlsx.codes.length, 2);
  assert.ok(importedXlsx.codes.some((c) => c.name === 'Hambatan Biaya'));

  // Import CSV with Parent_Code hierarchy
  const csv = [
    'Code,Parent_Code,Color,Definition',
    'Biaya Transport,Faktor Ekonomi,#DC2626,Ongkos menuju fasilitas',
    'Kepercayaan Sosial,Faktor Budaya,#0F766E,Keyakinan pada komunitas',
  ].join('\n');
  const importedCsv = parseCodebookEntries('codebook.csv', csv, []);
  const parentEcon = importedCsv.codes.find((c) => c.name === 'Faktor Ekonomi');
  const childTrans = importedCsv.codes.find((c) => c.name === 'Biaya Transport');
  assert.ok(parentEcon);
  assert.ok(childTrans);
  assert.equal(childTrans?.parentId, parentEcon?.id);

  // Base64 roundtrip check
  const sampleBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52]);
  assert.deepEqual(base64ToUint8(uint8ToBase64(sampleBytes)), sampleBytes);

  const docxBytes = await exportQualitativeToDocxBytes('Riset Kesehatan', sampleQual);
  assert.ok(docxBytes.length > 100);
  const docxZip = await JSZip.loadAsync(docxBytes);
  const docXml = await docxZip.file('word/document.xml')?.async('string');
  assert.ok(docXml && docXml.includes('Hambatan Biaya'));
  assert.ok(docXml && docXml.includes('petugas puskesmas sangat ramah'));
});

test('computeAutoNetworkLayout and inferLocalCodeRelations generate valid positions and logical links', () => {
  const hierCodes = [
    { id: 'p1', name: 'Kendala Layanan', color: '#0F766E', parentId: null },
    { id: 'c1', name: 'Hambatan Akses Infrastruktur', color: '#0F766E', parentId: 'p1' },
    { id: 'c3', name: 'Kendala Logistik Medis', color: '#8B5CF6', parentId: 'p1' },
    { id: 'p2', name: 'Dukungan Komunitas', color: '#2563EB', parentId: null },
    { id: 'c2', name: 'Inisiatif Kader', color: '#DC2626', parentId: 'p2' },
  ];
  const layout = computeAutoNetworkLayout(hierCodes);
  assert.equal(Object.keys(layout).length, 5);
  const pts = Object.values(layout);
  for (const pos of pts) {
    assert.ok(pos.x >= 80 && pos.x <= 560);
    assert.ok(pos.y >= 30 && pos.y <= 350);
  }
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const overlaps = Math.abs(pts[i].x - pts[j].x) < 164 && Math.abs(pts[i].y - pts[j].y) < 48;
      assert.equal(overlaps, false, `Nodes ${i} and ${j} overlap: ${JSON.stringify(pts[i])} vs ${JSON.stringify(pts[j])}`);
    }
  }

  const qualWithHierarchy: QualitativeWorkspaceData = {
    ...sampleQual,
    codes: hierCodes,
    relations: [],
  };
  const inferred = inferLocalCodeRelations(qualWithHierarchy);
  assert.ok(inferred.addedCount >= 2);
  assert.ok(inferred.relations.some((r) => r.relation === 'is_part_of' && r.sourceCodeId === 'c1' && r.targetCodeId === 'p1'));
  assert.ok(inferred.relations.some((r) => r.relation !== 'is_part_of' && Boolean(r.reason)));

  // Verify mitigation logic: supportive factor + barrier without tension comment -> mitigates
  const calmQual: QualitativeWorkspaceData = {
    documents: sampleQual.documents,
    codes: [
      { id: 's1', name: 'Dukungan Kader Posyandu', color: '#059669', parentId: null },
      { id: 'b1', name: 'Hambatan Biaya Transport', color: '#DC2626', parentId: null },
    ],
    quotations: [
      {
        id: 'q_calm',
        documentId: 'doc1',
        startOffset: 0,
        endOffset: 20,
        exactText: 'Kader membantu warga',
        codeIds: ['s1', 'b1'],
        createdAt: '2026-10-01T00:00:00.000Z',
      },
    ],
    memos: [],
    relations: [],
  };
  const calmInferred = inferLocalCodeRelations(calmQual);
  assert.ok(
    calmInferred.relations.some(
      (r) => r.relation === 'mitigates' && r.sourceCodeId === 's1' && r.targetCodeId === 'b1'
    )
  );

  // Verify relation-aware wide layout places source -> target left-to-right without overlaps
  const wideLayout = computeAutoNetworkLayout(
    hierCodes,
    inferred.relations,
    { width: 1280, height: 820, paddingX: 120, paddingY: 70 }
  );
  assert.equal(Object.keys(wideLayout).length, 5);
  const widePts = Object.values(wideLayout);
  for (let i = 0; i < widePts.length; i++) {
    assert.ok(widePts[i].x >= 110 && widePts[i].x <= 1170);
    assert.ok(widePts[i].y >= 60 && widePts[i].y <= 760);
    for (let j = i + 1; j < widePts.length; j++) {
      const overlaps =
        Math.abs(widePts[i].x - widePts[j].x) < 190 &&
        Math.abs(widePts[i].y - widePts[j].y) < 68;
      assert.equal(overlaps, false, `Wide layout nodes overlap: ${i} vs ${j}`);
    }
  }
});

test('buildLocalResearchReportDraft and exportResearchReportToDocxBytes include word count, matrices & causal relations', async () => {
  const qualWithGroup: QualitativeWorkspaceData = {
    ...sampleQual,
    documentGroups: [
      { id: 'g1', name: 'Perempuan', color: '#DB2777', documentIds: ['doc1'] },
    ],
  };
  const draft = buildLocalResearchReportDraft(
    {
      manifest: {
        formatVersion: '1.0.0',
        app: 'AnalyticsHub',
        brand: 'nothing. by nad',
        projectId: 'p_rep',
        projectType: 'qualitative',
        name: 'Studi Akses Puskesmas Pedesaan',
        description: 'Eksplorasi hambatan akses kesehatan.',
        author: 'Peneliti',
        createdAt: '2026-10-01T00:00:00.000Z',
        updatedAt: '2026-10-01T00:00:00.000Z',
        encrypted: false,
      },
      variables: [],
      rows: [],
      analyses: [],
      qualitative: qualWithGroup,
      scripts: [],
      reports: [],
    },
    'id',
    {
      degreeLevel: 'tesis',
      studyProgram: 'Kesehatan Masyarakat',
      researchAspects: ['Akses Transportasi', 'Peran Tenaga Kesehatan'],
    }
  );
  assert.ok(draft.includes('BAB IV'));
  assert.ok(draft.includes('HASIL PENELITIAN DAN PEMBAHASAN'));
  assert.ok(draft.includes('Kesehatan Masyarakat'));
  assert.ok(draft.includes('Tesis (S2)'));
  assert.ok(draft.includes('Akses Transportasi'));
  assert.ok(draft.includes('Studi Akses Puskesmas Pedesaan'));
  assert.ok(draft.includes('Analisis Frekuensi Kata (Word Count)'));
  assert.ok(draft.includes('puskesmas'));
  assert.ok(draft.includes('Matriks Kode × Grup Dokumen'));
  assert.ok(draft.includes('Perempuan'));
  assert.ok(draft.includes('Matriks Ko-okurensi Antar-Kode'));
  assert.ok(draft.includes('Model Konseptual & Logika Hubungan Antar-Tema'));
  assert.ok(draft.includes('Kendala biaya tetap muncul meskipun layanan petugas ramah.'));

  const docxBytes = await exportResearchReportToDocxBytes('Studi Akses', draft, {
    subtitle: 'Tesis (S2) · Program Studi Kesehatan Masyarakat',
    metadataLine: '3 dokumen · 2 kode · nothing. by nad',
  });
  const zip = await JSZip.loadAsync(docxBytes);
  assert.equal(zip.file('title.txt'), null, 'must not contain non-standard title.txt');
  assert.ok(zip.file('word/styles.xml'), 'word/styles.xml must exist');
  assert.ok(zip.file('docProps/core.xml'), 'docProps/core.xml must exist');
  assert.ok(zip.file('word/_rels/document.xml.rels'), 'word/_rels/document.xml.rels must exist');

  const xml = await zip.file('word/document.xml')?.async('string');
  assert.ok(xml && xml.includes('Studi Akses Puskesmas Pedesaan'));
  assert.ok(xml && xml.includes('Tesis (S2)'));
  assert.ok(xml && xml.includes('<w:tbl>'));
  assert.ok(xml && xml.includes('<w:tblGrid>'));
  assert.ok(xml && xml.includes('<w:tblHeader/>'));

  // Inline bold & italic formatting + PNG visual embedding test
  const fakePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
  const richDocxBytes = await exportResearchReportToDocxBytes(
    'Laporan Rich',
    '## Ringkasan\n\nTemuan **penting sekali** dan *catatan khusus* serta `kode_tema` [Sumber](https://example.org).\n\n> Kutipan utama *penelitian*.',
    {
      embeddedImages: [
        {
          id: 'word_count_chart',
          title: 'Gambar 1. Grafik Word Count',
          pngBytes: fakePng,
          widthPx: 760,
          heightPx: 420,
          caption: 'Keterangan gambar uji.',
        },
      ],
    }
  );
  const richZip = await JSZip.loadAsync(richDocxBytes);
  const richDocXml = await richZip.file('word/document.xml')?.async('string');
  const richRelsXml = await richZip.file('word/_rels/document.xml.rels')?.async('string');
  const richContentTypes = await richZip.file('[Content_Types].xml')?.async('string');

  assert.ok(richZip.file('word/media/chart_1.png'), 'embedded PNG media file must exist');
  assert.ok(richContentTypes && richContentTypes.includes('Extension="png"'));
  assert.ok(richRelsXml && richRelsXml.includes('media/chart_1.png'));
  assert.ok(richDocXml && richDocXml.includes('<w:drawing>'));
  assert.ok(richDocXml && richDocXml.includes('<w:b/>'));
  assert.ok(richDocXml && richDocXml.includes('<w:i/>'));
  assert.ok(richDocXml && !richDocXml.includes('**penting sekali**'));
  assert.ok(richDocXml && richDocXml.includes('Sumber (https://example.org)'));
});

test('packWordCloudLayout packs words inside rectangular box with zero overlaps', () => {
  const sampleWords = [
    'kesehatan', 'puskesmas', 'kader', 'posyandu', 'kepercayaan', 'transportasi',
    'biaya', 'keluarga', 'antrean', 'petugas', 'komunitas', 'sosial', 'edukasi',
    'layanan', 'masyarakat', 'vaksinasi', 'nutrisi', 'bidan', 'akses', 'jarak',
  ].map((word, idx) => ({
    word,
    count: 25 - idx,
    percentage: (25 - idx) * 0.8,
  }));

  const W = 640;
  const H = 460;
  const packed = packWordCloudLayout(sampleWords, W, H);
  assert.equal(packed.length, sampleWords.length);

  for (const node of packed) {
    assert.ok(node.x - node.boxWidth / 2 >= 0, `${node.word} clips left`);
    assert.ok(node.x + node.boxWidth / 2 <= W, `${node.word} clips right`);
    assert.ok(node.y - node.boxHeight / 2 >= 0, `${node.word} clips top`);
    assert.ok(node.y + node.boxHeight / 2 <= H, `${node.word} clips bottom`);
  }

  for (let i = 0; i < packed.length; i++) {
    for (let j = i + 1; j < packed.length; j++) {
      const a = packed[i];
      const b = packed[j];
      const overlaps =
        Math.abs(a.x - b.x) < (a.boxWidth + b.boxWidth) / 2 &&
        Math.abs(a.y - b.y) < (a.boxHeight + b.boxHeight) / 2;
      assert.equal(overlaps, false, `Word boxes overlap: ${a.word} vs ${b.word}`);
    }
  }
});

test('detectSpeakersInTranscript and findSpeakerUtteranceSpans match multi-turn and multi-line speaker blocks with exact offsets', () => {
  const transcript = [
    'Pembawa Acara: Selamat pagi Bapak Ibu sekalian, bagaimana akses layanan?',
    'Kami ingin mendengar pengalaman langsung di lapangan.',
    '',
    'Ibu Sari: Antrean di pagi hari sering penuh.',
    'Pembawa Acara - Baik terima kasih Ibu Sari, bagaimana dengan Pak Budi?',
    '[Pembicara 2]: Biaya transportasi masih berat bagi warga.',
    'Terutama saat musim hujan.',
  ].join('\n');

  const detected = detectSpeakersInTranscript(transcript);
  assert.equal(detected.length, 3);
  const host = detected.find((d) => d.name.toLowerCase() === 'pembawa acara');
  const sari = detected.find((d) => d.name.toLowerCase() === 'ibu sari');
  const spk2 = detected.find((d) => d.name.toLowerCase() === 'pembicara 2');
  assert.equal(host?.turnCount, 2);
  assert.equal(sari?.turnCount, 1);
  assert.equal(spk2?.turnCount, 1);

  const hostSpans = findSpeakerUtteranceSpans(transcript, 'pembawa acara');
  assert.equal(hostSpans.length, 2);
  for (const sp of hostSpans) {
    assert.equal(transcript.slice(sp.startOffset, sp.endOffset), sp.exactText);
  }
  assert.ok(hostSpans[0].exactText.includes('Kami ingin mendengar pengalaman langsung'));
  assert.ok(hostSpans[1].exactText.startsWith('Pembawa Acara - Baik terima kasih'));

  const spk2BodyOnly = findSpeakerUtteranceSpans(transcript, 'Pembicara 2', {
    includeSpeakerPrefix: false,
  });
  assert.equal(spk2BodyOnly.length, 1);
  assert.equal(
    transcript.slice(spk2BodyOnly[0].startOffset, spk2BodyOnly[0].endOffset),
    spk2BodyOnly[0].exactText
  );
  assert.ok(spk2BodyOnly[0].exactText.startsWith('Biaya transportasi masih berat'));
  assert.ok(spk2BodyOnly[0].exactText.endsWith('musim hujan.'));
});

test('inferLocalCodeRelations caps dense graphs and respects focusTerms without spaghetti edges', () => {
  const manyCodes = Array.from({ length: 16 }, (_, idx) => ({
    id: `mc_${idx}`,
    name: idx < 4 ? `Regulasi Emosi ${idx}` : `Topik Lain ${idx}`,
    color: '#0F766E',
    parentId: null,
    definition: idx < 4 ? 'Strategi psikologis mengatasi stres' : 'Topik terpisah',
  }));
  const multiQuotes = manyCodes.map((c, idx) => ({
    id: `mq_${idx}`,
    documentId: 'doc1',
    startOffset: idx * 2,
    endOffset: idx * 2 + 1,
    exactText: `Kutipan ${idx}`,
    codeIds: idx < 6 ? [c.id, manyCodes[(idx + 1) % 6].id] : [c.id],
    createdAt: '2026-10-01T00:00:00.000Z',
  }));

  const denseRes = inferLocalCodeRelations(
    {
      documents: sampleQual.documents,
      codes: manyCodes,
      quotations: multiQuotes,
      memos: [],
      relations: [],
    },
    { maxCrossRelations: 8, maxDegreePerCode: 3 }
  );
  assert.ok(denseRes.relations.length <= 8, `Expected <= 8 relations, got ${denseRes.relations.length}`);

  const focusedRes = inferLocalCodeRelations(
    {
      documents: sampleQual.documents,
      codes: manyCodes,
      quotations: multiQuotes,
      memos: [],
      relations: [],
    },
    { focusTerms: ['regulasi', 'psikologis'], maxCrossRelations: 8 }
  );
  assert.ok(focusedRes.relations.length > 0);
  for (const r of focusedRes.relations) {
    assert.ok(
      r.sourceCodeId.startsWith('mc_0') ||
        r.sourceCodeId.startsWith('mc_1') ||
        r.sourceCodeId.startsWith('mc_2') ||
        r.sourceCodeId.startsWith('mc_3') ||
        r.targetCodeId.startsWith('mc_0') ||
        r.targetCodeId.startsWith('mc_1') ||
        r.targetCodeId.startsWith('mc_2') ||
        r.targetCodeId.startsWith('mc_3')
    );
  }
});

test('inferLocalCaseClassifications & applyAiCaseClassificationToQualitative auto-classify documents and groups cleanly', () => {
  const rawQual: QualitativeWorkspaceData = {
    documents: [
      {
        id: 'd_a',
        title: 'Wawancara Mahasiswa 01',
        sourceType: 'interview',
        content: 'Narasumber: Dina\nPeran: Mahasiswa S2\nLokasi: Bandung\nJenis Kelamin: Perempuan\nSemester: 4\nSaya mengalami stres tesis.',
        createdAt: '2026-12-08T01:00:00.000Z',
        attributes: {},
      },
      {
        id: 'd_b',
        title: 'Wawancara Dosen Pembimbing',
        sourceType: 'interview',
        content: 'Narasumber: Dr. Hendra\nPeran: Tenaga Pendidik\nLokasi: Jakarta\nMahasiswa perlu dukungan regulasi emosi.',
        createdAt: '2026-12-08T01:05:00.000Z',
        attributes: {},
      },
    ],
    documentGroups: [],
    codes: [],
    quotations: [],
    memos: [],
    relations: [],
  };

  const localRes = inferLocalCaseClassifications(rawQual);
  assert.equal(localRes.cases?.length, 2);
  assert.equal(localRes.cases?.[0].caseClassification, 'Mahasiswa S2');
  assert.equal(localRes.cases?.[0].participant, 'Dina');
  assert.equal(localRes.cases?.[0].location, 'Bandung');
  assert.equal(localRes.groups?.length, 2);

  const merged = applyAiCaseClassificationToQualitative(rawQual, {
    cases: [
      {
        documentTitle: 'Wawancara Mahasiswa 01',
        caseClassification: 'Mahasiswa Pascasarjana',
        participant: 'Dina (Mhs 01)',
        role: 'Mahasiswa S2',
        location: 'Bandung',
        attributes: [{ key: 'gender', value: 'Perempuan' }],
      },
      {
        documentTitle: 'Wawancara Dosen Pembimbing',
        caseClassification: 'Dosen Pembimbing',
        participant: 'Dr. Hendra',
        role: 'Dosen',
        location: 'Jakarta',
        attributes: [{ key: 'gender', value: 'Laki-laki' }],
      },
    ],
    groups: [
      {
        groupName: 'Perempuan',
        classificationName: 'Jenis Kelamin',
        color: '#BE123C',
        documentTitles: ['Wawancara Mahasiswa 01'],
      },
      {
        groupName: 'Laki-laki',
        classificationName: 'Jenis Kelamin',
        color: '#0F766E',
        documentTitles: ['Wawancara Dosen Pembimbing'],
      },
    ],
  });

  assert.equal(merged.classifiedCount, 2);
  assert.equal(merged.groupsCount, 2);
  assert.equal(merged.nextQualitative.documents[0].attributes.caseClassification, 'Mahasiswa Pascasarjana');
  assert.equal(merged.nextQualitative.documents[0].attributes.gender, 'Perempuan');
  assert.equal(merged.nextQualitative.documentGroups?.length, 2);
  assert.equal(merged.nextQualitative.documentGroups?.[0].classificationName, 'Jenis Kelamin');
  assert.deepEqual(merged.nextQualitative.documentGroups?.[0].documentIds, ['d_a']);
});

