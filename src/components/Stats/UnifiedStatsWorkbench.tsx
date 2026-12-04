import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Check,
  Code2,
  Copy,
  Play,
  PlusCircle,
  Save,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  DataRow,
  Language,
  SavedAnalysisRecord,
  VariableMeta,
  WorkspaceModule,
} from '../../types/project';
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
} from '../../utils/statsEngine';
import { StatsCharts } from './StatsCharts';

export type StatTestKey =
  | 'descriptives'
  | 'frequencies'
  | 'crosstab'
  | 'one_sample_t'
  | 'independent_t'
  | 'paired_t'
  | 'anova'
  | 'mann_whitney'
  | 'wilcoxon'
  | 'kruskal'
  | 'correlation'
  | 'regression'
  | 'logistic'
  | 'reliability'
  | 'efa';

interface Props {
  lang: Language;
  variables: VariableMeta[];
  rows: DataRow[];
  savedAnalyses: SavedAnalysisRecord[];
  onSaveAnalysis: (rec: SavedAnalysisRecord) => void;
  onDeleteSavedAnalysis: (id: string) => void;
  onNavigateModule: (mod: WorkspaceModule) => void;
}

const TEST_GROUPS: {
  groupId: string;
  labelId: string;
  labelEn: string;
  items: { key: StatTestKey; labelId: string; labelEn: string }[];
}[] = [
  {
    groupId: 'desc',
    labelId: 'Deskriptif',
    labelEn: 'Descriptives',
    items: [
      { key: 'descriptives', labelId: 'Deskriptif & Normalitas', labelEn: 'Descriptives & Normality' },
      { key: 'frequencies', labelId: 'Distribusi Frekuensi', labelEn: 'Frequencies' },
      { key: 'crosstab', labelId: 'Crosstab & Chi-Square', labelEn: 'Crosstab & Chi-Square' },
    ],
  },
  {
    groupId: 'compare',
    labelId: 'Uji Beda (Uji T & Uji F)',
    labelEn: 'Compare Means (T / ANOVA)',
    items: [
      { key: 'one_sample_t', labelId: 'Uji T Satu Sampel', labelEn: 'One-Sample T-Test' },
      { key: 'independent_t', labelId: 'Uji T Independen (+Levene)', labelEn: 'Independent T-Test' },
      { key: 'paired_t', labelId: 'Uji T Berpasangan', labelEn: 'Paired T-Test' },
      { key: 'anova', labelId: 'Uji F / One-Way ANOVA', labelEn: 'One-Way ANOVA (F-Test)' },
    ],
  },
  {
    groupId: 'nonparam',
    labelId: 'Non-Parametrik',
    labelEn: 'Non-Parametric',
    items: [
      { key: 'mann_whitney', labelId: 'Mann-Whitney U', labelEn: 'Mann-Whitney U' },
      { key: 'wilcoxon', labelId: 'Wilcoxon Signed-Rank', labelEn: 'Wilcoxon Signed-Rank' },
      { key: 'kruskal', labelId: 'Kruskal-Wallis H', labelEn: 'Kruskal-Wallis H' },
    ],
  },
  {
    groupId: 'relation',
    labelId: 'Hubungan & Regresi',
    labelEn: 'Correlate & Regression',
    items: [
      { key: 'correlation', labelId: 'Korelasi (Pearson / Spearman)', labelEn: 'Correlation Matrix' },
      { key: 'regression', labelId: 'Regresi Berganda (+VIF)', labelEn: 'Multiple Regression (+VIF)' },
      { key: 'logistic', labelId: 'Regresi Logistik Biner', labelEn: 'Binary Logistic Regression' },
    ],
  },
  {
    groupId: 'scale',
    labelId: 'Instrumen & Faktor',
    labelEn: 'Scale & Factor',
    items: [
      { key: 'reliability', labelId: "Reliabilitas (Cronbach's α)", labelEn: "Reliability (Cronbach's α)" },
      { key: 'efa', labelId: 'Factor Analysis / PCA', labelEn: 'Factor Analysis / PCA' },
    ],
  },
];

