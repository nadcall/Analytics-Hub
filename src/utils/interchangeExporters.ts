import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  DataRow,
  QualitativeWorkspaceData,
  VariableMeta,
} from '../types/project';
import { exportDatasetToSpssSavBytes } from './binaryParsers';
import { sanitizeVarName } from './dataEngine';
import {
  computeCodeByDocumentMatrix,
  computeCodeCoOccurrence,
  computeCodeFrequencies,
  computeWordStats,
} from './qualitativeUtils';

function escapeXmlText(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
}

function escapeXmlAttr(raw: string): string {
  return escapeXmlText(raw)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toXsdDateTime(raw?: string): string {
  if (raw) {
    const dt = new Date(raw);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toISOString().replace(/\.\d{3}Z$/, 'Z');
    }
  }
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function createGuidRegistry() {
  const used = new Set<string>();
  return (seed: string): string => {
    let attempt = 0;
    while (true) {
      const s = attempt === 0 ? seed : `${seed}#${attempt}`;
      let h1 = 0x811c9dc5;
      let h2 = 0x9e3779b9;
      let h3 = 0x85ebca6b;
      let h4 = 0xc2b2ae35;
      for (let i = 0; i < s.length; i++) {
        const ch = s.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
        h2 = Math.imul(h2 ^ (ch + i), 0x01000193) >>> 0;
        h3 = Math.imul(h3 ^ (ch * 31), 0x85ebca6b) >>> 0;
        h4 = Math.imul(h4 ^ (ch + i * 7), 0xc2b2ae35) >>> 0;
      }
      const hex = (n: number) => n.toString(16).padStart(8, '0');
      const full = `${hex(h1)}${hex(h2)}${hex(h3)}${hex(h4)}`;
      const guid = `${full.slice(0, 8)}-${full.slice(8, 12)}-4${full.slice(13, 16)}-a${full.slice(
        17,
        20
      )}-${full.slice(20, 32)}`.toUpperCase();
      if (!used.has(guid)) {
        used.add(guid);
        return guid;
      }
      attempt += 1;
    }
  };
}

/**
 * Exports qualitative workspace data into a strictly XSD-valid REFI-QDA 1.0 `.qdpx` archive
 * compatible with NVivo (12/13/14 Pro), ATLAS.ti (9/22/23/24/Web), MAXQDA, and QualCoder.
 *
 * Strictly follows `Project.xsd` (urn:QDA-XML:project:1.0):
 * - Root sequence: Users -> CodeBook -> Sources -> Notes -> Links -> Sets
 * - Link elements only contain NoteRef (never inline Note)
 * - Note elements reference sources/*.txt via plainTextPath (matching NVivo 12 Pro)
 * - Empty CodeBook / Sources / Notes / Links / Sets containers are omitted
 */
export async function exportQualitativeToQdpxBytes(
  projectName: string,
  qualitative: QualitativeWorkspaceData
): Promise<Uint8Array> {
  const zip = new JSZip();
  const makeGuid = createGuidRegistry();

  const nowIso = toXsdDateTime();
  const userGuid = makeGuid('user:analyticshub:peneliti');

  const codeGuidMap = new Map<string, string>();
  for (const c of qualitative.codes) {
    codeGuidMap.set(c.id, makeGuid(`code:${c.id}`));
  }

  const docGuidMap = new Map<string, string>();
  for (const d of qualitative.documents) {
    docGuidMap.set(d.id, makeGuid(`doc:${d.id}`));
  }

  const quoteGuidMap = new Map<string, string>();
  for (const q of qualitative.quotations) {
    quoteGuidMap.set(q.id, makeGuid(`quote:${q.id}`));
  }

  // Recursive CodeBook XML builder preserving parent-child taxonomy without cycles
  const renderedCodes = new Set<string>();
  const renderCodeXml = (codeId: string, indent = '      '): string => {
    if (renderedCodes.has(codeId)) return '';
    const code = qualitative.codes.find((c) => c.id === codeId);
    if (!code) return '';
    renderedCodes.add(codeId);

    const guid = codeGuidMap.get(code.id)!;
    const children = qualitative.codes.filter(
      (c) => c.parentId === code.id && !renderedCodes.has(c.id)
    );
    const color = /^#[0-9a-fA-F]{6}$/.test(code.color) ? code.color.toUpperCase() : '#0F766E';
    const descXml = code.definition?.trim()
      ? `\n${indent}  <Description>${escapeXmlText(code.definition.trim())}</Description>`
      : '';
    const childrenXml = children
      .map((ch) => renderCodeXml(ch.id, `${indent}  `))
      .filter(Boolean)
      .join('\n');
    const codeName = code.name?.trim() || 'Kode';

    if (!descXml && !childrenXml) {
      return `${indent}<Code guid="${guid}" name="${escapeXmlAttr(codeName)}" isCodable="true" color="${color}"/>`;
    }
    return `${indent}<Code guid="${guid}" name="${escapeXmlAttr(codeName)}" isCodable="true" color="${color}">${descXml}${
      childrenXml ? `\n${childrenXml}` : ''
    }\n${indent}</Code>`;
  };

  const rootCodes = qualitative.codes.filter(
    (c) => !c.parentId || !qualitative.codes.some((p) => p.id === c.parentId)
  );
  const codesXml = rootCodes.map((c) => renderCodeXml(c.id)).filter(Boolean).join('\n');

  // Collect all Notes (analytical memos + quotation comments + link rationale notes)
  const noteEntries: {
    guid: string;
    name: string;
    content: string;
    createdAt: string;
    modifiedAt: string;
  }[] = [];

  for (const m of qualitative.memos) {
    const mGuid = makeGuid(`memo:${m.id}`);
    noteEntries.push({
      guid: mGuid,
      name: m.title?.trim() || 'Memo Analitik',
      content: m.content?.trim() ? m.content : m.title?.trim() || ' ',
      createdAt: toXsdDateTime(m.createdAt || nowIso),
      modifiedAt: toXsdDateTime(m.updatedAt || m.createdAt || nowIso),
    });
  }

  // Sources XML + sources/*.txt plain text payloads
  const textSourcesXml = qualitative.documents
    .map((doc) => {
      const docGuid = docGuidMap.get(doc.id)!;
      const txtFileName = `${docGuid}.txt`;
      const rawContent = doc.content ?? '';
      const content = rawContent.length > 0 ? rawContent : doc.title?.trim() || ' ';
      zip.file(`sources/${txtFileName}`, content);

      const docQuotes = qualitative.quotations.filter((q) => q.documentId === doc.id);
      const selectionsXml = docQuotes
        .map((q) => {
          if (content.length === 0) return '';
          const selGuid = quoteGuidMap.get(q.id)!;
          let startPos = Math.max(0, Math.min(content.length - 1, Math.trunc(q.startOffset)));
          let endPos = Math.max(startPos + 1, Math.min(content.length, Math.trunc(q.endOffset)));
          if (endPos <= startPos) {
            startPos = 0;
            endPos = Math.min(content.length, 1);
          }

          const snippetRaw = (q.exactText || content.slice(startPos, endPos) || 'Kutipan').trim();
          const snippetLabel = (snippetRaw || 'Kutipan').slice(0, 72);
          const quoteTs = toXsdDateTime(q.createdAt || nowIso);

          const codingsXml = q.codeIds
            .map((cid) => {
              const targetCodeGuid = codeGuidMap.get(cid);
              if (!targetCodeGuid) return '';
              const codingGuid = makeGuid(`coding:${q.id}:${cid}`);
              return `          <Coding guid="${codingGuid}" creatingUser="${userGuid}" creationDateTime="${quoteTs}">\n            <CodeRef targetGUID="${targetCodeGuid}"/>\n          </Coding>`;
            })
            .filter(Boolean)
            .join('\n');

          let noteRefXml = '';
          if (q.comment?.trim()) {
            const qNoteGuid = makeGuid(`qnote:${q.id}`);
            noteEntries.push({
              guid: qNoteGuid,
              name: `Catatan Kutipan: ${snippetLabel.slice(0, 40)}`,
              content: q.comment.trim(),
              createdAt: quoteTs,
              modifiedAt: quoteTs,
            });
            noteRefXml = `\n          <NoteRef targetGUID="${qNoteGuid}"/>`;
          }

          return `        <PlainTextSelection guid="${selGuid}" name="${escapeXmlAttr(
            snippetLabel
          )}" startPosition="${startPos}" endPosition="${endPos}" creatingUser="${userGuid}" creationDateTime="${quoteTs}">${
            codingsXml ? `\n${codingsXml}` : ''
          }${noteRefXml}\n        </PlainTextSelection>`;
        })
        .filter(Boolean)
        .join('\n');

      const docTitle = doc.title?.trim() || 'Dokumen Tanpa Judul';
      const docTs = toXsdDateTime(doc.createdAt || nowIso);
      return `    <TextSource guid="${docGuid}" name="${escapeXmlAttr(
        docTitle
      )}" plainTextPath="internal://${txtFileName}" creatingUser="${userGuid}" creationDateTime="${docTs}">${
        selectionsXml ? `\n${selectionsXml}\n    ` : ''
      }</TextSource>`;
    })
    .filter(Boolean)
    .join('\n');

  // Links XML (MUST precede Sets per Project.xsd; LinkType only accepts NoteRef children, never inline Note)
  const linksXml = qualitative.relations
    .map((rel) => {
      const srcGuid = codeGuidMap.get(rel.sourceCodeId);
      const tgtGuid = codeGuidMap.get(rel.targetCodeId);
      if (!srcGuid || !tgtGuid) return '';
      const lGuid = makeGuid(`link:${rel.id}`);
      const direction = rel.relation === 'associated_with' ? 'Associative' : 'OneWay';
      let relNoteRefXml = '';
      if (rel.reason?.trim()) {
        const relNoteGuid = makeGuid(`rnote:${rel.id}`);
        const srcName =
          qualitative.codes.find((c) => c.id === rel.sourceCodeId)?.name || 'Kode Sumber';
        const tgtName =
          qualitative.codes.find((c) => c.id === rel.targetCodeId)?.name || 'Kode Tujuan';
        noteEntries.push({
          guid: relNoteGuid,
          name: `Relasi: ${srcName} - ${tgtName}`.slice(0, 80),
          content: rel.reason.trim(),
          createdAt: nowIso,
          modifiedAt: nowIso,
        });
        relNoteRefXml = `\n      <NoteRef targetGUID="${relNoteGuid}"/>`;
      }
      if (!relNoteRefXml) {
        return `    <Link guid="${lGuid}" name="${escapeXmlAttr(
          rel.relation
        )}" direction="${direction}" originGUID="${srcGuid}" targetGUID="${tgtGuid}"/>`;
      }
      return `    <Link guid="${lGuid}" name="${escapeXmlAttr(
        rel.relation
      )}" direction="${direction}" originGUID="${srcGuid}" targetGUID="${tgtGuid}">${relNoteRefXml}\n    </Link>`;
    })
    .filter(Boolean)
    .join('\n');

  // Add Case Classification & Case Attributes summary Note if any document carries classification metadata
  const caseAttrLines = qualitative.documents
    .map((doc) => {
      const attrs = Object.entries(doc.attributes ?? {}).filter(([, v]) => Boolean(v && String(v).trim()));
      const grps = (qualitative.documentGroups ?? [])
        .filter((g) => g.documentIds.includes(doc.id))
        .map((g) => (g.classificationName ? `${g.name} [${g.classificationName}]` : g.name));
      if (attrs.length === 0 && grps.length === 0) return '';
      return `- ${doc.title}: ${attrs.map(([k, v]) => `${k}=${v}`).join('; ')}${
        grps.length > 0 ? ` | Grup: ${grps.join(', ')}` : ''
      }`;
    })
    .filter(Boolean);

  if (caseAttrLines.length > 0) {
    noteEntries.push({
      guid: makeGuid('case_classification_summary'),
      name: 'Klasifikasi Kasus & Atribut Dokumen',
      content: caseAttrLines.join('\n'),
      createdAt: nowIso,
      modifiedAt: nowIso,
    });
  }

  // Notes XML: use plainTextPath="internal://<guid>.txt" so NVivo 12 & Project.xsd both accept every Note cleanly
  const notesXml = noteEntries
    .map((n) => {
      const noteFile = `${n.guid}.txt`;
      zip.file(`sources/${noteFile}`, n.content || ' ');
      return `    <Note guid="${n.guid}" name="${escapeXmlAttr(
        n.name
      )}" plainTextPath="internal://${noteFile}" creatingUser="${userGuid}" creationDateTime="${
        n.createdAt
      }" modifyingUser="${userGuid}" modifiedDateTime="${n.modifiedAt}"/>`;
    })
    .join('\n');

  // Sets XML (Document Groups / Case Classifications) — MUST appear AFTER Links per Project.xsd!
  const setsXml = (qualitative.documentGroups ?? [])
    .map((grp) => {
      const sGuid = makeGuid(`set:${grp.id}`);
      const fullDesc = [
        grp.classificationName?.trim() ? `Klasifikasi: ${grp.classificationName.trim()}` : '',
        grp.description?.trim() || '',
      ]
        .filter(Boolean)
        .join(' — ');
      const descXml = fullDesc
        ? `\n      <Description>${escapeXmlText(fullDesc)}</Description>`
        : '';
      const members = grp.documentIds
        .map((did) => docGuidMap.get(did))
        .filter((g): g is string => Boolean(g))
        .map((g) => `      <MemberSource targetGUID="${g}"/>`)
        .join('\n');
      const grpName = grp.name?.trim() || 'Grup Dokumen';
      if (!descXml && !members) {
        return `    <Set guid="${sGuid}" name="${escapeXmlAttr(grpName)}"/>`;
      }
      return `    <Set guid="${sGuid}" name="${escapeXmlAttr(grpName)}">${descXml}${
        members ? `\n${members}` : ''
      }\n    </Set>`;
    })
    .filter(Boolean)
    .join('\n');

  const safeProjectName = projectName?.trim() || 'Proyek Penelitian';
  const sections: string[] = [
    `  <Users>\n    <User guid="${userGuid}" name="Peneliti AnalyticsHub"/>\n  </Users>`,
  ];
  if (codesXml) {
    sections.push(`  <CodeBook>\n    <Codes>\n${codesXml}\n    </Codes>\n  </CodeBook>`);
  }
  if (textSourcesXml) {
    sections.push(`  <Sources>\n${textSourcesXml}\n  </Sources>`);
  }
  if (notesXml) {
    sections.push(`  <Notes>\n${notesXml}\n  </Notes>`);
  }
  if (linksXml) {
    sections.push(`  <Links>\n${linksXml}\n  </Links>`);
  }
  if (setsXml) {
    sections.push(`  <Sets>\n${setsXml}\n  </Sets>`);
  }

  const qdeXml = `<?xml version="1.0" encoding="utf-8"?>
<Project xmlns="urn:QDA-XML:project:1.0" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" name="${escapeXmlAttr(
    safeProjectName
  )}" origin="AnalyticsHub nothing. by nad" creatingUserGUID="${userGuid}" creationDateTime="${nowIso}" modifyingUserGUID="${userGuid}" modifiedDateTime="${nowIso}">
${sections.join('\n')}
</Project>
`;

  zip.file('project.qde', qdeXml);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/**
 * Exports qualitative codebook into a REFI-QDA 1.0 `.qdc` XML file (`Codebook.xsd`)
 * for direct Codebook-only import into NVivo, ATLAS.ti, MAXQDA, or QualCoder.
 */
export function exportQualitativeToQdcBytes(qualitative: QualitativeWorkspaceData): Uint8Array {
  const makeGuid = createGuidRegistry();
  const codeGuidMap = new Map<string, string>();
  for (const c of qualitative.codes) {
    codeGuidMap.set(c.id, makeGuid(`qdc:${c.id}`));
  }

  const rendered = new Set<string>();
  const renderCode = (codeId: string, indent = '    '): string => {
    if (rendered.has(codeId)) return '';
    const code = qualitative.codes.find((c) => c.id === codeId);
    if (!code) return '';
    rendered.add(codeId);

    const guid = codeGuidMap.get(code.id)!;
    const children = qualitative.codes.filter((c) => c.parentId === code.id && !rendered.has(c.id));
    const color = /^#[0-9a-fA-F]{6}$/.test(code.color) ? code.color.toUpperCase() : '#0F766E';
    const descXml = code.definition?.trim()
      ? `\n${indent}  <Description>${escapeXmlText(code.definition.trim())}</Description>`
      : '';
    const childrenXml = children
      .map((ch) => renderCode(ch.id, `${indent}  `))
      .filter(Boolean)
      .join('\n');
    const codeName = code.name?.trim() || 'Kode';

    if (!descXml && !childrenXml) {
      return `${indent}<Code guid="${guid}" name="${escapeXmlAttr(codeName)}" isCodable="true" color="${color}"/>`;
    }
    return `${indent}<Code guid="${guid}" name="${escapeXmlAttr(codeName)}" isCodable="true" color="${color}">${descXml}${
      childrenXml ? `\n${childrenXml}` : ''
    }\n${indent}</Code>`;
  };

  const roots = qualitative.codes.filter(
    (c) => !c.parentId || !qualitative.codes.some((p) => p.id === c.parentId)
  );
  const codesXml = roots.map((c) => renderCode(c.id)).filter(Boolean).join('\n');

  const xml = `<?xml version="1.0" encoding="utf-8"?>
<CodeBook xmlns="urn:QDA-XML:codebook:1.0" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" origin="AnalyticsHub nothing. by nad">
  <Codes>
${codesXml}
  </Codes>
</CodeBook>
`;
  return new TextEncoder().encode(xml);
}

/**
 * Exports qualitative workspace data into a rich 6-sheet Excel workbook (.xlsx)
 * suitable for Excel, NVivo Codebook import, or quantitative pivot analysis.
 */
export function exportQualitativeToFullXlsxBytes(
  qualitative: QualitativeWorkspaceData
): Uint8Array {
  const wb = XLSX.utils.book_new();
  const freqs = computeCodeFrequencies(qualitative);
  const freqMap = new Map(freqs.map((f) => [f.code.id, f.count]));

  // Sheet 1: Codebook
  const codebookRows: (string | number)[][] = [
    ['ID_Kode', 'Nama_Kode', 'Kode_Induk', 'Warna_Hex', 'Definisi', 'Jumlah_Kutipan'],
    ...qualitative.codes.map((c) => {
      const parent = c.parentId
        ? qualitative.codes.find((p) => p.id === c.parentId)?.name ?? ''
        : '';
      return [
        c.id,
        c.name,
        parent,
        c.color,
        c.definition ?? '',
        freqMap.get(c.id) ?? 0,
      ];
    }),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(codebookRows), 'Codebook');

  // Sheet 2: Kutipan & Koding
  const quoteRows: (string | number)[][] = [
    ['Dokumen', 'Jenis_Sumber', 'Kode', 'Kutipan_Verbatim', 'Start_Offset', 'End_Offset', 'Catatan'],
    ...qualitative.quotations.map((q) => {
      const doc = qualitative.documents.find((d) => d.id === q.documentId);
      const codeNames = q.codeIds
        .map((cid) => qualitative.codes.find((c) => c.id === cid)?.name ?? cid)
        .join('; ');
      return [
        doc?.title ?? q.documentId,
        doc?.sourceType ?? 'interview',
        codeNames,
        q.exactText,
        q.startOffset,
        q.endOffset,
        q.comment ?? '',
      ];
    }),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(quoteRows), 'Kutipan_Koding');

  // Sheet 3: Matriks Kode x Dokumen
  const docMat = computeCodeByDocumentMatrix(qualitative);
  const docMatrixRows: (string | number)[][] = [
    ['Kode', ...docMat.documents.map((d) => d.title), 'Total'],
    ...docMat.rows.map((r) => [r.code.name, ...r.countsByDoc, r.total]),
  ];
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet(docMatrixRows),
    'Matriks_Kode_Dokumen'
  );

  // Sheet 4: Matriks Co-Occurrence
  const coMat = computeCodeCoOccurrence(qualitative);
  const coRows: (string | number)[][] = [
    ['Kode', ...coMat.codes.map((c) => c.name)],
    ...coMat.codes.map((c, idx) => [c.name, ...(coMat.matrix[idx] ?? [])]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(coRows), 'Matriks_CoOccurrence');

  // Sheet 5: Relasi Network
  const relRows: (string | number)[][] = [
    ['Kode_Sumber', 'Jenis_Relasi', 'Kode_Tujuan', 'Kekuatan', 'Alasan_Logis'],
    ...qualitative.relations.map((r) => [
      qualitative.codes.find((c) => c.id === r.sourceCodeId)?.name ?? r.sourceCodeId,
      r.relation,
      qualitative.codes.find((c) => c.id === r.targetCodeId)?.name ?? r.targetCodeId,
      r.strength ?? 'medium',
      r.reason ?? '',
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(relRows), 'Relasi_Network');

  // Sheet 6: Word Count
  const wordStats = computeWordStats(qualitative, 50);
  const wcRows: (string | number)[][] = [
    ['Peringkat', 'Kata', 'Frekuensi', 'Persentase_Persen'],
    ...wordStats.items.map((it, idx) => [
      idx + 1,
      it.word,
      it.count,
      Number(it.percentage.toFixed(2)),
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(wcRows), 'Word_Count');

  // Sheet 7 (when Case Classification or rich attributes exist): Klasifikasi_Kasus
  const extraAttrKeys = Array.from(
    new Set(
      qualitative.documents.flatMap((d) =>
        Object.entries(d.attributes ?? {})
          .filter(
            ([k, v]) =>
              Boolean(v && String(v).trim()) &&
              !['caseClassification', 'participant', 'role', 'location', 'interviewDate'].includes(k)
          )
          .map(([k]) => k)
      )
    )
  );
  const hasRichCaseClassification =
    extraAttrKeys.length > 0 ||
    qualitative.documents.some((d) =>
      Boolean(d.attributes?.caseClassification || d.attributes?.role || d.attributes?.location)
    );

  if (hasRichCaseClassification) {
    const caseRows: (string | number)[][] = [
      [
        'Dokumen',
        'Klasifikasi_Kasus',
        'Narasumber',
        'Peran',
        'Lokasi',
        'Grup_Dokumen',
        ...extraAttrKeys,
      ],
      ...qualitative.documents.map((doc) => {
        const grps = (qualitative.documentGroups ?? [])
          .filter((g) => g.documentIds.includes(doc.id))
          .map((g) => g.name)
          .join('; ');
        return [
          doc.title,
          doc.attributes?.caseClassification ?? '',
          doc.attributes?.participant ?? '',
          doc.attributes?.role ?? '',
          doc.attributes?.location ?? '',
          grps,
          ...extraAttrKeys.map((k) => doc.attributes?.[k] ?? ''),
        ];
      }),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(caseRows), 'Klasifikasi_Kasus');
  }

  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Uint8Array(bytes);
}

/**
 * Converts coded qualitative documents & Codebook frequencies into a quantitative SPSS-ready matrix
 * (1 row per document, numeric frequency columns per Codebook theme).
 */
export function buildQualitativeMatrixForSpss(qualitative: QualitativeWorkspaceData): {
  variables: VariableMeta[];
  rows: DataRow[];
} {
  const hasCaseVars = qualitative.documents.some(
    (d) =>
      Boolean(d.attributes?.caseClassification?.trim()) ||
      Boolean(d.attributes?.role?.trim()) ||
      Boolean(d.attributes?.location?.trim())
  );
  const extraCaseAttrKeys = Array.from(
    new Set(
      qualitative.documents.flatMap((d) =>
        Object.entries(d.attributes ?? {})
          .filter(
            ([k, v]) =>
              Boolean(v && String(v).trim()) &&
              !['caseClassification', 'participant', 'role', 'location', 'interviewDate'].includes(k)
          )
          .map(([k]) => k)
      )
    )
  ).slice(0, 8);

  const usedNames = ['doc_title', 'source_type', 'doc_group', 'word_count', 'total_quotes'];
  const caseVars: VariableMeta[] = [];
  if (hasCaseVars) {
    const fixedCaseDefs: { key: 'caseClassification' | 'role' | 'location'; name: string; label: string }[] = [
      { key: 'caseClassification', name: 'case_class', label: 'Klasifikasi Kasus' },
      { key: 'role', name: 'case_role', label: 'Peran / Kategori Kasus' },
      { key: 'location', name: 'case_loc', label: 'Lokasi / Instansi Kasus' },
    ];
    for (const def of fixedCaseDefs) {
      const vName = sanitizeVarName(def.name, usedNames);
      usedNames.push(vName);
      caseVars.push({
        id: `qvar_${def.key}`,
        name: vName,
        type: 'string',
        width: 40,
        decimals: 0,
        label: def.label,
        valueLabels: {},
        missingValues: [],
        columns: 16,
        align: 'left',
        measure: 'nominal',
        role: 'input',
      });
    }
  }

  const extraCaseVarMap = new Map<string, string>();
  for (const attrKey of extraCaseAttrKeys) {
    const vName = sanitizeVarName(`attr_${attrKey}`, usedNames);
    usedNames.push(vName);
    extraCaseVarMap.set(attrKey, vName);
    caseVars.push({
      id: `qvar_attr_${vName}`,
      name: vName,
      type: 'string',
      width: 32,
      decimals: 0,
      label: `Atribut Kasus: ${attrKey}`.slice(0, 120),
      valueLabels: {},
      missingValues: [],
      columns: 14,
      align: 'left',
      measure: 'nominal',
      role: 'input',
    });
  }

  const codeVarMap = new Map<string, string>();
  const codeVars: VariableMeta[] = qualitative.codes.map((code, idx) => {
    const varName = sanitizeVarName(code.name || `code_${idx + 1}`, usedNames);
    usedNames.push(varName);
    codeVarMap.set(code.id, varName);
    return {
      id: `qvar_${code.id}`,
      name: varName,
      type: 'numeric',
      width: 8,
      decimals: 0,
      label: `Frekuensi Kode: ${code.name}`.slice(0, 120),
      valueLabels: {},
      missingValues: [],
      columns: 12,
      align: 'right',
      measure: 'scale',
      role: 'input',
    };
  });

  const baseVars: VariableMeta[] = [
    {
      id: 'qvar_doc_title',
      name: 'doc_title',
      type: 'string',
      width: 64,
      decimals: 0,
      label: 'Judul Dokumen / Narasumber',
      valueLabels: {},
      missingValues: [],
      columns: 20,
      align: 'left',
      measure: 'nominal',
      role: 'input',
    },
    {
      id: 'qvar_source_type',
      name: 'source_type',
      type: 'string',
      width: 16,
      decimals: 0,
      label: 'Jenis Sumber Dokumen',
      valueLabels: {},
      missingValues: [],
      columns: 12,
      align: 'left',
      measure: 'nominal',
      role: 'input',
    },
    {
      id: 'qvar_doc_group',
      name: 'doc_group',
      type: 'string',
      width: 40,
      decimals: 0,
      label: 'Grup Dokumen',
      valueLabels: {},
      missingValues: [],
      columns: 16,
      align: 'left',
      measure: 'nominal',
      role: 'input',
    },
    {
      id: 'qvar_word_count',
      name: 'word_count',
      type: 'numeric',
      width: 10,
      decimals: 0,
      label: 'Jumlah Kata Dokumen',
      valueLabels: {},
      missingValues: [],
      columns: 12,
      align: 'right',
      measure: 'scale',
      role: 'input',
    },
    {
      id: 'qvar_total_quotes',
      name: 'total_quotes',
      type: 'numeric',
      width: 10,
      decimals: 0,
      label: 'Total Kutipan Terkode',
      valueLabels: {},
      missingValues: [],
      columns: 12,
      align: 'right',
      measure: 'scale',
      role: 'input',
    },
  ];

  const rows: DataRow[] = qualitative.documents.map((doc) => {
    const docQuotes = qualitative.quotations.filter((q) => q.documentId === doc.id);
    const groups = (qualitative.documentGroups ?? [])
      .filter((g) => g.documentIds.includes(doc.id))
      .map((g) => g.name)
      .join(', ');
    const wc = (doc.content || '').trim() ? doc.content.trim().split(/\s+/).length : 0;

    const row: DataRow = {
      doc_title: doc.title,
      source_type: doc.sourceType,
      doc_group: groups || 'Tanpa Grup',
      word_count: wc,
      total_quotes: docQuotes.length,
    };

    if (hasCaseVars) {
      row.case_class = doc.attributes?.caseClassification ?? '';
      row.case_role = doc.attributes?.role ?? '';
      row.case_loc = doc.attributes?.location ?? '';
    }
    for (const attrKey of extraCaseAttrKeys) {
      const colName = extraCaseVarMap.get(attrKey)!;
      row[colName] = doc.attributes?.[attrKey] ?? '';
    }

    for (const code of qualitative.codes) {
      const colName = codeVarMap.get(code.id)!;
      row[colName] = docQuotes.filter((q) => q.codeIds.includes(code.id)).length;
    }
    return row;
  });

  return {
    variables: [...baseVars, ...caseVars, ...codeVars],
    rows,
  };
}

export function exportQualitativeToSpssSavBytes(
  projectName: string,
  qualitative: QualitativeWorkspaceData
): Uint8Array {
  const { variables, rows } = buildQualitativeMatrixForSpss(qualitative);
  return exportDatasetToSpssSavBytes(
    variables,
    rows,
    `${projectName.slice(0, 40)} - Matriks Kualitatif`
  );
}

/**
 * Parses local .srt or .vtt audio/video caption transcripts cleanly without needing an AI API call.
 */
export function parseSubtitleTranscriptText(rawText: string): string {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let currentTimestamp = '';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line === 'WEBVTT' || /^\d+$/.test(line)) continue;
    const tsMatch = line.match(
      /^(\d{2}:)?\d{2}:\d{2}[.,]\d{3}\s+-->\s+(\d{2}:)?\d{2}:\d{2}[.,]\d{3}/
    );
    if (tsMatch) {
      currentTimestamp = line.split('-->')[0].trim().replace(/[.,]\d{3}$/, '');
      continue;
    }
    const cleanText = line.replace(/<[^>]+>/g, '').trim();
    if (!cleanText) continue;
    if (currentTimestamp) {
      out.push(`[${currentTimestamp}] ${cleanText}`);
      currentTimestamp = '';
    } else {
      out.push(cleanText);
    }
  }
  return out.join('\n');
}
