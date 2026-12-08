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

function escapeXmlAttr(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

function makeDeterministicGuid(seed: string): string {
  // Produces standard 8-4-4-4-12 UUID format required by REFI-QDA XML validators (NVivo / ATLAS.ti)
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x01000193) >>> 0;
    h3 = Math.imul(h3 ^ (ch * 31), 0x85ebca6b) >>> 0;
    h4 = Math.imul(h4 ^ (ch + i * 7), 0xc2b2ae35) >>> 0;
  }
  const hex = (n: number) => n.toString(16).padStart(8, '0');
  const full = `${hex(h1)}${hex(h2)}${hex(h3)}${hex(h4)}`;
  return `${full.slice(0, 8)}-${full.slice(8, 12)}-4${full.slice(13, 16)}-a${full.slice(17, 20)}-${full.slice(20, 32)}`;
}

/**
 * Exports qualitative workspace data into a REFI-QDA 1.0 compliant `.qdpx` archive
 * compatible with NVivo (12/13/14) and ATLAS.ti (9/22/23/24/Web).
 */
export async function exportQualitativeToQdpxBytes(
  projectName: string,
  qualitative: QualitativeWorkspaceData
): Promise<Uint8Array> {
  const zip = new JSZip();
  const sourcesFolder = zip.folder('sources');

  const nowIso = new Date().toISOString();
  const userGuid = makeDeterministicGuid('user:analyticshub:peneliti');
  const projectGuid = makeDeterministicGuid(`project:${projectName}`);

  const codeGuidMap = new Map<string, string>();
  for (const c of qualitative.codes) {
    codeGuidMap.set(c.id, makeDeterministicGuid(`code:${c.id}`));
  }

  const docGuidMap = new Map<string, string>();
  for (const d of qualitative.documents) {
    docGuidMap.set(d.id, makeDeterministicGuid(`doc:${d.id}`));
  }

  const quoteGuidMap = new Map<string, string>();
  for (const q of qualitative.quotations) {
    quoteGuidMap.set(q.id, makeDeterministicGuid(`quote:${q.id}`));
  }

  // Recursive CodeBook XML builder preserving parent-child taxonomy
  const renderCodeXml = (codeId: string, indent = '        '): string => {
    const code = qualitative.codes.find((c) => c.id === codeId);
    if (!code) return '';
    const guid = codeGuidMap.get(code.id)!;
    const children = qualitative.codes.filter((c) => c.parentId === code.id);
    const color = /^#[0-9a-fA-F]{6}$/.test(code.color) ? code.color : '#0F766E';
    const descXml = code.definition?.trim()
      ? `\n${indent}  <Description>${escapeXmlAttr(code.definition.trim())}</Description>`
      : '';
    const childrenXml = children.map((ch) => renderCodeXml(ch.id, `${indent}  `)).join('\n');

    if (!descXml && !childrenXml) {
      return `${indent}<Code guid="${guid}" name="${escapeXmlAttr(code.name)}" isCodable="true" color="${color}"/>`;
    }
    return `${indent}<Code guid="${guid}" name="${escapeXmlAttr(code.name)}" isCodable="true" color="${color}">${descXml}${
      childrenXml ? `\n${childrenXml}` : ''
    }\n${indent}</Code>`;
  };

  const rootCodes = qualitative.codes.filter(
    (c) => !c.parentId || !qualitative.codes.some((p) => p.id === c.parentId)
  );
  const codesXml = rootCodes.map((c) => renderCodeXml(c.id)).join('\n');

  // Sources XML + sources/*.txt plain text payloads
  const quoteNoteEntries: { guid: string; name: string; content: string }[] = [];
  const textSourcesXml = qualitative.documents
    .map((doc) => {
      const docGuid = docGuidMap.get(doc.id)!;
      const txtFileName = `${docGuid}.txt`;
      const content = doc.content ?? '';
      sourcesFolder?.file(txtFileName, content);

      const docQuotes = qualitative.quotations.filter((q) => q.documentId === doc.id);
      const selectionsXml = docQuotes
        .map((q) => {
          const selGuid = quoteGuidMap.get(q.id)!;
          const startPos = Math.max(0, Math.min(content.length, Math.trunc(q.startOffset)));
          const endPos = Math.max(startPos, Math.min(content.length, Math.trunc(q.endOffset)));
          const snippetLabel = (q.exactText || content.slice(startPos, endPos) || 'Kutipan').slice(
            0,
            72
          );
          const codingsXml = q.codeIds
            .map((cid) => {
              const targetCodeGuid = codeGuidMap.get(cid);
              if (!targetCodeGuid) return '';
              const codingGuid = makeDeterministicGuid(`coding:${q.id}:${cid}`);
              return `            <Coding guid="${codingGuid}" creatingUser="${userGuid}" creationDateTime="${escapeXmlAttr(
                q.createdAt || nowIso
              )}">\n              <CodeRef targetGUID="${targetCodeGuid}"/>\n            </Coding>`;
            })
            .filter(Boolean)
            .join('\n');

          let noteRefXml = '';
          if (q.comment?.trim()) {
            const qNoteGuid = makeDeterministicGuid(`qnote:${q.id}`);
            quoteNoteEntries.push({
              guid: qNoteGuid,
              name: `Catatan Kutipan: ${snippetLabel.slice(0, 40)}`,
              content: q.comment.trim(),
            });
            noteRefXml = `\n            <NoteRef targetGUID="${qNoteGuid}"/>`;
          }

          return `          <PlainTextSelection guid="${selGuid}" name="${escapeXmlAttr(
            snippetLabel
          )}" startPosition="${startPos}" endPosition="${endPos}" creatingUser="${userGuid}" creationDateTime="${escapeXmlAttr(
            q.createdAt || nowIso
          )}">${codingsXml ? `\n${codingsXml}` : ''}${noteRefXml}\n          </PlainTextSelection>`;
        })
        .join('\n');

      return `      <TextSource guid="${docGuid}" name="${escapeXmlAttr(
        doc.title
      )}" plainTextPath="internal://${txtFileName}" creatingUser="${userGuid}" creationDateTime="${escapeXmlAttr(
        doc.createdAt || nowIso
      )}">${selectionsXml ? `\n${selectionsXml}\n      ` : ''}</TextSource>`;
    })
    .join('\n');

  // Notes XML (Analytical Memos + Quotation Comments)
  const memoNotesXml = qualitative.memos.map((m) => {
    const mGuid = makeDeterministicGuid(`memo:${m.id}`);
    return `      <Note guid="${mGuid}" name="${escapeXmlAttr(
      m.title
    )}" creatingUser="${userGuid}" creationDateTime="${escapeXmlAttr(
      m.createdAt || nowIso
    )}" modifyingUser="${userGuid}" modifiedDateTime="${escapeXmlAttr(
      m.updatedAt || nowIso
    )}">\n        <PlainTextContent>${escapeXmlAttr(m.content || '')}</PlainTextContent>\n      </Note>`;
  });
  const qNotesXml = quoteNoteEntries.map(
    (n) =>
      `      <Note guid="${n.guid}" name="${escapeXmlAttr(
        n.name
      )}" creatingUser="${userGuid}" creationDateTime="${escapeXmlAttr(
        nowIso
      )}">\n        <PlainTextContent>${escapeXmlAttr(n.content)}</PlainTextContent>\n      </Note>`
  );
  const allNotesXml = [...memoNotesXml, ...qNotesXml].join('\n');

  // Sets XML (Document Groups)
  const setsXml = (qualitative.documentGroups ?? [])
    .map((grp) => {
      const sGuid = makeDeterministicGuid(`set:${grp.id}`);
      const members = grp.documentIds
        .map((did) => docGuidMap.get(did))
        .filter((g): g is string => Boolean(g))
        .map((g) => `        <MemberSource targetGUID="${g}"/>`)
        .join('\n');
      return `      <Set guid="${sGuid}" name="${escapeXmlAttr(grp.name)}">${
        grp.description?.trim()
          ? `\n        <Description>${escapeXmlAttr(grp.description.trim())}</Description>`
          : ''
      }${members ? `\n${members}` : ''}\n      </Set>`;
    })
    .join('\n');

  // Links XML (Code Relations / Conceptual Network)
  const linksXml = qualitative.relations
    .map((rel) => {
      const srcGuid = codeGuidMap.get(rel.sourceCodeId);
      const tgtGuid = codeGuidMap.get(rel.targetCodeId);
      if (!srcGuid || !tgtGuid) return '';
      const lGuid = makeDeterministicGuid(`link:${rel.id}`);
      const direction = rel.relation === 'associated_with' ? 'Associative' : 'OneWay';
      return `      <Link guid="${lGuid}" name="${escapeXmlAttr(
        rel.relation
      )}" direction="${direction}" originGUID="${srcGuid}" targetGUID="${tgtGuid}">${
        rel.reason?.trim()
          ? `\n        <Note>${escapeXmlAttr(rel.reason.trim())}</Note>`
          : ''
      }\n      </Link>`;
    })
    .filter(Boolean)
    .join('\n');

  const qdeXml = `<?xml version="1.0" encoding="utf-8"?>
<Project xmlns="urn:QDA-XML:project:1.0" name="${escapeXmlAttr(
    projectName
  )}" origin="AnalyticsHub nothing. by nad" creatingUserGUID="${userGuid}" creationDateTime="${escapeXmlAttr(
    nowIso
  )}" modifyingUserGUID="${userGuid}" modifiedDateTime="${escapeXmlAttr(nowIso)}">
  <Users>
    <User guid="${userGuid}" name="Peneliti AnalyticsHub"/>
  </Users>
  <CodeBook>
    <Codes>
${codesXml}
    </Codes>
  </CodeBook>
  <Sources>
${textSourcesXml}
  </Sources>${
    allNotesXml
      ? `\n  <Notes>\n${allNotesXml}\n  </Notes>`
      : ''
  }${
    setsXml
      ? `\n  <Sets>\n${setsXml}\n  </Sets>`
      : ''
  }${
    linksXml
      ? `\n  <Links>\n${linksXml}\n  </Links>`
      : ''
  }
</Project>
`;

  zip.file('project.qde', qdeXml);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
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
  const usedNames = ['doc_title', 'source_type', 'doc_group', 'word_count', 'total_quotes'];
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

    for (const code of qualitative.codes) {
      const colName = codeVarMap.get(code.id)!;
      row[colName] = docQuotes.filter((q) => q.codeIds.includes(code.id)).length;
    }
    return row;
  });

  return {
    variables: [...baseVars, ...codeVars],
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
