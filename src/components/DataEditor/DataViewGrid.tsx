import React, { useState } from 'react';
import {
  ArrowUpAZ,
  ArrowDownZA,
  Trash2,
  Plus,
  Ruler,
  BarChart2,
  Tag,
  MoreVertical,
  Upload,
} from 'lucide-react';
import { CellValue, DataRow, Language, MeasureLevel, VariableMeta } from '../../types/project';
import { formatCellDisplay, isMissingValue } from '../../utils/dataEngine';

interface Props {
  lang: Language;
  variables: VariableMeta[];
  rows: DataRow[];
  visibleRowIndices: number[]; // indices into full rows array (for active filter/search)
  showValueLabels: boolean;
  selectedVarName: string | null;
  onSelectVar: (varName: string) => void;
  onUpdateCell: (actualRowIndex: number, varName: string, value: CellValue) => void;
  onAddRow: () => void;
  onDeleteRow: (actualRowIndex: number) => void;
  onSortByColumn: (varName: string, dir: 'asc' | 'desc') => void;
  onOpenVariableView: (varName?: string) => void;
  onDeleteVariable: (varName: string) => void;
  onOpenImport: () => void;
  onAddVariable: () => void;
}

function MeasureIcon({ measure }: { measure: MeasureLevel }) {
  if (measure === 'scale') {
    return <Ruler className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 shrink-0" />;
  }
  if (measure === 'ordinal') {
    return <BarChart2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />;
  }
  return <Tag className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />;
}

