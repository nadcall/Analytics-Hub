import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  exportQualitativeToQdcBytes,
  exportQualitativeToQdpxBytes,
  exportQualitativeToFullXlsxBytes,
  exportQualitativeToSpssSavBytes,
  parseSubtitleTranscriptText,
} from './interchangeExporters';
import { parseSpssSav } from './binaryParsers';
import type { QualitativeWorkspaceData } from '../types/project';

function createSampleQualitative(): QualitativeWorkspaceData {
  return {
    documents: [
      {
        id: 'doc_1',
        title: 'Wawancara R1 <Klinis>',
        sourceType: 'audio',
        content:
          '[00:05] Narasumber: Tekanan skripsi & tuntutan kerja membuat kualitas tidur terganggu.',
        createdAt: '2026-12-08T01:00:00.000Z',
        attributes: { participant: 'R1' },
      },
      {
        id: 'doc_2',
        title: 'Wawancara R2',
        sourceType: 'video',
        content: '[00:12] Narasumber: Dukungan teman sebaya membantu regulasi emosi.',
        createdAt: '2026-12-08T01:10:00.000Z',
        attributes: { participant: 'R2' },
      },
    ],
    documentGroups: [
      {
        id: 'grp_1',
        name: 'Mahasiswa S2',
        color: '#0F766E',
        description: 'Kelompok inti pascasarjana',
        documentIds: ['doc_1', 'doc_2'],
      },
    ],
    codes: [
      {
        id: 'c_parent',
        name: 'Stres Akademik',
        color: '#0F766E',
        parentId: null,
        definition: 'Beban tugas dan riset',
      },
      {
        id: 'c_child',
        name: 'Gangguan Tidur',
        color: '#B45309',
        parentId: 'c_parent',
        definition: 'Insomnia akibat tenggat waktu',
      },
      {
        id: 'c_support',
        name: 'Dukungan Sosial',
        color: '#4F46E5',
        parentId: null,
      },
    ],
    quotations: [
      {
        id: 'q_1',
        documentId: 'doc_1',
        startOffset: 20,
        endOffset: 84,
        exactText: 'Tekanan skripsi & tuntutan kerja membuat kualitas tidur terganggu',
        codeIds: ['c_parent', 'c_child'],
        comment: 'Konfirmasi gejala burnout fisik & emosional',
        createdAt: '2026-12-08T01:15:00.000Z',
      },
      {
        id: 'q_2',
        documentId: 'doc_2',
        startOffset: 20,
        endOffset: 70,
        exactText: 'Dukungan teman sebaya membantu regulasi emosi.',
        codeIds: ['c_support'],
        createdAt: '2026-12-08T01:16:00.000Z',
      },
    ],
    memos: [
      {
        id: 'm_1',
        title: 'Memo Teoretis Awal',
        content: 'Dukungan sebaya berperan sebagai penyangga stres.',
        linkedDocIds: ['doc_1', 'doc_2'],
        linkedCodeIds: ['c_parent', 'c_support'],
        linkedQuotationIds: ['q_1'],
        createdAt: '2026-12-08T01:20:00.000Z',
        updatedAt: '2026-12-08T01:20:00.000Z',
      },
    ],
    relations: [
      {
        id: 'r_1',
        sourceCodeId: 'c_support',
        targetCodeId: 'c_parent',
        relation: 'mitigates',
        reason: 'Interaksi suportif menurunkan kelelahan emosional',
        strength: 'high',
      },
    ],
  };
}

