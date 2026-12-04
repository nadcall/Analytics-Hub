import { DataRow, SavedAnalysisRecord, VariableMeta } from '../types/project';
import { isMissingValue } from './dataEngine';

// ============================================================================
// SPECIAL MATH FUNCTIONS (Gamma, Beta, Normal, Student-t, F, Chi-Square CDFs)
// ============================================================================

function logGamma(z: number): number {
  const cof = [
    76.18009172947146, -86.50532032941677, 24.01409824083091,
    -1.231739572450155, 0.001208650973866179, -0.000005395239384953,
  ];
  let x = z;
  let y = z;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) {
    ser += cof[j] / ++y;
  }
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

function betacf(a: number, b: number, x: number): number {
  const MAXIT = 200;
  const EPS = 3e-12;
  const FPMIN = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

function betai(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(a, b, x)) / a;
  }
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

function gammq(a: number, x: number): number {
  if (x <= 0) return 1;
  if (x < a + 1) {
    // Series representation for P(a,x), return 1 - P
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= 200; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 3e-12) break;
    }
    const p = sum * Math.exp(-x + a * Math.log(x) - logGamma(a));
    return Math.max(0, Math.min(1, 1 - p));
  }
  // Continued fraction for Q(a,x)
  const FPMIN = 1e-30;
  let b = x + 1 - a;
  let c = 1 / FPMIN;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 200; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = b + an / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 3e-12) break;
  }
  return Math.max(0, Math.min(1, Math.exp(-x + a * Math.log(x) - logGamma(a)) * h));
}

export function normalCdf(z: number): number {
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t) *
      Math.exp(-x * x);
  return 0.5 * (1 + sign * y);
}

export function studentTPValue(t: number, df: number): number {
  if (!Number.isFinite(t) || df <= 0) return 1;
  const x = df / (df + t * t);
  return Math.max(0, Math.min(1, betai(df / 2, 0.5, x)));
}

export function tCritical95(df: number): number {
  // Binary search two-tailed p = 0.05
  let lo = 1.5;
  let hi = 20;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (studentTPValue(mid, df) > 0.05) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function fDistPValue(f: number, df1: number, df2: number): number {
  if (!Number.isFinite(f) || f <= 0 || df1 <= 0 || df2 <= 0) return 1;
  const x = df2 / (df2 + df1 * f);
  return Math.max(0, Math.min(1, betai(df2 / 2, df1 / 2, x)));
}

export function chiSquarePValue(chi2: number, df: number): number {
  if (!Number.isFinite(chi2) || chi2 <= 0 || df <= 0) return 1;
  return gammq(df / 2, chi2 / 2);
}

// BIC-based Bayes Factor BF10 approximation (Wagenmakers, 2007)
function bicBayesFactor10(r2: number, n: number, kDiff = 1): number {
  if (n <= 2 || r2 <= 0 || r2 >= 1) return r2 >= 1 ? 9999 : 1;
  const deltaBic = n * Math.log(1 - r2) + kDiff * Math.log(n);
  const bf10 = Math.exp(-0.5 * deltaBic);
  return Math.min(999999, Math.max(0.001, bf10));
}

// ============================================================================
// NUMERIC VECTOR HELPERS & LINEAR ALGEBRA
// ============================================================================

function extractNumericVector(rows: DataRow[], variables: VariableMeta[], varName: string): number[] {
  const vMeta = variables.find((v) => v.name === varName);
  const out: number[] = [];
  for (const r of rows) {
    const val = r[varName];
    if (isMissingValue(val, vMeta)) continue;
    const n = typeof val === 'number' ? val : Number(val);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

function extractAlignedNumericRows(
  rows: DataRow[],
  variables: VariableMeta[],
  varNames: string[]
): number[][] {
  const metas = varNames.map((n) => variables.find((v) => v.name === n));
  const out: number[][] = [];
  for (const r of rows) {
    const vec: number[] = [];
    let valid = true;
    for (let i = 0; i < varNames.length; i++) {
      const val = r[varNames[i]];
      if (isMissingValue(val, metas[i])) {
        valid = false;
        break;
      }
      const n = typeof val === 'number' ? val : Number(val);
      if (!Number.isFinite(n)) {
        valid = false;
        break;
      }
      vec.push(n);
    }
    if (valid) out.push(vec);
  }
  return out;
}

function meanOf(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

function sdOf(xs: number[], m?: number): number {
  if (xs.length < 2) return 0;
  const mu = m ?? meanOf(xs);
  const ss = xs.reduce((a, x) => a + (x - mu) * (x - mu), 0);
  return Math.sqrt(ss / (xs.length - 1));
}

function medianOf(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function rankVector(xs: number[]): number[] {
  const indexed = xs.map((val, idx) => ({ val, idx })).sort((a, b) => a.val - b.val);
  const ranks = new Array<number>(xs.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].val === indexed[i].val) {
      j++;
    }
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) {
      ranks[indexed[k].idx] = avgRank;
    }
    i = j + 1;
  }
  return ranks;
}

function pearsonPair(xs: number[], ys: number[]): { r: number; p: number } {
  const n = xs.length;
  if (n < 3) return { r: 0, p: 1 };
  const mx = meanOf(xs);
  const my = meanOf(ys);
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const ax = xs[i] - mx;
    const ay = ys[i] - my;
    num += ax * ay;
    dx += ax * ax;
    dy += ay * ay;
  }
  if (dx === 0 || dy === 0) return { r: 0, p: 1 };
  const r = Math.max(-1, Math.min(1, num / Math.sqrt(dx * dy)));
  if (Math.abs(r) >= 1) return { r, p: 0 };
  const t = r * Math.sqrt((n - 2) / (1 - r * r));
  return { r, p: studentTPValue(t, n - 2) };
}

function invertMatrix(matrix: number[][]): number[][] | null {
  const n = matrix.length;
  const aug = matrix.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(aug[r][col]) > Math.abs(aug[pivotRow][col])) pivotRow = r;
    }
    if (Math.abs(aug[pivotRow][col]) < 1e-12) return null;
    [aug[col], aug[pivotRow]] = [aug[pivotRow], aug[col]];
    const div = aug[col][col];
    for (let c = 0; c < 2 * n; c++) aug[col][c] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      for (let c = 0; c < 2 * n; c++) aug[r][c] -= factor * aug[col][c];
    }
  }
  return aug.map((row) => row.slice(n));
}

function jacobiEigenSymmetric(A: number[][], maxIter = 120): { values: number[]; vectors: number[][] } {
  const n = A.length;
  const mat = A.map((r) => [...r]);
  const V: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j): number => (i === j ? 1 : 0))
  );

  for (let iter = 0; iter < maxIter; iter++) {
    let p = 0;
    let q = 1;
    let maxVal = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (Math.abs(mat[i][j]) > maxVal) {
          maxVal = Math.abs(mat[i][j]);
          p = i;
          q = j;
        }
      }
    }
    if (maxVal < 1e-10) break;

    const app = mat[p][p];
    const aqq = mat[q][q];
    const apq = mat[p][q];
    const tau = (aqq - app) / (2 * apq);
    const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    mat[p][p] = app - t * apq;
    mat[q][q] = aqq + t * apq;
    mat[p][q] = 0;
    mat[q][p] = 0;

    for (let r = 0; r < n; r++) {
      if (r !== p && r !== q) {
        const mrp = mat[r][p];
        const mrq = mat[r][q];
        mat[r][p] = c * mrp - s * mrq;
        mat[p][r] = mat[r][p];
        mat[r][q] = s * mrp + c * mrq;
        mat[q][r] = mat[r][q];
      }
      const vrp = V[r][p];
      const vrq = V[r][q];
      V[r][p] = c * vrp - s * vrq;
      V[r][q] = s * vrp + c * vrq;
    }
  }

  const pairs = Array.from({ length: n }, (_, i) => ({
    val: mat[i][i],
    vec: V.map((row) => row[i]),
  })).sort((a, b) => b.val - a.val);

  return {
    values: pairs.map((p) => p.val),
    vectors: pairs.map((p) => p.vec),
  };
}

function fmt(n: number | null | undefined, dec = 3): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return n.toFixed(dec);
}

function fmtP(p: number): string {
  if (!Number.isFinite(p)) return '—';
  if (p < 0.001) return '< .001';
  return p.toFixed(3);
}

// ============================================================================
// STATISTICAL TESTS
// ============================================================================

