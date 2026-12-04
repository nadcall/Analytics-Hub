import React, { useState } from 'react';
import { Plus, Trash2, ArrowUp, ArrowDown, Tag, AlertCircle } from 'lucide-react';
import {
  Language,
  MeasureLevel,
  VariableAlign,
  VariableMeta,
  VariableRole,
  VariableType,
} from '../../types/project';
import { ValueLabelsModal, MissingValuesModal } from './MetadataModals';

interface Props {
  lang: Language;
  variables: VariableMeta[];
  highlightedVarName?: string | null;
  onUpdateVariable: (varId: string, patch: Partial<VariableMeta>) => void;
  onRenameVariable: (varId: string, newName: string) => void;
  onAddVariable: () => void;
  onDeleteVariable: (varName: string) => void;
  onMoveVariable: (index: number, direction: 'up' | 'down') => void;
}

export const VariableViewGrid: React.FC<Props> = ({
  lang,
  variables,
  highlightedVarName,
  onUpdateVariable,
  onRenameVariable,
  onAddVariable,
  onDeleteVariable,
  onMoveVariable,
}) => {
  const [editingValuesVar, setEditingValuesVar] = useState<VariableMeta | null>(null);
  const [editingMissingVar, setEditingMissingVar] = useState<VariableMeta | null>(null);
  const [nameDrafts, setNameDrafts] = useState<Record<string, string>>({});

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-white dark:bg-slate-900 rounded-xl border border-stone-200 dark:border-slate-800 overflow-hidden">
      <div className="flex-1 overflow-auto">
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-stone-50 dark:bg-slate-800 border-b border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
            <tr>
              <th className="w-9 px-2 py-2.5 text-center font-mono">#</th>
              <th className="px-2.5 py-2.5 text-left min-w-[110px]">Name</th>
              <th className="px-2 py-2.5 text-left w-24">Type</th>
              <th className="px-2 py-2.5 text-right w-20">Width</th>
              <th className="px-2 py-2.5 text-right w-20">Decimals</th>
              <th className="px-2.5 py-2.5 text-left min-w-[150px]">Label</th>
              <th className="px-2 py-2.5 text-left w-28">Values</th>
              <th className="px-2 py-2.5 text-left w-24">Missing</th>
              <th className="px-2 py-2.5 text-left w-24">Align</th>
              <th className="px-2 py-2.5 text-left w-26">Measure</th>
              <th className="px-2 py-2.5 text-left w-22">Role</th>
              <th className="px-2 py-2.5 text-center w-22">{lang === 'id' ? 'Aksi' : 'Actions'}</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-stone-200/80 dark:divide-slate-800">
            {variables.map((v, idx) => {
              const isHighlighted = highlightedVarName === v.name;
              const valueCount = Object.keys(v.valueLabels ?? {}).length;
              const missingCount = (v.missingValues ?? []).length;
              const currentNameDraft = nameDrafts[v.id] ?? v.name;

              return (
                <tr
                  key={v.id}
                  className={
                    isHighlighted
                      ? 'bg-teal-50/70 dark:bg-teal-950/30'
                      : 'hover:bg-stone-50/80 dark:hover:bg-slate-800/40'
                  }
                >
                  <td className="px-2 py-2 text-center font-mono tabular-nums text-slate-400">
                    {idx + 1}
                  </td>

                  <td className="px-1.5 py-1.5">
                    <input
                      type="text"
                      value={currentNameDraft}
                      aria-label={`Nama variabel ${idx + 1}`}
                      onChange={(e) =>
                        setNameDrafts((prev) => ({ ...prev, [v.id]: e.target.value }))
                      }
                      onBlur={() => {
                        const trimmed = currentNameDraft.trim();
                        if (trimmed && trimmed !== v.name) {
                          onRenameVariable(v.id, trimmed);
                        }
                        setNameDrafts((prev) => {
                          const next = { ...prev };
                          delete next[v.id];
                          return next;
                        });
                      }}
                      className="w-full font-mono font-semibold bg-transparent border border-transparent hover:border-stone-300 dark:hover:border-slate-700 focus:border-[#0F766E] focus:bg-white dark:focus:bg-slate-950 rounded px-2 py-1 focus:outline-none"
                    />
                  </td>

                  <td className="px-1.5 py-1.5">
                    <select
                      aria-label={`Tipe variabel ${v.name}`}
                      value={v.type}
                      onChange={(e) =>
                        onUpdateVariable(v.id, {
                          type: e.target.value as VariableType,
                          align: e.target.value === 'numeric' ? 'right' : 'left',
                        })
                      }
                      className="w-full rounded border border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-1.5 py-1 text-xs"
                    >
                      <option value="numeric">Numeric</option>
                      <option value="string">String</option>
                      <option value="date">Date</option>
                    </select>
                  </td>

                  <td className="px-1.5 py-1.5">
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label={`Width variabel ${v.name}`}
                      value={v.width}
                      onChange={(e) =>
                        onUpdateVariable(v.id, { width: Math.max(1, Number(e.target.value) || 8) })
                      }
                      className="w-full text-right font-mono tabular-nums rounded border border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2 py-1"
                    />
                  </td>

                  <td className="px-1.5 py-1.5">
                    <input
                      type="text"
                      inputMode="numeric"
                      disabled={v.type !== 'numeric'}
                      aria-label={`Decimals variabel ${v.name}`}
                      value={v.decimals}
                      onChange={(e) =>
                        onUpdateVariable(v.id, {
                          decimals: Math.min(6, Math.max(0, Number(e.target.value) || 0)),
                        })
                      }
                      className="w-full text-right font-mono tabular-nums rounded border border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2 py-1 disabled:opacity-40"
                    />
                  </td>

                  <td className="px-2 py-1.5">
                    <input
                      type="text"
                      value={v.label}
                      placeholder={lang === 'id' ? 'Deskripsi variabel...' : 'Variable label...'}
                      aria-label={`Label variabel ${v.name}`}
                      onChange={(e) => onUpdateVariable(v.id, { label: e.target.value })}
                      className="w-full bg-transparent border border-transparent hover:border-stone-300 dark:hover:border-slate-700 focus:border-[#0F766E] focus:bg-white dark:focus:bg-slate-950 rounded px-2 py-1 focus:outline-none"
                    />
                  </td>

                  <td className="px-2 py-1.5">
                    <button
                      type="button"
                      onClick={() => setEditingValuesVar(v)}
                      className="w-full inline-flex items-center justify-between gap-1.5 rounded border border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2 py-1 hover:border-[#0F766E] text-left"
                    >
                      <span className="truncate tabular-nums">
                        {valueCount > 0
                          ? `${valueCount} ${lang === 'id' ? 'label' : 'labels'}`
                          : lang === 'id'
                            ? 'None'
                            : 'None'}
                      </span>
                      <Tag className="w-3 h-3 text-slate-400 shrink-0" />
                    </button>
                  </td>

                  <td className="px-2 py-1.5">
                    <button
                      type="button"
                      onClick={() => setEditingMissingVar(v)}
                      className="w-full inline-flex items-center justify-between gap-1.5 rounded border border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2 py-1 hover:border-[#0F766E] text-left"
                    >
                      <span className="truncate font-mono tabular-nums">
                        {missingCount > 0 ? v.missingValues.join(', ') : 'None'}
                      </span>
                      <AlertCircle className="w-3 h-3 text-slate-400 shrink-0" />
                    </button>
                  </td>

                  <td className="px-2 py-1.5">
                    <select
                      aria-label={`Align variabel ${v.name}`}
                      value={v.align}
                      onChange={(e) =>
                        onUpdateVariable(v.id, { align: e.target.value as VariableAlign })
                      }
                      className="w-full rounded border border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2 py-1"
                    >
                      <option value="left">Left</option>
                      <option value="center">Center</option>
                      <option value="right">Right</option>
                    </select>
                  </td>

                  <td className="px-2 py-1.5">
                    <select
                      aria-label={`Measure variabel ${v.name}`}
                      value={v.measure}
                      onChange={(e) =>
                        onUpdateVariable(v.id, { measure: e.target.value as MeasureLevel })
                      }
                      className="w-full rounded border border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2 py-1"
                    >
                      <option value="nominal">Nominal</option>
                      <option value="ordinal">Ordinal</option>
                      <option value="scale">Scale</option>
                    </select>
                  </td>

                  <td className="px-2 py-1.5">
                    <select
                      aria-label={`Role variabel ${v.name}`}
                      value={v.role}
                      onChange={(e) =>
                        onUpdateVariable(v.id, { role: e.target.value as VariableRole })
                      }
                      className="w-full rounded border border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2 py-1"
                    >
                      <option value="input">Input</option>
                      <option value="target">Target</option>
                      <option value="both">Both</option>
                      <option value="none">None</option>
                    </select>
                  </td>

                  <td className="px-2 py-1.5">
                    <div className="flex items-center justify-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onMoveVariable(idx, 'up')}
                        aria-label={`Pindah ${v.name} ke atas`}
                        className="p-1 rounded hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-30"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === variables.length - 1}
                        onClick={() => onMoveVariable(idx, 'down')}
                        aria-label={`Pindah ${v.name} ke bawah`}
                        className="p-1 rounded hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-30"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteVariable(v.name)}
                        aria-label={`Hapus variabel ${v.name}`}
                        className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="px-4 py-2 border-t border-stone-200 dark:border-slate-800 bg-stone-50 dark:bg-slate-900/90 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span className="tabular-nums">
          {variables.length} {lang === 'id' ? 'variabel terdefinisi' : 'defined variables'}
        </span>
        <button
          type="button"
          onClick={onAddVariable}
          className="inline-flex items-center gap-1.5 font-medium text-[#0F766E] dark:text-teal-400 hover:underline"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{lang === 'id' ? 'Tambah Variabel Baru' : 'Add New Variable'}</span>
        </button>
      </div>

      {editingValuesVar && (
        <ValueLabelsModal
          lang={lang}
          variable={editingValuesVar}
          onClose={() => setEditingValuesVar(null)}
          onSave={(valueLabels) => {
            onUpdateVariable(editingValuesVar.id, { valueLabels });
            setEditingValuesVar(null);
          }}
        />
      )}

      {editingMissingVar && (
        <MissingValuesModal
          lang={lang}
          variable={editingMissingVar}
          onClose={() => setEditingMissingVar(null)}
          onSave={(missingValues) => {
            onUpdateVariable(editingMissingVar.id, { missingValues });
            setEditingMissingVar(null);
          }}
        />
      )}
    </div>
  );
};