export const DataViewGrid: React.FC<Props> = ({
  lang,
  variables,
  rows,
  visibleRowIndices,
  showValueLabels,
  selectedVarName,
  onSelectVar,
  onUpdateCell,
  onAddRow,
  onDeleteRow,
  onSortByColumn,
  onOpenVariableView,
  onDeleteVariable,
  onOpenImport,
  onAddVariable,
}) => {
  const [editingCell, setEditingCell] = useState<{ rowIdx: number; varName: string } | null>(null);
  const [draftVal, setDraftVal] = useState<string>('');
  const [openMenuVar, setOpenMenuVar] = useState<string | null>(null);

  if (variables.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
        <div className="max-w-2xl w-full rounded-2xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 overflow-hidden shadow-xs">
          {/* Warm Fieldwork Visual Strip */}
          <div className="relative h-36 sm:h-40 overflow-hidden">
            <img
              src="/src/assets/images/indo_fieldwork_desk_1796217932920.jpg"
              alt="Persiapan data penelitian kuantitatif"
              className="w-full h-full object-cover"
            />
            <div
              className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/40 to-transparent"
              aria-hidden="true"
            />
            <div className="absolute bottom-4 left-5 right-5 text-white">
              <div className="text-[11px] font-medium text-teal-200">
                {lang === 'id' ? 'Panduan Riset Kuantitatif · nothing. by nad' : 'Quantitative Guide'}
              </div>
              <h3 className="font-display text-lg sm:text-xl font-bold mt-0.5">
                {lang === 'id' ? 'Siapkan Data Penelitian Anda' : 'Prepare Your Research Dataset'}
              </h3>
            </div>
          </div>

          <div className="p-5 sm:p-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-[#FBFBF9] dark:bg-slate-950 border border-stone-200/80 dark:border-slate-800">
                <div className="font-display font-bold text-[#0F766E] dark:text-teal-400">
                  1. Masukkan Data
                </div>
                <p className="text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                  {lang === 'id'
                    ? 'Impor Excel, CSV, SPSS (.sav), Stata (.dta) atau buat kolom variabel sendiri.'
                    : 'Import Excel, CSV, SPSS, Stata, or add columns manually.'}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#FBFBF9] dark:bg-slate-950 border border-stone-200/80 dark:border-slate-800">
                <div className="font-display font-bold text-[#0F766E] dark:text-teal-400">
                  2. Rapikan Variabel
                </div>
                <p className="text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                  {lang === 'id'
                    ? 'Atur label skor, filter responden, atau hitung total nilai kuesioner.'
                    : 'Set value labels, filter cases, or compute totals.'}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#FBFBF9] dark:bg-slate-950 border border-stone-200/80 dark:border-slate-800">
                <div className="font-display font-bold text-[#0F766E] dark:text-teal-400">
                  3. Uji Statistik
                </div>
                <p className="text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                  {lang === 'id'
                    ? 'Jalankan Uji T, ANOVA, korelasi & regresi lengkap dengan interpretasi.'
                    : 'Run T-tests, ANOVA, correlation & regression.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={onOpenImport}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59] shadow-xs"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{lang === 'id' ? 'Impor Data (CSV / XLSX / SAV)' : 'Import Data'}</span>
              </button>
              <button
                type="button"
                onClick={onAddVariable}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-medium border border-stone-300 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'id' ? 'Buat Variabel Pertama' : 'Add First Variable'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const startEdit = (rowIdx: number, variable: VariableMeta, current: CellValue) => {
    setEditingCell({ rowIdx, varName: variable.name });
    setDraftVal(current === null || current === undefined ? '' : String(current));
    onSelectVar(variable.name);
  };

  const commitEdit = (rowIdx: number, variable: VariableMeta) => {
    const trimmed = draftVal.trim();
    let parsed: CellValue = null;
    if (trimmed !== '') {
      if (variable.type === 'numeric') {
        const n = Number(trimmed);
        parsed = Number.isFinite(n) ? n : rows[rowIdx]?.[variable.name] ?? null;
      } else {
        parsed = draftVal;
      }
    }
    onUpdateCell(rowIdx, variable.name, parsed);
    setEditingCell(null);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-white dark:bg-slate-900 rounded-xl border border-stone-200 dark:border-slate-800 overflow-hidden">
      <div className="flex-1 overflow-auto relative">
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 z-20 bg-stone-50 dark:bg-slate-800/95 border-b border-stone-200 dark:border-slate-700">
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-30 w-12 min-w-[48px] px-2 py-2.5 text-center font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-stone-50 dark:bg-slate-800 border-r border-stone-200 dark:border-slate-700"
              >
                #
              </th>
              {variables.map((v) => {
                const isSelected = selectedVarName === v.name;
                const valueLabelKeys = Object.keys(v.valueLabels ?? {});
                return (
                  <th
                    key={v.id}
                    scope="col"
                    onClick={() => onSelectVar(v.name)}
                    className={`relative min-w-[100px] max-w-[165px] px-2.5 py-2 text-left font-medium border-r border-stone-200 dark:border-slate-700 cursor-pointer select-none ${
                      isSelected
                        ? 'bg-teal-50/80 dark:bg-teal-950/50 text-[#0F766E] dark:text-teal-300'
                        : 'text-slate-800 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-700/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <MeasureIcon measure={v.measure} />
                        <span className="font-mono font-semibold truncate">{v.name}</span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenMenuVar(openMenuVar === v.name ? null : v.name);
                        }}
                        aria-label={`Opsi kolom ${v.name}`}
                        className="p-0.5 rounded hover:bg-stone-200 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        <MoreVertical className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {v.label && (
                      <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {v.label}
                        {valueLabelKeys.length > 0 ? ` (${valueLabelKeys.length} label)` : ''}
                      </div>
                    )}

                    {openMenuVar === v.name && (
                      <div
                        className="absolute right-1 top-full mt-1 z-40 w-44 rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 shadow-lg py-1 text-xs"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSortByColumn(v.name, 'asc');
                            setOpenMenuVar(null);
                          }}
                          className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                          <ArrowUpAZ className="w-3.5 h-3.5" />
                          <span>{lang === 'id' ? 'Urutkan Naik (A-Z)' : 'Sort Ascending'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onSortByColumn(v.name, 'desc');
                            setOpenMenuVar(null);
                          }}
                          className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                          <ArrowDownZA className="w-3.5 h-3.5" />
                          <span>{lang === 'id' ? 'Urutkan Turun (Z-A)' : 'Sort Descending'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onOpenVariableView(v.name);
                            setOpenMenuVar(null);
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                          {lang === 'id' ? 'Edit di Variable View' : 'Edit in Variable View'}
                        </button>
                        <div className="my-1 border-t border-stone-200 dark:border-slate-800" />
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteVariable(v.name);
                            setOpenMenuVar(null);
                          }}
                          className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{lang === 'id' ? 'Hapus Variabel' : 'Delete Variable'}</span>
                        </button>
                      </div>
                    )}
                  </th>
                );
              })}
              <th className="w-10 px-2 py-2 bg-stone-50 dark:bg-slate-800/95" />
            </tr>
          </thead>

          <tbody className="divide-y divide-stone-200/80 dark:divide-slate-800">
            {visibleRowIndices.map((actualIdx, displayIdx) => {
              const row = rows[actualIdx];
              if (!row) return null;
              return (
                <tr
                  key={actualIdx}
                  className="group hover:bg-stone-50/90 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <td className="sticky left-0 z-10 px-2 py-1.5 text-center font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500 bg-stone-50/95 dark:bg-slate-900 border-r border-stone-200 dark:border-slate-800">
                    {actualIdx + 1}
                  </td>

                  {variables.map((v) => {
                    const rawVal = row[v.name] ?? null;
                    const isEditing =
                      editingCell?.rowIdx === actualIdx && editingCell?.varName === v.name;
                    const isMiss = isMissingValue(rawVal, v);
                    const display = formatCellDisplay(rawVal, v, showValueLabels);
                    const alignClass =
                      v.align === 'right'
                        ? 'text-right'
                        : v.align === 'center'
                          ? 'text-center'
                          : 'text-left';

                    return (
                      <td
                        key={`${actualIdx}-${v.id}`}
                        onClick={() => {
                          if (!isEditing) startEdit(actualIdx, v, rawVal);
                        }}
                        className={`px-3 py-1.5 border-r border-stone-200/80 dark:border-slate-800 cursor-cell tabular-nums h-9 ${alignClass} ${
                          v.type === 'numeric' ? 'font-mono' : 'font-sans'
                        } ${
                          isMiss && rawVal !== null && rawVal !== ''
                            ? 'text-amber-700 dark:text-amber-400 bg-amber-50/40 dark:bg-amber-950/20'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {isEditing ? (
                          <input
                            type="text"
                            autoFocus
                            value={draftVal}
                            onChange={(e) => setDraftVal(e.target.value)}
                            onBlur={() => commitEdit(actualIdx, v)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                commitEdit(actualIdx, v);
                                const nextDisplay = visibleRowIndices[displayIdx + 1];
                                if (nextDisplay !== undefined) {
                                  startEdit(nextDisplay, v, rows[nextDisplay][v.name] ?? null);
                                }
                              } else if (e.key === 'Escape') {
                                setEditingCell(null);
                              }
                            }}
                            aria-label={`Edit baris ${actualIdx + 1} kolom ${v.name}`}
                            className={`w-full bg-white dark:bg-slate-950 px-1.5 py-0.5 rounded border border-[#0F766E] focus:outline-none text-xs ${alignClass}`}
                          />
                        ) : (
                          <span className="block truncate max-w-[220px]">
                            {display === '' ? (
                              <span className="text-slate-300 dark:text-slate-700">·</span>
                            ) : (
                              display
                            )}
                          </span>
                        )}
                      </td>
                    );
                  })}

                  <td className="px-2 py-1 text-center">
                    <button
                      type="button"
                      onClick={() => onDeleteRow(actualIdx)}
                      aria-label={`Hapus baris ${actualIdx + 1}`}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-opacity"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Bottom grid summary bar */}
      <div className="px-4 py-2 border-t border-stone-200 dark:border-slate-800 bg-stone-50 dark:bg-slate-900/90 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <div className="tabular-nums">
          {visibleRowIndices.length === rows.length
            ? `${rows.length} ${lang === 'id' ? 'baris' : 'cases'} · ${variables.length} ${
                lang === 'id' ? 'variabel' : 'variables'
              }`
            : `${visibleRowIndices.length} / ${rows.length} ${
                lang === 'id' ? 'baris tampil' : 'cases shown'
              } · ${variables.length} ${lang === 'id' ? 'variabel' : 'variables'}`}
        </div>
        <button
          type="button"
          onClick={onAddRow}
          className="inline-flex items-center gap-1.5 font-medium text-[#0F766E] dark:text-teal-400 hover:underline"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{lang === 'id' ? 'Tambah Baris Baru' : 'Add New Row'}</span>
        </button>
      </div>
    </div>
  );
};