export function analyzeDescriptives(
  rows: DataRow[],
  variables: VariableMeta[],
  varNames: string[]
): SavedAnalysisRecord {
  if (varNames.length === 0) throw new Error('Pilih minimal satu variabel numerik.');
  const tableRows: (string | number)[][] = [];
  const normRows: (string | number)[][] = [];

  for (const name of varNames) {
    const vec = extractNumericVector(rows, variables, name);
    const missing = rows.length - vec.length;
    if (vec.length === 0) {
      tableRows.push([name, 0, missing, '—', '—', '—', '—', '—', '—']);
      continue;
    }
    const sorted = [...vec].sort((a, b) => a - b);
    const n = vec.length;
    const mu = meanOf(vec);
    const sd = sdOf(vec, mu);
    const se = n > 0 ? sd / Math.sqrt(n) : 0;
    const med = medianOf(sorted);
    const q1 = medianOf(sorted.slice(0, Math.floor(n / 2)));
    const q3 = medianOf(sorted.slice(Math.ceil(n / 2)));

    let m3 = 0;
    let m4 = 0;
    if (sd > 0 && n > 2) {
      for (const x of vec) {
        const z = (x - mu) / sd;
        m3 += Math.pow(z, 3);
        m4 += Math.pow(z, 4);
      }
      m3 /= n;
      m4 = m4 / n - 3;
    }

    // Jarque-Bera normality statistic + p-value
    const jb = (n / 6) * (m3 * m3 + (m4 * m4) / 4);
    const jbP = n >= 4 ? chiSquarePValue(jb, 2) : 1;

    tableRows.push([
      name,
      n,
      missing,
      fmt(mu, 3),
      fmt(se, 3),
      fmt(sd, 3),
      fmt(med, 3),
      fmt(q3 - q1, 3),
      `${fmt(sorted[0], 2)} / ${fmt(sorted[n - 1], 2)}`,
    ]);
    normRows.push([
      name,
      n,
      fmt(m3, 3),
      fmt(m4, 3),
      fmt(jb, 3),
      fmtP(jbP),
      jbP >= 0.05 ? 'Normal (p ≥ .05)' : 'Tidak Normal (p < .05)',
    ]);
  }

  return {
    id: `an_${Date.now()}`,
    title: `Statistik Deskriptif & Uji Normalitas (${varNames.join(', ')})`,
    testType: 'descriptives',
    createdAt: new Date().toISOString(),
    summaryText: `${varNames.length} variabel dianalisis (N total = ${rows.length}).`,
    tables: [
      {
        title: 'Statistik Deskriptif (Format APA)',
        headers: ['Variabel', 'N', 'Missing', 'Mean', 'SE', 'SD', 'Median', 'IQR', 'Min / Max'],
        rows: tableRows,
      },
      {
        title: 'Uji Normalitas & Bentuk Distribusi (Jarque-Bera)',
        headers: ['Variabel', 'N', 'Skewness', 'Excess Kurtosis', 'JB Stat', 'p', 'Keputusan'],
        rows: normRows,
      },
    ],
    interpretationId: `Sebanyak ${varNames.length} variabel dianalisis. Variabel dengan nilai p ≥ 0.05 pada uji normalitas memenuhi asumsi distribusi normal untuk analisis parametrik (uji-t, ANOVA, regresi).`,
    interpretationEn: `${varNames.length} variable(s) analyzed. Variables with p ≥ .05 meet normality assumptions for parametric tests.`,
    syntax: {
      r: `library(psych)\ndescribe(df[, c(${varNames.map((v) => `"${v}"`).join(', ')})])`,
      python: `import scipy.stats as stats\ndf[[${varNames.map((v) => `"${v}"`).join(', ')}]].describe()`,
      stata: `summarize ${varNames.join(' ')}, detail`,
    },
  };
}

