import React, { useMemo, useState } from 'react';
import {
  Upload,
  Download,
  Plus,
  Tag,
  Calculator,
  ArrowUpDown,
  Filter,
  GitMerge,
  Binary,
  Replace,
  Search,
  X,
  Play,
  ChevronDown,
} from 'lucide-react';
import {
  CellValue,
  DataRow,
  InterfaceStyle,
  Language,
  SavedAnalysisRecord,
  VariableMeta,
  WorkspaceModule,
} from '../../types/project';
import { t } from '../../i18n/translations';
import {
  computeQuickSummary,
  evaluateFilterCondition,
  runRLikeCommand,
  runStataLikeCommand,
  sanitizeVarName,
  sortRows,
} from '../../utils/dataEngine';
import { DataViewGrid } from './DataViewGrid';
import { VariableViewGrid } from './VariableViewGrid';
import { TransformKind, TransformModals } from './TransformModals';
import { ImportExportModal } from './ImportExportModal';

interface Props {
  lang: Language;
  interfaceStyle: InterfaceStyle;
  projectName: string;
  variables: VariableMeta[];
  rows: DataRow[];
  analyses?: SavedAnalysisRecord[];
  activeFilter: string;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onUpdateDataset: (nextVars: VariableMeta[], nextRows: DataRow[], label?: string) => void;
  onUpdateFilter: (filterExpr: string) => void;
  onSaveNad: () => void;
  onNavigateModule: (mod: WorkspaceModule) => void;
}