test('exportQualitativeToQdpxBytes produces strict Project.xsd-compliant REFI-QDA 1.0 ZIP for NVivo 12 Pro & ATLAS.ti', async () => {
  const qual = createSampleQualitative();
  const qdpxBytes = await exportQualitativeToQdpxBytes('Studi Burnout & Klinis', qual);

  const zip = await JSZip.loadAsync(qdpxBytes);
  const qdeFile = zip.file('project.qde');
  assert.ok(qdeFile, 'project.qde must exist inside .qdpx archive');

  const qdeXml = await qdeFile.async('string');
  assert.ok(qdeXml.includes('xmlns="urn:QDA-XML:project:1.0"'));
  assert.ok(qdeXml.includes('Studi Burnout &amp; Klinis'));
  assert.ok(qdeXml.includes('Wawancara R1 &lt;Klinis&gt;'));
  assert.ok(qdeXml.includes('<CodeBook>'));
  assert.ok(qdeXml.includes('name="Stres Akademik"'));
  assert.ok(qdeXml.includes('name="Gangguan Tidur"'));
  assert.ok(qdeXml.includes('<PlainTextSelection'));
  assert.ok(qdeXml.includes('<Coding'));
  assert.ok(qdeXml.includes('<Notes>'));
  assert.ok(qdeXml.includes('<Sets>'));
  assert.ok(qdeXml.includes('Mahasiswa S2'));
  assert.ok(qdeXml.includes('<Links>'));
  assert.ok(qdeXml.includes('name="mitigates"'));

  // ProjectType strict xs:sequence: Users -> CodeBook -> Sources -> Notes -> Links -> Sets
  const tagOrder = ['<Users>', '<CodeBook>', '<Sources>', '<Notes>', '<Links>', '<Sets>'].map(
    (tag) => qdeXml.indexOf(tag)
  );
  for (let i = 1; i < tagOrder.length; i++) {
    assert.ok(
      tagOrder[i] > tagOrder[i - 1],
      `Expected Project child sequence at index ${i} (${tagOrder.join(', ')})`
    );
  }

  // LinkType MUST NOT contain <Note>, only <NoteRef>
  const linkSection = qdeXml.slice(qdeXml.indexOf('<Links>'), qdeXml.indexOf('</Links>'));
  assert.ok(!linkSection.includes('<Note>'), '<Link> must never contain inline <Note>');
  assert.ok(linkSection.includes('<NoteRef targetGUID="'));

  // Note elements use plainTextPath="internal://..." (never mixed with <PlainTextContent>) and exist in sources/
  assert.ok(!qdeXml.includes('<PlainTextContent>'));
  const internalPaths = [...qdeXml.matchAll(/plainTextPath="internal:\/\/([^"]+)"/g)].map(
    (m) => m[1]
  );
  assert.ok(internalPaths.length >= 4, '2 document sources + memos/notes must be backed in sources/');
  for (const relPath of internalPaths) {
    assert.ok(zip.file(`sources/${relPath}`), `Missing sources/${relPath} in .qdpx archive`);
  }

  // Verify empty project omits empty CodeBook/Sources/Notes/Links/Sets cleanly
  const emptyBytes = await exportQualitativeToQdpxBytes('Proyek Kosong', {
    documents: [],
    codes: [],
    quotations: [],
    memos: [],
    relations: [],
  });
  const emptyZip = await JSZip.loadAsync(emptyBytes);
  const emptyQde = await emptyZip.file('project.qde')!.async('string');
  assert.ok(!emptyQde.includes('<CodeBook>'));
  assert.ok(!emptyQde.includes('<Sources>'));
  assert.ok(!emptyQde.includes('<Notes>'));
  assert.ok(!emptyQde.includes('<Links>'));
  assert.ok(!emptyQde.includes('<Sets>'));
});

test('exportQualitativeToQdcBytes produces valid REFI-QDA 1.0 Codebook XML (.qdc)', () => {
  const qual = createSampleQualitative();
  const xml = new TextDecoder().decode(exportQualitativeToQdcBytes(qual));
  assert.ok(xml.includes('xmlns="urn:QDA-XML:codebook:1.0"'));
  assert.ok(xml.includes('name="Stres Akademik"'));
  assert.ok(xml.includes('name="Gangguan Tidur"'));
  assert.ok(!xml.includes('<NoteRef'));
});

test('exportQualitativeToFullXlsxBytes builds all 6 analytical sheets cleanly', () => {
  const qual = createSampleQualitative();
  const xlsxBytes = exportQualitativeToFullXlsxBytes(qual);
  const wb = XLSX.read(xlsxBytes, { type: 'array' });

  assert.deepEqual(wb.SheetNames, [
    'Codebook',
    'Kutipan_Koding',
    'Matriks_Kode_Dokumen',
    'Matriks_CoOccurrence',
    'Relasi_Network',
    'Word_Count',
  ]);

  const codebookRows = XLSX.utils.sheet_to_json(wb.Sheets.Codebook) as Record<string, unknown>[];
  assert.equal(codebookRows.length, 3);
  const quoteRows = XLSX.utils.sheet_to_json(wb.Sheets.Kutipan_Koding) as Record<string, unknown>[];
  assert.equal(quoteRows.length, 2);
});

