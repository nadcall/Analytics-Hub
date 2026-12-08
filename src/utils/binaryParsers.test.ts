import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  parseCsvText,
  parseJsonText,
  parseSpssSav,
  parseStataDta,
  exportDatasetToCsv,
  exportDatasetToXlsxBytes,
  exportDatasetToRichXlsxBytes,
  exportDatasetToSpssSavBytes,
  parseXlsxBuffer,
} from './binaryParsers';
import type { VariableMeta, DataRow } from '../types/project';

test('parseCsvText and exportDatasetToCsv round-trip cleanly', () => {
  const csv = 'id,nama,skor\n1,Adi,85.5\n2,Budi,90\n';
  const parsed = parseCsvText(csv);
  assert.equal(parsed.variables.length, 3);
  assert.equal(parsed.variables[0].type, 'numeric');
  assert.equal(parsed.variables[1].type, 'string');
  assert.equal(parsed.variables[2].decimals, 2);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].nama, 'Adi');

  const outCsv = exportDatasetToCsv(parsed.variables, parsed.rows);
  assert.ok(outCsv.includes('Adi'));
  assert.ok(outCsv.includes('85.5'));
});

test('parseJsonText parses array of objects', () => {
  const json = JSON.stringify([
    { responden: 'R1', kepuasan: 4 },
    { responden: 'R2', kepuasan: 5 },
  ]);
  const parsed = parseJsonText(json);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.variables[1].name, 'kepuasan');
});

test('exportDatasetToXlsxBytes and parseXlsxBuffer round-trip cleanly', () => {
  const parsed = parseCsvText('kode,nilai\nA1,12\nA2,18\n');
  const xlsxBytes = exportDatasetToXlsxBytes(parsed.variables, parsed.rows);
  const reParsed = parseXlsxBuffer(xlsxBytes.buffer as ArrayBuffer);
  assert.equal(reParsed.rows.length, 2);
  assert.equal(reParsed.rows[1].nilai, 18);
});

test('parseSpssSav parses a synthetic uncompressed $FL2 SPSS file', () => {
  // Construct minimal valid uncompressed SPSS .sav buffer:
  // 176-byte header + 1 numeric variable (rec 2) + rec 999 + 2 cases (values 10 and 25)
  const buf = new ArrayBuffer(176 + 32 + 8 + 16);
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  const enc = new TextEncoder();

  bytes.set(enc.encode('$FL2'), 0);
  view.setInt32(64, 2, true); // layoutCode = 2 (LE)
  view.setInt32(68, 1, true); // nominalCaseSize = 1 slot
  view.setInt32(72, 0, true); // compression = 0 (uncompressed)
  view.setInt32(80, 2, true); // ncases = 2
  view.setFloat64(84, 100, true); // bias = 100

  let off = 176;
  // Record type 2 (variable)
  view.setInt32(off, 2, true);
  view.setInt32(off + 4, 0, true); // varType = 0 (numeric)
  view.setInt32(off + 8, 0, true); // hasLabel = 0
  view.setInt32(off + 12, 0, true); // nMissing = 0
  view.setInt32(off + 20, (8 << 8) | 0, true); // writeFmt width=8 dec=0
  bytes.set(enc.encode('SKOR    '), off + 24);
  off += 32;

  // Record type 999
  view.setInt32(off, 999, true);
  view.setInt32(off + 4, 0, true);
  off += 8;

  // 2 data cases
  view.setFloat64(off, 10, true);
  view.setFloat64(off + 8, 25, true);

  const parsed = parseSpssSav(buf);
  assert.equal(parsed.variables.length, 1);
  assert.equal(parsed.variables[0].name, 'SKOR');
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].SKOR, 10);
  assert.equal(parsed.rows[1].SKOR, 25);
});