export const DataEditorWorkspace: React.FC<Props> = ({
  lang,
  interfaceStyle,
  projectName,
  variables,
  rows,
  analyses,
  activeFilter,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onUpdateDataset,
  onUpdateFilter,
  onSaveNad,
  onNavigateModule,
}) => {
  const [subView, setSubView] = useState<'data' | 'variable'>('data');
  const [showValueLabels, setShowValueLabels] = useState(true);
  const [searchText, setSearchText] = useState('');
  const [selectedVarName, setSelectedVarName] = useState<string | null>(variables[0]?.name ?? null);
  const [transformModal, setTransformModal] = useState<TransformKind | null>(null);
  const [ioModal, setIoModal] = useState<'import' | 'export' | null>(null);
  const [openSpssMenu, setOpenSpssMenu] = useState<string | null>(null);
  const [openTransformMenu, setOpenTransformMenu] = useState(false);

  // Stata / R interactive console state
  const [commandInput, setCommandInput] = useState('');
  const [commandLogs, setCommandLogs] = useState<{ cmd: string; out: string; isError?: boolean }[]>([
    {
      cmd: interfaceStyle === 'r' ? 'str(df)' : 'describe',
      out:
        lang === 'id'
          ? 'Siap menerima perintah langsung pada dataset aktif. Ketik "help" untuk panduan.'
          : 'Ready to execute commands on the active dataset. Type "help" for commands.',
    },
  ]);

  const effectiveSelectedVar = useMemo(() => {
    if (selectedVarName && variables.some((v) => v.name === selectedVarName)) {
      return variables.find((v) => v.name === selectedVarName)!;
    }
    return variables[0] ?? null;
  }, [variables, selectedVarName]);

  const visibleRowIndices = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const indices: number[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (activeFilter.trim()) {
        try {
          if (!evaluateFilterCondition(activeFilter, r, variables)) continue;
        } catch {
          // Ignore malformed filter while editing
        }
      }
      if (q) {
        const hit = variables.some((v) => {
          const val = r[v.name];
          if (val === null || val === undefined) return false;
          const lbl = v.valueLabels?.[String(val)];
          return (
            String(val).toLowerCase().includes(q) ||
            (lbl ? lbl.toLowerCase().includes(q) : false)
          );
        });
        if (!hit) continue;
      }
      indices.push(i);
    }
    return indices;
  }, [rows, variables, activeFilter, searchText]);

  const jaspQuickSummary = useMemo(() => {
    if (!effectiveSelectedVar) return null;
    return computeQuickSummary(rows, effectiveSelectedVar);
  }, [rows, effectiveSelectedVar]);

  // Handlers
  const handleUpdateCell = (actualRowIndex: number, varName: string, value: CellValue) => {
    const nextRows = rows.map((r, idx) => (idx === actualRowIndex ? { ...r, [varName]: value } : r));
    onUpdateDataset(variables, nextRows, 'Edit sel');
  };

  const handleAddRow = () => {
    const blank: DataRow = {};
    for (const v of variables) blank[v.name] = null;
    onUpdateDataset(variables, [...rows, blank], 'Tambah baris');
  };

  const handleDeleteRow = (actualRowIndex: number) => {
    const nextRows = rows.filter((_, idx) => idx !== actualRowIndex);
    onUpdateDataset(variables, nextRows, 'Hapus baris');
  };

  const handleAddVariable = () => {
    const newName = sanitizeVarName(`var_${variables.length + 1}`, variables.map((v) => v.name));
    const newVar: VariableMeta = {
      id: `var_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: newName,
      type: 'numeric',
      width: 10,
      decimals: 2,
      label: '',
      valueLabels: {},
      missingValues: [],
      columns: 12,
      align: 'right',
      measure: 'scale',
      role: 'input',
    };
    const nextRows = rows.map((r) => ({ ...r, [newName]: null }));
    onUpdateDataset([...variables, newVar], nextRows, 'Tambah variabel');
    setSelectedVarName(newName);
  };

  const handleUpdateVariable = (varId: string, patch: Partial<VariableMeta>) => {
    const nextVars = variables.map((v) => (v.id === varId ? { ...v, ...patch } : v));
    onUpdateDataset(nextVars, rows, 'Ubah metadata variabel');
  };

  const handleRenameVariable = (varId: string, newRawName: string) => {
    const oldVar = variables.find((v) => v.id === varId);
    if (!oldVar) return;
    const otherNames = variables.filter((v) => v.id !== varId).map((v) => v.name);
    const cleanName = sanitizeVarName(newRawName, otherNames);
    if (cleanName === oldVar.name) return;

    const nextVars = variables.map((v) => (v.id === varId ? { ...v, name: cleanName } : v));
    const nextRows = rows.map((r) => {
      const copy = { ...r };
      copy[cleanName] = copy[oldVar.name] ?? null;
      delete copy[oldVar.name];
      return copy;
    });
    onUpdateDataset(nextVars, nextRows, `Rename ${oldVar.name} -> ${cleanName}`);
    setSelectedVarName(cleanName);
  };

  const handleDeleteVariable = (varName: string) => {
    const nextVars = variables.filter((v) => v.name !== varName);
    const nextRows = rows.map((r) => {
      const copy = { ...r };
      delete copy[varName];
      return copy;
    });
    onUpdateDataset(nextVars, nextRows, `Hapus ${varName}`);
  };

  const handleMoveVariable = (index: number, direction: 'up' | 'down') => {
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= variables.length) return;
    const nextVars = [...variables];
    [nextVars[index], nextVars[target]] = [nextVars[target], nextVars[index]];
    onUpdateDataset(nextVars, rows, 'Urutkan variabel');
  };

  const handleSortByColumn = (varName: string, dir: 'asc' | 'desc') => {
    const nextRows = sortRows(rows, [{ variable: varName, direction: dir }], variables);
    onUpdateDataset(variables, nextRows, `Sort ${varName}`);
  };

  const handleRunCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commandInput.trim();
    if (!trimmed) return;
    const res =
      interfaceStyle === 'r'
        ? runRLikeCommand(trimmed, variables, rows)
        : runStataLikeCommand(trimmed, variables, rows);

    setCommandLogs((prev) => [
      ...prev.slice(-24),
      { cmd: trimmed, out: res.output, isError: res.isError },
    ]);
    if (res.updatedVariables || res.updatedRows) {
      onUpdateDataset(
        res.updatedVariables ?? variables,
        res.updatedRows ?? rows,
        `Cmd: ${trimmed}`
      );
    }
    if (res.updatedFilter !== undefined) {
      onUpdateFilter(res.updatedFilter);
    }
    setCommandInput('');
  };

  const spssMenus: {
    id: string;
    label: string;
    items: { label: string; action: () => void; disabled?: boolean }[];
  }[] = [
    {
      id: 'file',
      label: 'File',
      items: [
        { label: lang === 'id' ? 'Impor Data (CSV/XLSX/SAV/DTA)...' : 'Import Data...', action: () => setIoModal('import') },
        { label: lang === 'id' ? 'Ekspor Data (CSV/XLSX/JSON)...' : 'Export Data...', action: () => setIoModal('export') },
        { label: lang === 'id' ? 'Simpan Proyek (.nad)' : 'Save Project (.nad)', action: onSaveNad },
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      items: [
        { label: t(lang, 'undo'), action: onUndo, disabled: !canUndo },
        { label: t(lang, 'redo'), action: onRedo, disabled: !canRedo },
        { label: t(lang, 'addRow'), action: handleAddRow },
        { label: t(lang, 'addVar'), action: handleAddVariable },
      ],
    },
    {
      id: 'data',
      label: 'Data',
      items: [
        { label: 'Sort Cases...', action: () => setTransformModal('sort') },
        { label: 'Filter Cases (Select)...', action: () => setTransformModal('filter') },
        { label: 'Merge / Append Files...', action: () => setTransformModal('merge') },
      ],
    },
    {
      id: 'transform',
      label: 'Transform',
      items: [
        { label: 'Compute Variable...', action: () => setTransformModal('compute') },
        { label: 'Recode into Same / Different...', action: () => setTransformModal('recode') },
        { label: 'Create Dummy Variables...', action: () => setTransformModal('dummy') },
      ],
    },
    {
      id: 'analyze',
      label: 'Analyze',
      items: [
        {
          label: lang === 'id' ? 'Buka Modul Statistik (Modul 2)' : 'Open Statistics (Module 2)',
          action: () => onNavigateModule('stats'),
        },
      ],
    },
  ];

  return (
    <div
      className="flex-1 flex flex-col min-h-0 bg-[#FBFBF9] dark:bg-[#0F172A]"
      onClick={() => openSpssMenu && setOpenSpssMenu(null)}
    >
      {/* MODE SPSS & UNIFIED (shown once dataset exists or in explicit SPSS mode) */}
      {(interfaceStyle === 'spss' || (interfaceStyle === 'unified' && variables.length > 0)) && (
        <div className="px-4 py-1.5 bg-white dark:bg-slate-900 border-b border-stone-200 dark:border-slate-800 flex items-center justify-between gap-2 relative z-30">
          <div className="flex items-center gap-1">
            {spssMenus.map((menu) => (
              <div key={menu.id} className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenSpssMenu(openSpssMenu === menu.id ? null : menu.id);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                    openSpssMenu === menu.id
                      ? 'bg-stone-100 dark:bg-slate-800 text-[#0F766E] dark:text-teal-400'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{menu.label}</span>
                  <ChevronDown className="w-3 h-3 opacity-60" />
                </button>

                {openSpssMenu === menu.id && (
                  <div className="absolute left-0 top-full mt-1 w-56 rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 shadow-lg py-1 z-40">
                    {menu.items.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        disabled={item.disabled}
                        onClick={() => {
                          item.action();
                          setOpenSpssMenu(null);
                        }}
                        className="w-full px-3.5 py-1.5 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-40"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onNavigateModule('stats')}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
          >
            <Play className="w-3 h-3" />
            <span>{lang === 'id' ? 'Analisis Lengkap (Uji T / F / Regresi)' : 'Run Full Analysis'}</span>
          </button>
        </div>
      )}

      {/* Primary Data Editor Action Ribbon (Clean & Uncluttered) */}
      <div className="px-4 py-2 bg-white dark:bg-slate-900 border-b border-stone-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Data View / Variable View Switch */}
          <div
            role="tablist"
            aria-label="Tampilan Data Editor"
            className="flex items-center gap-1 p-0.5 rounded-lg bg-stone-100 dark:bg-slate-800 border border-stone-200 dark:border-slate-700"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subView === 'data'}
              onClick={() => setSubView('data')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                subView === 'data'
                  ? 'bg-white dark:bg-slate-900 text-[#0F766E] dark:text-teal-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t(lang, 'dataView')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subView === 'variable'}
              onClick={() => setSubView('variable')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                subView === 'variable'
                  ? 'bg-white dark:bg-slate-900 text-[#0F766E] dark:text-teal-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t(lang, 'variableView')}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIoModal('import')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{t(lang, 'importData')}</span>
          </button>

          {variables.length > 0 && (
            <button
              type="button"
              onClick={() => setIoModal('export')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t(lang, 'exportData')}</span>
            </button>
          )}

          {/* Consolidated Transform & View Menu */}
          {variables.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenTransformMenu((v) => !v);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  activeFilter
                    ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                    : 'border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800'
                }`}
              >
                <Calculator className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
                <span>{lang === 'id' ? 'Olah Data' : 'Transform'}</span>
                <ChevronDown className="w-3 h-3 opacity-60" />
              </button>

              {openTransformMenu && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setOpenTransformMenu(false)} />
                  <div className="absolute left-0 top-full mt-1.5 w-56 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 shadow-lg py-1.5 z-40 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenTransformMenu(false);
                        setTransformModal('compute');
                      }}
                      className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                    >
                      <Calculator className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>Compute (Hitung Variabel Baru)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenTransformMenu(false);
                        setTransformModal('recode');
                      }}
                      className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                    >
                      <Replace className="w-3.5 h-3.5 text-slate-500" />
                      <span>Recode (Ubah Kategori)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenTransformMenu(false);
                        setTransformModal('filter');
                      }}
                      className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                    >
                      <Filter className="w-3.5 h-3.5 text-amber-600" />
                      <span>Filter Responden</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenTransformMenu(false);
                        setTransformModal('sort');
                      }}
                      className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                    >
                      <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" />
                      <span>Sort Baris</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenTransformMenu(false);
                        setTransformModal('merge');
                      }}
                      className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                    >
                      <GitMerge className="w-3.5 h-3.5 text-slate-500" />
                      <span>Merge / Gabung Dataset</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenTransformMenu(false);
                        setTransformModal('dummy');
                      }}
                      className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                    >
                      <Binary className="w-3.5 h-3.5 text-slate-500" />
                      <span>Buat Variabel Dummy</span>
                    </button>
                    <div className="my-1 border-t border-stone-200 dark:border-slate-800" />
                    <button
                      type="button"
                      onClick={() => {
                        setOpenTransformMenu(false);
                        setShowValueLabels((v) => !v);
                      }}
                      className="w-full px-3.5 py-2 text-left flex items-center justify-between hover:bg-stone-100 dark:hover:bg-slate-800"
                    >
                      <span className="flex items-center gap-2.5">
                        <Tag className="w-3.5 h-3.5 text-[#0F766E]" />
                        <span>{t(lang, 'valueLabelsToggle')}</span>
                      </span>
                      <span className="text-[10px] font-semibold text-[#0F766E] dark:text-teal-400">
                        {showValueLabels ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Right: Search + Primary Add CTA */}
        <div className="flex items-center gap-2">
          {variables.length > 0 && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder={t(lang, 'searchRows')}
                aria-label={t(lang, 'searchRows')}
                className="pl-8 pr-3 py-1.5 rounded-lg border border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 text-xs w-36 sm:w-44 focus:outline-none focus:ring-1 focus:ring-[#0F766E]"
              />
            </div>
          )}

          <button
            type="button"
            onClick={subView === 'data' && variables.length > 0 ? handleAddRow : handleAddVariable}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59] whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>
              {subView === 'data' && variables.length > 0 ? t(lang, 'addRow') : t(lang, 'addVar')}
            </span>
          </button>
        </div>
      </div>

      {/* Active Filter Banner */}
      {activeFilter && (
        <div className="px-4 py-1.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900/60 flex items-center justify-between text-xs text-amber-900 dark:text-amber-200">
          <span>
            {t(lang, 'activeFilterLabel')}: <code className="font-mono font-semibold">{activeFilter}</code>{' '}
            ({visibleRowIndices.length} / {rows.length})
          </span>
          <button
            type="button"
            onClick={() => onUpdateFilter('')}
            className="inline-flex items-center gap-1 font-medium hover:underline"
          >
            <X className="w-3.5 h-3.5" />
            <span>{t(lang, 'clearFilter')}</span>
          </button>
        </div>
      )}

      {/* MAIN WORKSPACE BODY (adapts to InterfaceStyle) */}
      <div className="flex-1 min-h-0 p-3 sm:p-4 flex flex-col lg:flex-row gap-3 overflow-hidden">
        {/* MODE JASP & UNIFIED: Left Variable & Live Summary Panel (shown once variables exist) */}
        {variables.length > 0 && (interfaceStyle === 'jasp' || interfaceStyle === 'unified') && (
          <aside className="w-full lg:w-64 shrink-0 flex flex-col gap-3 min-h-0">
            <div className="flex-1 min-h-0 flex flex-col bg-white dark:bg-slate-900 rounded-xl border border-stone-200 dark:border-slate-800 overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-stone-200 dark:border-slate-800 flex items-center justify-between">
                <span className="font-display text-xs font-bold">
                  {lang === 'id' ? 'Inspektor Variabel (JASP)' : 'Variable Inspector (JASP)'}
                </span>
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {variables.length}
                </span>
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-stone-100 dark:divide-slate-800">
                {variables.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setSelectedVarName(v.name)}
                    className={`w-full px-3.5 py-2 text-left text-xs flex items-center justify-between transition-colors ${
                      effectiveSelectedVar?.name === v.name
                        ? 'bg-teal-50/80 dark:bg-teal-950/50 text-[#0F766E] dark:text-teal-300 font-semibold'
                        : 'hover:bg-stone-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <span className="font-mono truncate">{v.name}</span>
                    <span className="text-[11px] text-slate-400">{v.measure}</span>
                  </button>
                ))}
              </div>
            </div>

            {jaspQuickSummary && (
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-stone-200 dark:border-slate-800 p-3.5 text-xs">
                <div className="font-display font-bold text-slate-900 dark:text-white mb-2 truncate">
                  {jaspQuickSummary.name}
                </div>
                <div className="grid grid-cols-2 gap-y-1.5 gap-x-3 tabular-nums">
                  <span className="text-slate-500">Valid N</span>
                  <span className="text-right font-mono">{jaspQuickSummary.n}</span>
                  <span className="text-slate-500">Missing</span>
                  <span className="text-right font-mono">{jaspQuickSummary.missing}</span>
                  <span className="text-slate-500">Mean</span>
                  <span className="text-right font-mono">
                    {jaspQuickSummary.mean !== null ? jaspQuickSummary.mean.toFixed(2) : '—'}
                  </span>
                  <span className="text-slate-500">Std. Dev</span>
                  <span className="text-right font-mono">
                    {jaspQuickSummary.sd !== null ? jaspQuickSummary.sd.toFixed(2) : '—'}
                  </span>
                  <span className="text-slate-500">Min / Max</span>
                  <span className="text-right font-mono">
                    {jaspQuickSummary.min !== null
                      ? `${jaspQuickSummary.min} / ${jaspQuickSummary.max}`
                      : `${jaspQuickSummary.uniqueCount} unik`}
                  </span>
                </div>
              </div>
            )}
          </aside>
        )}

        {/* CENTER GRID (shared across all 4 modes) */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-3">
          {subView === 'data' ? (
            <DataViewGrid
              lang={lang}
              variables={variables}
              rows={rows}
              visibleRowIndices={visibleRowIndices}
              showValueLabels={showValueLabels}
              selectedVarName={effectiveSelectedVar?.name ?? null}
              onSelectVar={setSelectedVarName}
              onUpdateCell={handleUpdateCell}
              onAddRow={handleAddRow}
              onDeleteRow={handleDeleteRow}
              onSortByColumn={handleSortByColumn}
              onOpenVariableView={(varName) => {
                if (varName) setSelectedVarName(varName);
                setSubView('variable');
              }}
              onDeleteVariable={handleDeleteVariable}
              onOpenImport={() => setIoModal('import')}
              onAddVariable={handleAddVariable}
            />
          ) : (
            <VariableViewGrid
              lang={lang}
              variables={variables}
              highlightedVarName={effectiveSelectedVar?.name ?? null}
              onUpdateVariable={handleUpdateVariable}
              onRenameVariable={handleRenameVariable}
              onAddVariable={handleAddVariable}
              onDeleteVariable={handleDeleteVariable}
              onMoveVariable={handleMoveVariable}
            />
          )}

          {/* MODE STATA, R, or UNIFIED (shown when dataset exists or in Stata/R Console) */}
          {(interfaceStyle === 'stata' ||
            interfaceStyle === 'r' ||
            (interfaceStyle === 'unified' && variables.length > 0)) && (
            <div className="h-44 shrink-0 bg-white dark:bg-slate-900 rounded-xl border border-stone-200 dark:border-slate-800 flex flex-col overflow-hidden">
              <div className="px-3.5 py-2 border-b border-stone-200 dark:border-slate-800 flex items-center justify-between text-xs">
                <span className="font-display font-bold">
                  {interfaceStyle === 'r'
                    ? 'R Data Console (df)'
                    : 'Stata / R Command & Results Window'}
                </span>
                <span className="text-[11px] text-slate-400 font-mono">
                  {interfaceStyle === 'r'
                    ? 'str(df) · summary(df) · df$x <- ...'
                    : 'summarize · describe · gen x = ... · sort var'}
                </span>
              </div>

              <div className="flex-1 overflow-y-auto p-3 font-mono text-[11px] space-y-2 bg-[#FBFBF9] dark:bg-slate-950">
                {commandLogs.map((entry, idx) => (
                  <div key={idx} className="space-y-0.5">
                    <div className="text-[#0F766E] dark:text-teal-400 font-semibold">
                      {interfaceStyle === 'stata' ? `. ${entry.cmd}` : `> ${entry.cmd}`}
                    </div>
                    <pre
                      className={`whitespace-pre-wrap leading-relaxed ${
                        entry.isError
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {entry.out}
                    </pre>
                  </div>
                ))}
              </div>

              <form
                onSubmit={handleRunCommand}
                className="border-t border-stone-200 dark:border-slate-800 px-3 py-2 flex items-center gap-2 bg-white dark:bg-slate-900"
              >
                <span className="font-mono text-xs font-bold text-[#0F766E] dark:text-teal-400">
                  {interfaceStyle === 'stata' ? '.' : '>'}
                </span>
                <input
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  placeholder={
                    interfaceStyle === 'stata'
                      ? 'Ketik perintah Stata (mis. summarize atau gen skor2 = kepuasan / 10)...'
                      : 'Ketik perintah R (mis. summary(df) atau df$skor2 <- kepuasan / 10)...'
                  }
                  aria-label="Input perintah"
                  className="flex-1 bg-transparent text-xs font-mono focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-md text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
                >
                  <Play className="w-3 h-3" />
                  <span>{lang === 'id' ? 'Jalankan' : 'Run'}</span>
                </button>
              </form>
            </div>
          )}
        </div>

        {/* MODE STATA or MODE R: Right Variables & Properties Panel */}
        {(interfaceStyle === 'stata' || interfaceStyle === 'r') && (
          <aside className="w-full lg:w-64 shrink-0 bg-white dark:bg-slate-900 rounded-xl border border-stone-200 dark:border-slate-800 flex flex-col overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-stone-200 dark:border-slate-800 flex items-center justify-between">
              <span className="font-display text-xs font-bold">
                {interfaceStyle === 'stata' ? 'Variables' : 'Environment (df)'}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {rows.length}×{variables.length}
              </span>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-stone-100 dark:divide-slate-800">
              {variables.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    setSelectedVarName(v.name);
                    setCommandInput((prev) => (prev ? `${prev} ${v.name}` : v.name));
                  }}
                  className={`w-full px-3.5 py-2 text-left text-xs hover:bg-stone-50 dark:hover:bg-slate-800/40 ${
                    effectiveSelectedVar?.name === v.name
                      ? 'bg-teal-50/70 dark:bg-teal-950/40'
                      : ''
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {v.name}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">{v.type}</span>
                  </div>
                  {v.label && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {v.label}
                    </div>
                  )}
                </button>
              ))}
            </div>
          </aside>
        )}
      </div>

      {/* Modals */}
      <TransformModals
        lang={lang}
        kind={transformModal}
        variables={variables}
        rows={rows}
        activeFilter={activeFilter}
        onClose={() => setTransformModal(null)}
        onApplyDataset={(nextVars, nextRows, label) => onUpdateDataset(nextVars, nextRows, label)}
        onApplyFilter={onUpdateFilter}
      />

      <ImportExportModal
        lang={lang}
        mode={ioModal}
        projectName={projectName}
        variables={variables}
        rows={rows}
        analyses={analyses}
        onClose={() => setIoModal(null)}
        onImported={(vars, importedRows, fmt) =>
          onUpdateDataset(vars, importedRows, `Impor ${fmt}`)
        }
      />
    </div>
  );
};