export const UnifiedStatsWorkbench: React.FC<Props> = ({
  lang,
  variables,
  rows,
  savedAnalyses,
  onSaveAnalysis,
  onDeleteSavedAnalysis,
  onNavigateModule,
}) => {
  const numericVars = useMemo(() => variables.filter((v) => v.type === 'numeric'), [variables]);
  const defaultDepVar = useMemo(
    () =>
      numericVars.find((v) => v.measure === 'scale')?.name ??
      numericVars[0]?.name ??
      variables[0]?.name ??
      '',
    [numericVars, variables]
  );
  const defaultFactorVar = useMemo(
    () =>
      variables.find((v) => v.name !== defaultDepVar && (v.measure === 'nominal' || v.measure === 'ordinal'))?.name ??
      variables.find((v) => v.name !== defaultDepVar)?.name ??
      variables[0]?.name ??
      '',
    [variables, defaultDepVar]
  );

  const [activeTest, setActiveTest] = useState<StatTestKey>('descriptives');
  const [depVar, setDepVar] = useState<string>(defaultDepVar);
  const [factorVar, setFactorVar] = useState<string>(defaultFactorVar);
  const [secondVar, setSecondVar] = useState<string>(
    numericVars.find((v) => v.name !== defaultDepVar)?.name ?? numericVars[0]?.name ?? ''
  );
  const [multiVars, setMultiVars] = useState<string[]>(numericVars.slice(0, 3).map((v) => v.name));
  const [testValue, setTestValue] = useState<string>('0');
  const [corrMethod, setCorrMethod] = useState<'pearson' | 'spearman'>('pearson');
  const [showBayesAndEffect, setShowBayesAndEffect] = useState(true);

  const [codeLang, setCodeLang] = useState<'r' | 'python' | 'stata'>('r');
  const [copiedCode, setCopiedCode] = useState(false);

  // Unified Stata / R Live Command bar inside the Stats Workbench
  const [showConsole, setShowConsole] = useState(false);
  const [cmdInput, setCmdInput] = useState('');
  const [cmdError, setCmdError] = useState<string | null>(null);

  useEffect(() => {
    if (variables.length === 0) return;
    if (!variables.some((v) => v.name === depVar)) {
      setDepVar(defaultDepVar);
    }
    if (!variables.some((v) => v.name === factorVar)) {
      setFactorVar(defaultFactorVar);
    }
    if (!variables.some((v) => v.name === secondVar)) {
      setSecondVar(numericVars.find((v) => v.name !== defaultDepVar)?.name ?? numericVars[0]?.name ?? '');
    }
    if (multiVars.length === 0 && numericVars.length > 0) {
      setMultiVars(numericVars.slice(0, Math.min(4, numericVars.length)).map((v) => v.name));
    }
  }, [variables, numericVars, depVar, factorVar, secondVar, defaultDepVar, defaultFactorVar, multiVars.length]);

  const toggleMultiVar = (vName: string) => {
    setMultiVars((prev) =>
      prev.includes(vName) ? prev.filter((x) => x !== vName) : [...prev, vName]
    );
  };

  // Live reactive computation (JASP experience)
  const liveComputation = useMemo<{
    result: SavedAnalysisRecord | null;
    error: string | null;
  }>(() => {
    if (variables.length === 0 || rows.length === 0) {
      return { result: null, error: null };
    }
    try {
      switch (activeTest) {
        case 'descriptives':
          return { result: analyzeDescriptives(rows, variables, multiVars), error: null };
        case 'frequencies':
          return { result: analyzeFrequencies(rows, variables, depVar), error: null };
        case 'crosstab':
          return { result: analyzeCrosstabChiSquare(rows, variables, depVar, factorVar), error: null };
        case 'one_sample_t':
          return {
            result: analyzeOneSampleTTest(rows, variables, depVar, Number(testValue) || 0),
            error: null,
          };
        case 'independent_t':
          return { result: analyzeIndependentTTest(rows, variables, depVar, factorVar), error: null };
        case 'paired_t':
          return { result: analyzePairedTTest(rows, variables, depVar, secondVar), error: null };
        case 'anova':
          return { result: analyzeOneWayAnova(rows, variables, depVar, factorVar), error: null };
        case 'mann_whitney':
          return {
            result: analyzeNonParametric(rows, variables, 'mann_whitney', depVar, factorVar),
            error: null,
          };
        case 'wilcoxon':
          return {
            result: analyzeNonParametric(rows, variables, 'wilcoxon', depVar, secondVar),
            error: null,
          };
        case 'kruskal':
          return {
            result: analyzeNonParametric(rows, variables, 'kruskal', depVar, factorVar),
            error: null,
          };
        case 'correlation':
          return { result: analyzeCorrelation(rows, variables, multiVars, corrMethod), error: null };
        case 'regression':
          return {
            result: analyzeMultipleRegression(rows, variables, depVar, multiVars),
            error: null,
          };
        case 'logistic':
          return {
            result: analyzeLogisticRegression(rows, variables, depVar, multiVars),
            error: null,
          };
        case 'reliability':
          return { result: analyzeReliability(rows, variables, multiVars), error: null };
        case 'efa':
          return { result: analyzeEfaPca(rows, variables, multiVars), error: null };
      }
    } catch (e) {
      return { result: null, error: (e as Error).message };
    }
  }, [activeTest, rows, variables, depVar, factorVar, secondVar, multiVars, testValue, corrMethod]);

  const handleRunStatCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = cmdInput.trim();
    if (!raw) return;
    setCmdError(null);

    // Support Stata / R quick statistical command dispatch directly into live UI!
    const regMatch = raw.match(/^(?:regress|reg)\s+([a-zA-Z0-9_]+)\s+(.+)$/i);
    if (regMatch) {
      const y = regMatch[1];
      const xs = regMatch[2].replace(/,/g, ' ').trim().split(/\s+/);
      setActiveTest('regression');
      setDepVar(y);
      setMultiVars(xs);
      setCmdInput('');
      return;
    }

    const lmMatch = raw.match(/lm\s*\(\s*([a-zA-Z0-9_]+)\s*~\s*([^,)]+)/i);
    if (lmMatch) {
      const y = lmMatch[1];
      const xs = lmMatch[2].split('+').map((s) => s.trim()).filter(Boolean);
      setActiveTest('regression');
      setDepVar(y);
      setMultiVars(xs);
      setCmdInput('');
      return;
    }

    const ttestByMatch = raw.match(/^ttest\s+([a-zA-Z0-9_]+)\s*,\s*by\s*\(\s*([a-zA-Z0-9_]+)\s*\)/i);
    if (ttestByMatch) {
      setActiveTest('independent_t');
      setDepVar(ttestByMatch[1]);
      setFactorVar(ttestByMatch[2]);
      setCmdInput('');
      return;
    }

    const onewayMatch = raw.match(/^(?:oneway|anova)\s+([a-zA-Z0-9_]+)\s+([a-zA-Z0-9_]+)/i);
    if (onewayMatch) {
      setActiveTest('anova');
      setDepVar(onewayMatch[1]);
      setFactorVar(onewayMatch[2]);
      setCmdInput('');
      return;
    }

    const corrMatch = raw.match(/^(?:pwcorr|correlate|corr)\s+(.+)$/i);
    if (corrMatch) {
      const vars = corrMatch[1].split(',')[0].trim().split(/\s+/);
      setActiveTest('correlation');
      setMultiVars(vars);
      setCmdInput('');
      return;
    }

    const alphaMatch = raw.match(/^alpha\s+(.+)$/i);
    if (alphaMatch) {
      const vars = alphaMatch[1].split(',')[0].trim().split(/\s+/);
      setActiveTest('reliability');
      setMultiVars(vars);
      setCmdInput('');
      return;
    }

    setCmdError(
      lang === 'id'
        ? 'Format perintah: regress y x1 x2 | lm(y ~ x1 + x2) | ttest y, by(g) | oneway y g | pwcorr x1 x2 | alpha i1 i2 i3'
        : 'Supported: regress y x1 x2 | lm(y ~ x1 + x2) | ttest y, by(g) | oneway y g | pwcorr x1 x2 | alpha i1 i2 i3'
    );
  };

  if (variables.length === 0 || rows.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 bg-[#FBFBF9] dark:bg-[#0F172A]">
        <div className="max-w-md w-full rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-8 text-center">
          <BarChart3 className="w-10 h-10 mx-auto text-[#0F766E] dark:text-teal-400" />
          <h2 className="mt-4 font-display text-lg font-bold text-slate-900 dark:text-white">
            {lang === 'id' ? 'Belum Ada Data untuk Dianalisis' : 'No Data to Analyze Yet'}
          </h2>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {lang === 'id'
              ? 'Impor dataset Anda (CSV, XLSX, SAV, DTA, JSON) atau input baris & variabel di Data Editor terlebih dahulu agar Uji T, Uji F/ANOVA, Korelasi, dan Regresi Berganda dapat dijalankan secara langsung.'
              : 'Import a dataset or add variables and rows in the Data Editor first to run live statistical analyses.'}
          </p>
          <button
            type="button"
            onClick={() => onNavigateModule('data')}
            className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{lang === 'id' ? 'Ke Data Editor' : 'Go to Data Editor'}</span>
          </button>
        </div>
      </div>
    );
  }

  const copySyntax = async () => {
    if (!liveComputation.result) return;
    await navigator.clipboard.writeText(liveComputation.result.syntax[codeLang]);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const needsMultiCheckboxes = [
    'descriptives',
    'correlation',
    'regression',
    'logistic',
    'reliability',
    'efa',
  ].includes(activeTest);

  const needsDepVar = ![
    'descriptives',
    'correlation',
    'reliability',
    'efa',
  ].includes(activeTest);

  const needsFactorVar = [
    'crosstab',
    'independent_t',
    'anova',
    'mann_whitney',
    'kruskal',
  ].includes(activeTest);

  const needsSecondVar = ['paired_t', 'wilcoxon'].includes(activeTest);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#FBFBF9] dark:bg-[#0F172A]">
      {/* Unified Test Category Bar (SPSS + JASP + Stata + R in ONE Place) */}
      <div className="bg-white dark:bg-slate-900 border-b border-stone-200 dark:border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {TEST_GROUPS.map((grp) => (
            <div key={grp.groupId} className="flex items-center gap-1 pr-2 border-r border-stone-200 dark:border-slate-800 last:border-r-0">
              <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 mr-1 hidden xl:inline">
                {lang === 'id' ? grp.labelId : grp.labelEn}:
              </span>
              <select
                aria-label={lang === 'id' ? grp.labelId : grp.labelEn}
                value={grp.items.some((i) => i.key === activeTest) ? activeTest : ''}
                onChange={(e) => {
                  if (e.target.value) setActiveTest(e.target.value as StatTestKey);
                }}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors focus:outline-none focus:ring-1 focus:ring-[#0F766E] ${
                  grp.items.some((i) => i.key === activeTest)
                    ? 'border-[#0F766E] bg-teal-50/80 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-300 font-semibold'
                    : 'border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                }`}
              >
                <option value="" disabled>
                  {lang === 'id' ? grp.labelId : grp.labelEn}
                </option>
                {grp.items.map((item) => (
                  <option key={item.key} value={item.key}>
                    {lang === 'id' ? item.labelId : item.labelEn}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowConsole((s) => !s)}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
            showConsole
              ? 'border-[#0F766E] bg-teal-50 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-300'
              : 'border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800'
          }`}
        >
          <Terminal className="w-3.5 h-3.5" />
          <span>{lang === 'id' ? 'Perintah Stata / R' : 'Stata / R Command'}</span>
        </button>
      </div>

      {/* Collapsible Unified Stata / R Syntax Runner */}
      {showConsole && (
        <div className="bg-slate-900 text-slate-100 px-4 py-2.5 border-b border-slate-800">
          <form onSubmit={handleRunStatCommand} className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-bold text-teal-400">cmd&gt;</span>
            <input
              type="text"
              value={cmdInput}
              onChange={(e) => setCmdInput(e.target.value)}
              placeholder="regress posttest jam_belajar motivasi | lm(y ~ x1 + x2) | ttest y, by(g) | oneway y g | pwcorr a b | alpha i1 i2 i3"
              className="flex-1 min-w-[260px] bg-slate-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-teal-500"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{lang === 'id' ? 'Jalankan Analisis' : 'Execute'}</span>
            </button>
          </form>
          {cmdError && <div className="mt-1.5 text-[11px] font-mono text-amber-300">{cmdError}</div>}
        </div>
      )}

      {/* Main Split: Left Options (JASP-style) + Right Live Results, Charts & Code */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* LEFT CONFIGURATION PANEL */}
        <aside className="w-full lg:w-80 shrink-0 bg-white dark:bg-slate-900 border-b lg:border-b-0 lg:border-r border-stone-200 dark:border-slate-800 overflow-y-auto p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {lang === 'id' ? 'Konfigurasi Variabel' : 'Analysis Variables'}
            </h2>
            <span className="text-[11px] font-mono tabular-nums text-slate-400">
              N={rows.length} · V={variables.length}
            </span>
          </div>

          {needsDepVar && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {activeTest === 'crosstab'
                  ? lang === 'id'
                    ? 'Variabel Baris'
                    : 'Row Variable'
                  : activeTest === 'frequencies'
                    ? lang === 'id'
                      ? 'Variabel Target'
                      : 'Target Variable'
                    : activeTest === 'paired_t' || activeTest === 'wilcoxon'
                      ? lang === 'id'
                        ? 'Variabel 1 (Pre / Awal)'
                        : 'Variable 1'
                      : lang === 'id'
                        ? 'Variabel Dependen (Y)'
                        : 'Dependent Variable (Y)'}
              </label>
              <select
                value={depVar}
                onChange={(e) => setDepVar(e.target.value)}
                className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              >
                {variables.map((v) => (
                  <option key={v.id} value={v.name}>
                    {v.name} {v.label ? `— ${v.label}` : ''} ({v.measure})
                  </option>
                ))}
              </select>
            </div>
          )}

          {needsFactorVar && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {activeTest === 'crosstab'
                  ? lang === 'id'
                    ? 'Variabel Kolom'
                    : 'Column Variable'
                  : lang === 'id'
                    ? 'Variabel Faktor / Kelompok'
                    : 'Grouping / Factor Variable'}
              </label>
              <select
                value={factorVar}
                onChange={(e) => setFactorVar(e.target.value)}
                className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              >
                {variables.map((v) => (
                  <option key={v.id} value={v.name}>
                    {v.name} {v.label ? `— ${v.label}` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {needsSecondVar && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {lang === 'id' ? 'Variabel 2 (Post / Pasangan)' : 'Variable 2 (Paired)'}
              </label>
              <select
                value={secondVar}
                onChange={(e) => setSecondVar(e.target.value)}
                className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              >
                {numericVars.map((v) => (
                  <option key={v.id} value={v.name}>
                    {v.name} {v.label ? `— ${v.label}` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {activeTest === 'one_sample_t' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {lang === 'id' ? 'Nilai Uji Hipotesis (μ₀)' : 'Test Value (μ₀)'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={testValue}
                onChange={(e) => setTestValue(e.target.value)}
                className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </div>
          )}

          {activeTest === 'correlation' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {lang === 'id' ? 'Metode Koefisien' : 'Correlation Coefficient'}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['pearson', 'spearman'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setCorrMethod(m)}
                    className={`py-1.5 rounded-lg text-xs font-medium border capitalize ${
                      corrMethod === m
                        ? 'border-[#0F766E] bg-teal-50 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-300'
                        : 'border-stone-200 dark:border-slate-700'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          )}

          {needsMultiCheckboxes && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {activeTest === 'regression' || activeTest === 'logistic'
                    ? lang === 'id'
                      ? 'Prediktor / Independen (X₁, X₂, ...)'
                      : 'Predictors (X)'
                    : lang === 'id'
                      ? 'Pilih Beberapa Variabel'
                      : 'Select Variables'}
                </label>
                <span className="text-[11px] font-mono text-slate-400">
                  {multiVars.length} dipilih
                </span>
              </div>
              <div className="max-h-48 overflow-y-auto rounded-lg border border-stone-200 dark:border-slate-700 divide-y divide-stone-100 dark:divide-slate-800">
                {numericVars
                  .filter((v) =>
                    activeTest === 'regression' || activeTest === 'logistic'
                      ? v.name !== depVar
                      : true
                  )
                  .map((v) => {
                    const checked = multiVars.includes(v.name);
                    return (
                      <label
                        key={v.id}
                        className="flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-stone-50 dark:hover:bg-slate-800/50"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleMultiVar(v.name)}
                          className="accent-[#0F766E]"
                        />
                        <span className="font-mono font-medium truncate">{v.name}</span>
                        {v.label && (
                          <span className="text-[11px] text-slate-400 truncate">· {v.label}</span>
                        )}
                      </label>
                    );
                  })}
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-stone-200 dark:border-slate-800">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={showBayesAndEffect}
                onChange={(e) => setShowBayesAndEffect(e.target.checked)}
                className="accent-[#0F766E]"
              />
              <span>
                {lang === 'id'
                  ? 'Tampilkan Bayesian BF₁₀ & Effect Size (ala JASP)'
                  : 'Include Bayesian BF₁₀ & Effect Size'}
              </span>
            </label>
          </div>

          {/* Saved Project Analyses List */}
          <div className="pt-3 border-t border-stone-200 dark:border-slate-800">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-display text-xs font-bold text-slate-800 dark:text-slate-200">
                {lang === 'id' ? 'Riwayat Output (.nad)' : 'Saved Outputs (.nad)'}
              </h3>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {savedAnalyses.length}
              </span>
            </div>
            {savedAnalyses.length === 0 ? (
              <p className="text-[11px] text-slate-400">
                {lang === 'id'
                  ? 'Klik "Simpan Hasil ke .nad" untuk menyimpan tabel output.'
                  : 'Save results to store them inside your .nad file.'}
              </p>
            ) : (
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {savedAnalyses.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#FBFBF9] dark:bg-slate-950 border border-stone-200 dark:border-slate-800 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate text-slate-800 dark:text-slate-200">
                        {item.title}
                      </div>
                      <div className="text-slate-500 truncate font-mono">{item.summaryText}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteSavedAnalysis(item.id)}
                      aria-label={`Hapus ${item.title}`}
                      className="p-1 text-slate-400 hover:text-red-600 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* RIGHT LIVE OUTPUT WORKSPACE */}
        <main className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6 space-y-5">
          {liveComputation.error ? (
            <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-xs text-amber-900 dark:text-amber-200">
              <div className="font-semibold mb-1">
                {lang === 'id' ? 'Konfigurasi Variabel Perlu Disesuaikan' : 'Configuration Required'}
              </div>
              <p>{liveComputation.error}</p>
            </div>
          ) : liveComputation.result ? (
            <>
              {/* Header + Save to .nad */}
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                    {liveComputation.result.title}
                  </h2>
                  <p className="text-xs font-mono tabular-nums text-[#0F766E] dark:text-teal-400 mt-0.5">
                    {liveComputation.result.summaryText}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => liveComputation.result && onSaveAnalysis(liveComputation.result)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{lang === 'id' ? 'Simpan Hasil ke .nad' : 'Save Output to .nad'}</span>
                </button>
              </div>

              {/* Automatic Academic Interpretation */}
              <div className="rounded-xl border border-teal-200 dark:border-teal-900/60 bg-teal-50/60 dark:bg-teal-950/30 p-4">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F766E] dark:text-teal-300 mb-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{lang === 'id' ? 'Interpretasi Otomatis' : 'Automated Interpretation'}</span>
                </div>
                <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
                  {lang === 'id'
                    ? liveComputation.result.interpretationId
                    : liveComputation.result.interpretationEn}
                </p>
              </div>

              {/* APA Output Tables */}
              <div className="space-y-4">
                {liveComputation.result.tables.map((tbl, tIdx) => {
                  const visibleColIndices = tbl.headers
                    .map((h, idx) => ({ h, idx }))
                    .filter((item) =>
                      showBayesAndEffect
                        ? true
                        : !['BF₁₀', "Cohen's d / g", "Cohen's d", 'η²', 'ω²', 'ε²'].includes(item.h)
                    )
                    .map((item) => item.idx);

                  return (
                    <div
                      key={tIdx}
                      className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                    >
                      <div className="px-4 py-2.5 border-b border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-800/50 flex items-center justify-between">
                        <h3 className="font-display text-xs font-bold text-slate-900 dark:text-white">
                          {tbl.title}
                        </h3>
                        <span className="text-[11px] text-slate-400">APA Format</span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs border-collapse">
                          <thead>
                            <tr className="border-b-2 border-slate-300 dark:border-slate-700 text-left">
                              {visibleColIndices.map((ci) => (
                                <th
                                  key={ci}
                                  className={`px-3.5 py-2.5 font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap ${
                                    ci > 0 ? 'text-right' : 'text-left'
                                  }`}
                                >
                                  {tbl.headers[ci]}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                            {tbl.rows.map((r, rIdx) => (
                              <tr key={rIdx} className="hover:bg-stone-50/70 dark:hover:bg-slate-800/30">
                                {visibleColIndices.map((ci) => (
                                  <td
                                    key={ci}
                                    className={`px-3.5 py-2 tabular-nums ${
                                      ci > 0
                                        ? 'text-right font-mono text-slate-800 dark:text-slate-200'
                                        : 'font-medium text-slate-900 dark:text-white'
                                    }`}
                                  >
                                    {r[ci]}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {tbl.note && (
                        <div className="px-4 py-2 border-t border-stone-100 dark:border-slate-800 text-[11px] italic text-slate-500 dark:text-slate-400">
                          Catatan: {tbl.note}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Interactive Plot */}
              <StatsCharts
                lang={lang}
                analysis={liveComputation.result}
                rows={rows}
                variables={variables}
                config={{
                  testType: activeTest,
                  depVar,
                  factorVar,
                  secondVar,
                  multiVars,
                }}
              />

              {/* Reproducible R / Python / Stata Code Viewer */}
              <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-4 py-2.5 border-b border-stone-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Code2 className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
                    <span className="font-display text-xs font-bold">
                      {lang === 'id' ? 'Kode Reproducible (R / Python / Stata)' : 'Reproducible Syntax'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(['r', 'python', 'stata'] as const).map((l) => (
                      <button
                        key={l}
                        type="button"
                        onClick={() => setCodeLang(l)}
                        className={`px-2.5 py-1 rounded text-[11px] font-semibold uppercase ${
                          codeLang === l
                            ? 'bg-[#0F766E] text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {l}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={copySyntax}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
                    >
                      {copiedCode ? <Check className="w-3 h-3 text-[#0F766E]" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedCode ? 'Tersalin' : 'Salin'}</span>
                    </button>
                  </div>
                </div>
                <pre className="p-4 bg-slate-950 text-teal-200 font-mono text-xs overflow-x-auto leading-relaxed">
                  {liveComputation.result.syntax[codeLang]}
                </pre>
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-dashed border-stone-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
              <PlusCircle className="w-6 h-6 mx-auto mb-2 text-slate-400" />
              {lang === 'id'
                ? 'Pilih variabel di panel kiri untuk melihat tabel APA dan grafik secara otomatis.'
                : 'Select variables on the left panel to compute live APA output.'}
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