export function analyzeFrequencies(
  rows: DataRow[],
  variables: VariableMeta[],
  varName: string
): SavedAnalysisRecord {
  const vMeta = variables.find((v) => v.name === varName);
  const counts = new Map<string, number>();
  let validN = 0;
  let missingN = 0;

  for (const r of rows) {
    const val = r[varName];
    if (isMissingValue(val, vMeta)) {
      missingN++;
    } else {
      validN++;
      const k = String(val);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }

  const sortedKeys = Array.from(counts.keys()).sort((a, b) =>
    a.localeCompare(b, 'id', { numeric: true })
  );
  let cumPct = 0;
  const tableRows: (string | number)[][] = sortedKeys.map((k) => {
    const freq = counts.get(k)!;
    const pct = rows.length > 0 ? (freq / rows.length) * 100 : 0;
    const validPct = validN > 0 ? (freq / validN) * 100 : 0;
    cumPct += validPct;
    const lbl = vMeta?.valueLabels?.[k];
    return [
      lbl ? `${k} (${lbl})` : k,
      freq,
      `${pct.toFixed(1)}%`,
      `${validPct.toFixed(1)}%`,
      `${Math.min(100, cumPct).toFixed(1)}%`,
    ];
  });
  tableRows.push(['Total Valid', validN, `${((validN / Math.max(1, rows.length)) * 100).toFixed(1)}%`, '100.0%', '—']);
  if (missingN > 0) {
    tableRows.push(['Missing', missingN, `${((missingN / Math.max(1, rows.length)) * 100).toFixed(1)}%`, '—', '—']);
  }

  return {
    id: `an_${Date.now()}`,
    title: `Distribusi Frekuensi: ${varName}`,
    testType: 'frequencies',
    createdAt: new Date().toISOString(),
    summaryText: `Valid N = ${validN}, Missing = ${missingN}, Kategori = ${sortedKeys.length}`,
    tables: [
      {
        title: `Tabel Frekuensi — ${vMeta?.label || varName}`,
        headers: ['Kategori / Nilai', 'Frekuensi', 'Persen', 'Valid %', 'Kumulatif %'],
        rows: tableRows,
      },
    ],
    interpretationId: `Variabel ${varName} memiliki ${sortedKeys.length} kategori unik dengan total ${validN} observasi valid (${missingN} missing).`,
    interpretationEn: `Variable ${varName} has ${sortedKeys.length} unique categories across ${validN} valid cases.`,
    syntax: {
      r: `table(df$${varName}, useNA = "ifany")\nprop.table(table(df$${varName})) * 100`,
      python: `df["${varName}"].value_counts(dropna=False)\ndf["${varName}"].value_counts(normalize=True) * 100`,
      stata: `tabulate ${varName}, missing`,
    },
  };
}

export function analyzeCrosstabChiSquare(
  rows: DataRow[],
  variables: VariableMeta[],
  rowVar: string,
  colVar: string
): SavedAnalysisRecord {
  if (!rowVar || !colVar || rowVar === colVar) {
    throw new Error('Pilih dua variabel kategorikal yang berbeda untuk Crosstab.');
  }
  const rMeta = variables.find((v) => v.name === rowVar);
  const cMeta = variables.find((v) => v.name === colVar);

  const validPairs: { r: string; c: string }[] = [];
  for (const row of rows) {
    const rv = row[rowVar];
    const cv = row[colVar];
    if (!isMissingValue(rv, rMeta) && !isMissingValue(cv, cMeta)) {
      validPairs.push({ r: String(rv), c: String(cv) });
    }
  }
  if (validPairs.length === 0) throw new Error('Tidak ada data valid berpasangan.');

  const rowKeys = Array.from(new Set(validPairs.map((p) => p.r))).sort((a, b) =>
    a.localeCompare(b, 'id', { numeric: true })
  );
  const colKeys = Array.from(new Set(validPairs.map((p) => p.c))).sort((a, b) =>
    a.localeCompare(b, 'id', { numeric: true })
  );

  const matrix = rowKeys.map(() => colKeys.map(() => 0));
  for (const p of validPairs) {
    matrix[rowKeys.indexOf(p.r)][colKeys.indexOf(p.c)]++;
  }

  const totalN = validPairs.length;
  const rowTotals = matrix.map((r) => r.reduce((a, b) => a + b, 0));
  const colTotals = colKeys.map((_, ci) => matrix.reduce((a, r) => a + r[ci], 0));

  let chi2 = 0;
  for (let i = 0; i < rowKeys.length; i++) {
    for (let j = 0; j < colKeys.length; j++) {
      const exp = (rowTotals[i] * colTotals[j]) / totalN;
      if (exp > 0) chi2 += Math.pow(matrix[i][j] - exp, 2) / exp;
    }
  }
  const df = Math.max(1, (rowKeys.length - 1) * (colKeys.length - 1));
  const p = chiSquarePValue(chi2, df);
  const minDim = Math.max(1, Math.min(rowKeys.length - 1, colKeys.length - 1));
  const cramersV = Math.sqrt(chi2 / (totalN * minDim));

  const formatKey = (meta: VariableMeta | undefined, k: string) =>
    meta?.valueLabels?.[k] ? `${k} (${meta.valueLabels[k]})` : k;

  const ctHeaders = [rowVar, ...colKeys.map((c) => formatKey(cMeta, c)), 'Total'];
  const ctRows: (string | number)[][] = rowKeys.map((rk, i) => [
    formatKey(rMeta, rk),
    ...matrix[i],
    rowTotals[i],
  ]);
  ctRows.push(['Total', ...colTotals, totalN]);

  return {
    id: `an_${Date.now()}`,
    title: `Crosstab & Uji Chi-Square: ${rowVar} × ${colVar}`,
    testType: 'crosstab',
    createdAt: new Date().toISOString(),
    summaryText: `χ²(${df}) = ${chi2.toFixed(3)}, p = ${fmtP(p)}, Cramér's V = ${cramersV.toFixed(3)}`,
    tables: [
      {
        title: `Tabel Kontingensi (${rowVar} × ${colVar})`,
        headers: ctHeaders,
        rows: ctRows,
      },
      {
        title: 'Uji Chi-Square Independensi',
        headers: ['Statistik', 'Nilai', 'df', 'p', "Cramér's V"],
        rows: [['Pearson Chi-Square', fmt(chi2, 3), df, fmtP(p), fmt(cramersV, 3)]],
      },
    ],
    interpretationId:
      p < 0.05
        ? `Terdapat hubungan yang signifikan secara statistik antara ${rowVar} dan ${colVar} (χ²(${df}) = ${chi2.toFixed(2)}, p = ${fmtP(p)}, Cramér's V = ${cramersV.toFixed(2)}).`
        : `Tidak ditemukan hubungan yang signifikan antara ${rowVar} dan ${colVar} (χ²(${df}) = ${chi2.toFixed(2)}, p = ${fmtP(p)}).`,
    interpretationEn:
      p < 0.05
        ? `Significant association between ${rowVar} and ${colVar} (χ²(${df}) = ${chi2.toFixed(2)}, p = ${fmtP(p)}).`
        : `No significant association found between ${rowVar} and ${colVar} (p = ${fmtP(p)}).`,
    syntax: {
      r: `tbl <- table(df$${rowVar}, df$${colVar})\nchisq.test(tbl)`,
      python: `import pandas as pd, scipy.stats as stats\nct = pd.crosstab(df["${rowVar}"], df["${colVar}"])\nstats.chi2_contingency(ct)`,
      stata: `tabulate ${rowVar} ${colVar}, chi2 V`,
    },
  };
}

export function analyzeOneSampleTTest(
  rows: DataRow[],
  variables: VariableMeta[],
  varName: string,
  testValue: number
): SavedAnalysisRecord {
  const vec = extractNumericVector(rows, variables, varName);
  if (vec.length < 2) throw new Error('Minimal 2 observasi valid diperlukan untuk One-Sample T-Test.');
  const n = vec.length;
  const mu = meanOf(vec);
  const sd = sdOf(vec, mu);
  const se = sd / Math.sqrt(n);
  const diff = mu - testValue;
  const t = se > 0 ? diff / se : 0;
  const df = n - 1;
  const p = studentTPValue(t, df);
  const crit = tCritical95(df);
  const ciLo = diff - crit * se;
  const ciHi = diff + crit * se;
  const cohensD = sd > 0 ? diff / sd : 0;
  const r2 = (t * t) / (t * t + df);
  const bf10 = bicBayesFactor10(r2, n, 1);

  return {
    id: `an_${Date.now()}`,
    title: `One-Sample T-Test: ${varName} (μ₀ = ${testValue})`,
    testType: 'one_sample_t',
    createdAt: new Date().toISOString(),
    summaryText: `t(${df}) = ${t.toFixed(3)}, p = ${fmtP(p)}, d = ${cohensD.toFixed(3)}, BF₁₀ = ${bf10.toFixed(2)}`,
    tables: [
      {
        title: `One-Sample T-Test (Nilai Uji = ${testValue})`,
        headers: ['Variabel', 'N', 'Mean', 'SD', 't', 'df', 'p', 'Mean Diff', '95% CI', "Cohen's d", 'BF₁₀'],
        rows: [
          [
            varName,
            n,
            fmt(mu, 3),
            fmt(sd, 3),
            fmt(t, 3),
            df,
            fmtP(p),
            fmt(diff, 3),
            `[${fmt(ciLo, 2)}, ${fmt(ciHi, 2)}]`,
            fmt(cohensD, 3),
            fmt(bf10, 2),
          ],
        ],
      },
    ],
    interpretationId:
      p < 0.05
        ? `Rata-rata ${varName} (M = ${mu.toFixed(2)}, SD = ${sd.toFixed(2)}) berbeda signifikan dari nilai uji ${testValue}, t(${df}) = ${t.toFixed(2)}, p = ${fmtP(p)}, d = ${cohensD.toFixed(2)}.`
        : `Rata-rata ${varName} (M = ${mu.toFixed(2)}, SD = ${sd.toFixed(2)}) tidak berbeda signifikan dari ${testValue}, t(${df}) = ${t.toFixed(2)}, p = ${fmtP(p)}.`,
    interpretationEn:
      p < 0.05
        ? `Mean of ${varName} (M = ${mu.toFixed(2)}) differs significantly from ${testValue}, t(${df}) = ${t.toFixed(2)}, p = ${fmtP(p)}.`
        : `Mean of ${varName} does not differ significantly from ${testValue} (p = ${fmtP(p)}).`,
    syntax: {
      r: `t.test(df$${varName}, mu = ${testValue})`,
      python: `import scipy.stats as stats\nstats.ttest_1samp(df["${varName}"].dropna(), popmean=${testValue})`,
      stata: `ttest ${varName} == ${testValue}`,
    },
  };
}

export function analyzeIndependentTTest(
  rows: DataRow[],
  variables: VariableMeta[],
  depVar: string,
  groupVar: string
): SavedAnalysisRecord {
  const depMeta = variables.find((v) => v.name === depVar);
  const grpMeta = variables.find((v) => v.name === groupVar);

  const groups = new Map<string, number[]>();
  for (const r of rows) {
    const dv = r[depVar];
    const gv = r[groupVar];
    if (isMissingValue(dv, depMeta) || isMissingValue(gv, grpMeta)) continue;
    const num = typeof dv === 'number' ? dv : Number(dv);
    if (!Number.isFinite(num)) continue;
    const key = String(gv);
    const arr = groups.get(key) ?? [];
    arr.push(num);
    groups.set(key, arr);
  }

  const groupKeys = Array.from(groups.keys()).sort((a, b) =>
    a.localeCompare(b, 'id', { numeric: true })
  );
  if (groupKeys.length !== 2) {
    throw new Error(
      `Independent T-Test membutuhkan tepat 2 kelompok pada variabel "${groupVar}" (ditemukan ${groupKeys.length} kelompok). Gunakan One-Way ANOVA jika > 2 kelompok.`
    );
  }

  const g1 = groups.get(groupKeys[0])!;
  const g2 = groups.get(groupKeys[1])!;
  if (g1.length < 2 || g2.length < 2) {
    throw new Error('Setiap kelompok harus memiliki minimal 2 observasi valid.');
  }

  const n1 = g1.length;
  const n2 = g2.length;
  const m1 = meanOf(g1);
  const m2 = meanOf(g2);
  const sd1 = sdOf(g1, m1);
  const sd2 = sdOf(g2, m2);
  const v1 = sd1 * sd1;
  const v2 = sd2 * sd2;

  // Levene's test on absolute deviations from group medians
  const med1 = medianOf([...g1].sort((a, b) => a - b));
  const med2 = medianOf([...g2].sort((a, b) => a - b));
  const z1 = g1.map((x) => Math.abs(x - med1));
  const z2 = g2.map((x) => Math.abs(x - med2));
  const zm1 = meanOf(z1);
  const zm2 = meanOf(z2);
  const zAllMean = (n1 * zm1 + n2 * zm2) / (n1 + n2);
  const ssBetweenZ = n1 * Math.pow(zm1 - zAllMean, 2) + n2 * Math.pow(zm2 - zAllMean, 2);
  const ssWithinZ =
    z1.reduce((a, z) => a + Math.pow(z - zm1, 2), 0) +
    z2.reduce((a, z) => a + Math.pow(z - zm2, 2), 0);
  const leveneF = ssWithinZ > 0 ? ssBetweenZ / (ssWithinZ / (n1 + n2 - 2)) : 0;
  const leveneP = fDistPValue(leveneF, 1, n1 + n2 - 2);

  // Student's t
  const dfStudent = n1 + n2 - 2;
  const sp2 = ((n1 - 1) * v1 + (n2 - 1) * v2) / dfStudent;
  const seStudent = Math.sqrt(sp2 * (1 / n1 + 1 / n2));
  const diff = m1 - m2;
  const tStudent = seStudent > 0 ? diff / seStudent : 0;
  const pStudent = studentTPValue(tStudent, dfStudent);

  // Welch's t
  const seWelch = Math.sqrt(v1 / n1 + v2 / n2);
  const tWelch = seWelch > 0 ? diff / seWelch : 0;
  const dfWelch =
    Math.pow(v1 / n1 + v2 / n2, 2) /
    (Math.pow(v1 / n1, 2) / (n1 - 1) + Math.pow(v2 / n2, 2) / (n2 - 1));
  const pWelch = studentTPValue(tWelch, dfWelch);

  const cohensD = Math.sqrt(sp2) > 0 ? diff / Math.sqrt(sp2) : 0;
  const hedgesG = cohensD * (1 - 3 / (4 * dfStudent - 1));
  const crit = tCritical95(dfStudent);
  const r2 = (tStudent * tStudent) / (tStudent * tStudent + dfStudent);
  const bf10 = bicBayesFactor10(r2, n1 + n2, 1);

  const lbl1 = grpMeta?.valueLabels?.[groupKeys[0]]
    ? `${groupKeys[0]} (${grpMeta.valueLabels[groupKeys[0]]})`
    : groupKeys[0];
  const lbl2 = grpMeta?.valueLabels?.[groupKeys[1]]
    ? `${groupKeys[1]} (${grpMeta.valueLabels[groupKeys[1]]})`
    : groupKeys[1];

  return {
    id: `an_${Date.now()}`,
    title: `Independent Samples T-Test: ${depVar} ~ ${groupVar}`,
    testType: 'independent_t',
    createdAt: new Date().toISOString(),
    summaryText: `Student t(${dfStudent}) = ${tStudent.toFixed(3)}, p = ${fmtP(pStudent)}, d = ${cohensD.toFixed(3)}`,
    tables: [
      {
        title: 'Statistik Kelompok',
        headers: ['Kelompok', 'N', 'Mean', 'SD', 'SE'],
        rows: [
          [lbl1, n1, fmt(m1, 3), fmt(sd1, 3), fmt(sd1 / Math.sqrt(n1), 3)],
          [lbl2, n2, fmt(m2, 3), fmt(sd2, 3), fmt(sd2 / Math.sqrt(n2), 3)],
        ],
      },
      {
        title: 'Independent Samples Test (Student & Welch) + Levene',
        headers: ['Metode', 'Statistik', 'df', 'p', 'Mean Diff', '95% CI', "Cohen's d / g", 'BF₁₀'],
        rows: [
          [
            "Student's t",
            fmt(tStudent, 3),
            dfStudent,
            fmtP(pStudent),
            fmt(diff, 3),
            `[${fmt(diff - crit * seStudent, 2)}, ${fmt(diff + crit * seStudent, 2)}]`,
            `${fmt(cohensD, 3)} / ${fmt(hedgesG, 3)}`,
            fmt(bf10, 2),
          ],
          [
            "Welch's t",
            fmt(tWelch, 3),
            fmt(dfWelch, 1),
            fmtP(pWelch),
            fmt(diff, 3),
            `[${fmt(diff - crit * seWelch, 2)}, ${fmt(diff + crit * seWelch, 2)}]`,
            fmt(cohensD, 3),
            '—',
          ],
          ["Levene's Test", fmt(leveneF, 3), `1, ${dfStudent}`, fmtP(leveneP), '—', '—', '—', '—'],
        ],
      },
    ],
    interpretationId:
      pStudent < 0.05
        ? `Terdapat perbedaan yang signifikan pada ${depVar} antara kelompok ${lbl1} (M = ${m1.toFixed(2)}) dan ${lbl2} (M = ${m2.toFixed(2)}), t(${dfStudent}) = ${tStudent.toFixed(2)}, p = ${fmtP(pStudent)}, Cohen's d = ${cohensD.toFixed(2)}.`
        : `Tidak ditemukan perbedaan signifikan pada ${depVar} antara ${lbl1} (M = ${m1.toFixed(2)}) dan ${lbl2} (M = ${m2.toFixed(2)}), t(${dfStudent}) = ${tStudent.toFixed(2)}, p = ${fmtP(pStudent)}.`,
    interpretationEn:
      pStudent < 0.05
        ? `Significant difference in ${depVar} between ${lbl1} and ${lbl2}, t(${dfStudent}) = ${tStudent.toFixed(2)}, p = ${fmtP(pStudent)}.`
        : `No significant difference in ${depVar} between groups (p = ${fmtP(pStudent)}).`,
    syntax: {
      r: `t.test(${depVar} ~ ${groupVar}, data = df, var.equal = TRUE)\n# Welch: t.test(${depVar} ~ ${groupVar}, data = df)`,
      python: `import pingouin as pg\npg.ttest(df[df["${groupVar}"]==${JSON.stringify(groupKeys[0])}]["${depVar}"], df[df["${groupVar}"]==${JSON.stringify(groupKeys[1])}]["${depVar}"])`,
      stata: `ttest ${depVar}, by(${groupVar})`,
    },
  };
}

export function analyzePairedTTest(
  rows: DataRow[],
  variables: VariableMeta[],
  var1: string,
  var2: string
): SavedAnalysisRecord {
  const aligned = extractAlignedNumericRows(rows, variables, [var1, var2]);
  if (aligned.length < 2) throw new Error('Minimal 2 pasangan data valid diperlukan.');

  const diffs = aligned.map(([a, b]) => a - b);
  const n = diffs.length;
  const m1 = meanOf(aligned.map((r) => r[0]));
  const m2 = meanOf(aligned.map((r) => r[1]));
  const md = meanOf(diffs);
  const sdd = sdOf(diffs, md);
  const sed = sdd / Math.sqrt(n);
  const t = sed > 0 ? md / sed : 0;
  const df = n - 1;
  const p = studentTPValue(t, df);
  const crit = tCritical95(df);
  const cohensD = sdd > 0 ? md / sdd : 0;
  const r2 = (t * t) / (t * t + df);
  const bf10 = bicBayesFactor10(r2, n, 1);

  return {
    id: `an_${Date.now()}`,
    title: `Paired Samples T-Test: ${var1} vs ${var2}`,
    testType: 'paired_t',
    createdAt: new Date().toISOString(),
    summaryText: `t(${df}) = ${t.toFixed(3)}, p = ${fmtP(p)}, d = ${cohensD.toFixed(3)}`,
    tables: [
      {
        title: 'Paired Samples Statistics',
        headers: ['Pasangan', 'N', 'Mean 1', 'Mean 2', 'Mean Diff', 'SD Diff', 't', 'df', 'p', '95% CI', "Cohen's d", 'BF₁₀'],
        rows: [
          [
            `${var1} − ${var2}`,
            n,
            fmt(m1, 3),
            fmt(m2, 3),
            fmt(md, 3),
            fmt(sdd, 3),
            fmt(t, 3),
            df,
            fmtP(p),
            `[${fmt(md - crit * sed, 2)}, ${fmt(md + crit * sed, 2)}]`,
            fmt(cohensD, 3),
            fmt(bf10, 2),
          ],
        ],
      },
    ],
    interpretationId:
      p < 0.05
        ? `Terdapat perubahan/perbedaan signifikan antara ${var1} (M = ${m1.toFixed(2)}) dan ${var2} (M = ${m2.toFixed(2)}), t(${df}) = ${t.toFixed(2)}, p = ${fmtP(p)}, d = ${cohensD.toFixed(2)}.`
        : `Tidak ada perubahan signifikan antara ${var1} dan ${var2}, t(${df}) = ${t.toFixed(2)}, p = ${fmtP(p)}.`,
    interpretationEn:
      p < 0.05
        ? `Significant paired difference between ${var1} and ${var2}, t(${df}) = ${t.toFixed(2)}, p = ${fmtP(p)}.`
        : `No significant paired difference between ${var1} and ${var2} (p = ${fmtP(p)}).`,
    syntax: {
      r: `t.test(df$${var1}, df$${var2}, paired = TRUE)`,
      python: `import scipy.stats as stats\nstats.ttest_rel(df["${var1}"], df["${var2}"], nan_policy="omit")`,
      stata: `ttest ${var1} == ${var2}`,
    },
  };
}

export function analyzeOneWayAnova(
  rows: DataRow[],
  variables: VariableMeta[],
  depVar: string,
  factorVar: string
): SavedAnalysisRecord {
  const depMeta = variables.find((v) => v.name === depVar);
  const facMeta = variables.find((v) => v.name === factorVar);

  const groups = new Map<string, number[]>();
  for (const r of rows) {
    const dv = r[depVar];
    const fv = r[factorVar];
    if (isMissingValue(dv, depMeta) || isMissingValue(fv, facMeta)) continue;
    const num = typeof dv === 'number' ? dv : Number(dv);
    if (!Number.isFinite(num)) continue;
    const k = String(fv);
    const arr = groups.get(k) ?? [];
    arr.push(num);
    groups.set(k, arr);
  }

  const keys = Array.from(groups.keys()).sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));
  if (keys.length < 2) throw new Error('Minimal 2 kelompok diperlukan untuk Uji F / ANOVA.');

  const allVals = keys.flatMap((k) => groups.get(k)!);
  const N = allVals.length;
  const kCount = keys.length;
  const grandMean = meanOf(allVals);

  let ssBetween = 0;
  let ssWithin = 0;
  const groupStats = keys.map((k) => {
    const vec = groups.get(k)!;
    const m = meanOf(vec);
    const sd = sdOf(vec, m);
    ssBetween += vec.length * Math.pow(m - grandMean, 2);
    ssWithin += vec.reduce((acc, x) => acc + Math.pow(x - m, 2), 0);
    const lbl = facMeta?.valueLabels?.[k] ? `${k} (${facMeta.valueLabels[k]})` : k;
    return { key: k, label: lbl, n: vec.length, mean: m, sd };
  });

  const df1 = kCount - 1;
  const df2 = N - kCount;
  if (df2 <= 0) throw new Error('Jumlah observasi tidak mencukupi untuk menghitung ANOVA.');

  const msBetween = ssBetween / df1;
  const msWithin = ssWithin / df2;
  const fStat = msWithin > 0 ? msBetween / msWithin : 0;
  const pVal = fDistPValue(fStat, df1, df2);
  const ssTotal = ssBetween + ssWithin;
  const eta2 = ssTotal > 0 ? ssBetween / ssTotal : 0;
  const omega2 =
    ssTotal + msWithin > 0 ? Math.max(0, (ssBetween - df1 * msWithin) / (ssTotal + msWithin)) : 0;
  const bf10 = bicBayesFactor10(eta2, N, df1);

  // Post-hoc pairwise comparisons (Bonferroni-adjusted t-tests)
  const postHocRows: (string | number)[][] = [];
  const numComparisons = (kCount * (kCount - 1)) / 2;
  for (let i = 0; i < kCount; i++) {
    for (let j = i + 1; j < kCount; j++) {
      const a = groupStats[i];
      const b = groupStats[j];
      const diff = a.mean - b.mean;
      const se = Math.sqrt(msWithin * (1 / a.n + 1 / b.n));
      const t = se > 0 ? diff / se : 0;
      const rawP = studentTPValue(t, df2);
      const bonfP = Math.min(1, rawP * numComparisons);
      postHocRows.push([
        `${a.label} vs ${b.label}`,
        fmt(diff, 3),
        fmt(se, 3),
        fmt(t, 3),
        fmtP(bonfP),
      ]);
    }
  }

  return {
    id: `an_${Date.now()}`,
    title: `One-Way ANOVA (Uji F): ${depVar} ~ ${factorVar}`,
    testType: 'anova',
    createdAt: new Date().toISOString(),
    summaryText: `F(${df1}, ${df2}) = ${fStat.toFixed(3)}, p = ${fmtP(pVal)}, η² = ${eta2.toFixed(3)}`,
    tables: [
      {
        title: `Tabel ANOVA (Uji F) — ${depVar}`,
        headers: ['Sumber Variasi', 'Sum of Squares', 'df', 'Mean Square', 'F', 'p', 'η²', 'ω²', 'BF₁₀'],
        rows: [
          ['Between Groups', fmt(ssBetween, 3), df1, fmt(msBetween, 3), fmt(fStat, 3), fmtP(pVal), fmt(eta2, 3), fmt(omega2, 3), fmt(bf10, 2)],
          ['Within Groups', fmt(ssWithin, 3), df2, fmt(msWithin, 3), '—', '—', '—', '—', '—'],
          ['Total', fmt(ssTotal, 3), N - 1, '—', '—', '—', '—', '—', '—'],
        ],
      },
      {
        title: 'Deskriptif Kelompok',
        headers: ['Kelompok', 'N', 'Mean', 'SD', 'SE'],
        rows: groupStats.map((g) => [g.label, g.n, fmt(g.mean, 3), fmt(g.sd, 3), fmt(g.sd / Math.sqrt(g.n), 3)]),
      },
      {
        title: 'Post-Hoc Pairwise Comparisons (Bonferroni)',
        headers: ['Perbandingan', 'Mean Diff', 'SE', 't', 'p (Bonferroni)'],
        rows: postHocRows,
      },
    ],
    interpretationId:
      pVal < 0.05
        ? `Uji F ANOVA menunjukkan perbedaan yang signifikan pada ${depVar} antar kelompok ${factorVar}, F(${df1}, ${df2}) = ${fStat.toFixed(2)}, p = ${fmtP(pVal)}, η² = ${eta2.toFixed(3)}. Lihat tabel Post-Hoc Bonferroni untuk mengetahui pasangan kelompok mana yang berbeda.`
        : `Tidak terdapat perbedaan rata-rata ${depVar} yang signifikan antar kelompok ${factorVar}, F(${df1}, ${df2}) = ${fStat.toFixed(2)}, p = ${fmtP(pVal)}.`,
    interpretationEn:
      pVal < 0.05
        ? `One-way ANOVA revealed a significant effect of ${factorVar} on ${depVar}, F(${df1}, ${df2}) = ${fStat.toFixed(2)}, p = ${fmtP(pVal)}, η² = ${eta2.toFixed(3)}.`
        : `No statistically significant difference across ${factorVar} groups (p = ${fmtP(pVal)}).`,
    syntax: {
      r: `fit <- aov(${depVar} ~ as.factor(${factorVar}), data = df)\nsummary(fit)\nTukeyHSD(fit)`,
      python: `import pingouin as pg\npg.anova(data=df, dv="${depVar}", between="${factorVar}", detailed=True)`,
      stata: `oneway ${depVar} ${factorVar}, bonferroni tabulate`,
    },
  };
}