test('parseStataDta parses a synthetic Stata XML-envelope .dta file', () => {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const pushStr = (s: string) => chunks.push(enc.encode(s));

  pushStr('<stata_dta><header><byteorder>LSF</byteorder>');
  const kBuf = new Uint8Array(2);
  new DataView(kBuf.buffer).setUint16(0, 1, true);
  pushStr('<K>');
  chunks.push(kBuf);
  pushStr('</K>');

  const nBuf = new Uint8Array(4);
  new DataView(nBuf.buffer).setUint32(0, 2, true);
  pushStr('<N>');
  chunks.push(nBuf);
  pushStr('</N></header>');

  const vtBuf = new Uint8Array(2);
  new DataView(vtBuf.buffer).setUint16(0, 65526, true); // double
  pushStr('<variable_types>');
  chunks.push(vtBuf);
  pushStr('</variable_types>');

  const vnBuf = new Uint8Array(33);
  vnBuf.set(enc.encode('umur'), 0);
  pushStr('<varnames>');
  chunks.push(vnBuf);
  pushStr('</varnames>');

  const dataBuf = new Uint8Array(16);
  const dv = new DataView(dataBuf.buffer);
  dv.setFloat64(0, 22, true);
  dv.setFloat64(8, 35, true);
  pushStr('<data>');
  chunks.push(dataBuf);
  pushStr('</data></stata_dta>');

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const merged = new Uint8Array(totalLen);
  let p = 0;
  for (const c of chunks) {
    merged.set(c, p);
    p += c.length;
  }

  const parsed = parseStataDta(merged.buffer);
  assert.equal(parsed.variables.length, 1);
  assert.equal(parsed.variables[0].name, 'umur');
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].umur, 22);
  assert.equal(parsed.rows[1].umur, 35);
});

test('exportDatasetToSpssSavBytes and parseSpssSav round-trip numeric, string >8 chars, labels, and missing values', () => {
  const variables: VariableMeta[] = [
    {
      id: 'v1',
      name: 'responden_nama',
      type: 'string',
      width: 24,
      decimals: 0,
      label: 'Nama Lengkap Narasumber',
      valueLabels: {},
      missingValues: [],
      columns: 16,
      align: 'left',
      measure: 'nominal',
      role: 'input',
    },
    {
      id: 'v2',
      name: 'skor_stres',
      type: 'numeric',
      width: 8,
      decimals: 2,
      label: 'Skor Stres Akademik',
      valueLabels: { '1': 'Rendah', '5': 'Tinggi' },
      missingValues: [99],
      columns: 12,
      align: 'right',
      measure: 'scale',
      role: 'input',
    },
  ];
  const rows: DataRow[] = [
    { responden_nama: 'Mahasiswa Klinis 01', skor_stres: 4.5 },
    { responden_nama: 'Budi', skor_stres: null },
    { responden_nama: 'Citra Lestari', skor_stres: 5 },
  ];

  const savBytes = exportDatasetToSpssSavBytes(variables, rows, 'Uji SPSS Roundtrip');
  const parsed = parseSpssSav(savBytes.buffer as ArrayBuffer);

  assert.equal(parsed.variables.length, 2);
  assert.equal(parsed.variables[0].type, 'string');
  assert.equal(parsed.variables[0].label, 'Nama Lengkap Narasumber');
  assert.equal(parsed.variables[1].type, 'numeric');
  assert.equal(parsed.variables[1].label, 'Skor Stres Akademik');
  assert.equal(parsed.variables[1].valueLabels['1'], 'Rendah');
  assert.equal(parsed.variables[1].valueLabels['5'], 'Tinggi');
  assert.deepEqual(parsed.variables[1].missingValues, [99]);

  assert.equal(parsed.rows.length, 3);
  const strCol = parsed.variables[0].name;
  const numCol = parsed.variables[1].name;
  assert.equal(parsed.rows[0][strCol], 'Mahasiswa Klinis 01');
  assert.equal(parsed.rows[0][numCol], 4.5);
  assert.equal(parsed.rows[1][strCol], 'Budi');
  assert.equal(parsed.rows[1][numCol], null);
  assert.equal(parsed.rows[2][strCol], 'Citra Lestari');
  assert.equal(parsed.rows[2][numCol], 5);
});

test('exportDatasetToRichXlsxBytes generates Dataset, Kamus_Variabel, and Output_Statistik sheets', () => {
  const parsed = parseCsvText('kode,skor\nA1,12\nA2,18\n');
  const bytes = exportDatasetToRichXlsxBytes(parsed.variables, parsed.rows, [
    {
      title: 'Uji t Independen',
      testType: 'independent_t',
      summaryText: 't(18) = 2.41, p = .027',
      interpretationId: 'Terdapat perbedaan signifikan antar kelompok.',
    },
  ]);

  const wb = XLSX.read(bytes, { type: 'array' });
  assert.deepEqual(wb.SheetNames, ['Dataset', 'Kamus_Variabel', 'Output_Statistik']);
  const statSheet = XLSX.utils.sheet_to_json(wb.Sheets.Output_Statistik) as Record<string, unknown>[];
  assert.equal(statSheet.length, 1);
  assert.equal(statSheet[0].Judul_Analisis, 'Uji t Independen');
});
