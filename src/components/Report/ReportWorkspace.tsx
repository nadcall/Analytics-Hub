import React, { useMemo, useState } from 'react';
import {
  FileText,
  Download,
  Copy,
  Check,
  Printer,
  Wand2,
  KeyRound,
  BookOpen,
  BarChart3,
  Eye,
  Edit3,
  Columns2,
  Network,
  Hash,
  Table2,
} from 'lucide-react';
import {
  Language,
  NadProject,
  QualRelationType,
  ReportDocument,
  WorkspaceModule,
} from '../../types/project';
import {
  buildCodeStatsSummaryForAi,
  buildLocalResearchReportDraft,
  computeAutoNetworkLayout,
  computeCodeByGroupMatrix,
  computeCodeCoOccurrence,
  computeCodeFrequencies,
  computeWordStats,
  exportResearchReportToDocxBytes,
} from '../../utils/qualitativeUtils';
import { triggerBlobDownload } from '../../utils/fileSystem';
import { invokeQualitativeGemini } from '../../utils/geminiClient';

interface Props {
  lang: Language;
  project: NadProject;
  onUpdateReports: (reports: ReportDocument[]) => void;
  onNavigateModule: (m: WorkspaceModule) => void;
}

type ReportViewMode = 'split' | 'edit' | 'preview';

const REPORT_RELATION_META: Record<
  QualRelationType,
  { id: string; en: string; color: string }
> = {
  causes: { id: 'berdampak pada', en: 'causes', color: '#DC2626' },
  influences: { id: 'berpengaruh pada', en: 'influences', color: '#D97706' },
  mitigates: { id: 'meringankan', en: 'mitigates', color: '#059669' },
  supports: { id: 'memperkuat', en: 'supports', color: '#0F766E' },
  contradicts: { id: 'menghambat', en: 'contradicts', color: '#E11D48' },
  is_part_of: { id: 'bagian dari', en: 'is part of', color: '#2563EB' },
  associated_with: { id: 'terkait dengan', en: 'associated with', color: '#64748B' },
};