export function analyzeNonParametric(
  rows: DataRow[],
  variables: VariableMeta[],
  kind: 'mann_whitney' | 'wilcoxon' | 'kruskal',
  varA: string,
  varB: string
): SavedAnalysisRecord {
  if (kind === 'wilcoxon') {
    const aligned = extractAlignedNumericRows(rows, variables, [varA, varB]);
    const diffs = aligned.map(([a, b]) => a - b).filter((d) => d !== 0);
    if (diffs.length < 3) throw new Error('Minimal 3 pasangan non-nol diperlukan untuk Wilcoxon.');
    const absRanks = rankVector(diffs.map((d) => Math.abs(d)));
    let wPlus = 0;
    let wMinus = 0;
    diffs.forEach((d, i) => {
      if (d > 0) wPlus += absRanks[i];
      else wMinus += absRanks[i];
    });
    const n = diffs.length;
    const W = Math.min(wPlus, wMinus);
    const meanW = (n * (n + 1)) / 4;
    const sdW = Math.sqrt((n * (n + 1) * (2 * n + 1)) / 24);
    const z = sdW > 0 ? (W - meanW) / sdW : 0;
    const p = 2 * (1 - normalCdf(Math.abs(z)));
    const rEff = Math.abs(z) / Math.sqrt(n);

    return {
      id: `an_${Date.now()}`,
      title: `Wilcoxon Signed-Rank Test: ${varA} vs ${varB}`,
      testType: 'wilcoxon',
      createdAt: new Date().toISOString(),
      summaryText: `W = ${W.toFixed(1)}, Z = ${z.toFixed(3)}, p = ${fmtP(p)}, r = ${rEff.toFixed(3)}`,
      tables: [
        {
          title: 'Wilcoxon Signed-Rank Test',
          headers: ['Pasangan', 'N (non-nol)', 'W+', 'W−', 'W', 'Z', 'p', 'Effect Size r'],
          rows: [[`${varA} − ${varB}`, n, fmt(wPlus, 1), fmt(wMinus, 1), fmt(W, 1), fmt(z, 3), fmtP(p), fmt(rEff, 3)]],
        },
      ],
      interpretationId:
        p < 0.05
          ? `Uji Wilcoxon menunjukkan perbedaan median yang signifikan antara ${varA} dan ${varB} (Z = ${z.toFixed(2)}, p = ${fmtP(p)}, r = ${rEff.toFixed(2)}).`
          : `Tidak terdapat perbedaan signifikan antara ${varA} dan ${varB} berdasarkan uji Wilcoxon (p = ${fmtP(p)}).`,
      interpretationEn: `Wilcoxon signed-rank test: Z = ${z.toFixed(2)}, p = ${fmtP(p)}, r = ${rEff.toFixed(2)}.`,
      syntax: {
        r: `wilcox.test(df$${varA}, df$${varB}, paired = TRUE)`,
        python: `import scipy.stats as stats\nstats.wilcoxon(df["${varA}"], df["${varB}"])`,
        stata: `signrank ${varA} = ${varB}`,
      },
    };
  }

  // Mann-Whitney or Kruskal-Wallis
  const depMeta = variables.find((v) => v.name === varA);
  const grpMeta = variables.find((v) => v.name === varB);
  const pairs: { val: number; grp: string }[] = [];
  for (const r of rows) {
    const dv = r[varA];
    const gv = r[varB];
    if (isMissingValue(dv, depMeta) || isMissingValue(gv, grpMeta)) continue;
    const n = typeof dv === 'number' ? dv : Number(dv);
    if (!Number.isFinite(n)) continue;
    pairs.push({ val: n, grp: String(gv) });
  }
  const grpKeys = Array.from(new Set(pairs.map((p) => p.grp))).sort();

  if (kind === 'mann_whitney') {
    if (grpKeys.length !== 2) throw new Error('Mann-Whitney U membutuhkan tepat 2 kelompok.');
    const ranks = rankVector(pairs.map((p) => p.val));
    let r1 = 0;
    let n1 = 0;
    let n2 = 0;
    pairs.forEach((p, i) => {
      if (p.grp === grpKeys[0]) {
        r1 += ranks[i];
        n1++;
      } else {
        n2++;
      }
    });
    const u1 = n1 * n2 + (n1 * (n1 + 1)) / 2 - r1;
    const u2 = n1 * n2 - u1;
    const U = Math.min(u1, u2);
    const meanU = (n1 * n2) / 2;
    const sdU = Math.sqrt((n1 * n2 * (n1 + n2 + 1)) / 12);
    const z = sdU > 0 ? (U - meanU) / sdU : 0;
    const p = 2 * (1 - normalCdf(Math.abs(z)));
    const rankBiserial = 1 - (2 * U) / (n1 * n2);

    return {
      id: `an_${Date.now()}`,
      title: `Mann-Whitney U Test: ${varA} ~ ${varB}`,
      testType: 'mann_whitney',
      createdAt: new Date().toISOString(),
      summaryText: `U = ${U.toFixed(1)}, Z = ${z.toFixed(3)}, p = ${fmtP(p)}, r = ${rankBiserial.toFixed(3)}`,
      tables: [
        {
          title: 'Mann-Whitney U Test',
          headers: ['Variabel', 'N₁ / N₂', 'U', 'Z', 'p', 'Rank-Biserial r'],
          rows: [[varA, `${n1} / ${n2}`, fmt(U, 1), fmt(z, 3), fmtP(p), fmt(rankBiserial, 3)]],
        },
      ],
      interpretationId:
        p < 0.05
          ? `Uji non-parametrik Mann-Whitney U menunjukkan perbedaan distribusi yang signifikan pada ${varA} antar dua kelompok ${varB} (U = ${U.toFixed(1)}, p = ${fmtP(p)}).`
          : `Tidak terdapat perbedaan distribusi yang signifikan pada ${varA} antar kelompok ${varB} (p = ${fmtP(p)}).`,
      interpretationEn: `Mann-Whitney U = ${U.toFixed(1)}, Z = ${z.toFixed(2)}, p = ${fmtP(p)}.`,
      syntax: {
        r: `wilcox.test(${varA} ~ ${varB}, data = df)`,
        python: `import scipy.stats as stats\n# Split g1, g2 then stats.mannwhitneyu(g1, g2)`,
        stata: `ranksum ${varA}, by(${varB})`,
      },
    };
  }

  // Kruskal-Wallis H
  if (grpKeys.length < 2) throw new Error('Kruskal-Wallis membutuhkan minimal 2 kelompok.');
  const ranks = rankVector(pairs.map((p) => p.val));
  const N = pairs.length;
  let sumRi2Ni = 0;
  const grpSummary: (string | number)[][] = [];
  for (const k of grpKeys) {
    const idxs = pairs.map((p, i) => (p.grp === k ? i : -1)).filter((i) => i >= 0);
    const ri = idxs.reduce((s, i) => s + ranks[i], 0);
    sumRi2Ni += (ri * ri) / idxs.length;
    grpSummary.push([k, idxs.length, fmt(ri / idxs.length, 2)]);
  }
  const H = (12 / (N * (N + 1))) * sumRi2Ni - 3 * (N + 1);
  const df = grpKeys.length - 1;
  const p = chiSquarePValue(H, df);
  const eps2 = N > grpKeys.length ? Math.max(0, (H - df) / (N - 1)) : 0;

  return {
    id: `an_${Date.now()}`,
    title: `Kruskal-Wallis H Test: ${varA} ~ ${varB}`,
    testType: 'kruskal',
    createdAt: new Date().toISOString(),
    summaryText: `H(${df}) = ${H.toFixed(3)}, p = ${fmtP(p)}, ε² = ${eps2.toFixed(3)}`,
    tables: [
      {
        title: 'Kruskal-Wallis Test',
        headers: ['Variabel', 'N', 'H', 'df', 'p', 'ε²'],
        rows: [[varA, N, fmt(H, 3), df, fmtP(p), fmt(eps2, 3)]],
      },
      {
        title: 'Mean Rank per Kelompok',
        headers: ['Kelompok', 'N', 'Mean Rank'],
        rows: grpSummary,
      },
    ],
    interpretationId:
      p < 0.05
        ? `Uji Kruskal-Wallis menunjukkan perbedaan peringkat yang signifikan pada ${varA} antar kelompok ${varB}, H(${df}) = ${H.toFixed(2)}, p = ${fmtP(p)}.`
        : `Tidak ada perbedaan peringkat signifikan antar kelompok ${varB} (H(${df}) = ${H.toFixed(2)}, p = ${fmtP(p)}).`,
    interpretationEn: `Kruskal-Wallis H(${df}) = ${H.toFixed(2)}, p = ${fmtP(p)}.`,
    syntax: {
      r: `kruskal.test(${varA} ~ as.factor(${varB}), data = df)`,
      python: `import pingouin as pg\npg.kruskal(data=df, dv="${varA}", between="${varB}")`,
      stata: `kwallis ${varA}, by(${varB})`,
    },
  };
}

