import assert from 'node:assert/strict';
import test from 'node:test';
import { DataRow, VariableMeta } from '../types/project';
import {
  analyzeCorrelation,
  analyzeCrosstabChiSquare,
  analyzeDescriptives,
  analyzeEfaPca,
  analyzeFrequencies,
  analyzeIndependentTTest,
  analyzeLogisticRegression,
  analyzeMultipleRegression,
  analyzeNonParametric,
  analyzeOneSampleTTest,
  analyzeOneWayAnova,
  analyzePairedTTest,
  analyzeReliability,
} from './statsEngine';

const sampleVars: VariableMeta[] = [
  { id: 'v1', name: 'grup', type: 'numeric', width: 4, decimals: 0, label: 'Kelompok', valueLabels: { '1': 'Kontrol', '2': 'Eksperimen A', '3': 'Eksperimen B' }, missingValues: [], columns: 8, align: 'right', measure: 'nominal', role: 'input' },
  { id: 'v2', name: 'kelamin', type: 'string', width: 8, decimals: 0, label: 'Gender', valueLabels: {}, missingValues: [], columns: 8, align: 'left', measure: 'nominal', role: 'input' },
  { id: 'v3', name: 'pretest', type: 'numeric', width: 8, decimals: 2, label: 'Pre-Test', valueLabels: {}, missingValues: [], columns: 10, align: 'right', measure: 'scale', role: 'input' },
  { id: 'v4', name: 'posttest', type: 'numeric', width: 8, decimals: 2, label: 'Post-Test', valueLabels: {}, missingValues: [], columns: 10, align: 'right', measure: 'scale', role: 'target' },
  { id: 'v5', name: 'jam_belajar', type: 'numeric', width: 8, decimals: 2, label: 'Jam Belajar', valueLabels: {}, missingValues: [], columns: 10, align: 'right', measure: 'scale', role: 'input' },
  { id: 'v6', name: 'motivasi', type: 'numeric', width: 8, decimals: 2, label: 'Motivasi', valueLabels: {}, missingValues: [], columns: 10, align: 'right', measure: 'scale', role: 'input' },
  { id: 'v7', name: 'lulus', type: 'numeric', width: 4, decimals: 0, label: 'Status Lulus', valueLabels: { '0': 'Tidak', '1': 'Lulus' }, missingValues: [], columns: 8, align: 'right', measure: 'nominal', role: 'target' },
  { id: 'v8', name: 'item1', type: 'numeric', width: 4, decimals: 0, label: 'Item 1', valueLabels: {}, missingValues: [], columns: 8, align: 'right', measure: 'ordinal', role: 'input' },
  { id: 'v9', name: 'item2', type: 'numeric', width: 4, decimals: 0, label: 'Item 2', valueLabels: {}, missingValues: [], columns: 8, align: 'right', measure: 'ordinal', role: 'input' },
  { id: 'v10', name: 'item3', type: 'numeric', width: 4, decimals: 0, label: 'Item 3', valueLabels: {}, missingValues: [], columns: 8, align: 'right', measure: 'ordinal', role: 'input' },
];

const sampleRows: DataRow[] = [
  { grup: 1, kelamin: 'L', pretest: 55, posttest: 58, jam_belajar: 2.0, motivasi: 60, lulus: 0, item1: 2, item2: 2, item3: 3 },
  { grup: 1, kelamin: 'P', pretest: 58, posttest: 60, jam_belajar: 2.5, motivasi: 63, lulus: 0, item1: 3, item2: 2, item3: 3 },
  { grup: 1, kelamin: 'L', pretest: 52, posttest: 55, jam_belajar: 1.5, motivasi: 55, lulus: 0, item1: 2, item2: 1, item3: 2 },
  { grup: 1, kelamin: 'P', pretest: 60, posttest: 62, jam_belajar: 3.0, motivasi: 65, lulus: 0, item1: 3, item2: 3, item3: 3 },
  { grup: 2, kelamin: 'L', pretest: 56, posttest: 74, jam_belajar: 4.5, motivasi: 75, lulus: 1, item1: 4, item2: 4, item3: 4 },
  { grup: 2, kelamin: 'P', pretest: 59, posttest: 78, jam_belajar: 5.0, motivasi: 80, lulus: 1, item1: 4, item2: 5, item3: 4 },
  { grup: 2, kelamin: 'L', pretest: 54, posttest: 72, jam_belajar: 4.2, motivasi: 72, lulus: 1, item1: 4, item2: 4, item3: 5 },
  { grup: 2, kelamin: 'P', pretest: 61, posttest: 81, jam_belajar: 5.5, motivasi: 82, lulus: 1, item1: 5, item2: 4, item3: 5 },
  { grup: 3, kelamin: 'L', pretest: 57, posttest: 88, jam_belajar: 7.0, motivasi: 89, lulus: 1, item1: 5, item2: 5, item3: 5 },
  { grup: 3, kelamin: 'P', pretest: 60, posttest: 91, jam_belajar: 7.5, motivasi: 92, lulus: 1, item1: 5, item2: 5, item3: 5 },
  { grup: 3, kelamin: 'L', pretest: 55, posttest: 86, jam_belajar: 6.5, motivasi: 85, lulus: 1, item1: 4, item2: 5, item3: 5 },
  { grup: 3, kelamin: 'P', pretest: 62, posttest: 94, jam_belajar: 8.0, motivasi: 95, lulus: 1, item1: 5, item2: 5, item3: 5 },
];

