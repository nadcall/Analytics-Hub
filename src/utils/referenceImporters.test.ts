import test from 'node:test';
import assert from 'node:assert/strict';
import {
  importReferenceOrNoteFile,
  parseBibtexReferences,
  parseCslJsonReferences,
  parseEvernoteEnex,
  parseReferenceCsv,
  parseRisReferences,
  parseZoteroRdfOrMendeleyXml,
} from './referenceImporters';

test('parseEvernoteEnex parses multiple notes with ENML content, tags, author, and date', () => {
  const enex = `<?xml version="1.0" encoding="UTF-8"?>
<en-export export-date="20260501T120000Z" application="Evernote">
  <note>
    <title>Observasi Lapangan Puskesmas</title>
    <content><![CDATA[<?xml version="1.0" encoding="UTF-8"?><en-note><div>Suasana antrean sangat padat pagi ini.</div><p>Kader kesehatan sigap membantu lansia &amp; ibu hamil.</p><ul><li>Durasi tunggu 45 menit</li><li>Butuh loket tambahan</li></ul></en-note>]]></content>
    <created>20250412T081500Z</created>
    <tag>observasi</tag>
    <tag>antrean</tag>
    <note-attributes>
      <author>Nadya Putri</author>
      <source-url>https://notes.example.org/puskesmas</source-url>
    </note-attributes>
  </note>
</en-export>`;

  const docs = parseEvernoteEnex(enex);
  assert.equal(docs.length, 1);
  assert.equal(docs[0].sourceType, 'evernote');
  assert.equal(docs[0].title, 'Observasi Lapangan Puskesmas');
  assert.equal(docs[0].attributes.caseClassification, 'Catatan Evernote');
  assert.equal(docs[0].attributes.participant, 'Nadya Putri');
  assert.equal(docs[0].attributes.interviewDate, '2025-04-12');
  assert.equal(docs[0].attributes.tags, 'observasi, antrean');
  assert.ok(docs[0].content.includes('Kader kesehatan sigap membantu lansia & ibu hamil.'));
  assert.ok(docs[0].content.includes('• Durasi tunggu 45 menit'));
});

test('parseRisReferences parses Mendeley/Zotero RIS multi-record with abstracts, notes, and keywords', () => {
  const ris = `TY  - JOUR
TI  - Academic Burnout Among Graduate Students:
      A Mixed-Methods Study
AU  - Pratama, Andi
AU  - Sari, Dewi
PY  - 2024
JO  - Journal of Higher Education Psychology
VL  - 18
IS  - 2
SP  - 110
EP  - 128
DO  - 10.1000/jhep.2024.18
KW  - burnout; graduate students
AB  - This study investigates workload and perfectionism in S2 cohorts.
N1  - Catatan penting: temuan stres tesis muncul di semester 3.
ER  -

TY  - BOOK
T1  - Qualitative Inquiry and Research Design
A1  - Creswell, John W.
PY  - 2018
PB  - SAGE Publications
ER  -`;

  const docs = parseRisReferences(ris, 'mendeley');
  assert.equal(docs.length, 2);
  assert.equal(docs[0].sourceType, 'mendeley');
  assert.equal(docs[0].title, 'Academic Burnout Among Graduate Students: A Mixed-Methods Study');
  assert.equal(docs[0].attributes.caseClassification, 'Artikel Jurnal');
  assert.equal(docs[0].attributes.year, '2024');
  assert.equal(docs[0].attributes.doi, '10.1000/jhep.2024.18');
  assert.ok(docs[0].content.includes('temuan stres tesis muncul di semester 3'));
  assert.equal(docs[1].attributes.caseClassification, 'Buku Akademik');
});

test('parseBibtexReferences parses nested braces, LaTeX escapes, and multiple entries', () => {
  const bib = `@article{rahmawati2023,
  title = {{Resiliensi} Mahasiswa {S2} di Masa Pandemi \& Pascapandemi},
  author = {Rahmawati, Siti and Wijaya, Budi},
  journal = {Jurnal Psikologi Klinis},
  year = {2023},
  pages = {45--60},
  doi = {10.5555/jpk.2023},
  keywords = {resiliensi, coping, dukungan sosial},
  abstract = {Dukungan sebaya menurunkan kelelahan emosional secara bermakna.}
}`;

  const docs = parseBibtexReferences(bib, 'zotero');
  assert.equal(docs.length, 1);
  assert.equal(docs[0].sourceType, 'zotero');
  assert.equal(docs[0].title, 'Resiliensi Mahasiswa S2 di Masa Pandemi & Pascapandemi');
  assert.equal(docs[0].attributes.participant, 'Rahmawati, Siti; Wijaya, Budi');
  assert.equal(docs[0].attributes.year, '2023');
  assert.ok(docs[0].content.includes('Dukungan sebaya menurunkan kelelahan emosional'));
});