export function analyzeCorrelation(
  rows: DataRow[],
  variables: VariableMeta[],
  varNames: string[],
  method: 'pearson' | 'spearman' = 'pearson'
): SavedAnalysisRecord {
  if (varNames.length < 2) throw new Error('Pilih minimal 2 variabel numerik untuk analisis korelasi.');
  const matrixRows: (string | number)[][] = [];
  const pairRows: (string | number)[][] = [];

  for (let i = 0; i < varNames.length; i++) {
    const rowCells: (string | number)[] = [varNames[i]];
    for (let j = 0; j < varNames.length; j++) {
      if (i === j) {
        rowCells.push('1.000');
      } else {
        const aligned = extractAlignedNumericRows(rows, variables, [varNames[i], varNames[j]]);
        const xs = aligned.map((r) => r[0]);
        const ys = aligned.map((r) => r[1]);
        const { r, p } =
          method === 'spearman'
            ? pearsonPair(rankVector(xs), rankVector(ys))
            : pearsonPair(xs, ys);
        const stars = p < 0.001 ? '***' : p < 0.01 ? '**' : p < 0.05 ? '*' : '';
        rowCells.push(`${fmt(r, 3)}${stars}`);
        if (j > i) {
          pairRows.push([
            `${varNames[i]} ↔ ${varNames[j]}`,
            aligned.length,
            fmt(r, 3),
            fmtP(p),
            fmt(r * r, 3),
          ]);
        }
      }
    }
    matrixRows.push(rowCells);
  }

  return {
    id: `an_${Date.now()}`,
    title: `Matriks Korelasi (${method === 'pearson' ? 'Pearson r' : 'Spearman ρ'})`,
    testType: 'correlation',
    createdAt: new Date().toISOString(),
    summaryText: `${varNames.length} variabel · ${pairRows.length} pasangan korelasi`,
    tables: [
      {
        title: `Matriks Korelasi (${method === 'pearson' ? 'Pearson r' : 'Spearman ρ'})`,
        headers: ['Variabel', ...varNames],
        rows: matrixRows,
        note: '* p < .05, ** p < .01, *** p < .001',
      },
      {
        title: 'Detail Pasangan Hubungan',
        headers: ['Pasangan Variabel', 'N', method === 'pearson' ? 'r' : 'ρ', 'p', 'R²'],
        rows: pairRows,
      },
    ],
    interpretationId: `Matriks korelasi ${method === 'pearson' ? 'Pearson' : 'Spearman'} berhasil dihitung untuk ${varNames.length} variabel. Pasangan dengan p < .05 (*) menunjukkan hubungan linier/monotonik yang signifikan secara statistik.`,
    interpretationEn: `Correlation matrix computed across ${varNames.length} variables.`,
    syntax: {
      r: `cor(df[, c(${varNames.map((v) => `"${v}"`).join(', ')})], use = "pairwise.complete.obs", method = "${method}")`,
      python: `df[[${varNames.map((v) => `"${v}"`).join(', ')}]].corr(method="${method}")`,
      stata:
        method === 'pearson'
          ? `pwcorr ${varNames.join(' ')}, sig star(0.05)`
          : `spearman ${varNames.join(' ')}, stats(rho p)`,
    },
  };
}

