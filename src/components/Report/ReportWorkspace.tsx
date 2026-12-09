import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  FileText,
  Download,
  Copy,
  Check,
  Printer,
  Wand2,
  BookOpen,
  BarChart3,
  Eye,
  Edit3,
  Columns2,
  Network,
  Hash,
  Table2,
  Sparkles,
  GraduationCap,
  Plus,
  X,
  SlidersHorizontal,
  Globe,
  Library,
  ExternalLink,
  Search,
  Loader2,
} from 'lucide-react';
import {
  Language,
  NadProject,
  QualCode,
  QualCodeRelation,
  QualitativeWorkspaceData,
  QualQuotation,
  QualRelationType,
  ReportDocument,
  WorkspaceModule,
} from '../../types/project';
import {
  appendMissingEmpiricalSections,
  applyAiCaseClassificationToQualitative,
  buildCodeStatsSummaryForAi,
  buildDocumentsForCaseClassification,
  buildLocalResearchReportDraft,
  computeAutoNetworkLayout,
  computeCodeByDocumentMatrix,
  computeCodeByGroupMatrix,
  computeCodeCoOccurrence,
  computeCodeFrequencies,
  computeWordStats,
  exportResearchReportToDocxBytes,
  inferLocalCaseClassifications,
  inferLocalCodeRelations,
  type AiCaseClassificationResult,
  type DocxEmbeddedImage,
} from '../../utils/qualitativeUtils';
import { triggerBlobDownload } from '../../utils/fileSystem';
import {
  AI_CONFIG_EVENT,
  AI_PROVIDER_META,
  AI_RETRY_EVENT,
  abortActiveAiRetries,
  fetchLiveScholarlyLiterature,
  getStoredAiKey,
  getStoredAiProvider,
  invokeQualitativeGemini,
  isAiAbortError,
  setStoredAiKey,
  setStoredAiProvider,
  type AiRetryStatus,
} from '../../utils/geminiClient';
import {
  buildLocalLiteratureMarkdownSection,
  type AcademicReference,
  type LiteratureSearchResult,
} from '../../utils/literatureSearch';
import {
  splitTranscriptIntoChunks,
  type AiProvider,
} from '../../utils/geminiQualitativeSpec';
import { AiProviderIcon, AiProviderSelector } from '../Common/AiProviderSelector';

interface Props {
  lang: Language;
  project: NadProject;
  onUpdateReports: (reports: ReportDocument[]) => void;
  onUpdateQualitative?: (next: QualitativeWorkspaceData) => void;
  onNavigateModule: (m: WorkspaceModule) => void;
}

const REPORT_CODE_PALETTE = [
  '#0F766E',
  '#D97706',
  '#2563EB',
  '#DC2626',
  '#7C3AED',
  '#059669',
  '#DB2777',
  '#0284C7',
];

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png', 1)
  );
  if (blob) {
    return new Uint8Array(await blob.arrayBuffer());
  }
  const dataUrl = canvas.toDataURL('image/png');
  const b64 = dataUrl.split(',')[1] ?? '';
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function renderHorizontalBarChartPng(
  title: string,
  subtitle: string,
  items: Array<{ label: string; value: number; valueLabel: string; color: string }>
): Promise<{ pngBytes: Uint8Array; widthPx: number; heightPx: number } | null> {
  if (typeof document === 'undefined' || items.length === 0) return null;
  const logicalW = 760;
  const rowH = 34;
  const topPad = 82;
  const bottomPad = 24;
  const logicalH = topPad + items.length * rowH + bottomPad;
  const scale = 2;

  const canvas = document.createElement('canvas');
  canvas.width = logicalW * scale;
  canvas.height = logicalH * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(scale, scale);

  // White academic card background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, logicalW, logicalH);

  drawRoundedRectPath(ctx, 1, 1, logicalW - 2, logicalH - 2, 12);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Header accent strip
  ctx.fillStyle = '#0F766E';
  ctx.fillRect(20, 20, 4, 34);

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 17px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(title, 34, 36);

  ctx.fillStyle = '#475569';
  ctx.font = '500 12px "DM Sans", Arial, sans-serif';
  ctx.fillText(subtitle, 34, 54);

  const maxVal = Math.max(1, ...items.map((it) => it.value));
  const labelX = 24;
  const barX = 232;
  const barMaxW = 398;
  const valueX = 644;

  items.forEach((item, idx) => {
    const cy = topPad + idx * rowH;
    const rawLabel = item.label.trim();
    const labelText = rawLabel.length > 26 ? `${rawLabel.slice(0, 25)}…` : rawLabel;

    ctx.fillStyle = '#1E293B';
    ctx.font = '600 12.5px "DM Sans", Arial, sans-serif';
    ctx.fillText(`${idx + 1}. ${labelText}`, labelX, cy + 16);

    // Track
    drawRoundedRectPath(ctx, barX, cy + 5, barMaxW, 14, 7);
    ctx.fillStyle = '#E2E8F0';
    ctx.fill();

    // Active bar
    const w = item.value > 0 ? Math.max(10, Math.round((item.value / maxVal) * barMaxW)) : 0;
    if (w > 0) {
      drawRoundedRectPath(ctx, barX, cy + 5, w, 14, 7);
      ctx.fillStyle = item.color;
      ctx.fill();
    }

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 12px "DM Sans", Arial, sans-serif';
    ctx.fillText(item.valueLabel, valueX, cy + 16);
  });

  const pngBytes = await canvasToPngBytes(canvas);
  return { pngBytes, widthPx: logicalW, heightPx: logicalH };
}

