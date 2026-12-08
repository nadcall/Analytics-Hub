import React, { useState } from 'react';
import { Upload, Download, X, FileSpreadsheet, Database } from 'lucide-react';
import { DataRow, Language, SavedAnalysisRecord, VariableMeta } from '../../types/project';
import {
  exportDatasetToCsv,
  exportDatasetToRichXlsxBytes,
  exportDatasetToSpssSavBytes,
  parseCsvText,
  parseJsonText,
  parseSpssSav,
  parseStataDta,
  parseXlsxBuffer,
} from '../../utils/binaryParsers';
import { triggerBlobDownload } from '../../utils/fileSystem';

interface Props {
  lang: Language;
  mode: 'import' | 'export' | null;
  projectName: string;
  variables: VariableMeta[];
  rows: DataRow[];
  analyses?: SavedAnalysisRecord[];
  onClose: () => void;
  onImported: (vars: VariableMeta[], rows: DataRow[], format: string) => void;
}

async function parseSingleDatasetFile(file: File) {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
    return parseCsvText(await file.text());
  }
  if (ext === 'json') {
    return parseJsonText(await file.text());
  }
  if (ext === 'xlsx' || ext === 'xls') {
    return parseXlsxBuffer(await file.arrayBuffer());
  }
  if (ext === 'sav') {
    return parseSpssSav(await file.arrayBuffer());
  }
  if (ext === 'dta') {
    return parseStataDta(await file.arrayBuffer());
  }
  throw new Error(`Format .${ext} tidak didukung. Gunakan CSV, XLSX, SAV, DTA, atau JSON.`);
}

