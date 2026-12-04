import { CellValue, DataRow, VariableMeta } from '../types/project';

export function isMissingValue(value: CellValue, variable?: VariableMeta): boolean {
  if (value === null || value === undefined || value === '') return true;
  if (!variable || !variable.missingValues || variable.missingValues.length === 0) {
    return false;
  }
  return variable.missingValues.some((mv) => String(mv) === String(value));
}

export function formatCellDisplay(
  value: CellValue,
  variable: VariableMeta,
  showValueLabels: boolean
): string {
  if (value === null || value === undefined || value === '') {
    return '';
  }
  if (showValueLabels && variable.valueLabels) {
    const mapped = variable.valueLabels[String(value)];
    if (mapped !== undefined) return mapped;
  }
  if (variable.type === 'numeric' && typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    return value.toFixed(variable.decimals);
  }
  return String(value);
}

export function sanitizeVarName(raw: string, existingNames: string[] = []): string {
  let clean = raw
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_]/g, '');
  if (!clean || /^[0-9]/.test(clean)) {
    clean = 'var_' + clean;
  }
  let candidate = clean;
  let idx = 1;
  const lowerSet = new Set(existingNames.map((n) => n.toLowerCase()));
  while (lowerSet.has(candidate.toLowerCase())) {
    candidate = `${clean}_${idx++}`;
  }
  return candidate;
}

// ============================================================================
// SAFE RECURSIVE-DESCENT EXPRESSION PARSER (Compute & Filter)
// Supports: + - * / ^, == != >= <= > <, & && | || !, parentheses,
// string literals ("..." or '...'), numeric literals, variable identifiers,
// and functions: mean, sum, abs, round, sqrt, log, ln, min, max, if, ismissing
// ============================================================================

type TokenType =
  | 'number'
  | 'string'
  | 'ident'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'eof';

interface Token {
  type: TokenType;
  value: string;
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: '(' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ')' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', value: ',' });
      i++;
      continue;
    }
    // Two-char operators
    const two = input.slice(i, i + 2);
    if (['==', '!=', '>=', '<=', '&&', '||', '<>'].includes(two)) {
      tokens.push({ type: 'op', value: two === '<>' ? '!=' : two });
      i += 2;
      continue;
    }
    // Single-char operators
    if ('+-*/^=<>!&|'.includes(ch)) {
      tokens.push({ type: 'op', value: ch === '=' ? '==' : ch });
      i++;
      continue;
    }
    // Strings
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      let str = '';
      while (i < input.length && input[i] !== quote) {
        if (input[i] === '\\' && i + 1 < input.length) {
          i++;
        }
        str += input[i];
        i++;
      }
      if (input[i] === quote) i++;
      tokens.push({ type: 'string', value: str });
      continue;
    }
    // Numbers
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(input[i + 1] ?? ''))) {
      let num = '';
      while (i < input.length && /[0-9.]/.test(input[i])) {
        num += input[i++];
      }
      tokens.push({ type: 'number', value: num });
      continue;
    }
    // Identifiers (variables or function names)
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (i < input.length && /[a-zA-Z0-9_.]/.test(input[i])) {
        ident += input[i++];
      }
      tokens.push({ type: 'ident', value: ident });
      continue;
    }
    throw new Error(`Karakter tidak dikenali dalam ekspresi: "${ch}"`);
  }
  tokens.push({ type: 'eof', value: '' });
  return tokens;
}

type EvalVal = number | string | boolean | null;

function toNum(v: EvalVal): number {
  if (v === null || v === undefined || v === '') return NaN;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number') return v;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function toBool(v: EvalVal): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0 && !Number.isNaN(v);
  if (typeof v === 'string') return v.length > 0 && v !== '0' && v.toLowerCase() !== 'false';
  return false;
}

