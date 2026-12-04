import React, { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { Language, ValueLabelMap, VariableMeta } from '../../types/project';

interface ValueLabelsProps {
  lang: Language;
  variable: VariableMeta;
  onClose: () => void;
  onSave: (labels: ValueLabelMap) => void;
}

export const ValueLabelsModal: React.FC<ValueLabelsProps> = ({
  lang,
  variable,
  onClose,
  onSave,
}) => {
  const [labels, setLabels] = useState<ValueLabelMap>({ ...(variable.valueLabels ?? {}) });
  const [valInput, setValInput] = useState('');
  const [lblInput, setLblInput] = useState('');

  const addPair = () => {
    if (!valInput.trim() || !lblInput.trim()) return;
    setLabels((prev) => ({ ...prev, [valInput.trim()]: lblInput.trim() }));
    setValInput('');
    setLblInput('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-6 shadow-xl"
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-display text-base font-bold">
            Value Labels · <span className="font-mono text-[#0F766E] dark:text-teal-400">{variable.name}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup editor value labels"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-12 gap-2 mb-3">
          <input
            type="text"
            value={valInput}
            onChange={(e) => setValInput(e.target.value)}
            placeholder={lang === 'id' ? 'Nilai (mis. 1)' : 'Value (e.g. 1)'}
            className="col-span-4 rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono"
          />
          <input
            type="text"
            value={lblInput}
            onChange={(e) => setLblInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addPair();
              }
            }}
            placeholder={lang === 'id' ? 'Label (mis. Sangat Setuju)' : 'Label (e.g. Strongly Agree)'}
            className="col-span-6 rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-xs"
          />
          <button
            type="button"
            onClick={addPair}
            aria-label="Tambah pasangan label nilai"
            className="col-span-2 inline-flex items-center justify-center rounded-lg bg-[#0F766E] text-white hover:bg-[#115E59]"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-56 overflow-auto border border-stone-200 dark:border-slate-800 rounded-lg divide-y divide-stone-200 dark:divide-slate-800">
          {Object.entries(labels).length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-400">
              {lang === 'id' ? 'Belum ada label nilai.' : 'No value labels defined.'}
            </div>
          ) : (
            Object.entries(labels).map(([k, v]) => (
              <div key={k} className="flex items-center justify-between px-3 py-2 text-xs">
                <div>
                  <span className="font-mono font-semibold text-[#0F766E] dark:text-teal-400">
                    {k}
                  </span>
                  <span className="mx-2 text-slate-400">=</span>
                  <span>{v}</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setLabels((prev) => {
                      const next = { ...prev };
                      delete next[k];
                      return next;
                    })
                  }
                  aria-label={`Hapus label ${k}`}
                  className="p-1 text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-medium border border-stone-300 dark:border-slate-700"
          >
            {lang === 'id' ? 'Batal' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => onSave(labels)}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
          >
            {lang === 'id' ? 'Simpan Label' : 'Save Labels'}
          </button>
        </div>
      </div>
    </div>
  );
};

interface MissingValuesProps {
  lang: Language;
  variable: VariableMeta;
  onClose: () => void;
  onSave: (missing: (string | number)[]) => void;
}

export const MissingValuesModal: React.FC<MissingValuesProps> = ({
  lang,
  variable,
  onClose,
  onSave,
}) => {
  const [items, setItems] = useState<(string | number)[]>([...(variable.missingValues ?? [])]);
  const [input, setInput] = useState('');

  const addCode = () => {
    const t = input.trim();
    if (!t) return;
    const val = variable.type === 'numeric' && Number.isFinite(Number(t)) ? Number(t) : t;
    if (!items.some((x) => String(x) === String(val))) {
      setItems((prev) => [...prev, val]);
    }
    setInput('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-sm rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-6 shadow-xl"
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-display text-base font-bold">
            Missing Values · <span className="font-mono text-[#0F766E] dark:text-teal-400">{variable.name}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup editor missing values"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
          {lang === 'id'
            ? 'Tambahkan kode khusus yang dianggap sebagai nilai hilang (misalnya -99 atau 999).'
            : 'Add discrete codes treated as missing values (e.g. -99 or 999).'}
        </p>

        <div className="flex gap-2 mb-3">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addCode();
              }
            }}
            placeholder="-99"
            className="flex-1 rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-1.5 text-xs font-mono"
          />
          <button
            type="button"
            onClick={addCode}
            className="px-3 py-1.5 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#115E59]"
          >
            {lang === 'id' ? 'Tambah' : 'Add'}
          </button>
        </div>

        <div className="space-y-1.5 max-h-44 overflow-auto">
          {items.length === 0 ? (
            <div className="text-xs text-slate-400 py-2">
              {lang === 'id' ? 'Tidak ada kode missing diskrit.' : 'No discrete missing values.'}
            </div>
          ) : (
            items.map((item) => (
              <div
                key={String(item)}
                className="flex items-center justify-between px-3 py-1.5 rounded-lg border border-stone-200 dark:border-slate-800 text-xs font-mono"
              >
                <span>{String(item)}</span>
                <button
                  type="button"
                  onClick={() => setItems((prev) => prev.filter((x) => String(x) !== String(item)))}
                  aria-label={`Hapus kode missing ${item}`}
                  className="text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-medium border border-stone-300 dark:border-slate-700"
          >
            {lang === 'id' ? 'Batal' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => onSave(items)}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
          >
            {lang === 'id' ? 'Simpan' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
};