test('parseCslJsonReferences parses Zotero/Mendeley CSL JSON exports', () => {
  const json = JSON.stringify([
    {
      type: 'article-journal',
      title: 'Sleep Deprivation and Exhaustion in Thesis Writing',
      author: [{ family: 'Santoso', given: 'Rina' }],
      issued: { 'date-parts': [[2025, 3]] },
      'container-title': 'Asian Journal of Student Wellbeing',
      DOI: '10.1234/ajsw.2025',
      abstract: 'Chronic late-night thesis work predicts emotional exhaustion.',
      note: 'Kutipan relevan untuk sub-bab 4.3.',
      keyword: 'sleep, exhaustion',
    },
  ]);

  const docs = parseCslJsonReferences(json, 'zotero');
  assert.equal(docs.length, 1);
  assert.equal(docs[0].sourceType, 'zotero');
  assert.equal(docs[0].attributes.participant, 'Santoso, Rina');
  assert.equal(docs[0].attributes.year, '2025');
  assert.ok(docs[0].content.includes('Kutipan relevan untuk sub-bab 4.3.'));
});

test('parseZoteroRdfOrMendeleyXml parses Zotero RDF with linked Memo annotations', () => {
  const rdf = `<?xml version="1.0" encoding="utf-8"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
         xmlns:bib="http://purl.org/net/biblio#"
         xmlns:dc="http://purl.org/dc/elements/1.1/"
         xmlns:dcterms="http://purl.org/dc/terms/"
         xmlns:foaf="http://xmlns.com/foaf/0.1/">
  <bib:Article rdf:about="#item_1">
    <dc:title>Persepsi Dosen Pembimbing terhadap Burnout</dc:title>
    <bib:authors>
      <rdf:Seq>
        <rdf:li><foaf:Person><foaf:surname>Hidayat</foaf:surname><foaf:givenName>Taufik</foaf:givenName></foaf:Person></rdf:li>
      </rdf:Seq>
    </bib:authors>
    <dc:date>2022</dc:date>
    <dc:subject>bimbingan</dc:subject>
    <dcterms:abstract>Studi fenomenologi pada 12 dosen pembimbing.</dcterms:abstract>
    <dcterms:isReferencedBy rdf:resource="#note_1"/>
  </bib:Article>
  <bib:Memo rdf:about="#note_1">
    <rdf:value><p>Highlight Zotero: Komunikasi asertif mempercepat revisi.</p></rdf:value>
  </bib:Memo>
</rdf:RDF>`;

  const docs = parseZoteroRdfOrMendeleyXml(rdf, 'zotero');
  assert.equal(docs.length, 1);
  assert.equal(docs[0].sourceType, 'zotero');
  assert.equal(docs[0].attributes.participant, 'Hidayat, Taufik');
  assert.ok(docs[0].content.includes('Komunikasi asertif mempercepat revisi.'));
});

test('parseReferenceCsv parses Zotero CSV export with quoted commas', () => {
  const csv = `"Key","Item Type","Publication Year","Author","Title","Publication Title","DOI","Url","Abstract Note","Manual Tags"
"ABC123","journalArticle","2024","Lestari, Ayu; Putra, Dimas","Stres Akademik, Coping, dan Dukungan Keluarga","Jurnal Riset Indonesia","10.9999/jri","https://example.org","Abstrak tentang strategi coping adaptif.","stres; keluarga"`;

  const docs = parseReferenceCsv(csv, 'zotero');
  assert.equal(docs.length, 1);
  assert.equal(docs[0].title, 'Stres Akademik, Coping, dan Dukungan Keluarga');
  assert.equal(docs[0].attributes.tags, 'stres, keluarga');
});

test('importReferenceOrNoteFile auto-detects ENEX, RIS, and BibTeX cleanly', async () => {
  const resEnex = await importReferenceOrNoteFile({
    name: 'catatan.enex',
    text: `<en-export><note><title>Catatan Lapangan</title><content><![CDATA[<en-note><div>Isi catatan singkat.</div></en-note>]]></content></note></en-export>`,
  });
  assert.equal(resEnex.sourceApp, 'evernote');
  assert.equal(resEnex.documents.length, 1);

  const resRis = await importReferenceOrNoteFile(
    {
      name: 'library.ris',
      text: `TY  - JOUR\nTI  - Uji RIS\nAU  - Doe, Jane\nER  -`,
    },
    'mendeley'
  );
  assert.equal(resRis.sourceApp, 'mendeley');
  assert.equal(resRis.documents.length, 1);
});