export function evaluateComputeExpression(
  expression: string,
  row: DataRow,
  variables: VariableMeta[]
): CellValue {
  const trimmed = expression.trim();
  if (!trimmed) return null;
  const tokens = tokenize(trimmed);
  let pos = 0;
  const varMap = new Map<string, VariableMeta>();
  for (const v of variables) {
    varMap.set(v.name.toLowerCase(), v);
  }

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseOr(): EvalVal {
    let left = parseAnd();
    while (peek().type === 'op' && (peek().value === '|' || peek().value === '||')) {
      consume();
      const right = parseAnd();
      left = toBool(left) || toBool(right);
    }
    return left;
  }

  function parseAnd(): EvalVal {
    let left = parseEquality();
    while (peek().type === 'op' && (peek().value === '&' || peek().value === '&&')) {
      consume();
      const right = parseEquality();
      left = toBool(left) && toBool(right);
    }
    return left;
  }

  function parseEquality(): EvalVal {
    let left = parseComparison();
    while (peek().type === 'op' && (peek().value === '==' || peek().value === '!=')) {
      const op = consume().value;
      const right = parseComparison();
      if (left === null || right === null) {
        left = op === '==' ? left === right : left !== right;
      } else if (typeof left === 'number' && typeof right === 'number') {
        left = op === '==' ? left === right : left !== right;
      } else {
        const eq = String(left).toLowerCase() === String(right).toLowerCase();
        left = op === '==' ? eq : !eq;
      }
    }
    return left;
  }

  function parseComparison(): EvalVal {
    let left = parseAddSub();
    while (
      peek().type === 'op' &&
      ['>', '<', '>=', '<='].includes(peek().value)
    ) {
      const op = consume().value;
      const right = parseAddSub();
      const ln = toNum(left);
      const rn = toNum(right);
      if (Number.isNaN(ln) || Number.isNaN(rn)) {
        left = false;
      } else {
        if (op === '>') left = ln > rn;
        else if (op === '<') left = ln < rn;
        else if (op === '>=') left = ln >= rn;
        else left = ln <= rn;
      }
    }
    return left;
  }

  function parseAddSub(): EvalVal {
    let left = parseMulDiv();
    while (peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseMulDiv();
      if (op === '+' && (typeof left === 'string' || typeof right === 'string')) {
        left = `${left ?? ''}${right ?? ''}`;
      } else {
        const ln = toNum(left);
        const rn = toNum(right);
        if (Number.isNaN(ln) || Number.isNaN(rn)) left = null;
        else left = op === '+' ? ln + rn : ln - rn;
      }
    }
    return left;
  }

  function parseMulDiv(): EvalVal {
    let left = parsePower();
    while (peek().type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const right = parsePower();
      const ln = toNum(left);
      const rn = toNum(right);
      if (Number.isNaN(ln) || Number.isNaN(rn)) left = null;
      else if (op === '/') left = rn === 0 ? null : ln / rn;
      else left = ln * rn;
    }
    return left;
  }

  function parsePower(): EvalVal {
    const base = parseUnary();
    if (peek().type === 'op' && peek().value === '^') {
      consume();
      const exp = parsePower();
      const bn = toNum(base);
      const en = toNum(exp);
      if (Number.isNaN(bn) || Number.isNaN(en)) return null;
      return Math.pow(bn, en);
    }
    return base;
  }

  function parseUnary(): EvalVal {
    if (peek().type === 'op' && peek().value === '-') {
      consume();
      const v = toNum(parseUnary());
      return Number.isNaN(v) ? null : -v;
    }
    if (peek().type === 'op' && peek().value === '+') {
      consume();
      return parseUnary();
    }
    if (peek().type === 'op' && peek().value === '!') {
      consume();
      return !toBool(parseUnary());
    }
    return parsePrimary();
  }

  function callFunction(name: string, args: EvalVal[]): EvalVal {
    const fn = name.toLowerCase();
    const nums = args.map(toNum).filter((n) => !Number.isNaN(n));
    switch (fn) {
      case 'mean':
      case 'avg':
        return nums.length === 0 ? null : nums.reduce((a, b) => a + b, 0) / nums.length;
      case 'sum':
        return nums.length === 0 ? null : nums.reduce((a, b) => a + b, 0);
      case 'min':
        return nums.length === 0 ? null : Math.min(...nums);
      case 'max':
        return nums.length === 0 ? null : Math.max(...nums);
      case 'abs':
        return nums.length === 0 ? null : Math.abs(nums[0]);
      case 'sqrt':
        return nums.length === 0 || nums[0] < 0 ? null : Math.sqrt(nums[0]);
      case 'ln':
      case 'log':
        return nums.length === 0 || nums[0] <= 0 ? null : Math.log(nums[0]);
      case 'log10':
        return nums.length === 0 || nums[0] <= 0 ? null : Math.log10(nums[0]);
      case 'round': {
        if (nums.length === 0) return null;
        const dec = nums[1] ?? 0;
        const factor = Math.pow(10, dec);
        return Math.round(nums[0] * factor) / factor;
      }
      case 'if':
      case 'ifelse':
        return toBool(args[0]) ? (args[1] ?? null) : (args[2] ?? null);
      case 'ismissing':
        return args[0] === null || args[0] === undefined || args[0] === '';
      default:
        throw new Error(`Fungsi tidak dikenal: ${name}`);
    }
  }

  function parsePrimary(): EvalVal {
    const tok = peek();
    if (tok.type === 'number') {
      consume();
      return Number(tok.value);
    }
    if (tok.type === 'string') {
      consume();
      return tok.value;
    }
    if (tok.type === 'lparen') {
      consume();
      const val = parseOr();
      if (peek().type === 'rparen') consume();
      return val;
    }
    if (tok.type === 'ident') {
      consume();
      const ident = tok.value;
      if (peek().type === 'lparen') {
        consume();
        const args: EvalVal[] = [];
        if (peek().type !== 'rparen') {
          args.push(parseOr());
          while (peek().type === 'comma') {
            consume();
            args.push(parseOr());
          }
        }
        if (peek().type === 'rparen') consume();
        return callFunction(ident, args);
      }
      if (ident.toLowerCase() === 'true') return true;
      if (ident.toLowerCase() === 'false') return false;
      if (ident.toLowerCase() === 'null' || ident.toLowerCase() === 'na') return null;

      // Exact match first, then case-insensitive match
      if (Object.prototype.hasOwnProperty.call(row, ident)) {
        const vMeta = varMap.get(ident.toLowerCase());
        const val = row[ident];
        return isMissingValue(val, vMeta) ? null : val;
      }
      const matched = varMap.get(ident.toLowerCase());
      if (matched) {
        const val = row[matched.name];
        return isMissingValue(val, matched) ? null : val;
      }
      throw new Error(`Variabel "${ident}" tidak ditemukan`);
    }
    throw new Error('Ekspresi tidak lengkap');
  }

  const res = parseOr();
  if (typeof res === 'boolean') return res ? 1 : 0;
  if (typeof res === 'number' && !Number.isFinite(res)) return null;
  return res;
}