test('exportQualitativeToSpssSavBytes round-trips through parseSpssSav with document code frequencies', () => {
  const qual = createSampleQualitative();
  const savBytes = exportQualitativeToSpssSavBytes('Burnout', qual);
  const parsed = parseSpssSav(savBytes.buffer as ArrayBuffer);

  assert.equal(parsed.rows.length, 2);
  // Base 5 columns + 3 codebook theme columns
  assert.equal(parsed.variables.length, 8);
  assert.equal(parsed.rows[0][parsed.variables[4].name], 1); // total_quotes for doc_1
  assert.equal(parsed.rows[0][parsed.variables[5].name], 1); // c_parent count in doc_1
  assert.equal(parsed.rows[1][parsed.variables[5].name], 0); // c_parent count in doc_2
});

test('parseSubtitleTranscriptText converts .srt and .vtt into clean timestamped dialogue', () => {
  const srt = [
    '1',
    '00:00:02,500 --> 00:00:05,200',
    '<i>Pewawancara:</i> Bagaimana pengalaman Anda selama semester ini?',
    '',
    '2',
    '00:00:06,000 --> 00:00:10,500',
    'Narasumber: Beban tugas akhir cukup menguras energi.',
  ].join('\n');

  const out = parseSubtitleTranscriptText(srt);
  assert.ok(out.includes('[00:00:02] Pewawancara: Bagaimana pengalaman Anda selama semester ini?'));
  assert.ok(out.includes('[00:00:06] Narasumber: Beban tugas akhir cukup menguras energi.'));
  assert.ok(!out.includes('<i>'));
});

test('Case Classification attributes & group classifications export cleanly to .qdpx, .xlsx, and .sav', async () => {
  const qual = createSampleQualitative();
  qual.documents[0].attributes = {
    caseClassification: 'Mahasiswa S2',
    participant: 'Dina',
    role: 'Mahasiswa Akhir',
    location: 'Bandung',
    gender: 'Perempuan',
  };
  qual.documents[1].attributes = {
    caseClassification: 'Tenaga Pendidik',
    participant: 'Pak Budi',
    role: 'Dosen',
    location: 'Jakarta',
    gender: 'Laki-laki',
  };
  qual.documentGroups![0].classificationName = 'Status Akademik';

  const qdpxBytes = await exportQualitativeToQdpxBytes('Studi Kasus Klasifikasi', qual);
  const zip = await JSZip.loadAsync(qdpxBytes);
  const qdeXml = await zip.file('project.qde')!.async('string');
  assert.ok(qdeXml.includes('Klasifikasi: Status Akademik'));
  assert.ok(qdeXml.includes('Klasifikasi Kasus &amp; Atribut Dokumen'));

  const xlsxBytes = exportQualitativeToFullXlsxBytes(qual);
  const wb = XLSX.read(xlsxBytes, { type: 'array' });
  assert.ok(wb.SheetNames.includes('Klasifikasi_Kasus'));
  const caseSheet = XLSX.utils.sheet_to_json(wb.Sheets.Klasifikasi_Kasus) as Record<string, unknown>[];
  assert.equal(caseSheet.length, 2);
  assert.equal(caseSheet[0].Klasifikasi_Kasus, 'Mahasiswa S2');
  assert.equal(caseSheet[0].gender, 'Perempuan');

  const savBytes = exportQualitativeToSpssSavBytes('Kasus', qual);
  const parsed = parseSpssSav(savBytes.buffer as ArrayBuffer);
  // Base 5 + case_class, case_role, case_loc, attr_gender (4) + 3 codebook columns = 12
  assert.equal(parsed.variables.length, 12);
  const caseVar = parsed.variables.find((v) => v.label === 'Klasifikasi Kasus');
  const genderVar = parsed.variables.find((v) => v.label === 'Atribut Kasus: gender');
  assert.ok(caseVar && genderVar);
  assert.equal(parsed.rows[0][caseVar.name], 'Mahasiswa S2');
  assert.equal(parsed.rows[1][genderVar.name], 'Laki-laki');
});

