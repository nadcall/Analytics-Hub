import React from 'react';
import { BarChart3, Terminal, MessageSquareQuote, FileText, ArrowLeft } from 'lucide-react';
import { Language, WorkspaceModule } from '../types/project';

interface Props {
  lang: Language;
  module: Exclude<WorkspaceModule, 'data'>;
  rowCount: number;
  varCount: number;
  onBackToDataEditor: () => void;
}

export const ModulePlaceholder: React.FC<Props> = ({
  lang,
  module,
  rowCount,
  varCount,
  onBackToDataEditor,
}) => {
  const meta = {
    stats: {
      icon: <BarChart3 className="w-7 h-7 text-[#0F766E] dark:text-teal-400" />,
      titleId: 'Modul 2: Analisis Statistik (JASP / SPSS / Stata)',
      titleEn: 'Module 2: Statistical Analysis (JASP / SPSS / Stata)',
      descId:
        'Siap menerima dataset aktif Anda untuk uji normalitas, t-test, ANOVA, korelasi, regresi linear/logistik, reliabilitas Cronbach alpha, EFA/PCA, opsi Bayesian, grafik interaktif, dan interpretasi otomatis Bahasa Indonesia via WebR & Pyodide.',
      descEn:
        'Ready to run normality tests, t-tests, ANOVA, regression, reliability, EFA/PCA, Bayesian options, and interactive charts locally via WebR & Pyodide.',
    },
    console: {
      icon: <Terminal className="w-7 h-7 text-[#0F766E] dark:text-teal-400" />,
      titleId: 'Modul 3: Console R & Python (WebR + Pyodide)',
      titleEn: 'Module 3: R & Python Console (WebR + Pyodide)',
      descId:
        'Editor skrip Monaco dengan eksekusi WebAssembly lokal penuh, manajemen paket WebR, riwayat perintah, dan penyimpanan skrip langsung ke kontainer .nad.',
      descEn:
        'Monaco script editor with local WebAssembly execution, WebR package management, command history, and script saving into .nad.',
    },
    qualitative: {
      icon: <MessageSquareQuote className="w-7 h-7 text-[#0F766E] dark:text-teal-400" />,
      titleId: 'Modul 4: Analisis Kualitatif & Wawancara',
      titleEn: 'Module 4: Qualitative & Interview Analysis',
      descId:
        'Impor transkrip DOCX/PDF/TXT, codebook hierarkis berwarna, memo, quotation, network view otomatis & manual, serta query co-occurrence 100% lokal.',
      descEn:
        'Import DOCX/PDF/TXT transcripts, hierarchical colored codebook, memos, quotations, auto/manual network view, and co-occurrence queries.',
    },
    report: {
      icon: <FileText className="w-7 h-7 text-[#0F766E] dark:text-teal-400" />,
      titleId: 'Modul 5: Penyusun Laporan Akademik (APA)',
      titleEn: 'Module 5: Academic Report Builder (APA)',
      descId:
        'Gabungkan tabel APA, grafik statistik, dan kutipan kualitatif dari proyek .nad Anda menjadi satu dokumen DOCX/PDF siap publikasi.',
      descEn:
        'Combine APA tables, charts, and qualitative quotes from your .nad project into a publication-ready DOCX/PDF document.',
    },
  }[module];

  return (
    <div className="flex-1 flex items-center justify-center p-6 bg-[#FBFBF9] dark:bg-[#0F172A]">
      <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-8">
        <div className="w-12 h-12 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center mb-5">
          {meta.icon}
        </div>
        <div className="text-xs font-medium text-amber-700 dark:text-amber-400">
          {lang === 'id' ? 'Tahap Pengerjaan Berikutnya' : 'Scheduled Next Module'}
        </div>
        <h2 className="font-display text-xl font-bold mt-1 text-slate-900 dark:text-white">
          {lang === 'id' ? meta.titleId : meta.titleEn}
        </h2>
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {lang === 'id' ? meta.descId : meta.descEn}
        </p>

        <div className="mt-5 pt-4 border-t border-stone-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          <span>
            {lang === 'id' ? 'Dataset aktif siap pakai:' : 'Active dataset ready:'} {rowCount}{' '}
            {lang === 'id' ? 'baris' : 'rows'} · {varCount} {lang === 'id' ? 'variabel' : 'vars'}
          </span>
        </div>

        <button
          type="button"
          onClick={onBackToDataEditor}
          className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{lang === 'id' ? 'Kembali ke Data Editor' : 'Back to Data Editor'}</span>
        </button>
      </div>
    </div>
  );
};