function renderInlineFormatting(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-bold text-slate-900 dark:text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*')) {
      return (
        <em key={idx} className="italic text-slate-600 dark:text-slate-300">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderAcademicMarkdown(markdown: string): React.ReactNode[] {
  const lines = markdown.split('\n');
  const nodes: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i++;
      continue;
    }

    // Markdown table block
    if (line.startsWith('|') && i + 1 < lines.length && lines[i + 1].trim().startsWith('|')) {
      const headers = line
        .split('|')
        .slice(1, -1)
        .map((c) => c.trim());
      i += 2; // skip header + separator
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        bodyRows.push(
          lines[i]
            .trim()
            .split('|')
            .slice(1, -1)
            .map((c) => c.trim())
        );
        i++;
      }
      nodes.push(
        <div key={`tbl_${i}`} className="my-4 overflow-x-auto">
          <table className="w-full text-xs border-collapse border-t-2 border-b-2 border-slate-800 dark:border-slate-300">
            <thead>
              <tr className="border-b border-slate-400 dark:border-slate-600">
                {headers.map((h, hi) => (
                  <th key={hi} className="py-2 px-3 text-left font-bold text-slate-900 dark:text-white">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200 dark:divide-slate-800">
              {bodyRows.map((r, ri) => (
                <tr key={ri}>
                  {r.map((cell, ci) => (
                    <td key={ci} className="py-1.5 px-3 text-slate-700 dark:text-slate-300 tabular-nums">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (line.startsWith('# ')) {
      nodes.push(
        <h1
          key={`h1_${i}`}
          className="font-display text-2xl font-bold text-slate-900 dark:text-white border-b border-stone-200 dark:border-slate-700 pb-3 mb-3"
        >
          {line.slice(2)}
        </h1>
      );
    } else if (line.startsWith('## ')) {
      nodes.push(
        <h2
          key={`h2_${i}`}
          className="font-display text-lg font-bold text-[#0F766E] dark:text-teal-400 mt-6 mb-2"
        >
          {line.slice(3)}
        </h2>
      );
    } else if (line.startsWith('### ')) {
      nodes.push(
        <h3
          key={`h3_${i}`}
          className="font-display text-sm font-bold text-slate-800 dark:text-slate-100 mt-4 mb-1.5"
        >
          {line.slice(4)}
        </h3>
      );
    } else if (line.startsWith('> ')) {
      nodes.push(
        <blockquote
          key={`bq_${i}`}
          className="my-2.5 border-l-4 border-[#F59E0B] bg-amber-50/50 dark:bg-amber-950/20 px-4 py-2.5 text-xs italic text-slate-700 dark:text-slate-300 rounded-r-lg"
        >
          {renderInlineFormatting(line.slice(2))}
        </blockquote>
      );
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      nodes.push(
        <div key={`li_${i}`} className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed pl-2 my-1">
          <span className="text-[#0F766E] dark:text-teal-400 font-bold mt-0.5">•</span>
          <span>{renderInlineFormatting(line.slice(2))}</span>
        </div>
      );
    } else {
      nodes.push(
        <p key={`p_${i}`} className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed my-2">
          {renderInlineFormatting(line)}
        </p>
      );
    }
    i++;
  }
  return nodes;
}

export const ReportWorkspace: React.FC<Props> = ({
  lang,
  project,
  onUpdateReports,
  onNavigateModule,
}) => {
  const existingReport = project.reports?.[0];
  const [draftText, setDraftText] = useState<string>(
    () => existingReport?.contentMarkdown ?? buildLocalResearchReportDraft(project, lang)
  );
  const [viewMode, setViewMode] = useState<ReportViewMode>('split');
  const [showVisualAppendix, setShowVisualAppendix] = useState(true);
  const [copied, setCopied] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [showKeyBox, setShowKeyBox] = useState(false);
  const [userGeminiKey, setUserGeminiKey] = useState<string>(() => {
    try {
      return sessionStorage.getItem('analyticshub_user_gemini_key') ?? '';
    } catch {
      return '';
    }
  });

  const handleSaveGeminiKey = (val: string) => {
    setUserGeminiKey(val);
    try {
      if (val.trim()) sessionStorage.setItem('analyticshub_user_gemini_key', val.trim());
      else sessionStorage.removeItem('analyticshub_user_gemini_key');
    } catch {
      // ignore
    }
  };

  const persistDraft = (nextText: string, generatedBy: 'local_template' | 'gemini_ai') => {
    setDraftText(nextText);
    const updated: ReportDocument = {
      id: existingReport?.id ?? `rep_${Date.now()}`,
      title: project.manifest.name,
      contentMarkdown: nextText,
      updatedAt: new Date().toISOString(),
      generatedBy,
    };
    onUpdateReports([updated, ...(project.reports?.slice(1) ?? [])]);
  };

  const handleRebuildLocal = () => {
    const generated = buildLocalResearchReportDraft(project, lang);
    persistDraft(generated, 'local_template');
  };

  const handleGenerateWithGemini = async () => {
    setAiError(null);
    setAiLoading(true);
    try {
      const qual = project.qualitative;
      const documentsSummary = qual.documents
        .map((d) => {
          const qs = qual.quotations.filter((q) => q.documentId === d.id);
          const snippet = d.content.slice(0, 700).replace(/\s+/g, ' ');
          return `- Dokumen "${d.title}" (${d.sourceType}, ${qs.length} kutipan terkode). Ringkasan isi: ${snippet}`;
        })
        .join('\n');

      const quotationsSummary = qual.quotations
        .map((q) => {
          const docTitle = qual.documents.find((d) => d.id === q.documentId)?.title ?? 'Dokumen';
          const codeNames = q.codeIds
            .map((cid) => qual.codes.find((c) => c.id === cid)?.name ?? cid)
            .join(', ');
          return `[${docTitle} | Kode: ${codeNames}] "${q.exactText}"${q.comment ? ` (Catatan: ${q.comment})` : ''}`;
        })
        .join('\n');

      const relationsSummary = qual.relations
        .map((r) => {
          const s = qual.codes.find((c) => c.id === r.sourceCodeId)?.name ?? r.sourceCodeId;
          const t = qual.codes.find((c) => c.id === r.targetCodeId)?.name ?? r.targetCodeId;
          const relLabel = REPORT_RELATION_META[r.relation]?.id ?? r.relation;
          const strengthNote = r.strength ? `, kekuatan: ${r.strength}` : '';
          return `${s} --[${relLabel}${strengthNote}]--> ${t}${r.reason ? ` | Alasan: ${r.reason}` : ''}`;
        })
        .join('\n');

      const wordStatsForAi = computeWordStats(qual, 15);
      const wordCountSummary =
        wordStatsForAi.items.length > 0
          ? `Total kata bermakna: ${wordStatsForAi.totalTokens} (${wordStatsForAi.uniqueTokens} kosakata unik). Top 15 kata: ${wordStatsForAi.items
              .map((w) => `${w.word} (${w.count}x, ${w.percentage.toFixed(1)}%)`)
              .join(', ')}`
          : '';

      const documentGroupsSummary = (qual.documentGroups ?? [])
        .map((g) => {
          const docNames = g.documentIds
            .map((id) => qual.documents.find((d) => d.id === id)?.title ?? id)
            .join(', ');
          return `- Grup "${g.name}" (${g.documentIds.length} dokumen): ${docNames || '-'}`;
        })
        .join('\n');

      const matrixSummary = buildCodeStatsSummaryForAi(qual);

      const memosSummary = qual.memos.map((m) => `### ${m.title}\n${m.content}`).join('\n\n');
      const quantAnalysesSummary = (project.analyses ?? [])
        .map((a) => `${a.title}: ${a.interpretationId}`)
        .join('\n');

      const data = (await invokeQualitativeGemini(
        {
          action: 'write_full_report',
          studyTitle: project.manifest.name,
          researchFocus: project.manifest.description,
          existingCodes: qual.codes.map((c) => (c.definition ? `${c.name} (${c.definition})` : c.name)),
          documentsSummary,
          documentGroupsSummary,
          wordCountSummary,
          matrixSummary,
          quotationsSummary,
          relationsSummary,
          memosSummary,
          quantAnalysesSummary,
        },
        userGeminiKey
      )) as { reportMarkdown?: string };
      if (data.reportMarkdown) {
        persistDraft(data.reportMarkdown, 'gemini_ai');
      }
    } catch (err) {
      const msg = (err as Error).message;
      if (/api key/i.test(msg)) setShowKeyBox(true);
      setAiError(msg);
    } finally {
      setAiLoading(false);
    }
  };

  const renderedNodes = useMemo(() => renderAcademicMarkdown(draftText), [draftText]);

  const visualData = useMemo(() => {
    const qual = project.qualitative;
    const wordStats = computeWordStats(qual, 10);
    const codeFreqs = computeCodeFrequencies(qual);
    const coOccurrence = computeCodeCoOccurrence(qual);
    const groupMatrix = computeCodeByGroupMatrix(qual);
    const fallbackPositions = computeAutoNetworkLayout(qual.codes);
    const nodePositions: Record<string, { x: number; y: number }> = {};
    for (const c of qual.codes) {
      nodePositions[c.id] = qual.nodePositions?.[c.id] ?? fallbackPositions[c.id] ?? { x: 320, y: 190 };
    }
    const maxWordCount = Math.max(1, wordStats.items[0]?.count ?? 1);
    const maxCodeCount = Math.max(1, codeFreqs[0]?.count ?? 1);
    const maxCoOffDiag = Math.max(
      1,
      ...coOccurrence.matrix.flatMap((row, rIdx) =>
        row.map((val, cIdx) => (rIdx === cIdx ? 0 : val))
      )
    );
    const maxGroupCell = Math.max(
      1,
      ...groupMatrix.rows.flatMap((r) => r.countsByGroup)
    );
    const hasVisual =
      wordStats.items.length > 0 ||
      codeFreqs.length > 0 ||
      qual.relations.length > 0 ||
      groupMatrix.groups.length > 0;
    return {
      wordStats,
      codeFreqs,
      coOccurrence,
      groupMatrix,
      nodePositions,
      maxWordCount,
      maxCodeCount,
      maxCoOffDiag,
      maxGroupCell,
      hasVisual,
    };
  }, [project.qualitative]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(draftText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadDocx = async () => {
    const bytes = await exportResearchReportToDocxBytes(project.manifest.name, draftText);
    const slug = project.manifest.name.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'laporan';
    triggerBlobDownload(
      bytes,
      `${slug}_naskah_penelitian.docx`,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#FBFBF9] dark:bg-[#0F172A]">
      {/* Top Report Toolbar */}
      <div className="bg-white dark:bg-slate-900 border-b border-stone-200 dark:border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-2.5">
          <FileText className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {lang === 'id' ? 'Laporan Penelitian Lengkap (Siap Naskah)' : 'Full Research Report Manuscript'}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {project.qualitative.documents.length} dokumen · {project.qualitative.codes.length} code ·{' '}
              {project.qualitative.quotations.length} kutipan · {project.qualitative.relations.length} relasi network ·{' '}
              {project.analyses?.length ?? 0} output statistik
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleRebuildLocal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>{lang === 'id' ? 'Susun Laporan dari Data' : 'Compile Local Draft'}</span>
          </button>

          <button
            type="button"
            disabled={aiLoading}
            onClick={handleGenerateWithGemini}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 hover:bg-amber-100/80 disabled:opacity-50"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>
              {aiLoading
                ? lang === 'id'
                  ? 'Menulis Naskah AI...'
                  : 'Writing with AI...'
                : lang === 'id'
                  ? 'Tulis Naskah Lengkap (Gemini AI)'
                  : 'Write Full Paper (Gemini AI)'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowKeyBox((v) => !v)}
            title="Atur API Key Gemini Anda"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            <KeyRound className="w-3.5 h-3.5 text-amber-600" />
            <span className="hidden sm:inline">API Key</span>
          </button>

          <div className="h-5 w-px bg-stone-200 dark:bg-slate-700 mx-0.5" />

          <div className="inline-flex rounded-lg border border-stone-200 dark:border-slate-700 p-0.5 bg-stone-50 dark:bg-slate-950">
            {[
              { id: 'split' as const, label: 'Split', icon: <Columns2 className="w-3.5 h-3.5" /> },
              { id: 'edit' as const, label: 'Edit', icon: <Edit3 className="w-3.5 h-3.5" /> },
              { id: 'preview' as const, label: 'Pratinjau', icon: <Eye className="w-3.5 h-3.5" /> },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setViewMode(m.id)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium ${
                  viewMode === m.id
                    ? 'bg-white dark:bg-slate-800 text-[#0F766E] dark:text-teal-300 shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                {m.icon}
                <span>{m.label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="toggle-report-visual-appendix"
            onClick={() => setShowVisualAppendix((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              showVisualAppendix
                ? 'border-teal-300 dark:border-teal-700 bg-teal-50 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-300'
                : 'border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>{lang === 'id' ? 'Lampiran Grafik & Visual' : 'Visual Appendix'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Tersalin' : 'Salin'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadDocx}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            <Download className="w-3.5 h-3.5" />
            <span>DOCX</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {/* Optional BYOK Key bar & error alert */}
      {showKeyBox && (
        <div className="px-4 py-2.5 bg-amber-50/80 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900 flex flex-wrap items-center gap-3 text-xs print:hidden">
          <span className="font-semibold text-amber-900 dark:text-amber-200">
            Gemini API Key Pribadi (hanya di sesi browser):
          </span>
          <input
            type="password"
            value={userGeminiKey}
            onChange={(e) => handleSaveGeminiKey(e.target.value)}
            placeholder="AIzaSy..."
            className="w-72 rounded-md border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-950 px-2.5 py-1 font-mono text-xs"
          />
          <button
            type="button"
            onClick={() => setShowKeyBox(false)}
            className="text-[#0F766E] dark:text-teal-400 font-semibold hover:underline"
          >
            Selesai
          </button>
          <span className="w-full text-[11px] text-amber-800 dark:text-amber-300">
            Semua data bersifat lokal dan kami tidak menyimpan data Anda. Pastikan pemahaman Anda dalam penggunaan AI analisis — kami tidak bertanggung jawab apabila data Anda bocor ke layanan AI.
          </span>
        </div>
      )}

      {aiError && (
        <div className="px-4 py-2 bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 print:hidden">
          {aiError}
        </div>
      )}

      {/* Quick jump shortcuts if data empty */}
      {project.qualitative.documents.length === 0 && (project.analyses?.length ?? 0) === 0 && (
        <div className="px-4 py-2.5 bg-stone-100 dark:bg-slate-900 border-b border-stone-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs print:hidden">
          <span className="text-slate-600 dark:text-slate-300">
            Belum ada dokumen wawancara atau hasil analisis statistik tersimpan untuk disintesis.
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onNavigateModule('qualitative')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0F766E] text-white font-semibold"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Buka Kualitatif</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateModule('stats')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-stone-300 dark:border-slate-700"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Buka Statistik</span>
            </button>
          </div>
        </div>
      )}

      {/* Split Editor & Academic Preview */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {(viewMode === 'split' || viewMode === 'edit') && (
          <div
            className={`${
              viewMode === 'split' ? 'w-1/2 border-r border-stone-200 dark:border-slate-800' : 'w-full'
            } flex flex-col min-h-0 bg-white dark:bg-slate-900 print:hidden`}
          >
            <div className="px-4 py-2 border-b border-stone-100 dark:border-slate-800 text-[11px] font-semibold text-slate-500">
              Editor Naskah (Markdown — tersimpan otomatis di .nad)
            </div>
            <textarea
              aria-label="Editor naskah laporan penelitian"
              value={draftText}
              onChange={(e) => persistDraft(e.target.value, existingReport?.generatedBy ?? 'local_template')}
              className="flex-1 w-full p-5 bg-white dark:bg-slate-900 text-xs font-mono leading-relaxed text-slate-800 dark:text-slate-200 resize-none focus:outline-none"
            />
          </div>
        )}

        {(viewMode === 'split' || viewMode === 'preview') && (
          <div
            className={`${
              viewMode === 'split' ? 'w-1/2' : 'w-full'
            } flex-1 min-h-0 overflow-y-auto p-6 sm:p-8 print:w-full print:p-0`}
          >
            <article
              data-testid="report-academic-preview"
              className="max-w-3xl mx-auto rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-8 sm:p-10 shadow-xs print:shadow-none print:border-0"
            >
              {renderedNodes}

              {showVisualAppendix && visualData.hasVisual && (
                <section
                  data-testid="report-visual-appendix"
                  className="mt-10 pt-8 border-t-2 border-stone-200 dark:border-slate-700 space-y-7"
                >
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E] dark:text-teal-400">
                      {lang === 'id' ? 'Lampiran Visual Analitik' : 'Visual Analytics Appendix'}
                    </p>
                    <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                      {lang === 'id'
                        ? 'Ringkasan Visual: Word Count, Grafik Tema, Matriks & Peta Hubungan'
                        : 'Visual Summary: Word Count, Theme Charts, Matrices & Network'}
                    </h2>
                  </div>

                  {/* 1. Word Count & Code Distribution Charts */}
                  <div className={`grid grid-cols-1 ${viewMode === 'split' ? '2xl:grid-cols-2' : 'lg:grid-cols-2'} gap-5`}>
                    {visualData.wordStats.items.length > 0 && (
                      <div
                        data-testid="report-wordcount-chart"
                        className="rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50/70 dark:bg-slate-950/60 p-4"
                      >
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <div className="flex items-center gap-1.5">
                            <Hash className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
                            <h3 className="font-display text-xs font-bold text-slate-900 dark:text-white">
                              {lang === 'id' ? 'Grafik Word Count (Top 10)' : 'Top 10 Word Count'}
                            </h3>
                          </div>
                          <span className="text-[10px] font-medium text-slate-500 tabular-nums">
                            {visualData.wordStats.totalTokens} kata · {visualData.wordStats.uniqueTokens} unik
                          </span>
                        </div>
                        <div className="space-y-2">
                          {visualData.wordStats.items.map((w, idx) => {
                            const widthPct = Math.max(6, Math.round((w.count / visualData.maxWordCount) * 100));
                            return (
                              <div key={w.word} className="flex items-center gap-2 text-[11px]">
                                <span className="w-4 text-right text-slate-400 tabular-nums font-medium">
                                  {idx + 1}
                                </span>
                                <span className="w-24 truncate font-medium text-slate-700 dark:text-slate-200">
                                  {w.word}
                                </span>
                                <div className="flex-1 h-2.5 rounded-full bg-stone-200/80 dark:bg-slate-800 overflow-hidden">
                                  <div
                                    className="h-full rounded-full transition-all"
                                    style={{
                                      width: `${widthPct}%`,
                                      backgroundColor: idx < 3 ? '#0F766E' : '#F59E0B',
                                    }}
                                  />
                                </div>
                                <span className="w-16 text-right text-[10px] text-slate-600 dark:text-slate-300 tabular-nums font-semibold">
                                  {w.count} ({w.percentage.toFixed(1)}%)
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {visualData.codeFreqs.length > 0 && (
                      <div
                        data-testid="report-code-freq-chart"
                        className="rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50/70 dark:bg-slate-950/60 p-4"
                      >
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <div className="flex items-center gap-1.5">
                            <BarChart3 className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
                            <h3 className="font-display text-xs font-bold text-slate-900 dark:text-white">
                              {lang === 'id' ? 'Grafik Frekuensi Codebook' : 'Code Frequency Chart'}
                            </h3>
                          </div>
                          <span className="text-[10px] font-medium text-slate-500 tabular-nums">
                            {project.qualitative.codes.length} kode · {project.qualitative.quotations.length} kutipan
                          </span>
                        </div>
                        <div className="space-y-2">
                          {visualData.codeFreqs.slice(0, 10).map(({ code, count }) => {
                            const widthPct =
                              count > 0
                                ? Math.max(6, Math.round((count / visualData.maxCodeCount) * 100))
                                : 0;
                            return (
                              <div key={code.id} className="flex items-center gap-2 text-[11px]">
                                <span
                                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                                  style={{ backgroundColor: code.color }}
                                />
                                <span className="w-28 truncate font-medium text-slate-700 dark:text-slate-200">
                                  {code.name}
                                </span>
                                <div className="flex-1 h-2.5 rounded-full bg-stone-200/80 dark:bg-slate-800 overflow-hidden">
                                  <div
                                    className="h-full rounded-full transition-all"
                                    style={{
                                      width: `${widthPct}%`,
                                      backgroundColor: code.color,
                                    }}
                                  />
                                </div>
                                <span className="w-12 text-right text-[10px] text-slate-600 dark:text-slate-300 tabular-nums font-semibold">
                                  {count}x
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 2. Heatmap Matrices (Code x Document Group & Code x Code Co-Occurrence) */}
                  {visualData.groupMatrix.groups.length > 0 && visualData.groupMatrix.rows.length > 0 && (
                    <div
                      data-testid="report-group-matrix-heatmap"
                      className="rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950/60 p-4"
                    >
                      <div className="flex items-center gap-1.5 mb-3">
                        <Table2 className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
                        <h3 className="font-display text-xs font-bold text-slate-900 dark:text-white">
                          {lang === 'id'
                            ? 'Heatmap Matriks Kode × Grup Dokumen'
                            : 'Code × Document Group Heatmap'}
                        </h3>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-[11px] border-collapse">
                          <thead>
                            <tr className="border-b border-stone-200 dark:border-slate-700">
                              <th className="py-1.5 px-2.5 text-left font-bold text-slate-700 dark:text-slate-200">
                                Kode
                              </th>
                              {visualData.groupMatrix.groups.map((grp) => (
                                <th
                                  key={grp.id}
                                  className="py-1.5 px-2.5 text-center font-bold text-slate-700 dark:text-slate-200"
                                >
                                  <span className="inline-flex items-center gap-1">
                                    <span
                                      className="w-2 h-2 rounded-full"
                                      style={{ backgroundColor: grp.color }}
                                    />
                                    {grp.name}
                                  </span>
                                </th>
                              ))}
                              <th className="py-1.5 px-2.5 text-center font-bold text-slate-500">Total</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                            {visualData.groupMatrix.rows.map((row) => (
                              <tr key={row.code.id}>
                                <td className="py-1.5 px-2.5 font-medium text-slate-800 dark:text-slate-200">
                                  {row.code.name}
                                </td>
                                {row.countsByGroup.map((cnt, gIdx) => {
                                  const intensity = cnt / visualData.maxGroupCell;
                                  return (
                                    <td
                                      key={visualData.groupMatrix.groups[gIdx].id}
                                      className="py-1.5 px-2.5 text-center tabular-nums font-semibold rounded-xs"
                                      style={{
                                        backgroundColor:
                                          cnt > 0
                                            ? `rgba(15, 118, 110, ${0.1 + intensity * 0.42})`
                                            : undefined,
                                        color: intensity > 0.65 ? '#ffffff' : undefined,
                                      }}
                                    >
                                      {cnt} ({row.rowPctsByGroup[gIdx]}%)
                                    </td>
                                  );
                                })}
                                <td className="py-1.5 px-2.5 text-center tabular-nums font-bold text-slate-700 dark:text-slate-200">
                                  {row.total}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {visualData.coOccurrence.codes.length >= 2 && (
                    <div
                      data-testid="report-cooccurrence-heatmap"
                      className="rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950/60 p-4"
                    >
                      <div className="flex items-center gap-1.5 mb-3">
                        <Table2 className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
                        <h3 className="font-display text-xs font-bold text-slate-900 dark:text-white">
                          {lang === 'id'
                            ? 'Heatmap Keterikatan Antar-Kode (Code × Code)'
                            : 'Code × Code Co-Occurrence Heatmap'}
                        </h3>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-[11px] border-collapse">
                          <thead>
                            <tr className="border-b border-stone-200 dark:border-slate-700">
                              <th className="py-1.5 px-2 text-left font-bold text-slate-700 dark:text-slate-200">
                                Kode
                              </th>
                              {visualData.coOccurrence.codes.slice(0, 8).map((c) => (
                                <th
                                  key={c.id}
                                  className="py-1.5 px-2 text-center font-semibold text-slate-700 dark:text-slate-200 max-w-[90px] truncate"
                                  title={c.name}
                                >
                                  {c.name}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                            {visualData.coOccurrence.codes.slice(0, 8).map((rowCode, rIdx) => (
                              <tr key={rowCode.id}>
                                <td className="py-1.5 px-2 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                  {rowCode.name}
                                </td>
                                {visualData.coOccurrence.codes.slice(0, 8).map((colCode, cIdx) => {
                                  const val = visualData.coOccurrence.matrix[rIdx][cIdx];
                                  const isDiag = rIdx === cIdx;
                                  const intensity = isDiag ? 0 : val / visualData.maxCoOffDiag;
                                  return (
                                    <td
                                      key={colCode.id}
                                      className={`py-1.5 px-2 text-center tabular-nums ${
                                        isDiag
                                          ? 'bg-stone-100 dark:bg-slate-800 text-slate-500 font-medium'
                                          : val > 0
                                            ? 'font-bold'
                                            : 'text-slate-400'
                                      }`}
                                      style={
                                        !isDiag && val > 0
                                          ? {
                                              backgroundColor: `rgba(15, 118, 110, ${0.12 + intensity * 0.48})`,
                                              color: intensity > 0.6 ? '#ffffff' : undefined,
                                            }
                                          : undefined
                                      }
                                    >
                                      {isDiag ? `[${val}]` : val}
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* 3. Conceptual Network Diagram & Causal Relations */}
                  {project.qualitative.relations.length > 0 && project.qualitative.codes.length > 0 && (
                    <div
                      data-testid="report-network-snapshot"
                      className="rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50/70 dark:bg-slate-950/60 p-4 space-y-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Network className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
                          <h3 className="font-display text-xs font-bold text-slate-900 dark:text-white">
                            {lang === 'id'
                              ? 'Peta Visual & Logika Hubungan Antar-Kode (Network)'
                              : 'Conceptual Network Map & Relations'}
                          </h3>
                        </div>
                        <span className="text-[10px] text-slate-500 tabular-nums">
                          {project.qualitative.relations.length} relasi logis
                        </span>
                      </div>

                      <div className="w-full rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                        <svg viewBox="0 0 640 380" className="w-full h-auto block">
                          <defs>
                            {Object.entries(REPORT_RELATION_META).map(([k, meta]) => (
                              <marker
                                key={k}
                                id={`rep-arrow-${k}`}
                                viewBox="0 0 10 10"
                                refX="9"
                                refY="5"
                                markerWidth="6"
                                markerHeight="6"
                                orient="auto-start-reverse"
                              >
                                <path d="M 0 1 L 10 5 L 0 9 z" fill={meta.color} />
                              </marker>
                            ))}
                          </defs>
                          {project.qualitative.relations.map((rel, rIdx) => {
                            const srcPos = visualData.nodePositions[rel.sourceCodeId];
                            const tgtPos = visualData.nodePositions[rel.targetCodeId];
                            if (!srcPos || !tgtPos) return null;
                            const meta =
                              REPORT_RELATION_META[rel.relation] ?? REPORT_RELATION_META.associated_with;
                            const dx = tgtPos.x - srcPos.x;
                            const dy = tgtPos.y - srcPos.y;
                            const dist = Math.max(1, Math.hypot(dx, dy));
                            const nx = -dy / dist;
                            const ny = dx / dist;
                            const isTightHorizontal = Math.abs(dy) < 28 && dist < 245;
                            let cx: number;
                            let cy: number;
                            if (isTightHorizontal) {
                              const midY = (srcPos.y + tgtPos.y) / 2;
                              const archUp = midY > 95;
                              const archDist = 66 + (rIdx % 2) * 20;
                              cx = (srcPos.x + tgtPos.x) / 2;
                              cy = archUp ? midY - archDist : midY + archDist;
                            } else {
                              const bend = (rIdx % 2 === 0 ? 1 : -1) * Math.min(26, dist * 0.14);
                              cx = (srcPos.x + tgtPos.x) / 2 + nx * bend;
                              cy = (srcPos.y + tgtPos.y) / 2 + ny * bend;
                            }
                            const clipBorder = (
                              from: { x: number; y: number },
                              toward: { x: number; y: number },
                              pad: number
                            ) => {
                              const vx = toward.x - from.x;
                              const vy = toward.y - from.y;
                              const sx = vx !== 0 ? (74 + pad) / Math.abs(vx) : Infinity;
                              const sy = vy !== 0 ? (18 + pad) / Math.abs(vy) : Infinity;
                              const t = Math.min(1, Math.min(sx, sy));
                              return { x: from.x + vx * t, y: from.y + vy * t };
                            };
                            const sPt = clipBorder(srcPos, { x: cx, y: cy }, 2);
                            const ePt = clipBorder(tgtPos, { x: cx, y: cy }, 4);
                            const lx = 0.25 * sPt.x + 0.5 * cx + 0.25 * ePt.x;
                            const ly = 0.25 * sPt.y + 0.5 * cy + 0.25 * ePt.y;
                            const strokeWidth =
                              rel.strength === 'high' ? 2.6 : rel.strength === 'low' ? 1.4 : 2;
                            return (
                              <g key={rel.id}>
                                <path
                                  d={`M ${sPt.x.toFixed(1)} ${sPt.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ePt.x.toFixed(1)} ${ePt.y.toFixed(1)}`}
                                  fill="none"
                                  stroke={meta.color}
                                  strokeWidth={strokeWidth}
                                  strokeDasharray={rel.relation === 'associated_with' ? '4 3' : undefined}
                                  markerEnd={`url(#rep-arrow-${rel.relation})`}
                                  opacity={0.9}
                                />
                                <rect
                                  x={lx - 48}
                                  y={ly - 9}
                                  width={96}
                                  height={17}
                                  rx={4}
                                  fill="#ffffff"
                                  stroke={meta.color}
                                  strokeWidth={0.9}
                                />
                                <text
                                  x={lx}
                                  y={ly + 3}
                                  textAnchor="middle"
                                  fontSize={8.5}
                                  fontWeight={700}
                                  fill={meta.color}
                                >
                                  {lang === 'id' ? meta.id : meta.en}
                                </text>
                              </g>
                            );
                          })}
                          {project.qualitative.codes.map((code) => {
                            const pos = visualData.nodePositions[code.id];
                            if (!pos) return null;
                            const freq =
                              visualData.codeFreqs.find((f) => f.code.id === code.id)?.count ?? 0;
                            const label =
                              code.name.length > 18 ? `${code.name.slice(0, 17)}…` : code.name;
                            return (
                              <g key={code.id} transform={`translate(${pos.x - 74}, ${pos.y - 18})`}>
                                <rect
                                  width={148}
                                  height={36}
                                  rx={8}
                                  fill="#ffffff"
                                  stroke={code.color}
                                  strokeWidth={2}
                                />
                                <rect width={7} height={36} rx={3} fill={code.color} />
                                <text
                                  x={15}
                                  y={22}
                                  fontSize={10}
                                  fontWeight={700}
                                  fill="#0F172A"
                                >
                                  {label}
                                </text>
                                <text
                                  x={140}
                                  y={22}
                                  textAnchor="end"
                                  fontSize={9}
                                  fontWeight={600}
                                  fill="#64748B"
                                >
                                  {freq}x
                                </text>
                              </g>
                            );
                          })}
                        </svg>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {project.qualitative.relations.map((rel) => {
                          const src =
                            project.qualitative.codes.find((c) => c.id === rel.sourceCodeId)?.name ??
                            rel.sourceCodeId;
                          const tgt =
                            project.qualitative.codes.find((c) => c.id === rel.targetCodeId)?.name ??
                            rel.targetCodeId;
                          const meta =
                            REPORT_RELATION_META[rel.relation] ?? REPORT_RELATION_META.associated_with;
                          return (
                            <div
                              key={rel.id}
                              className="rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 text-[11px]"
                            >
                              <div className="flex flex-wrap items-center gap-1 font-semibold text-slate-900 dark:text-white">
                                <span>{src}</span>
                                <span
                                  className="px-1.5 py-0.5 rounded text-[10px] font-bold text-white"
                                  style={{ backgroundColor: meta.color }}
                                >
                                  {lang === 'id' ? meta.id : meta.en}
                                </span>
                                <span>{tgt}</span>
                              </div>
                              {rel.reason && (
                                <p className="mt-1 text-[10px] text-slate-600 dark:text-slate-400 leading-relaxed">
                                  {rel.reason}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>
              )}
            </article>
          </div>
        )}
      </div>
    </div>
  );
};