export function evaluateFilterCondition(
  expression: string,
  row: DataRow,
  variables: VariableMeta[]
): boolean {
  if (!expression.trim()) return true;
  const val = evaluateComputeExpression(expression, row, variables);
  return toBool(val);
}

// ============================================================================
// RECODE, SORT, DUMMY, MERGE, APPEND
// ============================================================================

export interface RecodeRule {
  id: string;
  kind: 'exact' | 'range' | 'else';
  fromValue?: string;
  rangeMin?: number;
  rangeMax?: number;
  toValue: string;
}

export function recodeRows(
  rows: DataRow[],
  sourceVar: string,
  targetVar: string,
  rules: RecodeRule[],
  targetType: 'numeric' | 'string',
  copyUnmatched: boolean
): DataRow[] {
  return rows.map((row) => {
    const rawVal = row[sourceVar];
    let matched: string | undefined;

    for (const rule of rules) {
      if (rule.kind === 'exact') {
        if (rawVal !== null && rawVal !== undefined && String(rawVal) === String(rule.fromValue ?? '')) {
          matched = rule.toValue;
          break;
        }
      } else if (rule.kind === 'range') {
        const num = typeof rawVal === 'number' ? rawVal : Number(rawVal);
        if (
          rawVal !== null &&
          rawVal !== '' &&
          Number.isFinite(num) &&
          (rule.rangeMin === undefined || num >= rule.rangeMin) &&
          (rule.rangeMax === undefined || num <= rule.rangeMax)
        ) {
          matched = rule.toValue;
          break;
        }
      }
    }

    if (matched === undefined) {
      const elseRule = rules.find((r) => r.kind === 'else');
      if (elseRule) {
        matched = elseRule.toValue;
      }
    }

    let finalVal: CellValue;
    if (matched !== undefined) {
      if (matched === '' || matched.toLowerCase() === 'sysmis') {
        finalVal = null;
      } else if (targetType === 'numeric') {
        const n = Number(matched);
        finalVal = Number.isFinite(n) ? n : null;
      } else {
        finalVal = matched;
      }
    } else {
      finalVal = copyUnmatched ? (rawVal ?? null) : null;
    }

    return {
      ...row,
      [targetVar]: finalVal,
    };
  });
}