export function analyzeMultipleRegression(
  rows: DataRow[],
  variables: VariableMeta[],
  depVar: string,
  indepVars: string[]
): SavedAnalysisRecord {
  const preds = indepVars.filter((v) => v !== depVar);
  if (preds.length === 0) throw new Error('Pilih minimal 1 variabel independen (prediktor).');

  const aligned = extractAlignedNumericRows(rows, variables, [depVar, ...preds]);
  const n = aligned.length;
  const k = preds.length;
  if (n <= k + 2) {
    throw new Error(`Observasi valid (${n}) terlalu sedikit untuk ${k} prediktor.`);
  }

  const y = aligned.map((r) => r[0]);
  const X = aligned.map((r) => [1, ...r.slice(1)]);

  // XtX = X^T * X, XtY = X^T * y
  const pCols = k + 1;
  const XtX = Array.from({ length: pCols }, () => Array(pCols).fill(0));
  const XtY = Array(pCols).fill(0);

  for (let i = 0; i < n; i++) {
    for (let a = 0; a < pCols; a++) {
      XtY[a] += X[i][a] * y[i];
      for (let b = 0; b < pCols; b++) {
        XtX[a][b] += X[i][a] * X[i][b];
      }
    }
  }

  const invXtX = invertMatrix(XtX);
  if (!invXtX) {
    throw new Error('Matriks prediktor singular (terjadi multikolinearitas sempurna). Hapus variabel yang redundan.');
  }

  const beta = invXtX.map((row) => row.reduce((sum, val, idx) => sum + val * XtY[idx], 0));

  const yMean = meanOf(y);
  const residuals: number[] = [];
  let ssRes = 0;
  let ssTotal = 0;
  for (let i = 0; i < n; i++) {
    const yHat = X[i].reduce((sum, xVal, j) => sum + xVal * beta[j], 0);
    const res = y[i] - yHat;
    residuals.push(res);
    ssRes += res * res;
    ssTotal += Math.pow(y[i] - yMean, 2);
  }
  const ssReg = Math.max(0, ssTotal - ssRes);
  const dfReg = k;
  const dfRes = n - k - 1;
  const msReg = ssReg / dfReg;
  const msRes = ssRes / dfRes;
  const fStat = msRes > 0 ? msReg / msRes : 0;
  const fP = fDistPValue(fStat, dfReg, dfRes);

  const r2 = ssTotal > 0 ? ssReg / ssTotal : 0;
  const adjR2 = 1 - ((1 - r2) * (n - 1)) / dfRes;
  const see = Math.sqrt(msRes);

  // Durbin-Watson
  let dwNum = 0;
  for (let i = 1; i < residuals.length; i++) {
    dwNum += Math.pow(residuals[i] - residuals[i - 1], 2);
  }
  const dw = ssRes > 0 ? dwNum / ssRes : 2;

  // Multicollinearity VIF & Tolerance: for each predictor j, regress X_j on remaining predictors
  const vifs: number[] = [1];
  if (k === 1) {
    vifs.push(1);
  } else {
    for (let j = 0; j < k; j++) {
      const targetJ = aligned.map((r) => r[j + 1]);
      const otherIdx = Array.from({ length: k }, (_, m) => m).filter((m) => m !== j);
      const Xj = aligned.map((r) => [1, ...otherIdx.map((m) => r[m + 1])]);
      const mCols = Xj[0].length;
      const mXtX = Array.from({ length: mCols }, () => Array(mCols).fill(0));
      const mXtY = Array(mCols).fill(0);
      for (let i = 0; i < n; i++) {
        for (let a = 0; a < mCols; a++) {
          mXtY[a] += Xj[i][a] * targetJ[i];
          for (let b = 0; b < mCols; b++) mXtX[a][b] += Xj[i][a] * Xj[i][b];
        }
      }
      const mInv = invertMatrix(mXtX);
      if (!mInv) {
        vifs.push(999);
      } else {
        const bJ = mInv.map((row) => row.reduce((s, val, idx) => s + val * mXtY[idx], 0));
        const tjMean = meanOf(targetJ);
        let tSsRes = 0;
        let tSsTot = 0;
        for (let i = 0; i < n; i++) {
          const yh = Xj[i].reduce((s, xVal, idx) => s + xVal * bJ[idx], 0);
          tSsRes += Math.pow(targetJ[i] - yh, 2);
          tSsTot += Math.pow(targetJ[i] - tjMean, 2);
        }
        const r2j = tSsTot > 0 ? 1 - tSsRes / tSsTot : 0;
        vifs.push(r2j >= 0.9999 ? 999 : 1 / (1 - r2j));
      }
    }
  }

  const sdY = sdOf(y, yMean);
  const crit = tCritical95(dfRes);
  const coefRows: (string | number)[][] = [];

  for (let j = 0; j < pCols; j++) {
    const se = Math.sqrt(Math.max(0, msRes * invXtX[j][j]));
    const t = se > 0 ? beta[j] / se : 0;
    const p = studentTPValue(t, dfRes);
    const label = j === 0 ? '(Intercept)' : preds[j - 1];
    let stdBeta = '—';
    if (j > 0 && sdY > 0) {
      const sdX = sdOf(aligned.map((r) => r[j]));
      stdBeta = fmt((beta[j] * sdX) / sdY, 3);
    }
    const vif = vifs[j];
    const tol = vif > 0 ? 1 / vif : 0;
    coefRows.push([
      label,
      fmt(beta[j], 4),
      fmt(se, 4),
      stdBeta,
      fmt(t, 3),
      fmtP(p),
      `[${fmt(beta[j] - crit * se, 3)}, ${fmt(beta[j] + crit * se, 3)}]`,
      j === 0 ? '—' : fmt(tol, 3),
      j === 0 ? '—' : fmt(vif, 3),
    ]);
  }

  const maxVif = Math.max(...vifs.slice(1));
  const vifNote =
    maxVif >= 10
      ? 'Peringatan: Terdapat indikasi multikolinearitas tinggi (VIF ≥ 10).'
      : 'Tidak ada masalah multikolinearitas serius (semua VIF < 10).';

  return {
    id: `an_${Date.now()}`,
    title: `Regresi Linear ${k > 1 ? 'Berganda' : 'Sederhana'} & Multikolinearitas: ${depVar}`,
    testType: 'regression',
    createdAt: new Date().toISOString(),
    summaryText: `R² = ${r2.toFixed(3)}, Adj R² = ${adjR2.toFixed(3)}, F(${dfReg}, ${dfRes}) = ${fStat.toFixed(2)}, p = ${fmtP(fP)}`,
    tables: [
      {
        title: 'Ringkasan Model',
        headers: ['Model', 'N', 'R', 'R²', 'Adjusted R²', 'Std. Error of Estimate', 'Durbin-Watson'],
        rows: [['OLS', n, fmt(Math.sqrt(r2), 3), fmt(r2, 3), fmt(adjR2, 3), fmt(see, 3), fmt(dw, 3)]],
      },
      {
        title: 'Uji Simultan Model (ANOVA / Uji F)',
        headers: ['Sumber', 'Sum of Squares', 'df', 'Mean Square', 'F', 'p'],
        rows: [
          ['Regression', fmt(ssReg, 3), dfReg, fmt(msReg, 3), fmt(fStat, 3), fmtP(fP)],
          ['Residual', fmt(ssRes, 3), dfRes, fmt(msRes, 3), '—', '—'],
          ['Total', fmt(ssTotal, 3), n - 1, '—', '—', '—'],
        ],
      },
      {
        title: 'Koefisien Regresi & Diagnostik Multikolinearitas (VIF)',
        headers: ['Prediktor', 'B', 'SE', 'Beta (Std)', 't', 'p', '95% CI', 'Tolerance', 'VIF'],
        rows: coefRows,
        note: vifNote,
      },
    ],
    interpretationId: `Model regresi menjelaskan ${(r2 * 100).toFixed(1)}% variasi pada ${depVar} (Adjusted R² = ${adjR2.toFixed(3)}) dan signifikan secara simultan (F(${dfReg}, ${dfRes}) = ${fStat.toFixed(2)}, p = ${fmtP(fP)}). ${vifNote}`,
    interpretationEn: `Regression model explains ${(r2 * 100).toFixed(1)}% of variance in ${depVar}, F(${dfReg}, ${dfRes}) = ${fStat.toFixed(2)}, p = ${fmtP(fP)}. Max VIF = ${maxVif.toFixed(2)}.`,
    syntax: {
      r: `model <- lm(${depVar} ~ ${preds.join(' + ')}, data = df)\nsummary(model)\ncar::vif(model)`,
      python: `import statsmodels.formula.api as smf\nmodel = smf.ols("${depVar} ~ ${preds.join(' + ')}", data=df).fit()\nprint(model.summary())`,
      stata: `regress ${depVar} ${preds.join(' ')}\nvif`,
    },
  };
}