test('analyzeDescriptives & Normality computes mean, SD, and Jarque-Bera', () => {
  const res = analyzeDescriptives(sampleRows, sampleVars, ['pretest', 'posttest']);
  assert.equal(res.testType, 'descriptives');
  assert.equal(res.tables.length, 2);
  assert.equal(res.tables[0].rows.length, 2);
  assert.equal(res.tables[1].rows[0][0], 'pretest');
  assert.ok(res.syntax.r.includes('describe'));
  assert.ok(res.syntax.stata.includes('summarize'));
});

test('analyzeFrequencies & analyzeCrosstabChiSquare work correctly', () => {
  const freq = analyzeFrequencies(sampleRows, sampleVars, 'grup');
  assert.equal(freq.tables[0].rows.length, 4); // 3 groups + Total Valid

  const cross = analyzeCrosstabChiSquare(sampleRows, sampleVars, 'grup', 'lulus');
  assert.equal(cross.testType, 'crosstab');
  assert.ok(cross.summaryText.includes('χ²'));
  assert.equal(Number(cross.tables[1].rows[0][2]), 2); // df = (3-1)*(2-1) = 2
});

test('One-Sample, Independent, and Paired T-Tests produce valid p and BF10', () => {
  const t1 = analyzeOneSampleTTest(sampleRows, sampleVars, 'posttest', 60);
  assert.equal(t1.testType, 'one_sample_t');
  assert.ok(t1.summaryText.includes('BF₁₀'));

  const twoGroupRows = sampleRows.filter((r) => r.grup === 1 || r.grup === 2);
  const tInd = analyzeIndependentTTest(twoGroupRows, sampleVars, 'posttest', 'grup');
  assert.equal(tInd.testType, 'independent_t');
  assert.equal(tInd.tables[1].rows.length, 3); // Student, Welch, Levene

  const tPair = analyzePairedTTest(sampleRows, sampleVars, 'posttest', 'pretest');
  assert.equal(tPair.testType, 'paired_t');
  assert.ok(tPair.interpretationId.includes('signifikan'));
});

test('One-Way ANOVA (Uji F) detects between-group differences and computes Bonferroni post-hoc', () => {
  const anova = analyzeOneWayAnova(sampleRows, sampleVars, 'posttest', 'grup');
  assert.equal(anova.testType, 'anova');
  assert.equal(anova.tables.length, 3);
  assert.equal(anova.tables[2].rows.length, 3); // 3 pairs among 3 groups
  const fStat = Number(anova.tables[0].rows[0][4]);
  assert.ok(fStat > 20, `Expected high F-stat across separated groups, got ${fStat}`);
});

test('Non-parametric tests (Mann-Whitney, Wilcoxon, Kruskal-Wallis) succeed', () => {
  const twoGroupRows = sampleRows.filter((r) => r.grup === 1 || r.grup === 2);
  const mw = analyzeNonParametric(twoGroupRows, sampleVars, 'mann_whitney', 'posttest', 'grup');
  assert.equal(mw.testType, 'mann_whitney');

  const wil = analyzeNonParametric(sampleRows, sampleVars, 'wilcoxon', 'posttest', 'pretest');
  assert.equal(wil.testType, 'wilcoxon');

  const kw = analyzeNonParametric(sampleRows, sampleVars, 'kruskal', 'posttest', 'grup');
  assert.equal(kw.testType, 'kruskal');
  assert.equal(kw.tables[1].rows.length, 3);
});

test('Correlation (Pearson/Spearman), Multiple Regression + VIF, and Logistic Regression work accurately', () => {
  const corr = analyzeCorrelation(sampleRows, sampleVars, ['posttest', 'jam_belajar', 'motivasi'], 'pearson');
  assert.equal(corr.tables[1].rows.length, 3);
  assert.ok(Number(corr.tables[1].rows[0][2]) > 0.9);

  const reg = analyzeMultipleRegression(sampleRows, sampleVars, 'posttest', ['jam_belajar', 'motivasi']);
  assert.equal(reg.testType, 'regression');
  assert.equal(reg.tables.length, 3);
  // Jam belajar & motivasi are strongly collinear -> VIF should be > 1
  const vif1 = Number(reg.tables[2].rows[1][8]);
  assert.ok(vif1 > 1.5, `Expected VIF > 1.5 for collinear predictors, got ${vif1}`);

  const logit = analyzeLogisticRegression(sampleRows, sampleVars, 'lulus', ['jam_belajar']);
  assert.equal(logit.testType, 'logistic');
  assert.ok(logit.summaryText.includes('Akurasi'));
});

test('Reliability Cronbach Alpha and EFA/PCA run cleanly', () => {
  const rel = analyzeReliability(sampleRows, sampleVars, ['item1', 'item2', 'item3']);
  assert.equal(rel.testType, 'reliability');
  const alpha = Number(rel.tables[0].rows[0][0]);
  assert.ok(alpha > 0.85, `Expected high Cronbach alpha, got ${alpha}`);

  const efa = analyzeEfaPca(sampleRows, sampleVars, ['item1', 'item2', 'item3', 'posttest']);
  assert.equal(efa.testType, 'efa');
  assert.equal(efa.tables[0].rows.length, 4);
});