export interface SortKey {
  variable: string;
  direction: 'asc' | 'desc';
}

export function sortRows(
  rows: DataRow[],
  sortKeys: SortKey[],
  variables: VariableMeta[]
): DataRow[] {
  if (sortKeys.length === 0) return rows;
  const varMap = new Map(variables.map((v) => [v.name, v]));
  return [...rows].sort((a, b) => {
    for (const key of sortKeys) {
      const vMeta = varMap.get(key.variable);
      const va = a[key.variable];
      const vb = b[key.variable];
      const missingA = isMissingValue(va, vMeta);
      const missingB = isMissingValue(vb, vMeta);
      if (missingA && missingB) continue;
      if (missingA) return 1;
      if (missingB) return -1;

      let cmp = 0;
      if (typeof va === 'number' && typeof vb === 'number') {
        cmp = va - vb;
      } else {
        cmp = String(va).localeCompare(String(vb), 'id', { numeric: true });
      }
      if (cmp !== 0) {
        return key.direction === 'asc' ? cmp : -cmp;
      }
    }
    return 0;
  });
}

export function createDummyVariables(
  variables: VariableMeta[],
  rows: DataRow[],
  sourceVarName: string
): { newVariables: VariableMeta[]; newRows: DataRow[]; createdNames: string[] } {
  const sourceVar = variables.find((v) => v.name === sourceVarName);
  if (!sourceVar) throw new Error(`Variabel "${sourceVarName}" tidak ditemukan`);

  const categories = Array.from(
    new Set(
      rows
        .map((r) => r[sourceVarName])
        .filter((v) => !isMissingValue(v, sourceVar))
        .map((v) => String(v))
    )
  ).sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));

  if (categories.length === 0) {
    throw new Error('Tidak ada kategori valid untuk dibuatkan dummy variable.');
  }

  const existingNames = variables.map((v) => v.name);
  const createdVars: VariableMeta[] = [];
  const catToVarName = new Map<string, string>();

  for (const cat of categories) {
    const rawLabel = sourceVar.valueLabels?.[cat] ?? cat;
    const dummyName = sanitizeVarName(`${sourceVarName}_${cat}`, [
      ...existingNames,
      ...createdVars.map((v) => v.name),
    ]);
    catToVarName.set(cat, dummyName);
    createdVars.push({
      id: `var_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: dummyName,
      type: 'numeric',
      width: 4,
      decimals: 0,
      label: `Dummy: ${sourceVar.label || sourceVarName} = ${rawLabel}`,
      valueLabels: { '0': 'Tidak / Lainnya', '1': String(rawLabel) },
      missingValues: [],
      columns: 10,
      align: 'right',
      measure: 'nominal',
      role: 'input',
    });
  }

  const newRows = rows.map((row) => {
    const val = row[sourceVarName];
    const isMiss = isMissingValue(val, sourceVar);
    const updates: DataRow = { ...row };
    for (const [cat, dName] of catToVarName.entries()) {
      updates[dName] = isMiss ? null : String(val) === cat ? 1 : 0;
    }
    return updates;
  });

  return {
    newVariables: [...variables, ...createdVars],
    newRows,
    createdNames: createdVars.map((v) => v.name),
  };
}

export function mergeDatasetsByKey(
  baseVars: VariableMeta[],
  baseRows: DataRow[],
  incomingVars: VariableMeta[],
  incomingRows: DataRow[],
  keyVar: string
): { variables: VariableMeta[]; rows: DataRow[] } {
  const baseHasKey = baseVars.some((v) => v.name === keyVar);
  const incHasKey = incomingVars.some((v) => v.name === keyVar);
  if (!baseHasKey || !incHasKey) {
    throw new Error(`Variabel kunci "${keyVar}" harus ada di kedua dataset.`);
  }

  const incomingByKey = new Map<string, DataRow>();
  for (const r of incomingRows) {
    const k = r[keyVar];
    if (k !== null && k !== undefined && k !== '') {
      incomingByKey.set(String(k), r);
    }
  }

  const baseVarNames = baseVars.map((v) => v.name);
  const addedVars: VariableMeta[] = [];
  const renameMap = new Map<string, string>();

  for (const iv of incomingVars) {
    if (iv.name === keyVar) continue;
    const finalName = baseVarNames.includes(iv.name)
      ? sanitizeVarName(`${iv.name}_merged`, [...baseVarNames, ...addedVars.map((v) => v.name)])
      : iv.name;
    renameMap.set(iv.name, finalName);
    addedVars.push({ ...iv, name: finalName });
  }

  const mergedRows = baseRows.map((row) => {
    const k = row[keyVar];
    const match = k !== null && k !== undefined ? incomingByKey.get(String(k)) : undefined;
    const nextRow: DataRow = { ...row };
    for (const [origName, finalName] of renameMap.entries()) {
      nextRow[finalName] = match ? (match[origName] ?? null) : null;
    }
    return nextRow;
  });

  return {
    variables: [...baseVars, ...addedVars],
    rows: mergedRows,
  };
}

export function appendDatasets(
  baseVars: VariableMeta[],
  baseRows: DataRow[],
  incomingVars: VariableMeta[],
  incomingRows: DataRow[]
): { variables: VariableMeta[]; rows: DataRow[] } {
  const baseMap = new Map(baseVars.map((v) => [v.name, v]));
  const extraVars = incomingVars.filter((iv) => !baseMap.has(iv.name));
  const allVars = [...baseVars, ...extraVars];

  const normalizedIncoming = incomingRows.map((r) => {
    const row: DataRow = {};
    for (const v of allVars) {
      row[v.name] = r[v.name] ?? null;
    }
    return row;
  });

  const normalizedBase = baseRows.map((r) => {
    const row: DataRow = {};
    for (const v of allVars) {
      row[v.name] = r[v.name] ?? null;
    }
    return row;
  });

  return {
    variables: allVars,
    rows: [...normalizedBase, ...normalizedIncoming],
  };
}

// ============================================================================
// QUICK SUMMARY & STATA / R COMMAND INTERPRETERS FOR MODE STATA & MODE R
// ============================================================================

export interface QuickSummary {
  name: string;
  n: number;
  missing: number;
  mean: number | null;
  sd: number | null;
  min: number | null;
  max: number | null;
  median: number | null;
  uniqueCount: number;
}

export function computeQuickSummary(rows: DataRow[], variable: VariableMeta): QuickSummary {
  const validValues = rows
    .map((r) => r[variable.name])
    .filter((v) => !isMissingValue(v, variable));
  const missing = rows.length - validValues.length;
  const uniqueCount = new Set(validValues.map(String)).size;

  if (variable.type !== 'numeric') {
    return {
      name: variable.name,
      n: validValues.length,
      missing,
      mean: null,
      sd: null,
      min: null,
      max: null,
      median: null,
      uniqueCount,
    };
  }

  const nums = validValues
    .map((v) => (typeof v === 'number' ? v : Number(v)))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);

  if (nums.length === 0) {
    return {
      name: variable.name,
      n: 0,
      missing,
      mean: null,
      sd: null,
      min: null,
      max: null,
      median: null,
      uniqueCount: 0,
    };
  }

  const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
  const variance =
    nums.length > 1
      ? nums.reduce((acc, x) => acc + Math.pow(x - mean, 2), 0) / (nums.length - 1)
      : 0;
  const mid = Math.floor(nums.length / 2);
  const median = nums.length % 2 === 0 ? (nums[mid - 1] + nums[mid]) / 2 : nums[mid];

  return {
    name: variable.name,
    n: nums.length,
    missing,
    mean,
    sd: Math.sqrt(variance),
    min: nums[0],
    max: nums[nums.length - 1],
    median,
    uniqueCount,
  };
}

export interface CommandResult {
  output: string;
  updatedVariables?: VariableMeta[];
  updatedRows?: DataRow[];
  updatedFilter?: string;
  isError?: boolean;
}

export function runStataLikeCommand(
  rawCommand: string,
  variables: VariableMeta[],
  rows: DataRow[]
): CommandResult {
  const cmd = rawCommand.trim();
  if (!cmd) return { output: '' };

  const parts = cmd.split(/\s+/);
  const verb = parts[0].toLowerCase();

  if (verb === 'help') {
    return {
      output: [
        'Perintah Stata Mode yang tersedia:',
        '  describe                   — Tampilkan daftar variabel & tipe',
        '  summarize [var1 var2 ...]  — Statistik deskriptif ringkas',
        '  list [n]                   — Tampilkan n baris pertama (default 5)',
        '  sort var1 [var2]           — Urutkan data secara ascending',
        '  gen newvar = expr          — Buat variabel baru (contoh: gen total = a + b)',
        '  keep if expr               — Filter baris sesuai kondisi',
        '  drop var1                  — Hapus variabel',
      ].join('\n'),
    };
  }

  if (verb === 'describe' || verb === 'des' || verb === 'd') {
    const lines = [
      `Observations: ${rows.length}   Variables: ${variables.length}`,
      '-----------------------------------------------------------------',
      'Variabel             Tipe      Measure    Label',
      '-----------------------------------------------------------------',
      ...variables.map(
        (v) =>
          `${v.name.padEnd(20)} ${v.type.padEnd(9)} ${v.measure.padEnd(10)} ${v.label || '-'}`
      ),
    ];
    return { output: lines.join('\n') };
  }

  if (verb === 'summarize' || verb === 'sum' || verb === 'su') {
    const targets =
      parts.length > 1
        ? variables.filter((v) => parts.slice(1).includes(v.name))
        : variables.filter((v) => v.type === 'numeric');
    if (targets.length === 0) {
      return { output: 'Variabel tidak ditemukan atau bukan bertipe numerik.', isError: true };
    }
    const lines = [
      'Variable        |     Obs        Mean    Std. dev.       Min        Max',
      '----------------+---------------------------------------------------------',
      ...targets.map((v) => {
        const s = computeQuickSummary(rows, v);
        const fmt = (n: number | null) => (n === null ? '       .' : n.toFixed(2).padStart(10));
        return `${v.name.slice(0, 15).padEnd(15)} | ${String(s.n).padStart(7)} ${fmt(s.mean)} ${fmt(s.sd)} ${fmt(s.min)} ${fmt(s.max)}`;
      }),
    ];
    return { output: lines.join('\n') };
  }

  if (verb === 'list' || verb === 'l') {
    const count = Math.min(20, Math.max(1, Number(parts[1]) || 5));
    const cols = variables.slice(0, 6).map((v) => v.name);
    const header = cols.map((c) => c.slice(0, 12).padEnd(13)).join(' ');
    const rowLines = rows.slice(0, count).map((r, i) => {
      const cells = cols.map((c) => String(r[c] ?? '.').slice(0, 12).padEnd(13)).join(' ');
      return `${String(i + 1).padStart(3)}. ${cells}`;
    });
    return { output: [`     ${header}`, ...rowLines].join('\n') };
  }

  if (verb === 'sort') {
    const keys = parts.slice(1).filter((name) => variables.some((v) => v.name === name));
    if (keys.length === 0) {
      return { output: 'Gunakan: sort nama_variabel', isError: true };
    }
    const nextRows = sortRows(
      rows,
      keys.map((variable) => ({ variable, direction: 'asc' })),
      variables
    );
    return {
      output: `Data diurutkan berdasarkan: ${keys.join(', ')}`,
      updatedRows: nextRows,
    };
  }

  if (verb === 'gen' || verb === 'generate') {
    const rest = cmd.slice(parts[0].length).trim();
    const eqIdx = rest.indexOf('=');
    if (eqIdx === -1) {
      return { output: 'Sintaks salah. Contoh: gen skor_total = var1 + var2', isError: true };
    }
    const newVarRaw = rest.slice(0, eqIdx).trim();
    const expr = rest.slice(eqIdx + 1).trim();
    const newVar = sanitizeVarName(newVarRaw, variables.map((v) => v.name));
    try {
      const nextRows = rows.map((r) => ({
        ...r,
        [newVar]: evaluateComputeExpression(expr, r, variables),
      }));
      const isStr = nextRows.some((r) => typeof r[newVar] === 'string');
      const newMeta: VariableMeta = {
        id: `var_${Date.now()}`,
        name: newVar,
        type: isStr ? 'string' : 'numeric',
        width: 12,
        decimals: isStr ? 0 : 2,
        label: `Computed: ${expr}`,
        valueLabels: {},
        missingValues: [],
        columns: 12,
        align: isStr ? 'left' : 'right',
        measure: isStr ? 'nominal' : 'scale',
        role: 'input',
      };
      return {
        output: `Variabel "${newVar}" berhasil dibuat (${nextRows.length} baris).`,
        updatedVariables: [...variables, newMeta],
        updatedRows: nextRows,
      };
    } catch (e) {
      return { output: (e as Error).message, isError: true };
    }
  }

  if (verb === 'keep' && parts[1]?.toLowerCase() === 'if') {
    const cond = cmd.replace(/^keep\s+if\s+/i, '').trim();
    try {
      const matchedCount = rows.filter((r) => evaluateFilterCondition(cond, r, variables)).length;
      return {
        output: `Filter aktif diterapkan: "${cond}" (${matchedCount} dari ${rows.length} baris terpilih).`,
        updatedFilter: cond,
      };
    } catch (e) {
      return { output: (e as Error).message, isError: true };
    }
  }

  if (verb === 'drop') {
    const target = parts[1];
    if (!target || !variables.some((v) => v.name === target)) {
      return { output: `Variabel "${target ?? ''}" tidak ditemukan.`, isError: true };
    }
    const nextVars = variables.filter((v) => v.name !== target);
    const nextRows = rows.map((r) => {
      const copy = { ...r };
      delete copy[target];
      return copy;
    });
    return {
      output: `Variabel "${target}" dihapus.`,
      updatedVariables: nextVars,
      updatedRows: nextRows,
    };
  }

  return {
    output: `Perintah "${verb}" belum dikenali di Data Editor Mode Stata. Ketik "help" untuk daftar perintah.`,
    isError: true,
  };
}

export function runRLikeCommand(
  rawCommand: string,
  variables: VariableMeta[],
  rows: DataRow[]
): CommandResult {
  const cmd = rawCommand.trim();
  if (!cmd) return { output: '' };

  if (cmd === 'help()' || cmd === 'help') {
    return {
      output: [
        'Perintah R Mode yang tersedia untuk Data Editor:',
        '  names(df)                  — Daftar nama variabel',
        '  str(df)                    — Struktur dataset (dimensi & tipe)',
        '  head(df)                   — 6 baris pertama dataset',
        '  summary(df)                — Ringkasan statistik tiap variabel',
        '  df$newvar <- expr          — Tambah variabel baru lewat ekspresi',
      ].join('\n'),
    };
  }

  if (/^names\s*\(\s*df\s*\)$/i.test(cmd)) {
    return {
      output: variables.map((v, i) => `[${i + 1}] "${v.name}"`).join('  '),
    };
  }

  if (/^str\s*\(\s*df\s*\)$/i.test(cmd)) {
    const lines = [
      `'data.frame':\t${rows.length} obs. of  ${variables.length} variables:`,
      ...variables.map((v) => {
        const sample = rows.slice(0, 4).map((r) => r[v.name] ?? 'NA').join(' ');
        const rType = v.type === 'numeric' ? 'num' : 'chr';
        return ` $ ${v.name.padEnd(18)}: ${rType}  ${sample}`;
      }),
    ];
    return { output: lines.join('\n') };
  }

  if (/^head\s*\(\s*df\s*\)$/i.test(cmd)) {
    return runStataLikeCommand('list 6', variables, rows);
  }

  if (/^summary\s*\(\s*df\s*\)$/i.test(cmd)) {
    return runStataLikeCommand('summarize', variables, rows);
  }

  const assignMatch = cmd.match(/^df\$([a-zA-Z0-9_]+)\s*(?:<-|=)\s*(.+)$/);
  if (assignMatch) {
    return runStataLikeCommand(`gen ${assignMatch[1]} = ${assignMatch[2]}`, variables, rows);
  }

  return {
    output: `Error: ekspresi "${cmd}" belum didukung di R Data Editor console. Ketik help() untuk panduan.`,
    isError: true,
  };
}