async function renderSvgElementToPng(
  svgEl: SVGSVGElement
): Promise<{ pngBytes: Uint8Array; widthPx: number; heightPx: number } | null> {
  if (typeof document === 'undefined' || typeof XMLSerializer === 'undefined') return null;
  try {
    const vbAttr = svgEl.getAttribute('viewBox') ?? '';
    const parts = vbAttr
      .trim()
      .split(/[\s,]+/)
      .map((n) => Number(n));
    const vbX = parts.length === 4 && Number.isFinite(parts[0]) ? parts[0] : 0;
    const vbY = parts.length === 4 && Number.isFinite(parts[1]) ? parts[1] : 0;
    const vbW = parts.length === 4 && parts[2] > 0 ? parts[2] : 980;
    const vbH = parts.length === 4 && parts[3] > 0 ? parts[3] : 520;

    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(Math.round(vbW)));
    clone.setAttribute('height', String(Math.round(vbH)));

    const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bgRect.setAttribute('x', String(vbX));
    bgRect.setAttribute('y', String(vbY));
    bgRect.setAttribute('width', String(vbW));
    bgRect.setAttribute('height', String(vbH));
    bgRect.setAttribute('fill', '#FFFFFF');
    clone.insertBefore(bgRect, clone.firstChild);

    const svgStr = new XMLSerializer().serializeToString(clone);
    const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('SVG rasterization failed'));
        image.src = url;
      });

      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vbW * scale);
      canvas.height = Math.round(vbH * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      const pngBytes = await canvasToPngBytes(canvas);
      return { pngBytes, widthPx: Math.round(vbW), heightPx: Math.round(vbH) };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

function normalizeReportAiRelType(raw: string | undefined): QualRelationType {
  const norm = (raw ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (norm === 'causes' || norm === 'menyebabkan' || norm === 'berdampak_pada') return 'causes';
  if (norm === 'influences' || norm === 'mempengaruhi' || norm === 'berpengaruh_pada') return 'influences';
  if (norm === 'mitigates' || norm === 'meringankan' || norm === 'mengurangi') return 'mitigates';
  if (norm === 'supports' || norm === 'mendukung' || norm === 'memperkuat') return 'supports';
  if (norm === 'contradicts' || norm === 'bertentangan' || norm === 'menghambat') return 'contradicts';
  if (norm === 'is_part_of' || norm === 'bagian_dari') return 'is_part_of';
  return 'associated_with';
}

function matchReportCodeEntry(codeName: string, codes: QualCode[]): QualCode | undefined {
  const raw = codeName.trim().replace(/^#/, '').toLowerCase();
  if (!raw) return undefined;
  const exact = codes.find((c) => c.name.trim().toLowerCase() === raw);
  if (exact) return exact;
  const norm = (s: string) =>
    s
      .trim()
      .replace(/^#/, '')
      .replace(/[^a-zA-Z0-9\u00C0-\u024F]+/g, ' ')
      .trim()
      .toLowerCase();
  const n = norm(codeName);
  if (!n) return undefined;
  const nm = codes.find((c) => norm(c.name) === n);
  if (nm) return nm;
  if (n.length >= 4) {
    const sub = codes.find((c) => {
      const cn = norm(c.name);
      return cn.length >= 4 && (cn.includes(n) || n.includes(cn));
    });
    if (sub) return sub;
  }
  return undefined;
}

function findReportQuoteSpan(
  content: string,
  quote: string
): { startOffset: number; endOffset: number; resolvedText: string } {
  const trimmed = quote.trim();
  if (!trimmed) return { startOffset: 0, endOffset: 0, resolvedText: quote };
  const exactIdx = content.indexOf(trimmed);
  if (exactIdx !== -1) {
    return { startOffset: exactIdx, endOffset: exactIdx + trimmed.length, resolvedText: trimmed };
  }
  const lowerIdx = content.toLowerCase().indexOf(trimmed.toLowerCase());
  if (lowerIdx !== -1) {
    return {
      startOffset: lowerIdx,
      endOffset: lowerIdx + trimmed.length,
      resolvedText: content.slice(lowerIdx, lowerIdx + trimmed.length),
    };
  }
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length >= 2 && words.length <= 120) {
    const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const regex = new RegExp(escaped.join('\\s+'), 'i');
    const m = regex.exec(content);
    if (m && m.index !== undefined) {
      return { startOffset: m.index, endOffset: m.index + m[0].length, resolvedText: m[0] };
    }
  }
  return { startOffset: 0, endOffset: Math.min(content.length, trimmed.length), resolvedText: trimmed };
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
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g);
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
    const linkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
    if (linkMatch) {
      return (
        <a
          key={idx}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#0F766E] dark:text-teal-400 underline underline-offset-2 hover:text-[#115E59] dark:hover:text-teal-300 break-words"
        >
          {linkMatch[1]}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function appendGroundingReferencesSection(
  markdown: string,
  sources: { title: string; uri: string }[] | undefined,
  literatureRefs: AcademicReference[] | undefined,
  lang: Language
): string {
  const lowerMd = markdown.toLowerCase();
  const lines: string[] = [];

  const litList = (literatureRefs ?? []).filter((ref) => {
    const url = (ref.url ?? '').trim();
    const doi = (ref.doi ?? '').trim().toLowerCase();
    if (!/^https?:\/\//i.test(url)) return false;
    if (lowerMd.includes(url.toLowerCase())) return false;
    if (doi && lowerMd.includes(doi)) return false;
    return true;
  });

  if (litList.length > 0) {
    const recent = litList.filter((r) => r.sourceType !== 'book' && r.year >= 2021);
    const prior = litList.filter((r) => r.sourceType !== 'book' && r.year <= 2020);
    const books = litList.filter((r) => r.sourceType === 'book');

    if (recent.length > 0) {
      lines.push(
        lang === 'id'
          ? '#### Referensi Jurnal & Penelitian Terbaru (2021–2026)'
          : '#### Recent Journal References (2021–2026)'
      );
      recent.forEach((r, idx) => {
        lines.push(`- ${idx + 1}. ${r.apaCitation}`);
      });
    }
    if (prior.length > 0) {
      lines.push(
        lang === 'id'
          ? '#### Referensi Penelitian Sebelumnya yang Terkait'
          : '#### Related Prior Studies'
      );
      prior.forEach((r, idx) => {
        lines.push(`- ${idx + 1}. ${r.apaCitation}`);
      });
    }
    if (books.length > 0) {
      lines.push(
        lang === 'id' ? '#### Referensi Buku & Monograf' : '#### Reference Books & Monographs'
      );
      books.forEach((r, idx) => {
        lines.push(`- ${idx + 1}. ${r.apaCitation}`);
      });
    }
  }

  const extraGrounding: { title: string; uri: string }[] = [];
  const seen = new Set<string>(litList.map((r) => r.url.toLowerCase()));
  for (const s of sources ?? []) {
    const uri = (s.uri ?? '').trim();
    if (!/^https?:\/\//i.test(uri)) continue;
    const low = uri.toLowerCase();
    if (seen.has(low) || lowerMd.includes(low)) continue;
    seen.add(low);
    extraGrounding.push({ title: (s.title ?? uri).trim() || uri, uri });
  }
  if (extraGrounding.length > 0) {
    lines.push(
      lang === 'id'
        ? '#### Tautan Penelusuran Web Pendukung'
        : '#### Supporting Web Search Sources'
    );
    extraGrounding.forEach((s, idx) => {
      lines.push(`- ${idx + 1}. [${s.title}](${s.uri})`);
    });
  }

  if (lines.length === 0) return markdown;
  const heading =
    lang === 'id'
      ? '### Referensi Jurnal, Penelitian Terkait & Buku Terverifikasi'
      : '### Verified Journals, Prior Studies & Book References';
  return `${markdown.trimEnd()}\n\n${heading}\n${lines.join('\n')}\n`;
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
    } else if (line.startsWith('#### ')) {
      nodes.push(
        <h4
          key={`h4_${i}`}
          className="font-display text-[13px] font-bold text-[#0F766E] dark:text-teal-300 mt-3.5 mb-1"
        >
          {line.slice(5)}
        </h4>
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
    } else if (/^\d+\.\s+/.test(line)) {
      const m = line.match(/^(\d+\.)\s+(.*)$/);
      nodes.push(
        <div key={`oli_${i}`} className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed pl-2 my-1">
          <span className="text-[#0F766E] dark:text-teal-400 font-bold tabular-nums shrink-0">{m?.[1]}</span>
          <span>{renderInlineFormatting(m?.[2] ?? line)}</span>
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
  onUpdateQualitative,
  onNavigateModule,
}) => {
  const existingReport = project.reports?.[0];
  const [degreeLevel, setDegreeLevel] = useState<'skripsi' | 'tesis' | 'disertasi'>(
    project.qualitative.degreeLevel ?? 'skripsi'
  );
  const [studyProgram, setStudyProgram] = useState<string>(
    project.qualitative.studyProgram ?? ''
  );
  const [researchAspects, setResearchAspects] = useState<string[]>(
    project.qualitative.researchAspects ?? []
  );
  const [includeRecentResearch, setIncludeRecentResearch] = useState(true);
  const [aspectInput, setAspectInput] = useState<string>('');
  const [showAcademicConfig, setShowAcademicConfig] = useState(true);
  const [reportNetworkAutoLayout, setReportNetworkAutoLayout] = useState(true);
  const [includeIsolatedInReportNet, setIncludeIsolatedInReportNet] = useState(false);

  useEffect(() => {
    if (project.qualitative.degreeLevel) {
      setDegreeLevel(project.qualitative.degreeLevel);
    }
  }, [project.qualitative.degreeLevel]);

  useEffect(() => {
    setStudyProgram(project.qualitative.studyProgram ?? '');
  }, [project.qualitative.studyProgram]);

  useEffect(() => {
    if (project.qualitative.researchAspects) {
      setResearchAspects(project.qualitative.researchAspects);
    }
  }, [project.qualitative.researchAspects]);

  const syncAcademicProfile = (
    nextDegree: 'skripsi' | 'tesis' | 'disertasi',
    nextProdi: string,
    nextAspects: string[]
  ) => {
    if (!onUpdateQualitative) return;
    onUpdateQualitative({
      ...project.qualitative,
      degreeLevel: nextDegree,
      studyProgram: nextProdi.trim() || undefined,
      researchAspects: nextAspects.length > 0 ? nextAspects : undefined,
    });
  };

  const [draftText, setDraftText] = useState<string>(
    () =>
      existingReport?.contentMarkdown ??
      buildLocalResearchReportDraft(project, lang, {
        degreeLevel: project.qualitative.degreeLevel ?? 'skripsi',
        studyProgram: project.qualitative.studyProgram ?? '',
        researchAspects: project.qualitative.researchAspects ?? [],
      })
  );
  const [viewMode, setViewMode] = useState<ReportViewMode>('split');
  const [showVisualAppendix, setShowVisualAppendix] = useState(true);
  const [copied, setCopied] = useState(false);
  const [docxExporting, setDocxExporting] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiProgressPct, setAiProgressPct] = useState(0);
  const [aiProgressStage, setAiProgressStage] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [showKeyBox, setShowKeyBox] = useState(false);
  const [litLoading, setLitLoading] = useState(false);
  const [literatureResult, setLiteratureResult] = useState<LiteratureSearchResult | null>(null);
  const [showLiteraturePanel, setShowLiteraturePanel] = useState(false);
  const [aiProvider, setAiProvider] = useState<AiProvider>(() => getStoredAiProvider());
  const [userGeminiKey, setUserGeminiKey] = useState<string>(() =>
    getStoredAiKey(getStoredAiProvider())
  );
  const [aiRetryStatus, setAiRetryStatus] = useState<AiRetryStatus | null>(null);

  useEffect(() => {
    const syncConfig = () => {
      const nextProvider = getStoredAiProvider();
      setAiProvider(nextProvider);
      setUserGeminiKey(getStoredAiKey(nextProvider));
    };
    const onRetry = (ev: Event) => {
      const detail = (ev as CustomEvent<AiRetryStatus>).detail;
      setAiRetryStatus(detail?.active ? detail : null);
    };
    window.addEventListener(AI_CONFIG_EVENT, syncConfig);
    window.addEventListener(AI_RETRY_EVENT, onRetry);
    return () => {
      window.removeEventListener(AI_CONFIG_EVENT, syncConfig);
      window.removeEventListener(AI_RETRY_EVENT, onRetry);
    };
  }, []);

  const handleChangeAiProvider = (nextProvider: AiProvider) => {
    setAiProvider(nextProvider);
    setStoredAiProvider(nextProvider);
    setUserGeminiKey(getStoredAiKey(nextProvider));
    setAiError(null);
  };

  const handleSaveGeminiKey = (val: string) => {
    setUserGeminiKey(val);
    setStoredAiKey(aiProvider, val.trim());
    setAiError(null);
  };

  const handleAddAspect = () => {
    const clean = aspectInput.trim();
    if (!clean) return;
    if (!researchAspects.some((a) => a.toLowerCase() === clean.toLowerCase())) {
      const next = [...researchAspects, clean];
      setResearchAspects(next);
      syncAcademicProfile(degreeLevel, studyProgram, next);
    }
    setAspectInput('');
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
    const generated = buildLocalResearchReportDraft(project, lang, {
      degreeLevel,
      studyProgram,
      researchAspects,
    });
    const withLit =
      includeRecentResearch && literatureResult && literatureResult.allReferences.length > 0
        ? appendGroundingReferencesSection(generated, undefined, literatureResult.allReferences, lang)
        : generated;
    persistDraft(withLit, 'local_template');
  };

  const handleSearchLiveLiterature = async (insertAfter = false) => {
    setAiError(null);
    setLitLoading(true);
    try {
      const res = await fetchLiveScholarlyLiterature({
        studyTitle: project.manifest.name,
        studyProgram: studyProgram.trim() || undefined,
        researchAspects,
        keywords: project.qualitative.codes.slice(0, 6).map((c) => c.name),
        includeRecent: true,
        includeFoundationalAndBooks: true,
      });
      setLiteratureResult(res);
      setShowLiteraturePanel(true);

      if (insertAfter && res.allReferences.length > 0) {
        const marker =
          lang === 'id'
            ? '### Kajian Literatur Pendukung: Penelitian Terbaru, Penelitian Terdahulu & Buku Rujukan'
            : '### Supporting Literature: Recent Studies, Prior Research & Academic Books';
        const litBlock = buildLocalLiteratureMarkdownSection(res, lang);
        const stripped = draftText.includes(marker)
          ? draftText.slice(0, draftText.indexOf(marker)).trimEnd()
          : draftText.trimEnd();
        persistDraft(`${stripped}\n\n${litBlock}\n`, existingReport?.generatedBy ?? 'local_template');
      }
    } catch (err) {
      setAiError((err as Error).message || 'Gagal menelusuri referensi jurnal & buku dari internet.');
    } finally {
      setLitLoading(false);
    }
  };

  const handleInsertLiteratureToDraft = () => {
    if (!literatureResult || literatureResult.allReferences.length === 0) return;
    const marker =
      lang === 'id'
        ? '### Kajian Literatur Pendukung: Penelitian Terbaru, Penelitian Terdahulu & Buku Rujukan'
        : '### Supporting Literature: Recent Studies, Prior Research & Academic Books';
    const litBlock = buildLocalLiteratureMarkdownSection(literatureResult, lang);
    const stripped = draftText.includes(marker)
      ? draftText.slice(0, draftText.indexOf(marker)).trimEnd()
      : draftText.trimEnd();
    persistDraft(`${stripped}\n\n${litBlock}\n`, existingReport?.generatedBy ?? 'local_template');
  };

  const buildReportAiInputs = (qual: QualitativeWorkspaceData) => {
    const documentsSummary = qual.documents
      .map((d) => {
        const qs = qual.quotations.filter((q) => q.documentId === d.id);
        const snippet = d.content.slice(0, 700).replace(/\s+/g, ' ');
        const attrSummary = Object.entries(d.attributes ?? {})
          .filter(([, v]) => Boolean(v && String(v).trim()))
          .map(([k, v]) => `${k}: ${v}`)
          .join(', ');
        return `- Dokumen "${d.title}" (${d.sourceType}, ${qs.length} kutipan terkode${
          attrSummary ? ` | Klasifikasi Kasus: ${attrSummary}` : ''
        }). Ringkasan isi: ${snippet}`;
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
        const classNote = g.classificationName ? ` [Dimensi: ${g.classificationName}]` : '';
        return `- Grup "${g.name}"${classNote} (${g.documentIds.length} dokumen): ${docNames || '-'}`;
      })
      .join('\n');

    const matrixSummary = buildCodeStatsSummaryForAi(qual);
    const memosSummary = qual.memos.map((m) => `### ${m.title}\n${m.content}`).join('\n\n');
    const quantAnalysesSummary = (project.analyses ?? [])
      .map((a) => `${a.title}: ${a.interpretationId}`)
      .join('\n');

    return {
      documentsSummary,
      documentGroupsSummary,
      wordCountSummary,
      matrixSummary,
      quotationsSummary,
      relationsSummary,
      memosSummary,
      quantAnalysesSummary,
    };
  };

  const handleGenerateWithGemini = async () => {
    setAiError(null);
    setAiLoading(true);
    setAiProgressPct(18);
    setAiProgressStage(
      lang === 'id'
        ? `Menyiapkan ringkasan korpus, matriks & statistik${studyProgram.trim() ? ` untuk Prodi ${studyProgram.trim()}` : ''}...`
        : 'Preparing corpus, matrices & stats summary...'
    );
    try {
      const qual = project.qualitative;
      const summaryInputs = buildReportAiInputs(qual);

      setAiProgressPct(52);
      setAiProgressStage(
        lang === 'id'
          ? `Menulis naskah BAB IV (${degreeLevel.toUpperCase()}) dengan ${AI_PROVIDER_META[aiProvider].shortName}...`
          : `Writing CHAPTER IV (${degreeLevel}) with ${AI_PROVIDER_META[aiProvider].shortName}...`
      );

      const data = (await invokeQualitativeGemini(
        {
          action: 'write_full_report',
          provider: aiProvider,
          studyTitle: project.manifest.name,
          researchFocus: project.manifest.description,
          studyProgram: studyProgram.trim() || undefined,
          researchAspects: researchAspects.length > 0 ? researchAspects : undefined,
          degreeLevel,
          includeRecentResearch,
          existingCodes: qual.codes.map((c) => (c.definition ? `${c.name} (${c.definition})` : c.name)),
          ...summaryInputs,
        },
        userGeminiKey
      )) as {
        reportMarkdown?: string;
        groundingSources?: { title: string; uri: string }[];
        literatureReferences?: AcademicReference[];
      };

      if (data.literatureReferences && data.literatureReferences.length > 0) {
        const refs = data.literatureReferences;
        setLiteratureResult({
          query: studyProgram.trim() || project.manifest.name,
          recentJournals: refs.filter((r) => r.sourceType !== 'book' && r.year >= 2021),
          priorStudies: refs.filter((r) => r.sourceType !== 'book' && r.year <= 2020),
          books: refs.filter((r) => r.sourceType === 'book'),
          allReferences: refs,
          fetchedAt: new Date().toISOString(),
        });
      }

      if (data.reportMarkdown) {
        setAiProgressPct(100);
        setAiProgressStage(lang === 'id' ? 'Naskah BAB IV selesai disusun!' : 'Chapter IV draft completed!');
        const withRefs = appendGroundingReferencesSection(
          data.reportMarkdown,
          data.groundingSources,
          data.literatureReferences,
          lang
        );
        const enriched = appendMissingEmpiricalSections(withRefs, project, lang);
        persistDraft(enriched, 'gemini_ai');
      }
    } catch (err) {
      const msg = (err as Error).message;
      if (/api key|quota|429|kunci/i.test(msg)) setShowKeyBox(true);
      setAiError(msg);
    } finally {
      setTimeout(() => {
        setAiLoading(false);
        setAiProgressPct(0);
        setAiProgressStage(null);
      }, 400);
    }
  };

  // Full Power AI: End-to-End 5-Stage Pipeline (Case Classification → Codebook → Coding → Network → Bab IV)
  const handleFullPowerAiBab4 = async () => {
    setAiError(null);
    setAiLoading(true);
    setAiProgressPct(6);
    setAiProgressStage(
      lang === 'id'
        ? 'Tahap 1/5: Mengklasifikasikan dokumen ke Case Classification & Grup Otomatis...'
        : 'Stage 1/5: Classifying documents into Cases & Groups...'
    );

    let workingQual: QualitativeWorkspaceData = {
      ...project.qualitative,
      studyProgram: studyProgram.trim() || undefined,
      degreeLevel,
      researchAspects: researchAspects.length > 0 ? researchAspects : undefined,
      documents: [...project.qualitative.documents],
      documentGroups: [...(project.qualitative.documentGroups ?? [])],
      codes: [...project.qualitative.codes],
      quotations: [...project.qualitative.quotations],
      relations: [...project.qualitative.relations],
      nodePositions: { ...(project.qualitative.nodePositions ?? {}) },
    };

    try {
      // Stage 1: Automatic Case Classification & Document Grouping (if docs lack classification or groups)
      const needsCaseClassification =
        workingQual.documents.length > 0 &&
        ((workingQual.documentGroups?.length ?? 0) === 0 ||
          workingQual.documents.some((d) => !d.attributes?.caseClassification?.trim()));

      if (needsCaseClassification) {
        let caseResult: AiCaseClassificationResult | null = null;
        try {
          caseResult = (await invokeQualitativeGemini(
            {
              action: 'classify_cases',
              provider: aiProvider,
              studyTitle: project.manifest.name,
              studyProgram: studyProgram.trim() || undefined,
              researchAspects: researchAspects.length > 0 ? researchAspects : undefined,
              degreeLevel,
              documentsForClassification: buildDocumentsForCaseClassification(workingQual.documents),
            },
            userGeminiKey,
            { maxAutoRetries: 3 }
          )) as AiCaseClassificationResult;
        } catch (err) {
          if (isAiAbortError(err)) throw err;
          // Graceful local heuristic fallback if Case Classification call hiccups or rate-limits
          caseResult = null;
        }

        const effectiveCaseResult =
          caseResult && (caseResult.cases?.length ?? 0) > 0
            ? caseResult
            : inferLocalCaseClassifications(workingQual);
        const appliedCases = applyAiCaseClassificationToQualitative(workingQual, effectiveCaseResult);
        workingQual = {
          ...appliedCases.nextQualitative,
          studyProgram: studyProgram.trim() || undefined,
          degreeLevel,
          researchAspects: researchAspects.length > 0 ? researchAspects : undefined,
        };
      }

      // Stage 2: Generate Codebook if empty
      if (workingQual.codes.length === 0) {
        setAiProgressPct(18);
        setAiProgressStage(
          lang === 'id'
            ? 'Tahap 2/5: Menyusun Codebook & kerangka aspek sesuai Program Studi...'
            : 'Stage 2/5: Designing Codebook & aspect framework...'
        );
        const docOverview = workingQual.documents
          .slice(0, 4)
          .map((d) => `${d.title}: ${d.content.slice(0, 350).replace(/\s+/g, ' ')}`)
          .join('\n');
        const cbData = (await invokeQualitativeGemini(
          {
            action: 'generate_codebook',
            provider: aiProvider,
            studyTitle: project.manifest.name,
            researchFocus: `${project.manifest.description}\n${docOverview}`.trim(),
            studyProgram: studyProgram.trim() || undefined,
            researchAspects: researchAspects.length > 0 ? researchAspects : undefined,
            degreeLevel,
          },
          userGeminiKey
        )) as {
          groups?: {
            groupName: string;
            color?: string;
            definition?: string;
            codes?: { name: string; definition?: string }[];
          }[];
        };

        const groups = cbData.groups ?? [];
        groups.forEach((grp, gIdx) => {
          const grpColor =
            grp.color && /^#[0-9a-fA-F]{6}$/.test(grp.color)
              ? grp.color
              : REPORT_CODE_PALETTE[gIdx % REPORT_CODE_PALETTE.length];
          const parent: QualCode = {
            id: `code_fp_${Date.now()}_${gIdx}`,
            name: grp.groupName,
            color: grpColor,
            parentId: null,
            definition: grp.definition,
          };
          workingQual.codes.push(parent);
          for (const ch of grp.codes ?? []) {
            if (!workingQual.codes.some((c) => c.name.toLowerCase() === ch.name.toLowerCase())) {
              workingQual.codes.push({
                id: `code_fpc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                name: ch.name,
                color: grpColor,
                parentId: parent.id,
                definition: ch.definition,
              });
            }
          }
        });
      }

      // Stage 3: Chunk-read & Auto-code documents against Codebook if quotations are sparse
      if (workingQual.documents.length > 0 && workingQual.quotations.length < 3 && workingQual.codes.length > 0) {
        const codebookDetails = workingQual.codes.map((c) => ({
          name: c.name,
          parentName: c.parentId
            ? workingQual.codes.find((p) => p.id === c.parentId)?.name
            : undefined,
          definition: c.definition ?? '',
        }));
        const codeNames = workingQual.codes.map((c) => c.name);
        const seenQuoteKeys = new Set<string>(
          workingQual.quotations.map((q) => `${q.documentId}::${q.exactText.trim().toLowerCase()}`)
        );

        for (let dIdx = 0; dIdx < workingQual.documents.length; dIdx++) {
          const doc = workingQual.documents[dIdx];
          const chunks = splitTranscriptIntoChunks(doc.content, 7500, 450);
          for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
            const frac = (dIdx + (cIdx + 0.5) / Math.max(1, chunks.length)) / workingQual.documents.length;
            setAiProgressPct(Math.round(30 + frac * 36));
            setAiProgressStage(
              lang === 'id'
                ? `Tahap 3/5: Membaca & mengkode Dokumen ${dIdx + 1}/${workingQual.documents.length}${chunks.length > 1 ? ` (Bagian ${cIdx + 1}/${chunks.length})` : ''}: ${doc.title}...`
                : `Stage 3/5: Reading & coding Document ${dIdx + 1}/${workingQual.documents.length}...`
            );

            if (dIdx > 0 || cIdx > 0) {
              await new Promise((r) => setTimeout(r, 350));
            }

            const sugData = (await invokeQualitativeGemini(
              {
                action: 'code_by_codebook',
                provider: aiProvider,
                transcriptText: chunks[cIdx],
                documentTitle: doc.title,
                chunkIndex: cIdx,
                totalChunks: chunks.length,
                existingCodes: codeNames,
                codebookDetails,
                studyProgram: studyProgram.trim() || undefined,
                degreeLevel,
              },
              userGeminiKey
            )) as {
              suggestions?: {
                codeName?: string;
                exactQuote?: string;
                rationale?: string;
              }[];
            };

            for (const s of sugData.suggestions ?? []) {
              if (!s.exactQuote?.trim()) continue;
              const matched = matchReportCodeEntry(s.codeName ?? '', workingQual.codes);
              if (!matched) continue;
              const span = findReportQuoteSpan(doc.content, s.exactQuote);
              if (!span.resolvedText.trim()) continue;
              const qKey = `${doc.id}::${span.resolvedText.trim().toLowerCase()}`;
              if (seenQuoteKeys.has(qKey)) continue;
              seenQuoteKeys.add(qKey);

              const newQuote: QualQuotation = {
                id: `q_fp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                documentId: doc.id,
                startOffset: span.startOffset,
                endOffset: span.endOffset,
                exactText: span.resolvedText,
                codeIds: [matched.id],
                comment: s.rationale?.trim() || undefined,
                createdAt: new Date().toISOString(),
              };
              workingQual.quotations.push(newQuote);
            }
          }
        }
      }

      // Stage 4: Build conceptual Network relations & layout if needed
      if (workingQual.codes.length >= 2 && workingQual.relations.length === 0) {
        setAiProgressPct(70);
        setAiProgressStage(
          lang === 'id'
            ? 'Tahap 4/5: Menyusun relasi kausal & peta konsep antar-kode...'
            : 'Stage 4/5: Building conceptual network relations...'
        );
        try {
          const quoteSamples = workingQual.quotations
            .slice(0, 25)
            .map((q) => {
              const names = q.codeIds
                .map((cid) => workingQual.codes.find((c) => c.id === cid)?.name ?? cid)
                .join(', ');
              return `[${names}] "${q.exactText.slice(0, 140)}"`;
            })
            .join('\n');
          const netData = (await invokeQualitativeGemini(
            {
              action: 'build_network',
              provider: aiProvider,
              studyTitle: project.manifest.name,
              researchFocus: project.manifest.description,
              studyProgram: studyProgram.trim() || undefined,
              researchAspects: researchAspects.length > 0 ? researchAspects : undefined,
              codebookDetails: workingQual.codes.map((c) => ({
                name: c.name,
                parentName: c.parentId
                  ? workingQual.codes.find((p) => p.id === c.parentId)?.name
                  : undefined,
                definition: c.definition ?? '',
              })),
              quotationsSummary: quoteSamples,
            },
            userGeminiKey,
            { maxAutoRetries: 3 }
          )) as {
            relations?: {
              sourceCodeName: string;
              targetCodeName: string;
              relation: string;
              strength?: string;
              rationale?: string;
            }[];
          };
          const addedRels: QualCodeRelation[] = [...workingQual.relations];
          for (const r of netData.relations ?? []) {
            const src = matchReportCodeEntry(r.sourceCodeName ?? '', workingQual.codes);
            const tgt = matchReportCodeEntry(r.targetCodeName ?? '', workingQual.codes);
            if (!src || !tgt || src.id === tgt.id) continue;
            const relT = normalizeReportAiRelType(r.relation);
            if (
              !addedRels.some(
                (ex) => ex.sourceCodeId === src.id && ex.targetCodeId === tgt.id && ex.relation === relT
              )
            ) {
              addedRels.push({
                id: `rel_fp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                sourceCodeId: src.id,
                targetCodeId: tgt.id,
                relation: relT,
                reason: r.rationale?.trim() || undefined,
                strength: r.strength === 'high' || r.strength === 'low' ? r.strength : 'medium',
              });
            }
          }
          workingQual.relations = addedRels;
        } catch (err) {
          if (isAiAbortError(err)) throw err;
          // Graceful fallback to local logic inference if AI network call hiccups
        }

        if (workingQual.relations.length === 0) {
          const focusTerms = [
            ...(studyProgram.trim() ? [studyProgram.trim()] : []),
            ...researchAspects,
          ];
          const localFallback = inferLocalCodeRelations(workingQual, {
            focusTerms,
            maxCrossRelations: 10,
            maxDegreePerCode: 3,
          });
          workingQual.relations = localFallback.relations;
        }
        workingQual.nodePositions = computeAutoNetworkLayout(workingQual.codes, workingQual.relations, {
          width: 1280,
          height: 820,
          paddingX: 120,
          paddingY: 70,
        });
      }

      // Persist generated Case Classifications, Document Groups, Codebook, Quotations & Network back to project
      onUpdateQualitative?.(workingQual);

      // Stage 5: Write full Academic BAB IV Manuscript tailored to Prodi & Aspek
      setAiProgressPct(85);
      setAiProgressStage(
        lang === 'id'
          ? `Tahap 5/5: Menulis Naskah Lengkap BAB IV (${degreeLevel.toUpperCase()})${studyProgram.trim() ? ` Prodi ${studyProgram.trim()}` : ''}...`
          : 'Stage 5/5: Writing full CHAPTER IV manuscript...'
      );

      const summaryInputs = buildReportAiInputs(workingQual);
      const reportData = (await invokeQualitativeGemini(
        {
          action: 'write_full_report',
          provider: aiProvider,
          studyTitle: project.manifest.name,
          researchFocus: project.manifest.description,
          studyProgram: studyProgram.trim() || undefined,
          researchAspects: researchAspects.length > 0 ? researchAspects : undefined,
          degreeLevel,
          includeRecentResearch,
          existingCodes: workingQual.codes.map((c) => (c.definition ? `${c.name} (${c.definition})` : c.name)),
          ...summaryInputs,
        },
        userGeminiKey
      )) as {
        reportMarkdown?: string;
        groundingSources?: { title: string; uri: string }[];
        literatureReferences?: AcademicReference[];
      };

      if (reportData.literatureReferences && reportData.literatureReferences.length > 0) {
        const refs = reportData.literatureReferences;
        setLiteratureResult({
          query: studyProgram.trim() || project.manifest.name,
          recentJournals: refs.filter((r) => r.sourceType !== 'book' && r.year >= 2021),
          priorStudies: refs.filter((r) => r.sourceType !== 'book' && r.year <= 2020),
          books: refs.filter((r) => r.sourceType === 'book'),
          allReferences: refs,
          fetchedAt: new Date().toISOString(),
        });
      }

      if (reportData.reportMarkdown) {
        setAiProgressPct(100);
        setAiProgressStage(
          lang === 'id'
            ? 'Full Power AI selesai: Kasus, Codebook, Koding, Network & Naskah BAB IV siap!'
            : 'Full Power AI completed!'
        );
        const withRefs = appendGroundingReferencesSection(
          reportData.reportMarkdown,
          reportData.groundingSources,
          reportData.literatureReferences,
          lang
        );
        const enriched = appendMissingEmpiricalSections(
          withRefs,
          { ...project, qualitative: workingQual },
          lang
        );
        persistDraft(enriched, 'gemini_ai');
      }
    } catch (err) {
      const msg = (err as Error).message;
      if (/api key|quota|429|kunci/i.test(msg)) setShowKeyBox(true);
      setAiError(msg);
    } finally {
      setTimeout(() => {
        setAiLoading(false);
        setAiProgressPct(0);
        setAiProgressStage(null);
      }, 450);
    }
  };

  const renderedNodes = useMemo(() => renderAcademicMarkdown(draftText), [draftText]);

  const visualData = useMemo(() => {
    const qual = project.qualitative;
    const wordStats = computeWordStats(qual, 10);
    const codeFreqs = computeCodeFrequencies(qual);
    const coOccurrence = computeCodeCoOccurrence(qual);
    const groupMatrix = computeCodeByGroupMatrix(qual);
    const docMatrix = computeCodeByDocumentMatrix(qual);

    // Keep report visual network crisp: cap to top 14 highest-signal relations if overcrowded
    const strengthScore = (s?: 'high' | 'medium' | 'low') => (s === 'high' ? 3 : s === 'low' ? 1 : 2);
    const sortedReportRelations =
      qual.relations.length > 14
        ? [...qual.relations]
            .sort((a, b) => {
              const scoreA = strengthScore(a.strength) + (a.relation === 'is_part_of' ? 0 : 2);
              const scoreB = strengthScore(b.strength) + (b.relation === 'is_part_of' ? 0 : 2);
              return scoreB - scoreA;
            })
            .slice(0, 14)
        : qual.relations;

    const linkedCodeIds = new Set<string>();
    for (const rel of sortedReportRelations) {
      linkedCodeIds.add(rel.sourceCodeId);
      linkedCodeIds.add(rel.targetCodeId);
    }
    const connectedCodes = qual.codes.filter((c) => linkedCodeIds.has(c.id));
    const isolatedCodesCount = Math.max(0, qual.codes.length - connectedCodes.length);
    const displayNetworkCodes =
      includeIsolatedInReportNet || connectedCodes.length === 0 ? qual.codes : connectedCodes;

    const targetW = 980;
    const targetH = Math.max(420, Math.min(720, 240 + displayNetworkCodes.length * 46));
    const autoPositions = computeAutoNetworkLayout(displayNetworkCodes, sortedReportRelations, {
      width: targetW,
      height: targetH,
      paddingX: 118,
      paddingY: 74,
    });

    const nodePositions: Record<string, { x: number; y: number }> = {};
    for (const c of displayNetworkCodes) {
      if (!reportNetworkAutoLayout && qual.nodePositions?.[c.id]) {
        nodePositions[c.id] = qual.nodePositions[c.id];
      } else {
        nodePositions[c.id] = autoPositions[c.id] ?? { x: targetW / 2, y: targetH / 2 };
      }
    }

    // Precompute canonical curved edges and exact pill labels so viewBox encloses 100% of shapes
    const pairCounts = new Map<string, number>();
    const clipBorder = (
      from: { x: number; y: number },
      toward: { x: number; y: number },
      pad: number
    ) => {
      const vx = toward.x - from.x;
      const vy = toward.y - from.y;
      const hw = 88 + pad;
      const hh = 24 + pad;
      const sx = vx !== 0 ? hw / Math.abs(vx) : Infinity;
      const sy = vy !== 0 ? hh / Math.abs(vy) : Infinity;
      const t = Math.min(1, Math.min(sx, sy));
      return { x: from.x + vx * t, y: from.y + vy * t };
    };

    const networkEdges = sortedReportRelations
      .map((rel, rIdx) => {
        const srcPos = nodePositions[rel.sourceCodeId];
        const tgtPos = nodePositions[rel.targetCodeId];
        if (!srcPos || !tgtPos) return null;

        const pairKey = [rel.sourceCodeId, rel.targetCodeId].sort().join('__');
        const occ = pairCounts.get(pairKey) ?? 0;
        pairCounts.set(pairKey, occ + 1);

        // Canonical perpendicular direction based on sorted endpoints so A->B and B->A always arch oppositely
        const [aId, bId] =
          rel.sourceCodeId < rel.targetCodeId
            ? [rel.sourceCodeId, rel.targetCodeId]
            : [rel.targetCodeId, rel.sourceCodeId];
        const pa = nodePositions[aId];
        const pb = nodePositions[bId];
        const cdx = pb.x - pa.x;
        const cdy = pb.y - pa.y;
        const cdist = Math.max(1, Math.hypot(cdx, cdy));
        const cnx = -cdy / cdist;
        const cny = cdx / cdist;

        const dx = tgtPos.x - srcPos.x;
        const dy = tgtPos.y - srcPos.y;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const isTightHorizontal = Math.abs(dy) < 38 && dist < 320;
        let cx: number;
        let cy: number;
        if (isTightHorizontal) {
          const midY = (srcPos.y + tgtPos.y) / 2;
          const archSign = occ % 2 === 0 ? -1 : 1;
          const archDist = 74 + Math.floor(occ / 2) * 26;
          cx = (srcPos.x + tgtPos.x) / 2;
          cy = midY + archSign * archDist;
        } else {
          const sideSign = occ > 0 ? (occ % 2 === 0 ? 1 : -1) : rIdx % 2 === 0 ? 1 : -1;
          const bend = sideSign * (occ > 0 ? 34 + Math.floor(occ / 2) * 24 : Math.min(34, dist * 0.14));
          cx = (srcPos.x + tgtPos.x) / 2 + cnx * bend;
          cy = (srcPos.y + tgtPos.y) / 2 + cny * bend;
        }

        const sPt = clipBorder(srcPos, { x: cx, y: cy }, 2);
        const ePt = clipBorder(tgtPos, { x: cx, y: cy }, 6);
        const lx = 0.25 * sPt.x + 0.5 * cx + 0.25 * ePt.x;
        const ly = 0.25 * sPt.y + 0.5 * cy + 0.25 * ePt.y;
        const meta = REPORT_RELATION_META[rel.relation] ?? REPORT_RELATION_META.associated_with;
        const relLabel = lang === 'id' ? meta.id : meta.en;
        const pillW = Math.max(88, Math.round(relLabel.length * 6.0 + 18));
        const strokeWidth = rel.strength === 'high' ? 2.6 : rel.strength === 'low' ? 1.5 : 2;

        return { rel, sPt, ePt, cx, cy, lx, ly, meta, relLabel, pillW, strokeWidth };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    let vbX = 0;
    let vbY = 0;
    let vbW = targetW;
    let vbH = targetH;
    if (displayNetworkCodes.length > 0) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const c of displayNetworkCodes) {
        const pt = nodePositions[c.id];
        if (!pt) continue;
        minX = Math.min(minX, pt.x - 96);
        maxX = Math.max(maxX, pt.x + 96);
        minY = Math.min(minY, pt.y - 30);
        maxY = Math.max(maxY, pt.y + 30);
      }
      for (const ed of networkEdges) {
        minX = Math.min(minX, ed.cx - 24, ed.lx - ed.pillW / 2 - 12);
        maxX = Math.max(maxX, ed.cx + 24, ed.lx + ed.pillW / 2 + 12);
        minY = Math.min(minY, ed.cy - 20, ed.ly - 18);
        maxY = Math.max(maxY, ed.cy + 20, ed.ly + 18);
      }
      if (Number.isFinite(minX)) {
        const margin = 32;
        vbX = Math.floor(minX - margin);
        vbY = Math.floor(minY - margin);
        vbW = Math.max(520, Math.ceil(maxX - minX + margin * 2));
        vbH = Math.max(300, Math.ceil(maxY - minY + margin * 2));
      }
    }

    const maxWordCount = Math.max(1, wordStats.items[0]?.count ?? 1);
    const maxCodeCount = Math.max(1, codeFreqs[0]?.count ?? 1);
    const totalCodeTags = codeFreqs.reduce((acc, f) => acc + f.count, 0);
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
    const maxDocCell = Math.max(
      1,
      ...docMatrix.rows.flatMap((r) => r.countsByDoc)
    );
    const hasVisual =
      wordStats.items.length > 0 ||
      codeFreqs.length > 0 ||
      qual.relations.length > 0 ||
      groupMatrix.groups.length > 0 ||
      (docMatrix.documents.length > 0 && docMatrix.rows.length > 0);
    return {
      wordStats,
      codeFreqs,
      totalCodeTags,
      coOccurrence,
      groupMatrix,
      docMatrix,
      displayNetworkCodes,
      isolatedCodesCount,
      nodePositions,
      networkEdges,
      networkBounds: { vbX, vbY, vbW, vbH },
      networkViewBox: `${vbX} ${vbY} ${vbW} ${vbH}`,
      maxWordCount,
      maxCodeCount,
      maxCoOffDiag,
      maxGroupCell,
      maxDocCell,
      hasVisual,
    };
  }, [project.qualitative, lang, reportNetworkAutoLayout, includeIsolatedInReportNet]);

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
    if (docxExporting) return;
    setDocxExporting(true);
    try {
      const completeMarkdown = appendMissingEmpiricalSections(draftText, project, lang);
      const degreeLabel =
        degreeLevel === 'skripsi'
          ? 'Skripsi (S1)'
          : degreeLevel === 'tesis'
            ? 'Tesis (S2)'
            : 'Disertasi (S3)';
      const subtitle = studyProgram.trim()
        ? `${degreeLabel} · Program Studi ${studyProgram.trim()}`
        : degreeLabel;
      const metadataLine = `${project.qualitative.documents.length} dokumen · ${project.qualitative.codes.length} code · ${project.qualitative.quotations.length} kutipan · ${project.qualitative.relations.length} relasi network · ${new Date().toLocaleDateString('id-ID')} · nothing. by nad`;

      const embeddedImages: DocxEmbeddedImage[] = [];

      if (visualData.wordStats.items.length > 0) {
        const wordChartPng = await renderHorizontalBarChartPng(
          lang === 'id' ? 'Grafik Word Count (Top 10 Kata Dominan)' : 'Top 10 Word Count Chart',
          `${visualData.wordStats.totalTokens} total kata · ${visualData.wordStats.uniqueTokens} kata unik`,
          visualData.wordStats.items.map((w, idx) => ({
            label: w.word,
            value: w.count,
            valueLabel: `${w.count} (${w.percentage.toFixed(1)}%)`,
            color: idx < 3 ? '#0F766E' : '#F59E0B',
          }))
        );
        if (wordChartPng) {
          embeddedImages.push({
            id: 'word_count_chart',
            title: lang === 'id' ? 'Gambar 1. Grafik Word Count (Top 10)' : 'Figure 1. Word Count Chart',
            pngBytes: wordChartPng.pngBytes,
            widthPx: wordChartPng.widthPx,
            heightPx: wordChartPng.heightPx,
            caption: `Total kata dianalisis: ${visualData.wordStats.totalTokens} kata (${visualData.wordStats.uniqueTokens} kosakata unik).`,
          });
        }
      }

      if (visualData.codeFreqs.length > 0) {
        const codeChartPng = await renderHorizontalBarChartPng(
          lang === 'id' ? 'Grafik Frekuensi Codebook' : 'Codebook Frequency Chart',
          `${project.qualitative.codes.length} kode aktif · ${project.qualitative.quotations.length} kutipan terverifikasi`,
          visualData.codeFreqs.slice(0, 10).map(({ code, count }) => ({
            label: code.name,
            value: count,
            valueLabel: `${count} kutipan`,
            color: code.color || '#0F766E',
          }))
        );
        if (codeChartPng) {
          embeddedImages.push({
            id: 'code_freq_chart',
            title:
              lang === 'id'
                ? `Gambar ${embeddedImages.length + 1}. Grafik Frekuensi Codebook`
                : `Figure ${embeddedImages.length + 1}. Codebook Frequency Chart`,
            pngBytes: codeChartPng.pngBytes,
            widthPx: codeChartPng.widthPx,
            heightPx: codeChartPng.heightPx,
            caption: `Distribusi kemunculan kode tematik pada korpus penelitian (${project.qualitative.quotations.length} segmen kutipan).`,
          });
        }
      }

      const networkSvg = document.getElementById('report-network-svg');
      if (networkSvg instanceof SVGSVGElement) {
        const networkPng = await renderSvgElementToPng(networkSvg);
        if (networkPng) {
          embeddedImages.push({
            id: 'conceptual_network',
            title:
              lang === 'id'
                ? `Gambar ${embeddedImages.length + 1}. Peta Visual & Logika Hubungan Antar-Kode`
                : `Figure ${embeddedImages.length + 1}. Conceptual Network Diagram`,
            pngBytes: networkPng.pngBytes,
            widthPx: networkPng.widthPx,
            heightPx: networkPng.heightPx,
            caption: `Jaringan konseptual (${visualData.displayNetworkCodes.length} node, ${project.qualitative.relations.length} relasi logis).`,
          });
        }
      }

      const bytes = await exportResearchReportToDocxBytes(project.manifest.name, completeMarkdown, {
        subtitle,
        metadataLine,
        embeddedImages,
      });
      const slug = project.manifest.name.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'laporan';
      triggerBlobDownload(
        bytes,
        `${slug}_naskah_penelitian.docx`,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
    } finally {
      setDocxExporting(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#FBFBF9] dark:bg-[#0F172A] print:block print:h-auto print:min-h-0 print:max-h-none print:overflow-visible print:bg-white">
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
            data-testid="btn-rebuild-local-bab4"
            onClick={handleRebuildLocal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59] whitespace-nowrap"
          >
            <Wand2 className="w-3.5 h-3.5 shrink-0" />
            <span>{lang === 'id' ? 'Susun Bab IV dari Data' : 'Compile Chapter IV'}</span>
          </button>

          <button
            type="button"
            disabled={aiLoading}
            onClick={handleGenerateWithGemini}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 hover:bg-amber-100/80 disabled:opacity-50 whitespace-nowrap"
          >
            <AiProviderIcon provider={aiProvider} className="w-3.5 h-3.5 shrink-0" />
            <span>
              {aiLoading
                ? lang === 'id'
                  ? 'Memproses AI...'
                  : 'Running AI...'
                : lang === 'id'
                  ? `Tulis Bab IV (${AI_PROVIDER_META[aiProvider].shortName})`
                  : `Write Ch. IV (${AI_PROVIDER_META[aiProvider].shortName})`}
            </span>
          </button>

          <button
            type="button"
            data-testid="btn-full-power-ai"
            disabled={aiLoading}
            onClick={handleFullPowerAiBab4}
            title={
              lang === 'id'
                ? 'Otomatis klasifikasi Kasus & Grup Dokumen, susun Codebook, baca & kode dokumen, bangun Network, lalu tulis Bab IV sesuai Prodi & Aspek'
                : 'Auto-classify Cases & Groups, generate Codebook, code docs, build Network, and write Chapter IV'
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-[#0F766E] to-[#115E59] text-white shadow-xs hover:brightness-110 disabled:opacity-50 whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>{lang === 'id' ? 'Full Power AI (Otomatis → Bab IV)' : 'Full Power AI → Ch. IV'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAcademicConfig((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap ${
              showAcademicConfig
                ? 'border-teal-300 dark:border-teal-700 bg-teal-50/70 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-300'
                : 'border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span>{lang === 'id' ? 'Prodi & Aspek' : 'Program & Aspects'}</span>
          </button>

          <button
            type="button"
            data-testid="btn-report-api-provider"
            onClick={() => setShowKeyBox((v) => !v)}
            title={
              userGeminiKey.trim()
                ? `API Key ${AI_PROVIDER_META[aiProvider].shortName} pribadi aktif di sesi ini`
                : `API Key ${AI_PROVIDER_META[aiProvider].shortName} belum diisi (klik untuk mengatur)`
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap transition-colors ${
              showKeyBox
                ? 'border-[#0F766E] bg-teal-50/80 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-300'
                : 'border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            <AiProviderIcon provider={aiProvider} className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">API: {AI_PROVIDER_META[aiProvider].shortName}</span>
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                userGeminiKey.trim() ? 'bg-emerald-500' : 'bg-amber-400'
              }`}
            />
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
            disabled={docxExporting}
            onClick={handleDownloadDocx}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{docxExporting ? 'Menyiapkan...' : 'DOCX'}</span>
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

      {/* Konfigurasi Akademik Bab IV: Jenjang, Prodi & Aspek Penelitian */}
      {showAcademicConfig && (
        <div
          data-testid="report-academic-config"
          className="px-4 py-2.5 bg-stone-50/90 dark:bg-slate-900/90 border-b border-stone-200 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs print:hidden"
        >
          <div className="flex items-center gap-1.5">
            <GraduationCap className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 shrink-0" />
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              {lang === 'id' ? 'Format:' : 'Level:'}
            </span>
            <div className="inline-flex rounded-md border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-0.5">
              {(
                [
                  { id: 'skripsi', label: 'Skripsi (S1)' },
                  { id: 'tesis', label: 'Tesis (S2)' },
                  { id: 'disertasi', label: 'Disertasi (S3)' },
                ] as const
              ).map((lvl) => (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => {
                    setDegreeLevel(lvl.id);
                    syncAcademicProfile(lvl.id, studyProgram, researchAspects);
                  }}
                  className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                    degreeLevel === lvl.id
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {lvl.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <label
              htmlFor="report-prodi-input"
              className="font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
            >
              {lang === 'id' ? 'Program Studi:' : 'Study Program:'}
            </label>
            <input
              id="report-prodi-input"
              data-testid="report-prodi-input"
              type="text"
              value={studyProgram}
              onChange={(e) => setStudyProgram(e.target.value)}
              onBlur={() => syncAcademicProfile(degreeLevel, studyProgram, researchAspects)}
              placeholder={
                lang === 'id'
                  ? 'Contoh: Psikologi / Kesehatan Masyarakat / Komunikasi'
                  : 'e.g., Psychology / Public Health / Communication'
              }
              className="w-56 sm:w-64 rounded-md border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          <button
            type="button"
            data-testid="toggle-recent-research"
            onClick={() => setIncludeRecentResearch((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
              includeRecentResearch
                ? 'border-[#0F766E] bg-teal-50 dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-300'
                : 'border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-500 dark:text-slate-400'
            }`}
            title={
              lang === 'id'
                ? 'Otomatis telusuri jurnal terbaru (2021–2026), penelitian sebelumnya, dan buku rujukan dari internet (OpenAlex, Crossref & Search Grounding)'
                : 'Automatically fetch recent journals (2021–2026), prior studies, and books from the web'
            }
          >
            <Globe className="w-3.5 h-3.5 shrink-0" />
            <span>
              {lang === 'id'
                ? includeRecentResearch
                  ? 'Penelitian Terbaru: Aktif'
                  : 'Penelitian Terbaru: Nonaktif'
                : includeRecentResearch
                  ? 'Recent Research: On'
                  : 'Recent Research: Off'}
            </span>
          </button>

          <button
            type="button"
            data-testid="btn-fetch-literature"
            disabled={litLoading}
            onClick={() => handleSearchLiveLiterature(false)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold hover:bg-indigo-100/80 disabled:opacity-50 whitespace-nowrap shrink-0"
            title={
              lang === 'id'
                ? 'Cari langsung jurnal terbaru, penelitian terdahulu terkait & buku rujukan di internet'
                : 'Search live recent journals, prior studies & reference books online'
            }
          >
            {litLoading ? (
              <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>
              {litLoading
                ? lang === 'id'
                  ? 'Mencari Literatur...'
                  : 'Searching...'
                : lang === 'id'
                  ? `Cari Jurnal & Buku${literatureResult ? ` (${literatureResult.allReferences.length})` : ''}`
                  : `Find Journals & Books${literatureResult ? ` (${literatureResult.allReferences.length})` : ''}`}
            </span>
          </button>

          <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-[240px]">
            <span className="font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
              {lang === 'id' ? 'Aspek Penelitian:' : 'Research Aspects:'}
            </span>
            {researchAspects.map((asp) => (
              <span
                key={asp}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-[11px] font-medium text-[#0F766E] dark:text-teal-300"
              >
                <span>{asp}</span>
                <button
                  type="button"
                  onClick={() => {
                    const next = researchAspects.filter((x) => x !== asp);
                    setResearchAspects(next);
                    syncAcademicProfile(degreeLevel, studyProgram, next);
                  }}
                  className="hover:text-red-600"
                  aria-label={`Hapus aspek ${asp}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            <div className="inline-flex items-center gap-1">
              <input
                type="text"
                data-testid="report-aspect-input"
                value={aspectInput}
                onChange={(e) => setAspectInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddAspect();
                  }
                }}
                placeholder={lang === 'id' ? 'Tambah aspek (Enter)...' : 'Add aspect (Enter)...'}
                className="w-40 rounded-md border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0F766E]"
              />
              <button
                type="button"
                data-testid="btn-add-aspect"
                onClick={handleAddAspect}
                className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-700 whitespace-nowrap"
              >
                <Plus className="w-3 h-3" />
                <span>Tambah</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Optional BYOK Provider & Key bar */}
      {showKeyBox && (
        <div className="px-4 py-3 bg-white dark:bg-slate-900 border-b border-stone-200 dark:border-slate-800 print:hidden">
          <div className="max-w-3xl">
            <AiProviderSelector
              provider={aiProvider}
              apiKey={userGeminiKey}
              onChangeProvider={handleChangeAiProvider}
              onChangeApiKey={handleSaveGeminiKey}
              onClose={() => setShowKeyBox(false)}
              compact
              lang={lang}
            />
          </div>
        </div>
      )}

      {/* Live AI Progress Bar */}
      {aiLoading && (
        <div
          data-testid="report-ai-progress"
          className="px-4 py-2.5 bg-teal-50/90 dark:bg-teal-950/40 border-b border-teal-200 dark:border-teal-800 space-y-1.5 print:hidden"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-[#0F766E] dark:text-teal-300">
              <span className="w-2 h-2 rounded-full bg-[#0F766E] dark:bg-teal-400 animate-ping" />
              <span>{aiProgressStage ?? (lang === 'id' ? `${AI_PROVIDER_META[aiProvider].shortName} sedang bekerja...` : `${AI_PROVIDER_META[aiProvider].shortName} running...`)}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono font-bold text-[#0F766E] dark:text-teal-300 tabular-nums">
                {aiProgressPct}%
              </span>
              <button
                type="button"
                onClick={() => abortActiveAiRetries()}
                className="px-2 py-0.5 rounded bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-300 text-[11px] font-semibold hover:bg-red-200"
              >
                {lang === 'id' ? 'Hentikan' : 'Stop'}
              </button>
            </div>
          </div>
          {aiRetryStatus?.active && (
            <div className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
              {lang === 'id'
                ? `Server ${AI_PROVIDER_META[aiRetryStatus.provider].shortName} sibuk — auto-reload percobaan ke-${aiRetryStatus.attempt} dalam ${(aiRetryStatus.waitMs / 1000).toFixed(1)} dtk...`
                : `${AI_PROVIDER_META[aiRetryStatus.provider].shortName} server busy — auto-retrying attempt #${aiRetryStatus.attempt} in ${(aiRetryStatus.waitMs / 1000).toFixed(1)}s...`}
            </div>
          )}
          <div className="h-2 w-full rounded-full bg-teal-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#0F766E] to-[#F59E0B] transition-all duration-300"
              style={{ width: `${Math.max(4, aiProgressPct)}%` }}
            />
          </div>
        </div>
      )}

      {aiError && (
        <div className="px-4 py-2 bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 print:hidden">
          {aiError}
        </div>
      )}

      {/* Live Scholarly Literature Drawer (Recent Journals 2021-2026, Prior Studies & Books) */}
      {showLiteraturePanel && literatureResult && (
        <div
          data-testid="report-literature-panel"
          className="px-4 py-3 bg-indigo-50/50 dark:bg-slate-900 border-b border-indigo-200/80 dark:border-slate-800 space-y-2.5 max-h-72 overflow-y-auto print:hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Library className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span className="font-bold text-slate-900 dark:text-white">
                {lang === 'id'
                  ? `Referensi Jurnal & Buku Terverifikasi (${literatureResult.allReferences.length})`
                  : `Verified Journal & Book References (${literatureResult.allReferences.length})`}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {literatureResult.recentJournals.length} terbaru (2021–2026) ·{' '}
                {literatureResult.priorStudies.length} terdahulu · {literatureResult.books.length} buku
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {literatureResult.allReferences.length > 0 && (
                <button
                  type="button"
                  data-testid="btn-insert-literature"
                  onClick={handleInsertLiteratureToDraft}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0F766E] text-white text-[11px] font-semibold hover:bg-[#115E59]"
                >
                  <Plus className="w-3 h-3" />
                  <span>{lang === 'id' ? 'Sisipkan ke Bab IV' : 'Insert to Chapter IV'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowLiteraturePanel(false)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-stone-200/60 dark:hover:bg-slate-800"
                aria-label="Tutup panel literatur"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {literatureResult.allReferences.length === 0 ? (
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {lang === 'id'
                ? 'Belum ada referensi yang cocok. Isi Judul Penelitian, Program Studi, atau Aspek Penelitian terlebih dahulu lalu klik Cari Jurnal & Buku lagi.'
                : 'No matching references found yet. Fill in Study Title, Study Program, or Aspects and try again.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {literatureResult.allReferences.map((ref) => {
                const badgeText =
                  ref.sourceType === 'book'
                    ? 'Buku Rujukan'
                    : ref.year >= 2021
                      ? `Terbaru ${ref.year}`
                      : `Terdahulu ${ref.year}`;
                const badgeClass =
                  ref.sourceType === 'book'
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    : ref.year >= 2021
                      ? 'bg-teal-100 text-[#0F766E] dark:bg-teal-950/60 dark:text-teal-300'
                      : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
                return (
                  <div
                    key={ref.id}
                    className="rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950/80 p-2.5 text-[11px] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${badgeClass}`}>
                        {badgeText}
                      </span>
                      <a
                        href={ref.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#0F766E] dark:text-teal-400 hover:underline"
                      >
                        <span>{ref.doi ? 'DOI' : 'Buka'}</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    </div>
                    <div className="font-semibold text-slate-900 dark:text-white leading-snug">
                      {ref.title}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {ref.authors.slice(0, 3).join(', ')} ({ref.year}) · {ref.venue}
                    </div>
                    {ref.abstractSnippet && (
                      <p className="text-[10px] text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                        {ref.abstractSnippet}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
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
      <div className="flex-1 min-h-0 flex overflow-hidden print:block print:h-auto print:min-h-0 print:max-h-none print:overflow-visible">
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

        <div
          className={`${
            viewMode === 'edit' ? 'hidden print:block' : viewMode === 'split' ? 'w-1/2' : 'w-full'
          } flex-1 min-h-0 overflow-y-auto p-6 sm:p-8 print:block print:w-full print:h-auto print:min-h-0 print:max-h-none print:p-0 print:overflow-visible`}
        >
          <article
            data-testid="report-academic-preview"
            className="report-print-paper max-w-3xl mx-auto rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-8 sm:p-10 shadow-xs print:max-w-none print:w-full print:p-0 print:shadow-none print:border-0 print:rounded-none print:bg-white"
          >
            {/* Print-only Formal Academic Header */}
            <header className="hidden print:block mb-6 pb-4 border-b-2 border-slate-900">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-widest text-teal-800 mb-1.5">
                <span>
                  {degreeLevel === 'skripsi'
                    ? 'Skripsi (S1)'
                    : degreeLevel === 'tesis'
                      ? 'Tesis (S2)'
                      : 'Disertasi (S3)'}
                  {studyProgram.trim() ? ` · Program Studi ${studyProgram.trim()}` : ''}
                </span>
                <span>nothing. by nad</span>
              </div>
              <h1 className="font-display text-xl font-bold text-slate-900 leading-snug">
                {project.manifest.name}
              </h1>
              <p className="text-[11px] text-slate-600 mt-1 tabular-nums">
                {project.qualitative.documents.length} dokumen · {project.qualitative.codes.length} code ·{' '}
                {project.qualitative.quotations.length} kutipan · {project.qualitative.relations.length} relasi network ·{' '}
                {new Date().toLocaleDateString('id-ID')}
              </p>
            </header>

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
                      <motion.div
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.28 }}
                        data-testid="report-wordcount-chart"
                        className="report-visual-card rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50/70 dark:bg-slate-950/60 p-4"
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
                                  <motion.div
                                    initial={{ width: 0 }}
                                    animate={{ width: `${widthPct}%` }}
                                    transition={{ duration: 0.42, delay: idx * 0.03 }}
                                    className="h-full rounded-full"
                                    style={{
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
                      </motion.div>
                    )}

                    {visualData.codeFreqs.length > 0 && (
                      <motion.div
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.28, delay: 0.05 }}
                        data-testid="report-code-freq-chart"
                        className="report-visual-card rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50/70 dark:bg-slate-950/60 p-4 flex flex-col justify-between gap-3"
                      >
                        <div>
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
                            {visualData.codeFreqs.slice(0, 10).map(({ code, count }, idx) => {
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
                                    <motion.div
                                      initial={{ width: 0 }}
                                      animate={{ width: `${widthPct}%` }}
                                      transition={{ duration: 0.42, delay: idx * 0.03 }}
                                      className="h-full rounded-full"
                                      style={{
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

                        {visualData.totalCodeTags > 0 && (
                          <div className="pt-2.5 border-t border-stone-200/80 dark:border-slate-800">
                            <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                              {lang === 'id' ? 'Diagram Proporsi Tema (%)' : 'Theme Proportion Bar (%)'}
                            </div>
                            <div className="h-3 w-full rounded-full overflow-hidden flex bg-stone-200 dark:bg-slate-800">
                              {visualData.codeFreqs
                                .filter((f) => f.count > 0)
                                .slice(0, 8)
                                .map(({ code, count }) => {
                                  const pct = (count / visualData.totalCodeTags) * 100;
                                  return (
                                    <div
                                      key={code.id}
                                      title={`${code.name}: ${count}x (${pct.toFixed(1)}%)`}
                                      style={{
                                        width: `${pct}%`,
                                        backgroundColor: code.color,
                                      }}
                                      className="h-full border-r border-white/40 last:border-r-0"
                                    />
                                  );
                                })}
                            </div>
                          </div>
                        )}
                      </motion.div>
                    )}
                  </div>

                  {/* 2. Heatmap Matrices (Group, Document & Co-Occurrence) */}
                  {visualData.groupMatrix.groups.length > 0 && visualData.groupMatrix.rows.length > 0 && (
                    <div
                      data-testid="report-group-matrix-heatmap"
                      className="report-visual-card rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950/60 p-4"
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

                  {visualData.docMatrix.documents.length > 0 && visualData.docMatrix.rows.length > 0 && (
                    <div
                      data-testid="report-doc-matrix-heatmap"
                      className="report-visual-card rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950/60 p-4"
                    >
                      <div className="flex items-center gap-1.5 mb-3">
                        <Table2 className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
                        <h3 className="font-display text-xs font-bold text-slate-900 dark:text-white">
                          {lang === 'id'
                            ? 'Heatmap Matriks Kode × Dokumen'
                            : 'Code × Document Matrix Heatmap'}
                        </h3>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-[11px] border-collapse">
                          <thead>
                            <tr className="border-b border-stone-200 dark:border-slate-700">
                              <th className="py-1.5 px-2.5 text-left font-bold text-slate-700 dark:text-slate-200">
                                Kode
                              </th>
                              {visualData.docMatrix.documents.slice(0, 6).map((doc) => (
                                <th
                                  key={doc.id}
                                  className="py-1.5 px-2.5 text-center font-bold text-slate-700 dark:text-slate-200 max-w-[120px] truncate"
                                  title={doc.title}
                                >
                                  {doc.title}
                                </th>
                              ))}
                              <th className="py-1.5 px-2.5 text-center font-bold text-slate-500">Total</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                            {visualData.docMatrix.rows.map((row) => (
                              <tr key={row.code.id}>
                                <td className="py-1.5 px-2.5 font-medium text-slate-800 dark:text-slate-200">
                                  {row.code.name}
                                </td>
                                {visualData.docMatrix.documents.slice(0, 6).map((doc, dIdx) => {
                                  const cnt = row.countsByDoc[dIdx] ?? 0;
                                  const intensity = cnt / visualData.maxDocCell;
                                  return (
                                    <td
                                      key={doc.id}
                                      className="py-1.5 px-2.5 text-center tabular-nums font-semibold rounded-xs"
                                      style={{
                                        backgroundColor:
                                          cnt > 0
                                            ? `rgba(15, 118, 110, ${0.1 + intensity * 0.42})`
                                            : undefined,
                                        color: intensity > 0.65 ? '#ffffff' : undefined,
                                      }}
                                    >
                                      {cnt}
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
                      className="report-visual-card rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950/60 p-4"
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
                      className="report-visual-card rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50/70 dark:bg-slate-950/60 p-4 space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Network className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
                          <h3 className="font-display text-xs font-bold text-slate-900 dark:text-white">
                            {lang === 'id'
                              ? 'Peta Visual & Logika Hubungan Antar-Kode (Network)'
                              : 'Conceptual Network Map & Relations'}
                          </h3>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] print:hidden">
                          {visualData.isolatedCodesCount > 0 && (
                            <button
                              type="button"
                              onClick={() => setIncludeIsolatedInReportNet((v) => !v)}
                              className="px-2 py-0.5 rounded border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-stone-100"
                            >
                              {includeIsolatedInReportNet
                                ? 'Hanya Node Berelasi'
                                : `+ ${visualData.isolatedCodesCount} Kode Lain`}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setReportNetworkAutoLayout((v) => !v)}
                            className="px-2 py-0.5 rounded border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 text-[#0F766E] dark:text-teal-300 font-semibold hover:bg-teal-50"
                          >
                            {reportNetworkAutoLayout ? 'Tata Letak: Rapi Otomatis' : 'Tata Letak: Sesuai Kanvas'}
                          </button>
                          <span className="text-slate-500 tabular-nums pl-1">
                            {project.qualitative.relations.length} relasi
                          </span>
                        </div>
                      </div>

                      <div className="w-full rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden p-3">
                        <svg
                          id="report-network-svg"
                          viewBox={visualData.networkViewBox}
                          preserveAspectRatio="xMidYMid meet"
                          style={{
                            aspectRatio: `${visualData.networkBounds.vbW} / ${visualData.networkBounds.vbH}`,
                          }}
                          className="w-full max-h-[520px] block mx-auto"
                        >
                          <defs>
                            <pattern id="repDotGrid" width="24" height="24" patternUnits="userSpaceOnUse">
                              <circle cx="2" cy="2" r="1" fill="#CBD5E1" opacity="0.45" />
                            </pattern>
                            {Object.entries(REPORT_RELATION_META).map(([k, meta]) => (
                              <marker
                                key={k}
                                id={`rep-arrow-${k}`}
                                viewBox="0 0 10 10"
                                refX="8"
                                refY="5"
                                markerWidth="6"
                                markerHeight="6"
                                orient="auto"
                              >
                                <path d="M 0 1 L 9 5 L 0 9 z" fill={meta.color} />
                              </marker>
                            ))}
                          </defs>
                          <rect
                            x={visualData.networkBounds.vbX}
                            y={visualData.networkBounds.vbY}
                            width={visualData.networkBounds.vbW}
                            height={visualData.networkBounds.vbH}
                            fill="url(#repDotGrid)"
                          />
                          {visualData.networkEdges.map((ed) => (
                            <g key={ed.rel.id}>
                              <path
                                d={`M ${ed.sPt.x.toFixed(1)} ${ed.sPt.y.toFixed(1)} Q ${ed.cx.toFixed(1)} ${ed.cy.toFixed(1)} ${ed.ePt.x.toFixed(1)} ${ed.ePt.y.toFixed(1)}`}
                                fill="none"
                                stroke={ed.meta.color}
                                strokeWidth={ed.strokeWidth}
                                strokeDasharray={ed.rel.relation === 'associated_with' ? '5 3' : undefined}
                                markerEnd={`url(#rep-arrow-${ed.rel.relation})`}
                                opacity={0.9}
                              />
                              <rect
                                x={ed.lx - ed.pillW / 2}
                                y={ed.ly - 10}
                                width={ed.pillW}
                                height={20}
                                rx={5}
                                fill="#ffffff"
                                stroke={ed.meta.color}
                                strokeWidth={1.1}
                              />
                              <text
                                x={ed.lx}
                                y={ed.ly + 3.5}
                                textAnchor="middle"
                                fontSize={9.5}
                                fontWeight={700}
                                fill={ed.meta.color}
                              >
                                {ed.relLabel}
                              </text>
                            </g>
                          ))}
                          {visualData.displayNetworkCodes.map((code) => {
                            const pos = visualData.nodePositions[code.id];
                            if (!pos) return null;
                            const freq =
                              visualData.codeFreqs.find((f) => f.code.id === code.id)?.count ?? 0;
                            const words = code.name.trim().split(/\s+/);
                            let line1 = code.name;
                            let line2 = '';
                            if (code.name.length > 18 && words.length > 1) {
                              let acc = '';
                              for (let wi = 0; wi < words.length; wi++) {
                                const next = acc ? `${acc} ${words[wi]}` : words[wi];
                                if (next.length <= 18 || !acc) acc = next;
                                else {
                                  line2 = words.slice(wi).join(' ');
                                  break;
                                }
                              }
                              line1 = acc;
                              if (line2.length > 18) line2 = `${line2.slice(0, 17)}…`;
                            } else if (line1.length > 19) {
                              line1 = `${line1.slice(0, 18)}…`;
                            }
                            return (
                              <g key={code.id} transform={`translate(${pos.x - 88}, ${pos.y - 24})`}>
                                <rect
                                  width={176}
                                  height={48}
                                  rx={9}
                                  fill="#ffffff"
                                  stroke={code.color}
                                  strokeWidth={2}
                                />
                                <rect x={6} y={8} width={5} height={32} rx={2.5} fill={code.color} />
                                {line2 ? (
                                  <>
                                    <text x={17} y={20} fontSize={10} fontWeight={700} fill="#0F172A">
                                      {line1}
                                    </text>
                                    <text x={17} y={33} fontSize={9.5} fontWeight={700} fill="#0F172A">
                                      {line2}
                                    </text>
                                  </>
                                ) : (
                                  <text x={17} y={27.5} fontSize={10.5} fontWeight={700} fill="#0F172A">
                                    {line1}
                                  </text>
                                )}
                                <rect
                                  x={140}
                                  y={15}
                                  width={29}
                                  height={18}
                                  rx={5}
                                  fill={`${code.color}1E`}
                                />
                                <text
                                  x={154.5}
                                  y={27.5}
                                  textAnchor="middle"
                                  fontSize={9.5}
                                  fontWeight={700}
                                  fill={code.color}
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
      </div>
    </div>
  );
};
