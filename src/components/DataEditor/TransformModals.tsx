import React, { useMemo, useState } from 'react';
import { X, Plus, Trash2, Upload } from 'lucide-react';
import { DataRow, Language, VariableMeta } from '../../types/project';
import {
  RecodeRule,
  SortKey,
  appendDatasets,
  createDummyVariables,
  evaluateComputeExpression,
  evaluateFilterCondition,
  mergeDatasetsByKey,
  recodeRows,
  sanitizeVarName,
  sortRows,
} from '../../utils/dataEngine';
import {
  ParsedDataset,
  parseCsvText,
  parseJsonText,
  parseSpssSav,
  parseStataDta,
  parseXlsxBuffer,
} from '../../utils/binaryParsers';

export type TransformKind = 'compute' | 'recode' | 'filter' | 'sort' | 'merge' | 'dummy';

interface Props {
  lang: Language;
  kind: TransformKind | null;
  variables: VariableMeta[];
  rows: DataRow[];
  activeFilter: string;
  onClose: () => void;
  onApplyDataset: (nextVars: VariableMeta[], nextRows: DataRow[], label: string) => void;
  onApplyFilter: (filterExpr: string) => void;
}

export const TransformModals: React.FC<Props> = ({
  lang,
  kind,
  variables,
  rows,
  activeFilter,
  onClose,
  onApplyDataset,
  onApplyFilter,
}) => {
  // Compute state
  const [targetVarName, setTargetVarName] = useState('skor_total');
  const [computeExpr, setComputeExpr] = useState('');
  const [computeLabel, setComputeLabel] = useState('');

  // Recode state
  const [recodeSource, setRecodeSource] = useState(variables[0]?.name ?? '');
  const [recodeInto, setRecodeInto] = useState<'same' | 'new'>('new');
  const [recodeNewName, setRecodeNewName] = useState('var_recode');
  const [recodeRules, setRecodeRules] = useState<RecodeRule[]>([
    { id: 'r1', kind: 'range', rangeMin: 1, rangeMax: 2, toValue: '1' },
    { id: 'r2', kind: 'range', rangeMin: 3, rangeMax: 5, toValue: '2' },
  ]);

  // Filter state
  const [filterExpr, setFilterExpr] = useState(activeFilter);
  const [filterMode, setFilterMode] = useState<'keep_filter' | 'delete_unselected'>('keep_filter');

  // Sort state
  const [sortKeys, setSortKeys] = useState<SortKey[]>([
    { variable: variables[0]?.name ?? '', direction: 'asc' },
  ]);

  // Merge state
  const [mergeMode, setMergeMode] = useState<'merge_key' | 'append_rows'>('merge_key');
  const [mergeKeyVar, setMergeKeyVar] = useState(variables[0]?.name ?? '');
  const [incomingDataset, setIncomingDataset] = useState<ParsedDataset | null>(null);
  const [incomingName, setIncomingName] = useState('');

  // Dummy state
  const [dummySource, setDummySource] = useState(variables[0]?.name ?? '');

  const [error, setError] = useState<string | null>(null);

  const computePreview = useMemo(() => {
    if (kind !== 'compute' || !computeExpr.trim() || rows.length === 0) return null;
    try {
      const v = evaluateComputeExpression(computeExpr, rows[0], variables);
      return v === null ? 'NULL' : String(v);
    } catch (e) {
      return `Error: ${(e as Error).message}`;
    }
  }, [kind, computeExpr, rows, variables]);

  if (!kind) return null;

  const handleComputeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!targetVarName.trim() || !computeExpr.trim()) {
      setError(
        lang === 'id'
          ? 'Nama variabel target dan ekspresi rumus wajib diisi.'
          : 'Target variable and expression are required.'
      );
      return;
    }
    try {
      const existing = variables.find(
        (v) => v.name.toLowerCase() === targetVarName.trim().toLowerCase()
      );
      const finalName = existing
        ? existing.name
        : sanitizeVarName(targetVarName, variables.map((v) => v.name));
      const nextRows = rows.map((r) => ({
        ...r,
        [finalName]: evaluateComputeExpression(computeExpr, r, variables),
      }));
      const hasStrings = nextRows.some((r) => typeof r[finalName] === 'string');
      let nextVars = [...variables];
      if (!existing) {
        nextVars.push({
          id: `var_${Date.now()}`,
          name: finalName,
          type: hasStrings ? 'string' : 'numeric',
          width: 12,
          decimals: hasStrings ? 0 : 2,
          label: computeLabel.trim() || `Compute: ${computeExpr}`,
          valueLabels: {},
          missingValues: [],
          columns: 12,
          align: hasStrings ? 'left' : 'right',
          measure: hasStrings ? 'nominal' : 'scale',
          role: 'input',
        });
      }
      onApplyDataset(nextVars, nextRows, `Compute ${finalName}`);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleRecodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!recodeSource) {
      setError(lang === 'id' ? 'Pilih variabel sumber.' : 'Select source variable.');
      return;
    }
    const targetName =
      recodeInto === 'same'
        ? recodeSource
        : sanitizeVarName(recodeNewName || `${recodeSource}_rec`, variables.map((v) => v.name));

    const nextRows = recodeRows(rows, recodeSource, targetName, recodeRules, 'numeric', true);
    let nextVars = [...variables];
    if (recodeInto === 'new') {
      nextVars.push({
        id: `var_${Date.now()}`,
        name: targetName,
        type: 'numeric',
        width: 8,
        decimals: 0,
        label: `Recode dari ${recodeSource}`,
        valueLabels: {},
        missingValues: [],
        columns: 12,
        align: 'right',
        measure: 'ordinal',
        role: 'input',
      });
    }
    onApplyDataset(nextVars, nextRows, `Recode ${targetName}`);
    onClose();
  };

  const handleFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!filterExpr.trim()) {
      onApplyFilter('');
      onClose();
      return;
    }
    try {
      const keptRows = rows.filter((r) => evaluateFilterCondition(filterExpr, r, variables));
      if (filterMode === 'delete_unselected') {
        onApplyDataset(variables, keptRows, 'Delete unselected cases');
        onApplyFilter('');
      } else {
        onApplyFilter(filterExpr.trim());
      }
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSortSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validKeys = sortKeys.filter((k) => k.variable);
    if (validKeys.length === 0) return;
    const nextRows = sortRows(rows, validKeys, variables);
    onApplyDataset(variables, nextRows, 'Sort cases');
    onClose();
  };

  const handleMergeFileChange = async (file: File) => {
    setError(null);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase();
      let parsed: ParsedDataset;
      if (ext === 'csv') parsed = parseCsvText(await file.text());
      else if (ext === 'json') parsed = parseJsonText(await file.text());
      else if (ext === 'xlsx' || ext === 'xls') parsed = parseXlsxBuffer(await file.arrayBuffer());
      else if (ext === 'sav') parsed = parseSpssSav(await file.arrayBuffer());
      else if (ext === 'dta') parsed = parseStataDta(await file.arrayBuffer());
      else throw new Error('Format file merge tidak didukung.');
      setIncomingDataset(parsed);
      setIncomingName(file.name);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleMergeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!incomingDataset) {
      setError(lang === 'id' ? 'Pilih file dataset kedua terlebih dahulu.' : 'Select a second dataset file.');
      return;
    }
    try {
      const result =
        mergeMode === 'merge_key'
          ? mergeDatasetsByKey(
              variables,
              rows,
              incomingDataset.variables,
              incomingDataset.rows,
              mergeKeyVar
            )
          : appendDatasets(variables, rows, incomingDataset.variables, incomingDataset.rows);
      onApplyDataset(result.variables, result.rows, 'Merge dataset');
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDummySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const { newVariables, newRows } = createDummyVariables(variables, rows, dummySource);
      onApplyDataset(newVariables, newRows, `Dummy ${dummySource}`);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const titles: Record<TransformKind, string> = {
    compute: lang === 'id' ? 'Compute Variable (Hitung Variabel Baru)' : 'Compute Variable',
    recode: lang === 'id' ? 'Recode Variable (Pengkodean Ulang)' : 'Recode Variable',
    filter: lang === 'id' ? 'Filter Cases (Seleksi Kasus)' : 'Filter Cases',
    sort: lang === 'id' ? 'Sort Cases (Urutkan Baris)' : 'Sort Cases',
    merge: lang === 'id' ? 'Merge / Append Dataset' : 'Merge / Append Dataset',
    dummy: lang === 'id' ? 'Buat Dummy Variables (One-Hot)' : 'Create Dummy Variables',
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-xl rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-6 shadow-xl max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-display text-base font-bold">{titles[kind]}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog transformasi"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* COMPUTE */}
        {kind === 'compute' && (
          <form onSubmit={handleComputeSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'id' ? 'Variabel Target' : 'Target Variable'}
                </label>
                <input
                  type="text"
                  value={targetVarName}
                  onChange={(e) => setTargetVarName(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'id' ? 'Label (Opsional)' : 'Label (Optional)'}
                </label>
                <input
                  type="text"
                  value={computeLabel}
                  onChange={(e) => setComputeLabel(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                {lang === 'id' ? 'Ekspresi Numerik / Logika' : 'Numeric / Logic Expression'}
              </label>
              <textarea
                rows={3}
                value={computeExpr}
                onChange={(e) => setComputeExpr(e.target.value)}
                placeholder="Contoh: mean(kemudahan, kepercayaan) atau kepuasan * 0.1"
                className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {variables.slice(0, 10).map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setComputeExpr((p) => (p ? `${p} ${v.name}` : v.name))}
                    className="px-2 py-0.5 rounded border border-stone-200 dark:border-slate-700 text-[11px] font-mono hover:bg-stone-100 dark:hover:bg-slate-800"
                  >
                    {v.name}
                  </button>
                ))}
              </div>
              {computePreview !== null && (
                <div className="mt-2 text-xs text-slate-500 dark:text-slate-400 font-mono">
                  {lang === 'id' ? 'Pratinjau baris 1:' : 'Row 1 preview:'} {computePreview}
                </div>
              )}
            </div>

            {error && <div className="text-xs text-red-600 dark:text-red-400">{error}</div>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-stone-300 dark:border-slate-700"
              >
                {lang === 'id' ? 'Batal' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
              >
                {lang === 'id' ? 'Hitung & Terapkan' : 'Compute & Apply'}
              </button>
            </div>
          </form>
        )}

        {/* RECODE */}
        {kind === 'recode' && (
          <form onSubmit={handleRecodeSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'id' ? 'Variabel Sumber' : 'Source Variable'}
                </label>
                <select
                  value={recodeSource}
                  onChange={(e) => setRecodeSource(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  {variables.map((v) => (
                    <option key={v.id} value={v.name}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'id' ? 'Tujuan' : 'Output Mode'}
                </label>
                <select
                  value={recodeInto}
                  onChange={(e) => setRecodeInto(e.target.value as 'same' | 'new')}
                  className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  <option value="new">{lang === 'id' ? 'Buat Variabel Baru' : 'Into Different Variable'}</option>
                  <option value="same">{lang === 'id' ? 'Timpa Variabel Sama' : 'Into Same Variable'}</option>
                </select>
              </div>
            </div>

            {recodeInto === 'new' && (
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'id' ? 'Nama Variabel Baru' : 'New Variable Name'}
                </label>
                <input
                  type="text"
                  value={recodeNewName}
                  onChange={(e) => setRecodeNewName(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                />
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium">
                  {lang === 'id' ? 'Aturan Pengkodean' : 'Recode Rules'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setRecodeRules((p) => [
                      ...p,
                      { id: `r_${Date.now()}`, kind: 'exact', fromValue: '', toValue: '' },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] dark:text-teal-400"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{lang === 'id' ? 'Tambah Aturan' : 'Add Rule'}</span>
                </button>
              </div>

              {recodeRules.map((rule, idx) => (
                <div key={rule.id} className="grid grid-cols-12 gap-2 items-center text-xs">
                  <select
                    value={rule.kind}
                    onChange={(e) => {
                      const next = [...recodeRules];
                      next[idx] = { ...rule, kind: e.target.value as RecodeRule['kind'] };
                      setRecodeRules(next);
                    }}
                    className="col-span-3 rounded border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2 py-1.5"
                  >
                    <option value="exact">Exact</option>
                    <option value="range">Range</option>
                    <option value="else">Else</option>
                  </select>

                  {rule.kind === 'exact' && (
                    <input
                      type="text"
                      placeholder="Nilai lama"
                      value={rule.fromValue ?? ''}
                      onChange={(e) => {
                        const next = [...recodeRules];
                        next[idx] = { ...rule, fromValue: e.target.value };
                        setRecodeRules(next);
                      }}
                      className="col-span-5 rounded border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2 py-1.5 font-mono"
                    />
                  )}
                  {rule.kind === 'range' && (
                    <div className="col-span-5 flex items-center gap-1">
                      <input
                        type="number"
                        placeholder="Min"
                        value={rule.rangeMin ?? ''}
                        onChange={(e) => {
                          const next = [...recodeRules];
                          next[idx] = { ...rule, rangeMin: Number(e.target.value) };
                          setRecodeRules(next);
                        }}
                        className="w-1/2 rounded border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2 py-1.5 font-mono"
                      />
                      <span>-</span>
                      <input
                        type="number"
                        placeholder="Max"
                        value={rule.rangeMax ?? ''}
                        onChange={(e) => {
                          const next = [...recodeRules];
                          next[idx] = { ...rule, rangeMax: Number(e.target.value) };
                          setRecodeRules(next);
                        }}
                        className="w-1/2 rounded border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2 py-1.5 font-mono"
                      />
                    </div>
                  )}
                  {rule.kind === 'else' && (
                    <span className="col-span-5 text-slate-400 px-2">Nilai lainnya</span>
                  )}

                  <input
                    type="text"
                    placeholder="Jadi"
                    value={rule.toValue}
                    onChange={(e) => {
                      const next = [...recodeRules];
                      next[idx] = { ...rule, toValue: e.target.value };
                      setRecodeRules(next);
                    }}
                    className="col-span-3 rounded border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2 py-1.5 font-mono"
                  />

                  <button
                    type="button"
                    onClick={() => setRecodeRules((p) => p.filter((_, i) => i !== idx))}
                    aria-label="Hapus aturan recode"
                    className="col-span-1 text-slate-400 hover:text-red-600 flex justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            {error && <div className="text-xs text-red-600 dark:text-red-400">{error}</div>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-stone-300 dark:border-slate-700"
              >
                {lang === 'id' ? 'Batal' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
              >
                {lang === 'id' ? 'Terapkan Recode' : 'Apply Recode'}
              </button>
            </div>
          </form>
        )}

        {/* FILTER */}
        {kind === 'filter' && (
          <form onSubmit={handleFilterSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium mb-1">
                {lang === 'id' ? 'Kondisi Filter (kosongkan untuk reset)' : 'Filter Condition'}
              </label>
              <input
                type="text"
                value={filterExpr}
                onChange={(e) => setFilterExpr(e.target.value)}
                placeholder='Contoh: usia >= 25 & kota == 1'
                className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </div>

            <div className="flex gap-4 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  checked={filterMode === 'keep_filter'}
                  onChange={() => setFilterMode('keep_filter')}
                />
                <span>{lang === 'id' ? 'Saring tampilan (non-destruktif)' : 'Filter view (keep all rows)'}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  checked={filterMode === 'delete_unselected'}
                  onChange={() => setFilterMode('delete_unselected')}
                />
                <span>{lang === 'id' ? 'Hapus baris yang tidak cocok' : 'Delete unselected rows'}</span>
              </label>
            </div>

            {error && <div className="text-xs text-red-600 dark:text-red-400">{error}</div>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-stone-300 dark:border-slate-700"
              >
                {lang === 'id' ? 'Batal' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
              >
                {lang === 'id' ? 'Terapkan Filter' : 'Apply Filter'}
              </button>
            </div>
          </form>
        )}

        {/* SORT */}
        {kind === 'sort' && (
          <form onSubmit={handleSortSubmit} className="space-y-4">
            <div className="space-y-2">
              {sortKeys.map((sk, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center text-xs">
                  <select
                    value={sk.variable}
                    onChange={(e) => {
                      const next = [...sortKeys];
                      next[idx] = { ...sk, variable: e.target.value };
                      setSortKeys(next);
                    }}
                    className="col-span-7 rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2"
                  >
                    {variables.map((v) => (
                      <option key={v.id} value={v.name}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={sk.direction}
                    onChange={(e) => {
                      const next = [...sortKeys];
                      next[idx] = { ...sk, direction: e.target.value as 'asc' | 'desc' };
                      setSortKeys(next);
                    }}
                    className="col-span-4 rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2"
                  >
                    <option value="asc">Ascending</option>
                    <option value="desc">Descending</option>
                  </select>
                  <button
                    type="button"
                    disabled={sortKeys.length === 1}
                    onClick={() => setSortKeys((p) => p.filter((_, i) => i !== idx))}
                    aria-label="Hapus kunci urutan"
                    className="col-span-1 text-slate-400 hover:text-red-600 disabled:opacity-30 flex justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setSortKeys((p) => [
                    ...p,
                    { variable: variables[0]?.name ?? '', direction: 'asc' },
                  ])
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] dark:text-teal-400"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'id' ? 'Tambah Tingkat Urutan' : 'Add Sort Level'}</span>
              </button>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-stone-300 dark:border-slate-700"
              >
                {lang === 'id' ? 'Batal' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
              >
                {lang === 'id' ? 'Urutkan Data' : 'Sort Cases'}
              </button>
            </div>
          </form>
        )}

        {/* MERGE / APPEND */}
        {kind === 'merge' && (
          <form onSubmit={handleMergeSubmit} className="space-y-4">
            <div className="flex gap-4 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  checked={mergeMode === 'merge_key'}
                  onChange={() => setMergeMode('merge_key')}
                />
                <span>{lang === 'id' ? 'Gabung Kolom (berdasarkan Key)' : 'Merge Variables by Key'}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  checked={mergeMode === 'append_rows'}
                  onChange={() => setMergeMode('append_rows')}
                />
                <span>{lang === 'id' ? 'Tambah Baris (Append)' : 'Append Cases'}</span>
              </label>
            </div>

            {mergeMode === 'merge_key' && (
              <div>
                <label className="block text-xs font-medium mb-1">
                  {lang === 'id' ? 'Variabel Kunci (ID Responden)' : 'Key Variable'}
                </label>
                <select
                  value={mergeKeyVar}
                  onChange={(e) => setMergeKeyVar(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                >
                  {variables.map((v) => (
                    <option key={v.id} value={v.name}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <label className="block border border-dashed border-stone-300 dark:border-slate-700 rounded-lg p-4 text-center cursor-pointer hover:border-[#0F766E]">
              <Upload className="w-5 h-5 mx-auto text-[#0F766E] dark:text-teal-400 mb-1" />
              <span className="text-xs font-medium">
                {incomingName ||
                  (lang === 'id'
                    ? 'Pilih file kedua (CSV, XLSX, JSON, SAV, DTA)'
                    : 'Choose second dataset file')}
              </span>
              <input
                type="file"
                accept=".csv,.xlsx,.xls,.json,.sav,.dta"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleMergeFileChange(file);
                }}
              />
            </label>

            {error && <div className="text-xs text-red-600 dark:text-red-400">{error}</div>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-stone-300 dark:border-slate-700"
              >
                {lang === 'id' ? 'Batal' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
              >
                {lang === 'id' ? 'Gabungkan Data' : 'Merge Data'}
              </button>
            </div>
          </form>
        )}

        {/* DUMMY VARIABLE */}
        {kind === 'dummy' && (
          <form onSubmit={handleDummySubmit} className="space-y-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'id'
                ? 'Membuat variabel biner (0/1) terpisah untuk setiap kategori unik dari variabel yang dipilih.'
                : 'Creates separate 0/1 indicator columns for each unique category of the selected variable.'}
            </p>
            <div>
              <label className="block text-xs font-medium mb-1">
                {lang === 'id' ? 'Variabel Kategorikal' : 'Categorical Variable'}
              </label>
              <select
                value={dummySource}
                onChange={(e) => setDummySource(e.target.value)}
                className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs"
              >
                {variables.map((v) => (
                  <option key={v.id} value={v.name}>
                    {v.name} {v.label ? `(${v.label})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {error && <div className="text-xs text-red-600 dark:text-red-400">{error}</div>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-stone-300 dark:border-slate-700"
              >
                {lang === 'id' ? 'Batal' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
              >
                {lang === 'id' ? 'Buat Dummy Variables' : 'Generate Dummies'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