export function analyzeLogisticRegression(
  rows: DataRow[],
  variables: VariableMeta[],
  depVar: string,
  indepVars: string[]
): SavedAnalysisRecord {
  const preds = indepVars.filter((v) => v !== depVar);
  if (preds.length === 0) throw new Error('Pilih minimal 1 prediktor untuk Regresi Logistik.');

  const aligned = extractAlignedNumericRows(rows, variables, [depVar, ...preds]);
  const n = aligned.length;
  const k = preds.length;
  const uniqueY = Array.from(new Set(aligned.map((r) => r[0]))).sort((a, b) => a - b);
  if (uniqueY.length !== 2) {
    throw new Error(`Variabel dependen "${depVar}" harus biner (tepat 2 nilai unik, misalnya 0 dan 1).`);
  }
  const y = aligned.map((r) => (r[0] === uniqueY[1] ? 1 : 0));
  const X = aligned.map((r) => [1, ...r.slice(1)]);
  const pCols = k + 1;

  // Newton-Raphson IRLS
  let beta = Array(pCols).fill(0);
  let covMatrix: number[][] | null = null;

  for (let iter = 0; iter < 30; iter++) {
    const grad = Array(pCols).fill(0);
    const H = Array.from({ length: pCols }, () => Array(pCols).fill(0));
    for (let i = 0; i < n; i++) {
      const eta = X[i].reduce((s, xv, j) => s + xv * beta[j], 0);
      const p = 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, eta))));
      const w = Math.max(1e-6, p * (1 - p));
      for (let a = 0; a < pCols; a++) {
        grad[a] += X[i][a] * (y[i] - p);
        for (let b = 0; b < pCols; b++) {
          H[a][b] += w * X[i][a] * X[i][b];
        }
      }
    }
    const invH = invertMatrix(H);
    if (!invH) break;
    covMatrix = invH;
    const step = invH.map((row) => row.reduce((s, v, idx) => s + v * grad[idx], 0));
    beta = beta.map((b, idx) => b + step[idx]);
    if (Math.max(...step.map(Math.abs)) < 1e-6) break;
  }

  let llModel = 0;
  let correct = 0;
  const pMean = meanOf(y);
  let llNull = 0;
  for (let i = 0; i < n; i++) {
    const eta = X[i].reduce((s, xv, j) => s + xv * beta[j], 0);
    const p = 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, eta))));
    const pc = Math.min(1 - 1e-9, Math.max(1e-9, p));
    llModel += y[i] * Math.log(pc) + (1 - y[i]) * Math.log(1 - pc);
    llNull += y[i] * Math.log(Math.max(1e-9, pMean)) + (1 - y[i]) * Math.log(Math.max(1e-9, 1 - pMean));
    if ((p >= 0.5 ? 1 : 0) === y[i]) correct++;
  }

  const chi2Model = Math.max(0, 2 * (llModel - llNull));
  const pModel = chiSquarePValue(chi2Model, k);
  const coxSnell = 1 - Math.exp((2 * (llNull - llModel)) / n);
  const nagelkerke = coxSnell / (1 - Math.exp((2 * llNull) / n));
  const accuracy = (correct / n) * 100;

  const coefRows: (string | number)[][] = beta.map((b, j) => {
    const se = covMatrix ? Math.sqrt(Math.max(0, covMatrix[j][j])) : 0;
    const wald = se > 0 ? Math.pow(b / se, 2) : 0;
    const p = chiSquarePValue(wald, 1);
    const or = Math.exp(Math.min(20, Math.max(-20, b)));
    return [
      j === 0 ? '(Intercept)' : preds[j - 1],
      fmt(b, 4),
      fmt(se, 4),
      fmt(wald, 3),
      fmtP(p),
      fmt(or, 3),
    ];
  });

  return {
    id: `an_${Date.now()}`,
    title: `Regresi Logistik Biner: ${depVar}`,
    testType: 'logistic',
    createdAt: new Date().toISOString(),
    summaryText: `χ²(${k}) = ${chi2Model.toFixed(2)}, p = ${fmtP(pModel)}, Nagelkerke R² = ${nagelkerke.toFixed(3)}, Akurasi = ${accuracy.toFixed(1)}%`,
    tables: [
      {
        title: 'Ringkasan Model Regresi Logistik',
        headers: ['N', '-2 Log Likelihood', 'Chi-Square Model', 'df', 'p', 'Nagelkerke R²', 'Akurasi Klasifikasi'],
        rows: [[n, fmt(-2 * llModel, 2), fmt(chi2Model, 3), k, fmtP(pModel), fmt(nagelkerke, 3), `${accuracy.toFixed(1)}%`]],
      },
      {
        title: 'Koefisien & Odds Ratio (Exp(B))',
        headers: ['Prediktor', 'B', 'SE', 'Wald χ²', 'p', 'Odds Ratio (Exp(B))'],
        rows: coefRows,
      },
    ],
    interpretationId: `Model regresi logistik memprediksi probabilitas ${depVar} = ${uniqueY[1]} dengan akurasi klasifikasi ${accuracy.toFixed(1)}% (Nagelkerke R² = ${nagelkerke.toFixed(3)}, χ²(${k}) = ${chi2Model.toFixed(2)}, p = ${fmtP(pModel)}).`,
    interpretationEn: `Binary logistic model classification accuracy = ${accuracy.toFixed(1)}%, Nagelkerke R² = ${nagelkerke.toFixed(3)}, p = ${fmtP(pModel)}.`,
    syntax: {
      r: `model <- glm(${depVar} ~ ${preds.join(' + ')}, data = df, family = binomial())\nsummary(model)\nexp(coef(model))`,
      python: `import statsmodels.formula.api as smf\nmodel = smf.logit("${depVar} ~ ${preds.join(' + ')}", data=df).fit()\nprint(model.summary())`,
      stata: `logit ${depVar} ${preds.join(' ')}\nlogit ${depVar} ${preds.join(' ')}, or`,
    },
  };
}

