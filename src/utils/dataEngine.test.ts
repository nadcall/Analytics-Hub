import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateComputeExpression,
  evaluateFilterCondition,
  recodeRows,
  sortRows,
  createDummyVariables,
  mergeDatasetsByKey,
  appendDatasets,
  computeQuickSummary,
  runStataLikeCommand,
  runRLikeCommand,
} from './dataEngine';
import { DataRow, VariableMeta } from '../types/project';

const sampleVars: VariableMeta[] = [
  {
    id: '1',
    name: 'id',
    type: 'numeric',
    width: 6,
    decimals: 0,
    label: 'ID',
    valueLabels: {},
    missingValues: [],
    columns: 10,
    align: 'right',
    measure: 'nominal',
    role: 'none',
  },
  {
    id: '2',
    name: 'skor1',
    type: 'numeric',
    width: 6,
    decimals: 0,
    label: 'Skor 1',
    valueLabels: {},
    missingValues: [-99],
    columns: 10,
    align: 'right',
    measure: 'scale',
    role: 'input',
  },
  {
    id: '3',
    name: 'skor2',
    type: 'numeric',
    width: 6,
    decimals: 0,
    label: 'Skor 2',
    valueLabels: {},
    missingValues: [],
    columns: 10,
    align: 'right',
    measure: 'scale',
    role: 'input',
  },
  {
    id: '4',
    name: 'kota',
    type: 'string',
    width: 20,
    decimals: 0,
    label: 'Kota',
    valueLabels: {},
    missingValues: [],
    columns: 12,
    align: 'left',
    measure: 'nominal',
    role: 'input',
  },
];

const sampleRows: DataRow[] = [
  { id: 1, skor1: 10, skor2: 20, kota: 'Bandung' },
  { id: 2, skor1: 30, skor2: 40, kota: 'Jakarta' },
  { id: 3, skor1: -99, skor2: 50, kota: 'Bandung' },
];

test('evaluateComputeExpression handles arithmetic, functions, and missing values', () => {
  assert.equal(evaluateComputeExpression('skor1 + skor2 * 2', sampleRows[0], sampleVars), 50);
  assert.equal(evaluateComputeExpression('mean(skor1, skor2)', sampleRows[1], sampleVars), 35);
  assert.equal(evaluateComputeExpression('if(skor1 >= 20, "Tinggi", "Rendah")', sampleRows[1], sampleVars), 'Tinggi');
  // Missing value (-99) treated as null
  assert.equal(evaluateComputeExpression('skor1 + 5', sampleRows[2], sampleVars), null);
});

test('evaluateFilterCondition filters numeric and string criteria', () => {
  assert.equal(evaluateFilterCondition('skor1 >= 20 & kota == "Jakarta"', sampleRows[1], sampleVars), true);
  assert.equal(evaluateFilterCondition('skor1 >= 20 & kota == "Jakarta"', sampleRows[0], sampleVars), false);
});

test('recodeRows supports exact and range rules', () => {
  const recoded = recodeRows(
    sampleRows,
    'skor2',
    'kategori_skor',
    [
      { id: 'r1', kind: 'range', rangeMin: 0, rangeMax: 30, toValue: '1' },
      { id: 'r2', kind: 'range', rangeMin: 31, rangeMax: 100, toValue: '2' },
    ],
    'numeric',
    false
  );
  assert.equal(recoded[0].kategori_skor, 1);
  assert.equal(recoded[1].kategori_skor, 2);
  assert.equal(recoded[2].kategori_skor, 2);
});

test('sortRows sorts descending and keeps missing values at the end', () => {
  const sorted = sortRows(sampleRows, [{ variable: 'skor1', direction: 'desc' }], sampleVars);
  assert.equal(sorted[0].id, 2);
  assert.equal(sorted[1].id, 1);
  assert.equal(sorted[2].id, 3);
});

test('createDummyVariables creates one-hot numeric columns', () => {
  const { newVariables, newRows, createdNames } = createDummyVariables(sampleVars, sampleRows, 'kota');
  assert.deepEqual(createdNames, ['kota_Bandung', 'kota_Jakarta']);
  assert.equal(newVariables.length, 6);
  assert.equal(newRows[0].kota_Bandung, 1);
  assert.equal(newRows[0].kota_Jakarta, 0);
  assert.equal(newRows[1].kota_Jakarta, 1);
});

test('mergeDatasetsByKey and appendDatasets combine datasets accurately', () => {
  const extraVars: VariableMeta[] = [
    sampleVars[0],
    { ...sampleVars[1], name: 'bonus', label: 'Bonus' },
  ];
  const extraRows: DataRow[] = [
    { id: 2, bonus: 100 },
    { id: 1, bonus: 50 },
  ];
  const merged = mergeDatasetsByKey(sampleVars, sampleRows, extraVars, extraRows, 'id');
  assert.equal(merged.variables.length, 5);
  assert.equal(merged.rows[0].bonus, 50);
  assert.equal(merged.rows[1].bonus, 100);
  assert.equal(merged.rows[2].bonus, null);

  const appended = appendDatasets(sampleVars, sampleRows, sampleVars, [{ id: 4, skor1: 15, skor2: 25, kota: 'Solo' }]);
  assert.equal(appended.rows.length, 4);
  assert.equal(appended.rows[3].kota, 'Solo');
});

test('computeQuickSummary excludes missing codes (-99)', () => {
  const summary = computeQuickSummary(sampleRows, sampleVars[1]);
  assert.equal(summary.n, 2);
  assert.equal(summary.missing, 1);
  assert.equal(summary.mean, 20);
  assert.equal(summary.min, 10);
  assert.equal(summary.max, 30);
});

test('Stata and R command interpreters execute live mutations and summaries', () => {
  const stataSum = runStataLikeCommand('summarize skor1 skor2', sampleVars, sampleRows);
  assert.equal(stataSum.isError, undefined);
  assert.ok(stataSum.output.includes('skor1'));

  const stataGen = runStataLikeCommand('gen jumlah = skor1 + skor2', sampleVars, sampleRows);
  assert.equal(stataGen.updatedVariables?.length, 5);
  assert.equal(stataGen.updatedRows?.[0].jumlah, 30);

  const rAssign = runRLikeCommand('df$selisih <- skor2 - skor1', sampleVars, sampleRows);
  assert.equal(rAssign.updatedRows?.[0].selisih, 10);
});