export const ImportExportModal: React.FC<Props> = ({
  lang,
  mode,
  projectName,
  variables,
  rows,
  analyses,
  onClose,
  onImported,
}) => {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [appendToCurrent, setAppendToCurrent] = useState(false);

  if (!mode) return null;

  const handleFiles = async (fileList: FileList | null) => {
    const files = Array.from(fileList ?? []);
    if (files.length === 0) return;
    setError(null);
    setBusy(true);
    try {
      const mergedVars: VariableMeta[] = appendToCurrent && rows.length > 0 ? [...variables] : [];
      const mergedRows: DataRow[] = appendToCurrent && rows.length > 0 ? [...rows] : [];
      const seenVarNames = new Set(mergedVars.map((v) => v.name));
      const formats: string[] = [];

      for (const file of files) {
        const parsed = await parseSingleDatasetFile(file);
        formats.push(parsed.sourceFormat.toUpperCase());
        for (const v of parsed.variables) {
          if (!seenVarNames.has(v.name)) {
            seenVarNames.add(v.name);
            mergedVars.push(v);
          }
        }
        mergedRows.push(...parsed.rows);
      }

      const label =
        files.length > 1 ? `${files.length} FILES (${Array.from(new Set(formats)).join('+')})` : formats[0];
      onImported(mergedVars, mergedRows, label);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const safeSlug = projectName.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'dataset';

  const handleExport = (fmt: 'csv' | 'xlsx' | 'sav' | 'json') => {
    if (fmt === 'csv') {
      const csv = exportDatasetToCsv(variables, rows);
      triggerBlobDownload(csv, `${safeSlug}.csv`, 'text/csv;charset=utf-8;');
    } else if (fmt === 'xlsx') {
      const bytes = exportDatasetToRichXlsxBytes(variables, rows, analyses);
      triggerBlobDownload(
        bytes,
        `${safeSlug}.xlsx`,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
    } else if (fmt === 'sav') {
      const bytes = exportDatasetToSpssSavBytes(variables, rows, projectName);
      triggerBlobDownload(bytes, `${safeSlug}.sav`, 'application/x-spss-sav');
    } else {
      const json = JSON.stringify({ variables, rows, analyses: analyses ?? [] }, null, 2);
      triggerBlobDownload(json, `${safeSlug}.json`, 'application/json');
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-6 shadow-xl"
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-display text-base font-bold">
            {mode === 'import'
              ? lang === 'id'
                ? 'Impor Dataset Lokal (Multi-File)'
                : 'Import Local Datasets (Multi-File)'
              : lang === 'id'
                ? 'Ekspor Dataset'
                : 'Export Dataset'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog impor/ekspor"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {mode === 'import' ? (
          <div className="space-y-4">
            {rows.length > 0 && (
              <label className="flex items-center gap-2 rounded-lg border border-stone-200 dark:border-slate-800 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={appendToCurrent}
                  onChange={(e) => setAppendToCurrent(e.target.checked)}
                  className="accent-[#0F766E]"
                />
                <span>
                  {lang === 'id'
                    ? `Gabungkan (append) ke ${rows.length} baris yang sudah ada`
                    : `Append to existing ${rows.length} rows`}
                </span>
              </label>
            )}

            <label className="block border-2 border-dashed border-stone-300 dark:border-slate-700 rounded-xl p-8 text-center cursor-pointer hover:border-[#0F766E] transition-colors">
              <Upload className="w-7 h-7 mx-auto text-[#0F766E] dark:text-teal-400 mb-2" />
              <div className="text-sm font-semibold">
                {busy
                  ? lang === 'id'
                    ? 'Memproses file...'
                    : 'Parsing files...'
                  : lang === 'id'
                    ? 'Pilih satu atau beberapa file data'
                    : 'Select one or multiple dataset files'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                CSV · XLSX · SPSS (.sav) · Stata (.dta) · JSON
              </div>
              <input
                type="file"
                multiple
                accept=".csv,.tsv,.txt,.xlsx,.xls,.sav,.dta,.json"
                className="hidden"
                onChange={(e) => {
                  handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>

            {error && (
              <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => handleExport('csv')}
              className="w-full p-3.5 rounded-lg border border-stone-200 dark:border-slate-700 hover:border-[#0F766E] flex items-center justify-between text-left"
            >
              <div className="flex items-center gap-3">
                <FileSpreadsheet className="w-5 h-5 text-[#0F766E] dark:text-teal-400" />
                <div>
                  <div className="text-xs font-semibold">Comma-Separated Values (.csv)</div>
                  <div className="text-[11px] text-slate-500">
                    {lang === 'id' ? 'Kompatibel dengan R, Python, Stata, Excel' : 'Universal tabular text'}
                  </div>
                </div>
              </div>
              <Download className="w-4 h-4 text-slate-400" />
            </button>

            <button
              type="button"
              onClick={() => handleExport('xlsx')}
              className="w-full p-3.5 rounded-lg border border-stone-200 dark:border-slate-700 hover:border-[#0F766E] flex items-center justify-between text-left"
            >
              <div className="flex items-center gap-3">
                <FileSpreadsheet className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <div className="text-xs font-semibold">Microsoft Excel Multi-Sheet (.xlsx)</div>
                  <div className="text-[11px] text-slate-500">
                    {lang === 'id'
                      ? 'Sheet Dataset + Kamus Variabel + Output Statistik'
                      : 'Dataset + Variable Dictionary + Statistical Output'}
                  </div>
                </div>
              </div>
              <Download className="w-4 h-4 text-slate-400" />
            </button>

            <button
              type="button"
              onClick={() => handleExport('sav')}
              className="w-full p-3.5 rounded-lg border border-stone-200 dark:border-slate-700 hover:border-[#0F766E] flex items-center justify-between text-left"
            >
              <div className="flex items-center gap-3">
                <Database className="w-5 h-5 text-sky-600 dark:text-sky-400" />
                <div>
                  <div className="text-xs font-semibold">IBM SPSS System File (.sav)</div>
                  <div className="text-[11px] text-slate-500">
                    {lang === 'id'
                      ? 'Kompatibel langsung dengan SPSS, PSPP, JASP, Jamovi & R'
                      : 'Native binary .sav with variable & value labels'}
                  </div>
                </div>
              </div>
              <Download className="w-4 h-4 text-slate-400" />
            </button>

            <button
              type="button"
              onClick={() => handleExport('json')}
              className="w-full p-3.5 rounded-lg border border-stone-200 dark:border-slate-700 hover:border-[#0F766E] flex items-center justify-between text-left"
            >
              <div className="flex items-center gap-3">
                <FileSpreadsheet className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                <div>
                  <div className="text-xs font-semibold">JSON + Metadata Variabel (.json)</div>
                  <div className="text-[11px] text-slate-500">
                    {lang === 'id' ? 'Menyertakan label nilai & missing values' : 'Includes full variable metadata'}
                  </div>
                </div>
              </div>
              <Download className="w-4 h-4 text-slate-400" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