export function analyzeReliability(
  rows: DataRow[],
  variables: VariableMeta[],
  itemVars: string[]
): SavedAnalysisRecord {
  if (itemVars.length < 2) throw new Error('Pilih minimal 2 item untuk Uji Reliabilitas Cronbach Alpha.');
  const aligned = extractAlignedNumericRows(rows, variables, itemVars);
  const n = aligned.length;
  const k = itemVars.length;
  if (n < 3) throw new Error('Minimal 3 observasi lengkap diperlukan.');

  const itemCols = itemVars.map((_, j) => aligned.map((r) => r[j]));
  const itemVarsList = itemCols.map((col) => Math.pow(sdOf(col), 2));
  const sumItemVar = itemVarsList.reduce((a, b) => a + b, 0);
  const totals = aligned.map((r) => r.reduce((a, b) => a + b, 0));
  const totalVar = Math.pow(sdOf(totals), 2);

  const alpha = totalVar > 0 ? (k / (k - 1)) * (1 - sumItemVar / totalVar) : 0;

  const itemTotalRows: (string | number)[][] = itemVars.map((name, j) => {
    const restTotals = aligned.map((r, i) => totals[i] - r[j]);
    const { r: corrItemTotal } = pearsonPair(itemCols[j], restTotals);
    let alphaIfDel = 0;
    if (k > 2) {
      const restSumVar = sumItemVar - itemVarsList[j];
      const restTotVar = Math.pow(sdOf(restTotals), 2);
      alphaIfDel = restTotVar > 0 ? ((k - 1) / (k - 2)) * (1 - restSumVar / restTotVar) : 0;
    }
    return [
      name,
      fmt(meanOf(itemCols[j]), 3),
      fmt(sdOf(itemCols[j]), 3),
      fmt(corrItemTotal, 3),
      k > 2 ? fmt(alphaIfDel, 3) : '—',
    ];
  });

  return {
    id: `an_${Date.now()}`,
    title: `Uji Reliabilitas (Cronbach's α): ${k} Item`,
    testType: 'reliability',
    createdAt: new Date().toISOString(),
    summaryText: `Cronbach's α = ${alpha.toFixed(3)} (${k} item, N = ${n})`,
    tables: [
      {
        title: 'Statistik Reliabilitas Skala',
        headers: ["Cronbach's Alpha", 'Jumlah Item', 'N Valid', 'Mean Total', 'SD Total'],
        rows: [[fmt(alpha, 3), k, n, fmt(meanOf(totals), 2), fmt(sdOf(totals), 2)]],
      },
      {
        title: 'Statistik Item-Total',
        headers: ['Item', 'Mean', 'SD', 'Corrected Item-Total r', "Cronbach's α if Item Deleted"],
        rows: itemTotalRows,
      },
    ],
    interpretationId:
      alpha >= 0.7
        ? `Instrumen memiliki reliabilitas konsistensi internal yang baik (Cronbach's α = ${alpha.toFixed(3)} ≥ 0.70).`
        : `Nilai Cronbach's α = ${alpha.toFixed(3)} (< 0.70). Periksa item dengan Corrected Item-Total r rendah atau nilai "Alpha if Item Deleted" yang lebih tinggi.`,
    interpretationEn: `Cronbach's α = ${alpha.toFixed(3)} across ${k} items (N = ${n}).`,
    syntax: {
      r: `library(psych)\nalpha(df[, c(${itemVars.map((v) => `"${v}"`).join(', ')})])`,
      python: `import pingouin as pg\npg.cronbach_alpha(data=df[[${itemVars.map((v) => `"${v}"`).join(', ')}]])`,
      stata: `alpha ${itemVars.join(' ')}, item`,
    },
  };
}

export function analyzeEfaPca(
  rows: DataRow[],
  variables: VariableMeta[],
  itemVars: string[]
): SavedAnalysisRecord {
  if (itemVars.length < 3) throw new Error('Pilih minimal 3 variabel untuk Factor Analysis / PCA.');
  const aligned = extractAlignedNumericRows(rows, variables, itemVars);
  const n = aligned.length;
  const k = itemVars.length;
  if (n < k + 2) throw new Error('Observasi valid terlalu sedikit untuk analisis faktor.');

  // Correlation matrix
  const cols = itemVars.map((_, j) => aligned.map((r) => r[j]));
  const R = Array.from({ length: k }, (_, i) =>
    Array.from({ length: k }, (_, j) => (i === j ? 1 : pearsonPair(cols[i], cols[j]).r))
  );

  // Eigen decomposition
  const { values, vectors } = jacobiEigenSymmetric(R);
  const nFactors = Math.max(1, values.filter((v) => v >= 1).length);

  // Initial loadings L_ij = v_ij * sqrt(max(0, lambda_j))
  const loadings = Array.from({ length: k }, (_, i) =>
    Array.from({ length: nFactors }, (_, f) => vectors[f][i] * Math.sqrt(Math.max(0, values[f])))
  );

  const eigenRows = values.map((eig, idx) => {
    const pct = (Math.max(0, eig) / k) * 100;
    const cum = values.slice(0, idx + 1).reduce((s, v) => s + (Math.max(0, v) / k) * 100, 0);
    return [`Komponen ${idx + 1}`, fmt(eig, 3), `${pct.toFixed(1)}%`, `${cum.toFixed(1)}%`];
  });

  const loadingRows = itemVars.map((name, i) => {
    const comm = loadings[i].reduce((s, l) => s + l * l, 0);
    return [name, ...loadings[i].map((l) => fmt(l, 3)), fmt(comm, 3)];
  });

  return {
    id: `an_${Date.now()}`,
    title: `Principal Component / Factor Analysis (${k} Item)`,
    testType: 'efa',
    createdAt: new Date().toISOString(),
    summaryText: `${nFactors} komponen diekstrak (Eigenvalue ≥ 1), N = ${n}`,
    tables: [
      {
        title: 'Total Variance Explained (Eigenvalues)',
        headers: ['Komponen', 'Eigenvalue', '% Varians', 'Kumulatif %'],
        rows: eigenRows,
      },
      {
        title: 'Component Matrix (Factor Loadings & Communalities)',
        headers: [
          'Variabel',
          ...Array.from({ length: nFactors }, (_, i) => `Faktor ${i + 1}`),
          'Communality (h²)',
        ],
        rows: loadingRows,
      },
    ],
    interpretationId: `Berdasarkan kriteria Kaiser (Eigenvalue ≥ 1), diekstrak ${nFactors} faktor utama dari ${k} item (N = ${n}). Loading faktor ≥ 0.40 menandakan item berkontribusi kuat pada faktor tersebut.`,
    interpretationEn: `${nFactors} components extracted (Eigenvalue ≥ 1) across ${k} items.`,
    syntax: {
      r: `pca <- prcomp(df[, c(${itemVars.map((v) => `"${v}"`).join(', ')})], scale. = TRUE)\nsummary(pca)\npca$rotation`,
      python: `from sklearn.decomposition import PCA\n# Standardize then PCA().fit(X)`,
      stata: `factor ${itemVars.join(' ')}, pcf\nrotate, varimax`,
    },
  };
}
