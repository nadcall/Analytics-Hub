import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { DataRow, MeasureLevel, ValueLabelMap, VariableMeta, VariableType } from '../types/project';
import { sanitizeVarName } from './dataEngine';

export interface ParsedDataset {
  variables: VariableMeta[];
  rows: DataRow[];
  sourceFormat: 'csv' | 'xlsx' | 'json' | 'sav' | 'dta';
}

export function inferVariablesFromRows(
  headers: string[],
  rawRows: Record<string, unknown>[]
): { variables: VariableMeta[]; rows: DataRow[] } {
  const usedNames: string[] = [];
  const headerToVarName = new Map<string, string>();

  for (const h of headers) {
    const clean = sanitizeVarName(h || 'var', usedNames);
    usedNames.push(clean);
    headerToVarName.set(h, clean);
  }

  const variables: VariableMeta[] = headers.map((h, idx) => {
    const name = headerToVarName.get(h)!;
    const sampleValues = rawRows
      .map((r) => r[h])
      .filter((v) => v !== null && v !== undefined && String(v).trim() !== '');

    let isNumeric = sampleValues.length > 0;
    let hasDecimals = false;

    for (const val of sampleValues.slice(0, 200)) {
      if (typeof val === 'number') {
        if (!Number.isInteger(val)) hasDecimals = true;
      } else {
        const s = String(val).trim();
        const n = Number(s);
        if (!Number.isFinite(n) || s === '') {
          isNumeric = false;
          break;
        }
        if (!Number.isInteger(n)) hasDecimals = true;
      }
    }

    const type: VariableType = isNumeric ? 'numeric' : 'string';
    const uniqueCount = new Set(sampleValues.map(String)).size;
    const measure: MeasureLevel =
      type === 'numeric' ? (uniqueCount <= 7 && !hasDecimals ? 'ordinal' : 'scale') : 'nominal';

    return {
      id: `var_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      type,
      width: type === 'numeric' ? 10 : 40,
      decimals: type === 'numeric' ? (hasDecimals ? 2 : 0) : 0,
      label: h !== name ? h : '',
      valueLabels: {},
      missingValues: [],
      columns: 12,
      align: type === 'numeric' ? 'right' : 'left',
      measure,
      role: 'input',
    };
  });

  const rows: DataRow[] = rawRows.map((raw) => {
    const row: DataRow = {};
    for (const h of headers) {
      const vMeta = variables.find((v) => v.name === headerToVarName.get(h))!;
      const rawVal = raw[h];
      if (rawVal === null || rawVal === undefined || String(rawVal).trim() === '') {
        row[vMeta.name] = null;
      } else if (vMeta.type === 'numeric') {
        const n = typeof rawVal === 'number' ? rawVal : Number(String(rawVal).trim());
        row[vMeta.name] = Number.isFinite(n) ? n : null;
      } else {
        row[vMeta.name] = String(rawVal);
      }
    }
    return row;
  });

  return { variables, rows };
}

export function parseCsvText(csvText: string): ParsedDataset {
  const result = Papa.parse<Record<string, unknown>>(csvText, {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: true,
  });
  const headers = result.meta.fields ?? [];
  const { variables, rows } = inferVariablesFromRows(headers, result.data);
  return { variables, rows, sourceFormat: 'csv' };
}

export function parseJsonText(jsonText: string): ParsedDataset {
  const parsed = JSON.parse(jsonText);
  if (
    parsed &&
    typeof parsed === 'object' &&
    !Array.isArray(parsed) &&
    Array.isArray(parsed.variables) &&
    Array.isArray(parsed.rows)
  ) {
    return {
      variables: parsed.variables,
      rows: parsed.rows,
      sourceFormat: 'json',
    };
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('File JSON harus berupa array objek atau format { variables, rows }.');
  }
  const headers = Array.from(
    parsed.reduce<Set<string>>((acc, item) => {
      if (item && typeof item === 'object') {
        Object.keys(item).forEach((k) => acc.add(k));
      }
      return acc;
    }, new Set())
  );
  const { variables, rows } = inferVariablesFromRows(headers, parsed);
  return { variables, rows, sourceFormat: 'json' };
}

export function parseXlsxBuffer(buffer: ArrayBuffer): ParsedDataset {
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) throw new Error('Workbook Excel kosong.');
  const sheet = wb.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });
  if (rawRows.length === 0) {
    throw new Error('Sheet pertama tidak memiliki baris data.');
  }
  const headers = Object.keys(rawRows[0]);
  const { variables, rows } = inferVariablesFromRows(headers, rawRows);
  return { variables, rows, sourceFormat: 'xlsx' };
}

// ============================================================================
// SPSS .SAV BINARY PARSER (Standard $FL2 / $FL3 System File)
// ============================================================================

export function parseSpssSav(buffer: ArrayBuffer): ParsedDataset {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const dec = new TextDecoder('utf-8');

  const magic = dec.decode(bytes.subarray(0, 4));
  if (magic !== '$FL2' && magic !== '$FL3') {
    throw new Error('File bukan format SPSS (.sav) yang valid ($FL2 header tidak ditemukan).');
  }

  // Determine endianness from layoutCode at offset 64 (must equal 2 or 3)
  let le = true;
  if (view.getInt32(64, true) !== 2 && view.getInt32(64, true) !== 3) {
    if (view.getInt32(64, false) === 2 || view.getInt32(64, false) === 3) {
      le = false;
    } else {
      throw new Error('Endianness header SPSS (.sav) tidak dikenali.');
    }
  }

  const nominalCaseSize = view.getInt32(68, le);
  const compression = view.getInt32(72, le); // 0 = none, 1 = bytecode, 2 = zlib
  const ncases = view.getInt32(80, le);
  const bias = view.getFloat64(84, le);

  if (compression === 2) {
    throw new Error('Kompresi ZLIB (.zsav) belum didukung langsung; simpan sebagai .sav standar.');
  }

  interface SavVarSlot {
    type: number; // 0 = numeric, >0 = string length, -1 = continuation
    name: string;
    label: string;
    decimals: number;
    width: number;
    missingValues: number[];
    valueLabels: ValueLabelMap;
  }

  const slots: SavVarSlot[] = [];
  let offset = 176;

  // Read records until recType == 999 (dictionary termination)
  while (offset + 4 <= buffer.byteLength) {
    const recType = view.getInt32(offset, le);
    offset += 4;

    if (recType === 2) {
      // Variable record
      const varType = view.getInt32(offset, le);
      const hasLabel = view.getInt32(offset + 4, le);
      const nMissing = view.getInt32(offset + 8, le);
      const writeFmt = view.getInt32(offset + 16, le);
      const nameRaw = dec.decode(bytes.subarray(offset + 20, offset + 28)).trimEnd();
      offset += 28;

      let label = '';
      if (hasLabel === 1) {
        const labelLen = view.getInt32(offset, le);
        offset += 4;
        const paddedLen = Math.ceil(labelLen / 4) * 4;
        label = dec.decode(bytes.subarray(offset, offset + labelLen)).replace(/\0+$/, '');
        offset += paddedLen;
      }

      const missingValues: number[] = [];
      const absMissing = Math.abs(nMissing);
      for (let m = 0; m < absMissing; m++) {
        missingValues.push(view.getFloat64(offset, le));
        offset += 8;
      }

      const decimals = writeFmt & 0xff;
      const width = (writeFmt >> 8) & 0xff;

      slots.push({
        type: varType,
        name: nameRaw || `V${slots.length + 1}`,
        label,
        decimals,
        width: width || (varType === 0 ? 8 : varType),
        missingValues,
        valueLabels: {},
      });
    } else if (recType === 3) {
      // Value labels record
      const labelCount = view.getInt32(offset, le);
      offset += 4;
      const entries: { val: number | string; text: string }[] = [];
      for (let i = 0; i < labelCount; i++) {
        const rawVal = view.getFloat64(offset, le);
        offset += 8;
        const len = bytes[offset];
        offset += 1;
        const text = dec.decode(bytes.subarray(offset, offset + len)).replace(/\0+$/, '');
        const padded = Math.ceil((len + 1) / 8) * 8 - 1;
        offset += padded;
        entries.push({ val: rawVal, text });
      }
      // Next record must be type 4 (variable index list)
      if (view.getInt32(offset, le) === 4) {
        offset += 4;
        const varCount = view.getInt32(offset, le);
        offset += 4;
        for (let i = 0; i < varCount; i++) {
          const slotIdx = view.getInt32(offset, le) - 1;
          offset += 4;
          const targetSlot = slots[slotIdx];
          if (targetSlot) {
            for (const e of entries) {
              targetSlot.valueLabels[String(e.val)] = e.text;
            }
          }
        }
      }
    } else if (recType === 6) {
      // Document record
      const nLines = view.getInt32(offset, le);
      offset += 4 + nLines * 80;
    } else if (recType === 7) {
      // Extension record
      const _subType = view.getInt32(offset, le);
      const elemSize = view.getInt32(offset + 4, le);
      const elemCount = view.getInt32(offset + 8, le);
      offset += 12 + elemSize * elemCount;
    } else if (recType === 999) {
      offset += 4; // filler 0
      break;
    } else {
      throw new Error(`Tipe record .sav tidak dikenal: ${recType}`);
    }
  }

  // Filter real variables (skip varType === -1 string continuation slots)
  const varDefs: { slotIndex: number; meta: VariableMeta; stringSlots: number }[] = [];
  const usedNames: string[] = [];

  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (s.type === -1) continue;
    const isString = s.type > 0;
    const stringSlots = isString ? Math.ceil(s.type / 8) : 1;
    const cleanName = sanitizeVarName(s.name, usedNames);
    usedNames.push(cleanName);
    varDefs.push({
      slotIndex: i,
      stringSlots,
      meta: {
        id: `var_sav_${i}`,
        name: cleanName,
        type: isString ? 'string' : 'numeric',
        width: s.width || 10,
        decimals: isString ? 0 : Math.min(6, s.decimals),
        label: s.label,
        valueLabels: s.valueLabels,
        missingValues: s.missingValues,
        columns: 12,
        align: isString ? 'left' : 'right',
        measure: isString ? 'nominal' : Object.keys(s.valueLabels).length > 0 ? 'ordinal' : 'scale',
        role: 'input',
      },
    });
  }

  const slotCount = nominalCaseSize > 0 ? nominalCaseSize : slots.length;
  const rows: DataRow[] = [];

  // Helper to map flat 8-byte slot values of one case into DataRow
  function buildRowFromSlotBytes(slotValues: Uint8Array[]): DataRow {
    const row: DataRow = {};
    for (const vd of varDefs) {
      if (vd.meta.type === 'numeric') {
        const buf = slotValues[vd.slotIndex];
        if (!buf) {
          row[vd.meta.name] = null;
        } else {
          const dv = new DataView(buf.buffer, buf.byteOffset, 8);
          const num = dv.getFloat64(0, le);
          // SPSS SYSMIS is -Number.MAX_VALUE (~ -1.7976931348623157e+308)
          if (!Number.isFinite(num) || num < -1e300) {
            row[vd.meta.name] = null;
          } else {
            row[vd.meta.name] = num;
          }
        }
      } else {
        let str = '';
        for (let k = 0; k < vd.stringSlots; k++) {
          const buf = slotValues[vd.slotIndex + k];
          if (buf) str += dec.decode(buf);
        }
        const trimmed = str.replace(/\0+$/, '').trimEnd();
        row[vd.meta.name] = trimmed === '' ? null : trimmed;
      }
    }
    return row;
  }

  if (compression === 0) {
    while (offset + slotCount * 8 <= buffer.byteLength) {
      if (ncases > 0 && rows.length >= ncases) break;
      const caseSlots: Uint8Array[] = [];
      for (let s = 0; s < slotCount; s++) {
        caseSlots.push(bytes.subarray(offset, offset + 8));
        offset += 8;
      }
      rows.push(buildRowFromSlotBytes(caseSlots));
    }
  } else {
    // Bytecode compression (compression === 1)
    let cmdPtr = 0;
    let cmdBlock = new Uint8Array(8);
    let eofReached = false;

    const readNextSlot = (): Uint8Array | null => {
      while (!eofReached) {
        if (cmdPtr === 0 || cmdPtr >= 8) {
          if (offset + 8 > buffer.byteLength) {
            eofReached = true;
            return null;
          }
          cmdBlock = bytes.subarray(offset, offset + 8);
          offset += 8;
          cmdPtr = 0;
        }
        const code = cmdBlock[cmdPtr++];
        if (code === 0) continue; // padding
        if (code === 252) {
          eofReached = true;
          return null;
        }
        const out = new Uint8Array(8);
        if (code === 253) {
          if (offset + 8 > buffer.byteLength) {
            eofReached = true;
            return null;
          }
          out.set(bytes.subarray(offset, offset + 8));
          offset += 8;
          return out;
        }
        if (code === 254) {
          out.fill(32); // 8 spaces
          return out;
        }
        if (code === 255) {
          const dv = new DataView(out.buffer);
          dv.setFloat64(0, -Number.MAX_VALUE, le); // SYSMIS
          return out;
        }
        // Compressed integer: value = code - bias
        const dv = new DataView(out.buffer);
        dv.setFloat64(0, code - bias, le);
        return out;
      }
      return null;
    };

    while (!eofReached) {
      if (ncases > 0 && rows.length >= ncases) break;
      const caseSlots: Uint8Array[] = [];
      for (let s = 0; s < slotCount; s++) {
        const val = readNextSlot();
        if (!val) {
          eofReached = true;
          break;
        }
        caseSlots.push(val);
      }
      if (caseSlots.length === slotCount) {
        rows.push(buildRowFromSlotBytes(caseSlots));
      }
    }
  }

  return {
    variables: varDefs.map((v) => v.meta),
    rows,
    sourceFormat: 'sav',
  };
}

// ============================================================================
// STATA .DTA BINARY PARSER (Supports Modern XML-wrapped 117/118/119 & 113-115)
// ============================================================================

export function parseStataDta(buffer: ArrayBuffer): ParsedDataset {
  const bytes = new Uint8Array(buffer);
  const dec = new TextDecoder('utf-8');
  const headText = dec.decode(bytes.subarray(0, Math.min(32, bytes.length)));

  if (headText.startsWith('<stata_dta>')) {
    return parseStataXmlDta(buffer);
  }
  return parseStataClassicDta(buffer);
}

function findTagBytes(haystack: Uint8Array, tag: string, from = 0): number {
  const needle = new TextEncoder().encode(tag);
  outer: for (let i = from; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

function parseStataXmlDta(buffer: ArrayBuffer): ParsedDataset {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const dec = new TextDecoder('utf-8');

  const byteOrderStart = findTagBytes(bytes, '<byteorder>');
  const byteOrderEnd = findTagBytes(bytes, '</byteorder>', byteOrderStart);
  const byteOrder = dec.decode(bytes.subarray(byteOrderStart + 11, byteOrderEnd)).trim();
  const le = byteOrder === 'LSF';

  const kStart = findTagBytes(bytes, '<K>');
  const kEnd = findTagBytes(bytes, '</K>', kStart);
  const nVars = view.getUint16(kStart + 3, le);

  const nStart = findTagBytes(bytes, '<N>');
  const nEnd = findTagBytes(bytes, '</N>', nStart);
  const nObs =
    nEnd - (nStart + 3) === 8
      ? Number(view.getBigUint64(nStart + 3, le))
      : view.getUint32(nStart + 3, le);

  // Variable types (<variable_types>)
  const vtStart = findTagBytes(bytes, '<variable_types>') + '<variable_types>'.length;
  const varTypes: number[] = [];
  for (let i = 0; i < nVars; i++) {
    varTypes.push(view.getUint16(vtStart + i * 2, le));
  }

  // Variable names (<varnames>) - detect slot stride (33 for 117, 129 for 118/119)
  const vnStart = findTagBytes(bytes, '<varnames>') + '<varnames>'.length;
  const vnEnd = findTagBytes(bytes, '</varnames>', vnStart);
  const nameStride = Math.floor((vnEnd - vnStart) / nVars);
  const varNames: string[] = [];
  const usedNames: string[] = [];
  for (let i = 0; i < nVars; i++) {
    const raw = dec
      .decode(bytes.subarray(vnStart + i * nameStride, vnStart + (i + 1) * nameStride))
      .split('\0')[0]
      .trim();
    const clean = sanitizeVarName(raw || `v${i + 1}`, usedNames);
    usedNames.push(clean);
    varNames.push(clean);
  }

  // Variable labels (<variable_labels>)
  const vlStart = findTagBytes(bytes, '<variable_labels>');
  const vlEnd = findTagBytes(bytes, '</variable_labels>', vlStart);
  const varLabels: string[] = Array(nVars).fill('');
  if (vlStart !== -1 && vlEnd !== -1) {
    const contentStart = vlStart + '<variable_labels>'.length;
    const lblStride = Math.floor((vlEnd - contentStart) / nVars);
    for (let i = 0; i < nVars; i++) {
      varLabels[i] = dec
        .decode(bytes.subarray(contentStart + i * lblStride, contentStart + (i + 1) * lblStride))
        .split('\0')[0]
        .trim();
    }
  }

  const variables: VariableMeta[] = varNames.map((name, idx) => {
    const tCode = varTypes[idx];
    const isString = tCode <= 2045 || tCode === 32768;
    const isInt = tCode === 65528 || tCode === 65529 || tCode === 65530;
    return {
      id: `var_dta_${idx}`,
      name,
      type: isString ? 'string' : 'numeric',
      width: isString ? Math.min(255, tCode) : 10,
      decimals: isString || isInt ? 0 : 2,
      label: varLabels[idx] || '',
      valueLabels: {},
      missingValues: [],
      columns: 12,
      align: isString ? 'left' : 'right',
      measure: isString ? 'nominal' : isInt ? 'ordinal' : 'scale',
      role: 'input',
    };
  });

  // Read <data>
  const dataStart = findTagBytes(bytes, '<data>') + '<data>'.length;
  let cursor = dataStart;
  const rows: DataRow[] = [];

  for (let r = 0; r < nObs; r++) {
    const row: DataRow = {};
    for (let c = 0; c < nVars; c++) {
      const tCode = varTypes[c];
      const name = varNames[c];
      if (tCode <= 2045) {
        // Fixed string
        const s = dec.decode(bytes.subarray(cursor, cursor + tCode)).split('\0')[0];
        cursor += tCode;
        row[name] = s === '' ? null : s;
      } else if (tCode === 32768) {
        // strL reference (8 bytes)
        cursor += 8;
        row[name] = null;
      } else if (tCode === 65530) {
        // byte (int8)
        const v = view.getInt8(cursor);
        cursor += 1;
        row[name] = v > 100 ? null : v;
      } else if (tCode === 65529) {
        // int (int16)
        const v = view.getInt16(cursor, le);
        cursor += 2;
        row[name] = v > 32740 ? null : v;
      } else if (tCode === 65528) {
        // long (int32)
        const v = view.getInt32(cursor, le);
        cursor += 4;
        row[name] = v > 2147483620 ? null : v;
      } else if (tCode === 65527) {
        // float (float32)
        const v = view.getFloat32(cursor, le);
        cursor += 4;
        row[name] = !Number.isFinite(v) || v > 1e36 ? null : Number(v.toFixed(4));
      } else if (tCode === 65526) {
        // double (float64)
        const v = view.getFloat64(cursor, le);
        cursor += 8;
        row[name] = !Number.isFinite(v) || v > 1e300 ? null : v;
      } else {
        throw new Error(`Kode tipe Stata .dta tidak didukung: ${tCode}`);
      }
    }
    rows.push(row);
  }

  return { variables, rows, sourceFormat: 'dta' };
}

function parseStataClassicDta(buffer: ArrayBuffer): ParsedDataset {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const dec = new TextDecoder('utf-8');

  const dsFormat = bytes[0];
  if (dsFormat < 113 || dsFormat > 115) {
    throw new Error(`Format Stata .dta (versi ${dsFormat}) tidak dikenali.`);
  }
  const byteOrder = bytes[1]; // 1 = Hilo (BE), 2 = Lohi (LE)
  const le = byteOrder === 2;
  const nVars = view.getUint16(4, le);
  const nObs = view.getUint32(6, le);

  let offset = 109; // After 4-byte header + 2+4 + 1 + 1 + 81 (ds_label) + 18 (timestamp) = 109
  const typlist = Array.from(bytes.subarray(offset, offset + nVars));
  offset += nVars;

  const usedNames: string[] = [];
  const varNames: string[] = [];
  for (let i = 0; i < nVars; i++) {
    const raw = dec.decode(bytes.subarray(offset, offset + 33)).split('\0')[0].trim();
    offset += 33;
    const clean = sanitizeVarName(raw || `v${i + 1}`, usedNames);
    usedNames.push(clean);
    varNames.push(clean);
  }

  offset += (nVars + 1) * 2; // srtlist
  offset += nVars * (dsFormat === 113 ? 12 : 49); // fmtlist
  offset += nVars * 33; // lbllist

  const varLabels: string[] = [];
  for (let i = 0; i < nVars; i++) {
    const lbl = dec.decode(bytes.subarray(offset, offset + 81)).split('\0')[0].trim();
    offset += 81;
    varLabels.push(lbl);
  }

  // Skip expansion fields (1 byte flag + 4 byte len + payload, ends with flag 0 + len 0)
  while (offset + 5 <= buffer.byteLength) {
    const dataType = bytes[offset];
    const len = view.getUint32(offset + 1, le);
    offset += 5;
    if (dataType === 0 && len === 0) break;
    offset += len;
  }

  const variables: VariableMeta[] = varNames.map((name, idx) => {
    const t = typlist[idx];
    const isString = t <= 244;
    const isInt = t === 251 || t === 252 || t === 253;
    return {
      id: `var_dta_${idx}`,
      name,
      type: isString ? 'string' : 'numeric',
      width: isString ? t : 10,
      decimals: isString || isInt ? 0 : 2,
      label: varLabels[idx] || '',
      valueLabels: {},
      missingValues: [],
      columns: 12,
      align: isString ? 'left' : 'right',
      measure: isString ? 'nominal' : isInt ? 'ordinal' : 'scale',
      role: 'input',
    };
  });

  const rows: DataRow[] = [];
  for (let r = 0; r < nObs; r++) {
    const row: DataRow = {};
    for (let c = 0; c < nVars; c++) {
      const t = typlist[c];
      const name = varNames[c];
      if (t <= 244) {
        const s = dec.decode(bytes.subarray(offset, offset + t)).split('\0')[0];
        offset += t;
        row[name] = s === '' ? null : s;
      } else if (t === 251) {
        const v = view.getInt8(offset);
        offset += 1;
        row[name] = v > 100 ? null : v;
      } else if (t === 252) {
        const v = view.getInt16(offset, le);
        offset += 2;
        row[name] = v > 32740 ? null : v;
      } else if (t === 253) {
        const v = view.getInt32(offset, le);
        offset += 4;
        row[name] = v > 2147483620 ? null : v;
      } else if (t === 254) {
        const v = view.getFloat32(offset, le);
        offset += 4;
        row[name] = !Number.isFinite(v) || v > 1e36 ? null : Number(v.toFixed(4));
      } else if (t === 255) {
        const v = view.getFloat64(offset, le);
        offset += 8;
        row[name] = !Number.isFinite(v) || v > 1e300 ? null : v;
      }
    }
    rows.push(row);
  }

  return { variables, rows, sourceFormat: 'dta' };
}

// ============================================================================
// EXPORTS (CSV, XLSX, SPSS .SAV, JSON)
// ============================================================================

export function exportDatasetToCsv(variables: VariableMeta[], rows: DataRow[]): string {
  const fields = variables.map((v) => v.name);
  const data = rows.map((r) => fields.map((f) => r[f] ?? ''));
  return Papa.unparse({ fields, data });
}

export function exportDatasetToXlsxBytes(variables: VariableMeta[], rows: DataRow[]): Uint8Array {
  const fields = variables.map((v) => v.name);
  const aoa = [fields, ...rows.map((r) => fields.map((f) => r[f] ?? ''))];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Dataset');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Uint8Array(out);
}

export function exportDatasetToRichXlsxBytes(
  variables: VariableMeta[],
  rows: DataRow[],
  analyses?: { title: string; testType: string; summaryText: string; interpretationId: string }[]
): Uint8Array {
  const wb = XLSX.utils.book_new();
  const fields = variables.map((v) => v.name);
  const aoa = [fields, ...rows.map((r) => fields.map((f) => r[f] ?? ''))];
  const wsData = XLSX.utils.aoa_to_sheet(aoa);
  XLSX.utils.book_append_sheet(wb, wsData, 'Dataset');

  const metaAoa: (string | number)[][] = [
    ['Nama_Variabel', 'Tipe', 'Lebar', 'Desimal', 'Label_Variabel', 'Skala_Ukur', 'Label_Nilai', 'Missing_Values'],
    ...variables.map((v) => [
      v.name,
      v.type,
      v.width,
      v.decimals,
      v.label || '',
      v.measure,
      Object.entries(v.valueLabels ?? {})
        .map(([k, lbl]) => `${k}=${lbl}`)
        .join('; '),
      (v.missingValues ?? []).join(', '),
    ]),
  ];
  const wsMeta = XLSX.utils.aoa_to_sheet(metaAoa);
  XLSX.utils.book_append_sheet(wb, wsMeta, 'Kamus_Variabel');

  if (analyses && analyses.length > 0) {
    const statAoa: (string | number)[][] = [
      ['Judul_Analisis', 'Jenis_Uji', 'Ringkasan_Output', 'Interpretasi'],
      ...analyses.map((a) => [a.title, a.testType, a.summaryText, a.interpretationId]),
    ];
    const wsStat = XLSX.utils.aoa_to_sheet(statAoa);
    XLSX.utils.book_append_sheet(wb, wsStat, 'Output_Statistik');
  }

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Uint8Array(out);
}

/**
 * Writes a standard binary IBM SPSS System File (.sav, $FL2 little-endian uncompressed)
 * compatible with IBM SPSS Statistics, PSPP, JASP, Jamovi, R (haven), and parseSpssSav().
 */
export function exportDatasetToSpssSavBytes(
  variables: VariableMeta[],
  rows: DataRow[],
  datasetLabel = 'AnalyticsHub nothing. by nad'
): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];

  const pushBytes = (arr: Uint8Array) => chunks.push(arr);
  const pushInt32 = (val: number) => {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setInt32(0, val, true);
    chunks.push(new Uint8Array(buf));
  };
  const pushFloat64 = (val: number) => {
    const buf = new ArrayBuffer(8);
    new DataView(buf).setFloat64(0, val, true);
    chunks.push(new Uint8Array(buf));
  };
  const pushAsciiFixed = (str: string, len: number, padByte = 0x20) => {
    const out = new Uint8Array(len);
    out.fill(padByte);
    const raw = enc.encode(str);
    out.set(raw.subarray(0, len));
    chunks.push(out);
  };

  interface PreparedVar {
    meta: VariableMeta;
    shortName: string;
    isString: boolean;
    strWidth: number; // byte width >= 8 if string
    slotsCount: number; // 1 for numeric, ceil(strWidth/8) for string
    primarySlotIdx: number; // 0-based
    numericMissing: number[];
  }

  const usedShort = new Set<string>();
  const makeShortSpssName = (rawName: string, idx: number): string => {
    let base = rawName
      .toUpperCase()
      .replace(/[^A-Z0-9_]/g, '_')
      .replace(/^[^A-Z]+/, '');
    if (!base) base = `V${idx + 1}`;
    let candidate = base.slice(0, 8);
    let suffix = 1;
    while (usedShort.has(candidate)) {
      const suf = String(suffix++);
      candidate = `${base.slice(0, 8 - suf.length)}${suf}`;
    }
    usedShort.add(candidate);
    return candidate;
  };

  const prepared: PreparedVar[] = [];
  let totalSlots = 0;

  variables.forEach((v, idx) => {
    const isString = v.type !== 'numeric';
    let strWidth = 0;
    let slotsCount = 1;
    if (isString) {
      let maxBytes = Math.max(8, Math.min(255, v.width || 16));
      for (const r of rows) {
        const val = r[v.name];
        if (val !== null && val !== undefined) {
          const bLen = enc.encode(String(val)).length;
          if (bLen > maxBytes) maxBytes = Math.min(255, bLen);
        }
      }
      strWidth = maxBytes;
      slotsCount = Math.max(1, Math.ceil(strWidth / 8));
    }

    const numericMissing = !isString
      ? (v.missingValues ?? [])
          .map((m) => Number(m))
          .filter((n) => Number.isFinite(n))
          .slice(0, 3)
      : [];

    prepared.push({
      meta: v,
      shortName: makeShortSpssName(v.name, idx),
      isString,
      strWidth,
      slotsCount,
      primarySlotIdx: totalSlots,
      numericMissing,
    });
    totalSlots += slotsCount;
  });

  // 1. Header Record (176 bytes)
  pushAsciiFixed('$FL2', 4);
  pushAsciiFixed('@(#) SPSS DATA FILE - AnalyticsHub nothing. by nad', 60);
  pushInt32(2); // layoutCode = 2 (standard IEEE754 LE)
  pushInt32(totalSlots); // nominalCaseSize
  pushInt32(0); // compression = 0 (uncompressed for maximum compatibility)
  pushInt32(0); // weightIndex
  pushInt32(rows.length); // ncases
  pushFloat64(100); // bias
  pushAsciiFixed('08 Dec 26', 9);
  pushAsciiFixed('04:00:00', 8);
  pushAsciiFixed(datasetLabel, 64);
  pushBytes(new Uint8Array(3)); // header padding to 176 bytes

  // 2. Variable Records (Type 2)
  for (const pv of prepared) {
    pushInt32(2);
    pushInt32(pv.isString ? pv.strWidth : 0);
    const labelBytes = pv.meta.label ? enc.encode(pv.meta.label).subarray(0, 255) : new Uint8Array(0);
    pushInt32(labelBytes.length > 0 ? 1 : 0);
    pushInt32(pv.numericMissing.length);

    if (pv.isString) {
      const aFmt = (1 << 16) | ((Math.min(255, pv.strWidth) & 0xff) << 8);
      pushInt32(aFmt);
      pushInt32(aFmt);
    } else {
      const dec = Math.max(0, Math.min(16, pv.meta.decimals || 0));
      const wid = Math.max(dec + 2, Math.min(40, pv.meta.width || 10));
      const fFmt = (5 << 16) | ((wid & 0xff) << 8) | (dec & 0xff);
      pushInt32(fFmt);
      pushInt32(fFmt);
    }

    pushAsciiFixed(pv.shortName, 8);

    if (labelBytes.length > 0) {
      pushInt32(labelBytes.length);
      const paddedLen = Math.ceil(labelBytes.length / 4) * 4;
      const buf = new Uint8Array(paddedLen);
      buf.set(labelBytes);
      pushBytes(buf);
    }

    for (const mv of pv.numericMissing) {
      pushFloat64(mv);
    }

    // String continuation slots if strWidth > 8
    for (let s = 1; s < pv.slotsCount; s++) {
      pushInt32(2);
      pushInt32(-1);
      pushInt32(0);
      pushInt32(0);
      pushInt32(0);
      pushInt32(0);
      pushAsciiFixed('', 8);
    }
  }

  // 3. Value Labels Records (Type 3 + Type 4) for numeric variables
  for (const pv of prepared) {
    if (pv.isString) continue;
    const entries = Object.entries(pv.meta.valueLabels ?? {})
      .map(([k, text]) => ({ num: Number(k), text: String(text).trim() }))
      .filter((e) => Number.isFinite(e.num) && e.text.length > 0);
    if (entries.length === 0) continue;

    pushInt32(3);
    pushInt32(entries.length);
    for (const entry of entries) {
      pushFloat64(entry.num);
      const tBytes = enc.encode(entry.text).subarray(0, 120);
      const total = 1 + tBytes.length;
      const padded = Math.ceil(total / 8) * 8;
      const lblBuf = new Uint8Array(padded);
      lblBuf[0] = tBytes.length;
      lblBuf.set(tBytes, 1);
      pushBytes(lblBuf);
    }
    pushInt32(4);
    pushInt32(1);
    pushInt32(pv.primarySlotIdx + 1); // 1-based slot index
  }

  // 4. Extension Record Type 7 Subtype 13 (Long Variable Names for IBM SPSS)
  if (prepared.length > 0) {
    const mappingStr = prepared.map((pv) => `${pv.shortName}=${pv.meta.name}`).join('\t');
    const mappingBytes = enc.encode(mappingStr);
    pushInt32(7);
    pushInt32(13);
    pushInt32(1);
    pushInt32(mappingBytes.length);
    pushBytes(mappingBytes);
  }

  // 5. Dictionary Termination (Type 999)
  pushInt32(999);
  pushInt32(0);

  // 6. Case Data Records (uncompressed)
  for (const row of rows) {
    for (const pv of prepared) {
      const rawVal = row[pv.meta.name];
      if (!pv.isString) {
        const num =
          rawVal === null || rawVal === undefined || rawVal === ''
            ? NaN
            : typeof rawVal === 'number'
              ? rawVal
              : Number(rawVal);
        pushFloat64(Number.isFinite(num) ? num : -Number.MAX_VALUE);
      } else {
        const str = rawVal === null || rawVal === undefined ? '' : String(rawVal);
        const encoded = enc.encode(str).subarray(0, pv.slotsCount * 8);
        const buf = new Uint8Array(pv.slotsCount * 8);
        buf.fill(0x20);
        buf.set(encoded);
        pushBytes(buf);
      }
    }
  }

  const totalBytes = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalBytes);
  let cursor = 0;
  for (const c of chunks) {
    out.set(c, cursor);
    cursor += c.length;
  }
  return out;
}
