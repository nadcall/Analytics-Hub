import React, { useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  FileText,
  Upload,
  Plus,
  Tag,
  Network,
  Search,
  BookOpen,
  Download,
  Trash2,
  X,
  KeyRound,
  Check,
  StickyNote,
  BarChart2,
  Link2,
  FolderTree,
  Wand2,
  ChevronDown,
  Users,
  Layers,
  ArrowRight,
  Edit3,
} from 'lucide-react';
import {
  Language,
  QualCode,
  QualCodeRelation,
  QualDocument,
  QualDocumentGroup,
  QualitativeWorkspaceData,
  QualMemo,
  QualQuotation,
  QualRelationType,
  WorkspaceModule,
} from '../../types/project';
import {
  buildCodeStatsSummaryForAi,
  computeAutoNetworkLayout,
  computeCodeByDocumentMatrix,
  computeCodeByGroupMatrix,
  computeCodeCoOccurrence,
  computeCodeFrequencies,
  computeCodePairLinkage,
  exportCodebookToXlsxBytes,
  exportQualitativeToDocxBytes,
  extractTextFromUploadedDocument,
  inferLocalCodeRelations,
  parseCodebookFile,
} from '../../utils/qualitativeUtils';
import { triggerBlobDownload } from '../../utils/fileSystem';
import { invokeQualitativeGemini } from '../../utils/geminiClient';
import { splitTranscriptIntoChunks } from '../../utils/geminiQualitativeSpec';
import { PdfVisualViewer } from './PdfVisualViewer';
import { WordCloudPanel } from './WordCloudPanel';

interface Props {
  lang: Language;
  projectName: string;
  qualitative: QualitativeWorkspaceData;
  onUpdateQualitative: (next: QualitativeWorkspaceData) => void;
  onNavigateModule?: (m: WorkspaceModule) => void;
}

type QualTab = 'reader' | 'network' | 'queries' | 'memos';

interface GeminiSuggestion {
  documentId: string;
  documentTitle: string;
  codeName: string;
  matchedCodeId?: string;
  isCodebookMatch?: boolean;
  parentCode?: string;
  definition?: string;
  exactQuote: string;
  rationale?: string;
}

interface GeneratedCodebookGroup {
  groupName: string;
  color?: string;
  definition?: string;
  codes: { name: string; definition?: string }[];
}

const CODE_PALETTE = [
  '#0F766E',
  '#D97706',
  '#2563EB',
  '#DC2626',
  '#7C3AED',
  '#059669',
  '#DB2777',
  '#0284C7',
];

const RELATION_LABELS: Record<
  QualRelationType,
  { id: string; shortId: string; en: string; color: string }
> = {
  causes: {
    id: 'berdampak langsung (causes)',
    shortId: 'berdampak pada',
    en: 'causes',
    color: '#DC2626',
  },
  influences: {
    id: 'berpengaruh pada (influences)',
    shortId: 'berpengaruh pada',
    en: 'influences',
    color: '#D97706',
  },
  mitigates: {
    id: 'meringankan / meredam (mitigates)',
    shortId: 'meringankan',
    en: 'mitigates',
    color: '#059669',
  },
  supports: {
    id: 'memperkuat (supports)',
    shortId: 'memperkuat',
    en: 'supports',
    color: '#0F766E',
  },
  contradicts: {
    id: 'menghambat / bertentangan (contradicts)',
    shortId: 'menghambat',
    en: 'contradicts',
    color: '#E11D48',
  },
  is_part_of: {
    id: 'bagian dari (is part of)',
    shortId: 'bagian dari',
    en: 'is part of',
    color: '#2563EB',
  },
  associated_with: {
    id: 'terkait dengan (associated)',
    shortId: 'terkait',
    en: 'associated',
    color: '#64748B',
  },
};

export const QualitativeWorkspace: React.FC<Props> = ({
  lang,
  projectName,
  qualitative,
  onUpdateQualitative,
  onNavigateModule,
}) => {
  const [activeTab, setActiveTab] = useState<QualTab>('reader');
  const [activeDocId, setActiveDocId] = useState<string>(qualitative.documents[0]?.id ?? '');
  const [showNewDocModal, setShowNewDocModal] = useState(false);
  const [showNewCodeModal, setShowNewCodeModal] = useState(false);
  const [showAiDrawer, setShowAiDrawer] = useState(false);
  const [showAiCodebookModal, setShowAiCodebookModal] = useState(false);
  const [openAddMenu, setOpenAddMenu] = useState(false);
  const [openExportMenu, setOpenExportMenu] = useState(false);
  const [openCodebookMenu, setOpenCodebookMenu] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // New interview transcript modal fields
  const [docTitle, setDocTitle] = useState('');
  const [docParticipant, setDocParticipant] = useState('');
  const [docRole, setDocRole] = useState('');
  const [docLocation, setDocLocation] = useState('');
  const [docContent, setDocContent] = useState('');

  // New code modal fields
  const [codeName, setCodeName] = useState('');
  const [codeColor, setCodeColor] = useState(CODE_PALETTE[0]);
  const [codeParentId, setCodeParentId] = useState('');
  const [codeDef, setCodeDef] = useState('');

  // Immediate Pop-Up Coding State (triggered directly on text selection in transcript OR PDF)
  const transcriptRef = useRef<HTMLDivElement | null>(null);
  const [pendingSelection, setPendingSelection] = useState<{
    startOffset: number;
    endOffset: number;
    exactText: string;
    pageNumber?: number;
  } | null>(null);
  const [selectedCodeIdsForQuote, setSelectedCodeIdsForQuote] = useState<string[]>([]);
  const [quickNewCodeName, setQuickNewCodeName] = useState('');
  const [quickNewCodeParentId, setQuickNewCodeParentId] = useState('');
  const [quickNewCodeColor, setQuickNewCodeColor] = useState(CODE_PALETTE[0]);
  const [quoteComment, setQuoteComment] = useState('');
  const [focusedQuoteId, setFocusedQuoteId] = useState<string | null>(null);
  const [editingQuoteComment, setEditingQuoteComment] = useState('');
  const [isEditingQuoteComment, setIsEditingQuoteComment] = useState(false);

  // Network View drag & relation builder
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragMovedRef = useRef(false);
  const [draggingCodeId, setDraggingCodeId] = useState<string | null>(null);
  const [selectedNetworkCodeId, setSelectedNetworkCodeId] = useState<string | null>(null);
  const [selectedRelationId, setSelectedRelationId] = useState<string | null>(null);
  const [showManualRelForm, setShowManualRelForm] = useState(false);
  const [relSourceId, setRelSourceId] = useState<string>('');
  const [relTargetId, setRelTargetId] = useState<string>('');
  const [relType, setRelType] = useState<QualRelationType>('influences');
  const [relReasonInput, setRelReasonInput] = useState<string>('');
  const [relStrengthInput, setRelStrengthInput] = useState<'high' | 'medium' | 'low'>('medium');

  // Document Groups ("Grup Dokumen" e.g. Laki-laki vs Perempuan)
  const [activeDocGroupFilter, setActiveDocGroupFilter] = useState<string>('all');
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupNameInput, setGroupNameInput] = useState('');
  const [groupColorInput, setGroupColorInput] = useState(CODE_PALETTE[2]);
  const [groupDescInput, setGroupDescInput] = useState('');
  const [groupDocIdsInput, setGroupDocIdsInput] = useState<string[]>([]);

  // Matrix & Code Pair Linkage Explorer
  const [matrixViewMode, setMatrixViewMode] = useState<'code_x_code' | 'code_x_group' | 'code_x_doc'>('code_x_code');
  const [matrixShowPct, setMatrixShowPct] = useState(false);
  const [pairCodeAId, setPairCodeAId] = useState<string>('');
  const [pairCodeBId, setPairCodeBId] = useState<string>('');
  const [pairLinkRelType, setPairLinkRelType] = useState<QualRelationType>('influences');
  const [pairLinkReason, setPairLinkReason] = useState('');

  // Query search
  const [querySearch, setQuerySearch] = useState('');

  // Memo editor
  const [memoTitle, setMemoTitle] = useState('');
  const [memoBody, setMemoBody] = useState('');
  const [editingMemoId, setEditingMemoId] = useState<string | null>(null);

  // User-supplied Gemini API Key (sessionStorage ONLY — never stored on server)
  const [userGeminiKey, setUserGeminiKey] = useState<string>(() => {
    try {
      return sessionStorage.getItem('analyticshub_user_gemini_key') ?? '';
    } catch {
      return '';
    }
  });
  const [aiLoading, setAiLoading] = useState(false);
  const [aiBatchProgress, setAiBatchProgress] = useState<string | null>(null);
  const [aiDocFilter, setAiDocFilter] = useState<string>('all');
  const [quoteDocFilter, setQuoteDocFilter] = useState<string>('all');
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSuggestions, setAiSuggestions] = useState<GeminiSuggestion[]>([]);
  const [aiSynthesisText, setAiSynthesisText] = useState<string>('');

  // AI Codebook Generator from study title + multiple keywords
  const [aiStudyTitle, setAiStudyTitle] = useState<string>(projectName);
  const [aiKeywords, setAiKeywords] = useState<string[]>([]);
  const [aiKeywordInput, setAiKeywordInput] = useState<string>('');
  const [aiResearchFocus, setAiResearchFocus] = useState<string>('');
  const [aiGeneratedGroups, setAiGeneratedGroups] = useState<GeneratedCodebookGroup[]>([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const codebookInputRef = useRef<HTMLInputElement | null>(null);

  const activeDoc = useMemo(
    () =>
      qualitative.documents.find((d) => d.id === activeDocId) ??
      qualitative.documents[0] ??
      null,
    [qualitative.documents, activeDocId]
  );

  const docQuotations = useMemo(() => {
    if (!activeDoc) return [];
    return [...qualitative.quotations]
      .filter((q) => q.documentId === activeDoc.id)
      .sort((a, b) => a.startOffset - b.startOffset);
  }, [qualitative.quotations, activeDoc]);

  const focusedQuote = useMemo(
    () => docQuotations.find((q) => q.id === focusedQuoteId) ?? null,
    [docQuotations, focusedQuoteId]
  );

  const selectQuoteForInspection = (q: QualQuotation | null) => {
    setFocusedQuoteId(q ? q.id : null);
    setEditingQuoteComment(q?.comment ?? '');
    setIsEditingQuoteComment(false);
  };

  const docCodeLegend = useMemo(() => {
    const map = new Map<string, { code: QualCode; count: number; quoteIds: string[] }>();
    for (const q of docQuotations) {
      for (const cid of q.codeIds) {
        const code = qualitative.codes.find((c) => c.id === cid);
        if (!code) continue;
        const entry = map.get(cid);
        if (entry) {
          entry.count += 1;
          entry.quoteIds.push(q.id);
        } else {
          map.set(cid, { code, count: 1, quoteIds: [q.id] });
        }
      }
    }
    return Array.from(map.values());
  }, [docQuotations, qualitative.codes]);

  const documentGroups = qualitative.documentGroups ?? [];
  const filteredDocuments = useMemo(() => {
    if (activeDocGroupFilter === 'all') return qualitative.documents;
    const grp = documentGroups.find((g) => g.id === activeDocGroupFilter);
    if (!grp) return qualitative.documents;
    const setIds = new Set(grp.documentIds);
    return qualitative.documents.filter((d) => setIds.has(d.id));
  }, [qualitative.documents, documentGroups, activeDocGroupFilter]);

  const codeFreqs = useMemo(() => computeCodeFrequencies(qualitative), [qualitative]);
  const coOccurrence = useMemo(() => computeCodeCoOccurrence(qualitative), [qualitative]);
  const groupMatrix = useMemo(() => computeCodeByGroupMatrix(qualitative), [qualitative]);
  const docMatrix = useMemo(() => computeCodeByDocumentMatrix(qualitative), [qualitative]);

  const effectivePairAId = useMemo(() => {
    if (pairCodeAId && qualitative.codes.some((c) => c.id === pairCodeAId)) return pairCodeAId;
    return qualitative.codes[0]?.id ?? '';
  }, [pairCodeAId, qualitative.codes]);

  const effectivePairBId = useMemo(() => {
    if (pairCodeBId && qualitative.codes.some((c) => c.id === pairCodeBId) && pairCodeBId !== effectivePairAId) {
      return pairCodeBId;
    }
    return qualitative.codes.find((c) => c.id !== effectivePairAId)?.id ?? '';
  }, [pairCodeBId, effectivePairAId, qualitative.codes]);

  const pairLinkage = useMemo(
    () =>
      effectivePairAId && effectivePairBId
        ? computeCodePairLinkage(qualitative, effectivePairAId, effectivePairBId)
        : null,
    [qualitative, effectivePairAId, effectivePairBId]
  );

  // Hierarchical Codebook grouping for sidebar
  const hierarchicalCodes = useMemo(() => {
    const freqMap = new Map<string, number>();
    for (const item of codeFreqs) freqMap.set(item.code.id, item.count);

    const codeIds = new Set(qualitative.codes.map((c) => c.id));
    const roots = qualitative.codes.filter((c) => !c.parentId || !codeIds.has(c.parentId));
    const childrenByParent = new Map<string, QualCode[]>();
    for (const c of qualitative.codes) {
      if (c.parentId && codeIds.has(c.parentId)) {
        const list = childrenByParent.get(c.parentId) ?? [];
        list.push(c);
        childrenByParent.set(c.parentId, list);
      }
    }
    return { roots, childrenByParent, freqMap };
  }, [qualitative.codes, codeFreqs]);

  const handleSaveGeminiKey = (val: string) => {
    setUserGeminiKey(val);
    try {
      if (val.trim()) sessionStorage.setItem('analyticshub_user_gemini_key', val.trim());
      else sessionStorage.removeItem('analyticshub_user_gemini_key');
    } catch {
      // ignore sessionStorage errors
    }
  };

  // Multi-File Document Import (TXT / DOCX / PDF visual + text extraction)
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    setImportError(null);
    setStatusMessage(null);

    const importedDocs: QualDocument[] = [];
    const failedMessages: string[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const extracted = await extractTextFromUploadedDocument(file);
        if (!extracted.content.trim() && !extracted.pdfBase64) {
          failedMessages.push(`${file.name}: tidak berisi teks yang dapat diekstrak`);
          continue;
        }
        importedDocs.push({
          id: `qdoc_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
          title: file.name.replace(/\.[^.]+$/, ''),
          sourceType: extracted.sourceType,
          content: extracted.content,
          pdfBase64: extracted.pdfBase64,
          pageCount: extracted.pageCount,
          pageTexts: extracted.pageTexts,
          createdAt: new Date().toISOString(),
          attributes: {},
        });
      } catch (err) {
        failedMessages.push(`${file.name}: ${(err as Error).message}`);
      }
    }

    if (importedDocs.length > 0) {
      onUpdateQualitative({
        ...qualitative,
        documents: [...qualitative.documents, ...importedDocs],
      });
      setActiveDocId(importedDocs[0].id);
      setActiveTab('reader');
      setStatusMessage(
        lang === 'id'
          ? `${importedDocs.length} dokumen berhasil diimpor.`
          : `${importedDocs.length} document(s) imported.`
      );
    }
    if (failedMessages.length > 0) {
      setImportError(failedMessages.join(' | '));
    }
  };

  // Codebook Import (XLSX / CSV / JSON)
  const handleCodebookUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportError(null);
    setStatusMessage(null);
    try {
      const res = await parseCodebookFile(file, qualitative.codes);
      onUpdateQualitative({
        ...qualitative,
        codes: res.codes,
      });
      setStatusMessage(
        lang === 'id'
          ? `Codebook diimpor: ${res.addedCount} code baru, ${res.updatedCount} diperbarui.`
          : `Codebook imported: ${res.addedCount} added, ${res.updatedCount} updated.`
      );
    } catch (err) {
      setImportError((err as Error).message);
    }
  };

  const handleCreateInterviewDoc = (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim() || !docContent.trim()) return;
    const newDoc: QualDocument = {
      id: `qdoc_${Date.now()}`,
      title: docTitle.trim(),
      sourceType: 'interview',
      content: docContent.trim(),
      createdAt: new Date().toISOString(),
      attributes: {
        participant: docParticipant.trim() || undefined,
        role: docRole.trim() || undefined,
        location: docLocation.trim() || undefined,
      },
    };
    onUpdateQualitative({
      ...qualitative,
      documents: [...qualitative.documents, newDoc],
    });
    setActiveDocId(newDoc.id);
    setDocTitle('');
    setDocParticipant('');
    setDocRole('');
    setDocLocation('');
    setDocContent('');
    setShowNewDocModal(false);
  };

  const handleCreateCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeName.trim()) return;
    const newCode: QualCode = {
      id: `code_${Date.now()}`,
      name: codeName.trim(),
      color: codeColor,
      parentId: codeParentId || null,
      definition: codeDef.trim() || undefined,
    };
    onUpdateQualitative({
      ...qualitative,
      codes: [...qualitative.codes, newCode],
    });
    setCodeName('');
    setCodeDef('');
    setCodeParentId('');
    setShowNewCodeModal(false);
  };

  // Trigger Immediate Coding Pop-Up from text selection (Transcript or PDF)
  const openCodingPopup = (selection: {
    startOffset: number;
    endOffset: number;
    exactText: string;
    pageNumber?: number;
  }) => {
    setPendingSelection(selection);
    setSelectedCodeIdsForQuote(qualitative.codes[0] ? [qualitative.codes[0].id] : []);
    setQuickNewCodeName('');
    setQuickNewCodeParentId('');
    setQuickNewCodeColor(CODE_PALETTE[qualitative.codes.length % CODE_PALETTE.length]);
    setQuoteComment('');
  };

  // Capture text selection inside active plain/docx transcript
  const handleTranscriptMouseUp = () => {
    if (!activeDoc || !transcriptRef.current) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const selectedText = sel.toString().trim();
    if (selectedText.length < 2) return;

    const range = sel.getRangeAt(0);
    if (!transcriptRef.current.contains(range.commonAncestorContainer)) return;

    const preRange = range.cloneRange();
    preRange.selectNodeContents(transcriptRef.current);
    preRange.setEnd(range.startContainer, range.startOffset);
    const startOffset = preRange.toString().length;
    const exactInDoc = activeDoc.content.slice(startOffset, startOffset + selectedText.length);

    let resolvedStart = startOffset;
    if (exactInDoc !== selectedText) {
      const idx = activeDoc.content.indexOf(selectedText, Math.max(0, startOffset - 25));
      if (idx !== -1) resolvedStart = idx;
    }

    openCodingPopup({
      startOffset: resolvedStart,
      endOffset: resolvedStart + selectedText.length,
      exactText: selectedText,
    });
  };

  const handleCommitQuotation = () => {
    if (!activeDoc || !pendingSelection) return;
    const nextCodes = [...qualitative.codes];
    const codeIds = [...selectedCodeIdsForQuote];

    if (quickNewCodeName.trim()) {
      const existing = nextCodes.find(
        (c) => c.name.toLowerCase() === quickNewCodeName.trim().toLowerCase()
      );
      if (existing) {
        if (!codeIds.includes(existing.id)) codeIds.push(existing.id);
      } else {
        const created: QualCode = {
          id: `code_${Date.now()}`,
          name: quickNewCodeName.trim(),
          color: quickNewCodeColor || CODE_PALETTE[nextCodes.length % CODE_PALETTE.length],
          parentId: quickNewCodeParentId || null,
        };
        nextCodes.push(created);
        codeIds.push(created.id);
      }
    }

    if (codeIds.length === 0) return;

    const newQuote: QualQuotation = {
      id: `qt_${Date.now()}`,
      documentId: activeDoc.id,
      startOffset: pendingSelection.startOffset,
      endOffset: pendingSelection.endOffset,
      exactText: pendingSelection.exactText,
      pageNumber: pendingSelection.pageNumber,
      codeIds,
      comment: quoteComment.trim() || undefined,
      createdAt: new Date().toISOString(),
    };

    onUpdateQualitative({
      ...qualitative,
      codes: nextCodes,
      quotations: [...qualitative.quotations, newQuote],
    });
    setPendingSelection(null);
    window.getSelection()?.removeAllRanges();
  };

  // Render highlighted transcript segments (clickable to inspect explanation on right)
  const renderedTranscript = useMemo(() => {
    if (!activeDoc) return null;
    const text = activeDoc.content;
    if (docQuotations.length === 0) return text;

    const nodes: React.ReactNode[] = [];
    let cursor = 0;
    for (const q of docQuotations) {
      const start = Math.max(cursor, Math.max(0, q.startOffset));
      const end = Math.min(text.length, q.endOffset);
      if (end <= start) continue;
      if (start > cursor) {
        nodes.push(<span key={`txt_${cursor}`}>{text.slice(cursor, start)}</span>);
      }
      const linkedCodes = q.codeIds
        .map((cid) => qualitative.codes.find((c) => c.id === cid))
        .filter(Boolean) as QualCode[];
      const bgColor = linkedCodes[0]?.color ?? '#0F766E';
      const isFocused = focusedQuoteId === q.id;
      const codeNamesStr = linkedCodes.map((c) => `#${c.name}`).join(', ');

      nodes.push(
        <mark
          key={q.id}
          id={`quote-mark-${q.id}`}
          role="button"
          tabIndex={0}
          onClick={(e) => {
            if ((window.getSelection()?.toString().trim().length ?? 0) >= 2) return;
            e.stopPropagation();
            selectQuoteForInspection(q);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              selectQuoteForInspection(q);
            }
          }}
          title={`${codeNamesStr} — Klik untuk melihat alasan pemilihan`}
          style={{
            backgroundColor: isFocused ? `${bgColor}44` : `${bgColor}24`,
            borderBottom: `2px solid ${bgColor}`,
          }}
          className={`rounded-xs px-0.5 cursor-pointer text-inherit transition-all hover:brightness-95 ${
            isFocused ? 'ring-2 ring-amber-500 ring-offset-1' : ''
          }`}
        >
          {text.slice(start, end)}
        </mark>
      );
      cursor = end;
    }
    if (cursor < text.length) {
      nodes.push(<span key={`txt_end`}>{text.slice(cursor)}</span>);
    }
    return nodes;
  }, [activeDoc, docQuotations, qualitative.codes, focusedQuoteId]);

  // Network positions helper
  const nodePositions = useMemo(() => {
    const existing = qualitative.nodePositions ?? {};
    const out: Record<string, { x: number; y: number }> = {};
    qualitative.codes.forEach((c, idx) => {
      if (existing[c.id]) {
        out[c.id] = existing[c.id];
      } else {
        const angle = (idx / Math.max(1, qualitative.codes.length)) * Math.PI * 2;
        out[c.id] = {
          x: Math.round(320 + 180 * Math.cos(angle)),
          y: Math.round(190 + 120 * Math.sin(angle)),
        };
      }
    });
    return out;
  }, [qualitative.codes, qualitative.nodePositions]);

  const handleNetworkMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!draggingCodeId || !svgRef.current) return;
    dragMovedRef.current = true;
    const rect = svgRef.current.getBoundingClientRect();
    const x = Math.max(84, Math.min(556, ((e.clientX - rect.left) / rect.width) * 640));
    const y = Math.max(28, Math.min(352, ((e.clientY - rect.top) / rect.height) * 380));
    onUpdateQualitative({
      ...qualitative,
      nodePositions: {
        ...nodePositions,
        [draggingCodeId]: { x: Math.round(x), y: Math.round(y) },
      },
    });
  };

  const handleAddAiKeywords = () => {
    const parts = aiKeywordInput
      .split(/[,;\n]+/)
      .map((k) => k.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    const merged = Array.from(
      new Map([...aiKeywords, ...parts].map((k) => [k.toLowerCase(), k])).values()
    );
    setAiKeywords(merged);
    setAiKeywordInput('');
  };

  const openCreateGroupModal = () => {
    setEditingGroupId(null);
    setGroupNameInput('');
    setGroupColorInput(CODE_PALETTE[documentGroups.length % CODE_PALETTE.length]);
    setGroupDescInput('');
    setGroupDocIdsInput([]);
    setShowGroupModal(true);
  };

  const openEditGroupModal = (grp: QualDocumentGroup) => {
    setEditingGroupId(grp.id);
    setGroupNameInput(grp.name);
    setGroupColorInput(grp.color);
    setGroupDescInput(grp.description ?? '');
    setGroupDocIdsInput([...grp.documentIds]);
    setShowGroupModal(true);
  };

  const handleSaveDocumentGroup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupNameInput.trim()) return;
    const nextGroups = [...documentGroups];
    if (editingGroupId) {
      const idx = nextGroups.findIndex((g) => g.id === editingGroupId);
      if (idx !== -1) {
        nextGroups[idx] = {
          ...nextGroups[idx],
          name: groupNameInput.trim(),
          color: groupColorInput,
          description: groupDescInput.trim() || undefined,
          documentIds: groupDocIdsInput,
        };
      }
    } else {
      const created: QualDocumentGroup = {
        id: `dgrp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        name: groupNameInput.trim(),
        color: groupColorInput,
        description: groupDescInput.trim() || undefined,
        documentIds: groupDocIdsInput,
      };
      nextGroups.push(created);
    }
    onUpdateQualitative({
      ...qualitative,
      documentGroups: nextGroups,
    });
    setShowGroupModal(false);
  };

  const handleDeleteDocumentGroup = (grpId: string) => {
    if (activeDocGroupFilter === grpId) setActiveDocGroupFilter('all');
    onUpdateQualitative({
      ...qualitative,
      documentGroups: documentGroups.filter((g) => g.id !== grpId),
    });
  };

  const handleAddRelation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!relSourceId || !relTargetId || relSourceId === relTargetId) return;
    const rel: QualCodeRelation = {
      id: `rel_${Date.now()}`,
      sourceCodeId: relSourceId,
      targetCodeId: relTargetId,
      relation: relType,
      reason: relReasonInput.trim() || undefined,
      strength: relStrengthInput,
    };
    onUpdateQualitative({
      ...qualitative,
      relations: [...qualitative.relations, rel],
    });
    setRelReasonInput('');
    setShowManualRelForm(false);
    setSelectedRelationId(rel.id);
  };

  const normalizeCodeLabel = (val: string) =>
    val
      .trim()
      .replace(/^#/, '')
      .replace(/^["'`]+|["'`]+$/g, '')
      .replace(/[^a-zA-Z0-9\u00C0-\u024F]+/g, ' ')
      .trim()
      .toLowerCase();

  const matchCodebookEntry = (codeName: string, codes: QualCode[]): QualCode | undefined => {
    const rawClean = codeName.trim().replace(/^#/, '').toLowerCase();
    if (!rawClean) return undefined;
    const exact = codes.find((c) => c.name.trim().toLowerCase() === rawClean);
    if (exact) return exact;
    const norm = normalizeCodeLabel(codeName);
    if (!norm) return undefined;
    const normMatch = codes.find((c) => normalizeCodeLabel(c.name) === norm);
    if (normMatch) return normMatch;
    if (norm.length >= 4) {
      const subMatch = codes.find((c) => {
        const cn = normalizeCodeLabel(c.name);
        return cn.length >= 4 && (cn.includes(norm) || norm.includes(cn));
      });
      if (subMatch) return subMatch;
    }
    // Token-overlap fallback so slight phrasing variations still map to the intended Codebook entry
    const inputTokens = new Set(norm.split(/\s+/).filter((t) => t.length >= 2));
    if (inputTokens.size > 0) {
      let best: QualCode | undefined;
      let bestScore = 0;
      for (const c of codes) {
        const cTokens = normalizeCodeLabel(c.name)
          .split(/\s+/)
          .filter((t) => t.length >= 2);
        if (cTokens.length === 0) continue;
        const overlap = cTokens.filter((t) => inputTokens.has(t)).length;
        const score = overlap / Math.max(inputTokens.size, cTokens.length);
        if (score >= 0.5 && score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
      if (best) return best;
    }
    return undefined;
  };

  const findQuoteSpanInContent = (
    content: string,
    quote: string
  ): { startOffset: number; endOffset: number; resolvedText: string } => {
    const trimmed = quote.trim();
    if (!trimmed) return { startOffset: 0, endOffset: 0, resolvedText: quote };

    const exactIdx = content.indexOf(trimmed);
    if (exactIdx !== -1) {
      return {
        startOffset: exactIdx,
        endOffset: exactIdx + trimmed.length,
        resolvedText: trimmed,
      };
    }

    const lowerIdx = content.toLowerCase().indexOf(trimmed.toLowerCase());
    if (lowerIdx !== -1) {
      return {
        startOffset: lowerIdx,
        endOffset: lowerIdx + trimmed.length,
        resolvedText: content.slice(lowerIdx, lowerIdx + trimmed.length),
      };
    }

    // Whitespace-tolerant regex lookup (helps on PDF multi-line text)
    const words = trimmed.split(/\s+/).filter(Boolean);
    if (words.length >= 2 && words.length <= 120) {
      const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      const regex = new RegExp(escaped.join('\\s+'), 'i');
      const m = regex.exec(content);
      if (m && m.index !== undefined) {
        return {
          startOffset: m.index,
          endOffset: m.index + m[0].length,
          resolvedText: m[0],
        };
      }
    }

    return { startOffset: 0, endOffset: Math.min(content.length, trimmed.length), resolvedText: trimmed };
  };

  const buildCodebookDetails = (codes: QualCode[]) =>
    codes.map((c) => ({
      name: c.name,
      parentName: c.parentId ? codes.find((p) => p.id === c.parentId)?.name : undefined,
      definition: c.definition,
    }));

  // Gemini AI Calls (stateless proxy with user's key)
  const callGeminiQualitative = async (
    action:
      | 'suggest_codes'
      | 'code_by_codebook'
      | 'summarize_interview'
      | 'synthesize_themes'
      | 'generate_codebook'
      | 'group_codebook'
      | 'build_network'
  ) => {
    setAiError(null);
    setAiBatchProgress(null);
    setAiLoading(true);
    try {
      const pendingKeywordParts =
        action === 'generate_codebook'
          ? aiKeywordInput
              .split(/[,;\n]+/)
              .map((k) => k.trim())
              .filter(Boolean)
          : [];
      const mergedKeywords = Array.from(
        new Map(
          [...aiKeywords, ...pendingKeywordParts].map((k) => [k.toLowerCase(), k])
        ).values()
      );
      if (pendingKeywordParts.length > 0) {
        setAiKeywords(mergedKeywords);
        setAiKeywordInput('');
      }

      const quotesSummary = qualitative.quotations
        .map((q) => {
          const docTitle = qualitative.documents.find((d) => d.id === q.documentId)?.title ?? 'Dokumen';
          const codes = q.codeIds
            .map((id) => qualitative.codes.find((c) => c.id === id)?.name ?? id)
            .join(', ');
          return `[${docTitle} | Kode: ${codes}] "${q.exactText}"`;
        })
        .join('\n');

      if ((action === 'suggest_codes' || action === 'code_by_codebook') && activeDoc) {
        const chunks = splitTranscriptIntoChunks(activeDoc.content, 7500, 450);
        const collected: GeminiSuggestion[] = [];
        const seenKeys = new Set<string>();
        const details =
          action === 'code_by_codebook' ? buildCodebookDetails(qualitative.codes) : undefined;
        const knownCodes = new Set(qualitative.codes.map((c) => c.name));

        for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
          if (chunks.length > 1) {
            setAiBatchProgress(
              lang === 'id'
                ? `Membaca penuh "${activeDoc.title}" (Bagian ${cIdx + 1}/${chunks.length})...`
                : `Reading full "${activeDoc.title}" (Part ${cIdx + 1}/${chunks.length})...`
            );
          }
          const chunkData = (await invokeQualitativeGemini(
            {
              action,
              transcriptText: chunks[cIdx],
              documentTitle: activeDoc.title,
              chunkIndex: cIdx,
              totalChunks: chunks.length,
              existingCodes: Array.from(knownCodes),
              codebookDetails: details,
            },
            userGeminiKey
          )) as {
            suggestions?: Omit<GeminiSuggestion, 'documentId' | 'documentTitle'>[];
          };

          for (const s of chunkData.suggestions ?? []) {
            if (!s.exactQuote?.trim()) continue;
            const normQuote = s.exactQuote.trim().toLowerCase().replace(/\s+/g, ' ');
            if (action === 'code_by_codebook') {
              const matched = matchCodebookEntry(s.codeName ?? '', qualitative.codes);
              if (!matched) continue;
              const dedupKey = `${matched.id}::${normQuote}`;
              if (seenKeys.has(dedupKey)) continue;
              seenKeys.add(dedupKey);
              const parentObj = matched.parentId
                ? qualitative.codes.find((c) => c.id === matched.parentId)
                : undefined;
              collected.push({
                ...s,
                codeName: matched.name,
                matchedCodeId: matched.id,
                isCodebookMatch: true,
                parentCode: parentObj?.name ?? s.parentCode,
                documentId: activeDoc.id,
                documentTitle: activeDoc.title,
              });
            } else {
              if (s.codeName?.trim()) knownCodes.add(s.codeName.trim());
              const dedupKey = `${(s.codeName ?? '').toLowerCase()}::${normQuote}`;
              if (seenKeys.has(dedupKey)) continue;
              seenKeys.add(dedupKey);
              collected.push({
                ...s,
                documentId: activeDoc.id,
                documentTitle: activeDoc.title,
              });
            }
          }
        }

        setAiSuggestions(collected);
        setAiDocFilter(activeDoc.id);
        setStatusMessage(
          action === 'code_by_codebook'
            ? collected.length > 0
              ? lang === 'id'
                ? `Selesai membaca penuh "${activeDoc.title}" (${chunks.length} bagian): ditemukan ${collected.length} kutipan cocok dengan Codebook.`
                : `Read all ${chunks.length} parts of "${activeDoc.title}": ${collected.length} codebook matches found.`
              : lang === 'id'
                ? `Sudah membaca penuh "${activeDoc.title}", belum ditemukan kutipan yang sesuai definisi Codebook.`
                : `Read all of "${activeDoc.title}", no matching segments found.`
            : lang === 'id'
              ? `Selesai meneliti "${activeDoc.title}" (${chunks.length} bagian): ${collected.length} saran coding ditemukan.`
              : `Analyzed "${activeDoc.title}": ${collected.length} suggestions found.`
        );
        return;
      }

      const docGroupsSummary =
        documentGroups.length > 0
          ? documentGroups
              .map((g) => {
                const titles = g.documentIds
                  .map((id) => qualitative.documents.find((d) => d.id === id)?.title)
                  .filter(Boolean);
                return `- Grup "${g.name}": ${titles.join(', ') || '(kosong)'}`;
              })
              .join('\n')
          : '';

      const data = (await invokeQualitativeGemini(
        {
          action,
          transcriptText: activeDoc?.content ?? '',
          documentTitle: activeDoc?.title ?? '',
          existingCodes: qualitative.codes.map((c) => c.name),
          codeStatsSummary:
            action === 'build_network' ? buildCodeStatsSummaryForAi(qualitative) : undefined,
          documentGroupsSummary:
            action === 'build_network' && docGroupsSummary ? docGroupsSummary : undefined,
          quotationsSummary: quotesSummary,
          studyTitle: aiStudyTitle.trim() || (action === 'generate_codebook' ? '' : projectName),
          researchFocus: aiResearchFocus.trim(),
          keywords: mergedKeywords,
        },
        userGeminiKey
      )) as {
        suggestions?: Omit<GeminiSuggestion, 'documentId' | 'documentTitle'>[];
        memoText?: string;
        synthesisText?: string;
        groups?: GeneratedCodebookGroup[] &
          { groupName: string; color?: string; definition?: string; codeNames: string[] }[];
        relations?: {
          sourceCodeName: string;
          targetCodeName: string;
          relation: string;
          strength?: string;
          rationale?: string;
        }[];
      };

      if (action === 'summarize_interview' && activeDoc) {
        const memo: QualMemo = {
          id: `memo_${Date.now()}`,
          title: `Ringkasan AI: ${activeDoc.title}`,
          content: data.memoText ?? '',
          linkedDocIds: [activeDoc.id],
          linkedCodeIds: [],
          linkedQuotationIds: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        onUpdateQualitative({
          ...qualitative,
          memos: [memo, ...qualitative.memos],
        });
        setActiveTab('memos');
      } else if (action === 'synthesize_themes') {
        setAiSynthesisText(data.synthesisText ?? '');
      } else if (action === 'generate_codebook') {
        setAiGeneratedGroups(data.groups ?? []);
      } else if (action === 'group_codebook') {
        const groups: { groupName: string; color?: string; definition?: string; codeNames: string[] }[] =
          data.groups ?? [];
        if (groups.length > 0) {
          const nextCodes = [...qualitative.codes];
          for (let gIdx = 0; gIdx < groups.length; gIdx++) {
            const grp = groups[gIdx];
            if (!grp.groupName?.trim()) continue;
            const grpColor =
              grp.color && /^#[0-9a-fA-F]{6}$/.test(grp.color)
                ? grp.color
                : CODE_PALETTE[gIdx % CODE_PALETTE.length];

            let parent = nextCodes.find(
              (c) => c.name.toLowerCase() === grp.groupName.trim().toLowerCase()
            );
            if (!parent) {
              parent = {
                id: `code_grp_${Date.now()}_${gIdx}`,
                name: grp.groupName.trim(),
                color: grpColor,
                parentId: null,
                definition: grp.definition,
              };
              nextCodes.push(parent);
            }
            for (const cname of grp.codeNames ?? []) {
              const targetIdx = nextCodes.findIndex(
                (c) => c.name.toLowerCase() === cname.trim().toLowerCase() && c.id !== parent!.id
              );
              if (targetIdx !== -1) {
                nextCodes[targetIdx] = {
                  ...nextCodes[targetIdx],
                  parentId: parent.id,
                };
              }
            }
          }
          onUpdateQualitative({ ...qualitative, codes: nextCodes });
          setStatusMessage(
            lang === 'id'
              ? `Codebook berhasil dikelompokkan menjadi ${groups.length} kategori utama.`
              : `Codebook grouped into ${groups.length} parent categories.`
          );
        }
      } else if (action === 'build_network') {
        const aiRels: {
          sourceCodeName: string;
          targetCodeName: string;
          relation: string;
          strength?: string;
          rationale?: string;
        }[] = data.relations ?? [];
        const nextRels = [...qualitative.relations];
        const validRels = new Set<QualRelationType>([
          'causes',
          'influences',
          'mitigates',
          'supports',
          'contradicts',
          'is_part_of',
          'associated_with',
        ]);
        let added = 0;
        for (const r of aiRels) {
          const src = matchCodebookEntry(r.sourceCodeName ?? '', qualitative.codes);
          const tgt = matchCodebookEntry(r.targetCodeName ?? '', qualitative.codes);
          if (!src || !tgt || src.id === tgt.id) continue;
          const relTypeVal: QualRelationType = validRels.has(r.relation as QualRelationType)
            ? (r.relation as QualRelationType)
            : 'influences';
          const strengthVal: 'high' | 'medium' | 'low' =
            r.strength === 'high' || r.strength === 'low' ? r.strength : 'medium';
          const existingIdx = nextRels.findIndex(
            (ex) =>
              ex.sourceCodeId === src.id &&
              ex.targetCodeId === tgt.id &&
              ex.relation === relTypeVal
          );
          if (existingIdx === -1) {
            nextRels.push({
              id: `rel_ai_${Date.now()}_${added}_${Math.random().toString(36).slice(2, 5)}`,
              sourceCodeId: src.id,
              targetCodeId: tgt.id,
              relation: relTypeVal,
              reason: r.rationale?.trim() || undefined,
              strength: strengthVal,
            });
            added++;
          } else if (r.rationale?.trim() && !nextRels[existingIdx].reason) {
            nextRels[existingIdx] = {
              ...nextRels[existingIdx],
              reason: r.rationale.trim(),
              strength: strengthVal,
            };
          }
        }
        const autoLayout = computeAutoNetworkLayout(qualitative.codes);
        onUpdateQualitative({
          ...qualitative,
          relations: nextRels,
          nodePositions: autoLayout,
        });
        setSelectedRelationId(nextRels[nextRels.length - 1]?.id ?? null);
        setActiveTab('network');
        setStatusMessage(
          lang === 'id'
            ? `Network View logis diperbarui (${added} relasi kausal/pengaruh baru dibangun AI).`
            : `Network updated with AI logic (${added} new causal relations).`
        );
      }
    } catch (err) {
      setAiError((err as Error).message);
    } finally {
      setAiBatchProgress(null);
      setAiLoading(false);
    }
  };

  // Batch AI analysis across ALL documents (100% chunked reading)
  const analyzeAllDocumentsWithAi = async () => {
    if (qualitative.documents.length === 0) return;
    setAiError(null);
    setAiLoading(true);
    const collected: GeminiSuggestion[] = [];
    const seenKeys = new Set<string>();
    const knownCodeNames = new Set(qualitative.codes.map((c) => c.name));

    try {
      for (let i = 0; i < qualitative.documents.length; i++) {
        const doc = qualitative.documents[i];
        const chunks = splitTranscriptIntoChunks(doc.content, 7500, 450);
        for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
          setAiBatchProgress(
            lang === 'id'
              ? `Menganalisis dokumen ${i + 1}/${qualitative.documents.length}${chunks.length > 1 ? ` (Bagian ${cIdx + 1}/${chunks.length})` : ''}: ${doc.title}...`
              : `Analyzing document ${i + 1}/${qualitative.documents.length}: ${doc.title}...`
          );
          const data = (await invokeQualitativeGemini(
            {
              action: 'suggest_codes',
              transcriptText: chunks[cIdx],
              documentTitle: doc.title,
              chunkIndex: cIdx,
              totalChunks: chunks.length,
              existingCodes: Array.from(knownCodeNames),
            },
            userGeminiKey
          )) as {
            suggestions?: Omit<GeminiSuggestion, 'documentId' | 'documentTitle'>[];
          };
          for (const s of data.suggestions ?? []) {
            if (!s.exactQuote?.trim()) continue;
            if (s.codeName?.trim()) knownCodeNames.add(s.codeName.trim());
            const dedupKey = `${doc.id}::${(s.codeName ?? '').toLowerCase()}::${s.exactQuote.trim().toLowerCase().replace(/\s+/g, ' ')}`;
            if (seenKeys.has(dedupKey)) continue;
            seenKeys.add(dedupKey);
            collected.push({
              ...s,
              documentId: doc.id,
              documentTitle: doc.title,
            });
          }
        }
      }
      setAiSuggestions(collected);
      setAiDocFilter('all');
      setStatusMessage(
        lang === 'id'
          ? `Selesai meneliti penuh ${qualitative.documents.length} dokumen: ditemukan ${collected.length} saran kode & kutipan.`
          : `Analyzed ${qualitative.documents.length} documents: ${collected.length} suggestions found.`
      );
    } catch (err) {
      setAiError((err as Error).message);
    } finally {
      setAiBatchProgress(null);
      setAiLoading(false);
    }
  };

  // Deductive AI auto-coding strictly against the existing Codebook across 100% of ALL documents
  const analyzeByCodebookAllDocuments = async (overrideCodes?: QualCode[]) => {
    const targetCodes = overrideCodes ?? qualitative.codes;
    if (qualitative.documents.length === 0 || targetCodes.length === 0) return;
    setAiError(null);
    setAiLoading(true);
    const collected: GeminiSuggestion[] = [];
    const seenKeys = new Set<string>();
    const details = buildCodebookDetails(targetCodes);
    const codeNames = targetCodes.map((c) => c.name);
    let totalParts = 0;

    try {
      for (let i = 0; i < qualitative.documents.length; i++) {
        const doc = qualitative.documents[i];
        const chunks = splitTranscriptIntoChunks(doc.content, 7500, 450);
        totalParts += chunks.length;

        for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
          setAiBatchProgress(
            lang === 'id'
              ? `Mencocokkan Codebook · Dokumen ${i + 1}/${qualitative.documents.length}${chunks.length > 1 ? ` (Bagian ${cIdx + 1}/${chunks.length})` : ''}: ${doc.title}...`
              : `Matching Codebook · Doc ${i + 1}/${qualitative.documents.length} (Part ${cIdx + 1}/${chunks.length}): ${doc.title}...`
          );
          const data = (await invokeQualitativeGemini(
            {
              action: 'code_by_codebook',
              transcriptText: chunks[cIdx],
              documentTitle: doc.title,
              chunkIndex: cIdx,
              totalChunks: chunks.length,
              existingCodes: codeNames,
              codebookDetails: details,
            },
            userGeminiKey
          )) as {
            suggestions?: Omit<GeminiSuggestion, 'documentId' | 'documentTitle'>[];
          };
          for (const s of data.suggestions ?? []) {
            const matched = matchCodebookEntry(s.codeName ?? '', targetCodes);
            if (!matched || !s.exactQuote?.trim()) continue;
            const normQuote = s.exactQuote.trim().toLowerCase().replace(/\s+/g, ' ');
            const dedupKey = `${doc.id}::${matched.id}::${normQuote}`;
            if (seenKeys.has(dedupKey)) continue;
            seenKeys.add(dedupKey);
            const parentObj = matched.parentId
              ? targetCodes.find((c) => c.id === matched.parentId)
              : undefined;
            collected.push({
              ...s,
              codeName: matched.name,
              matchedCodeId: matched.id,
              isCodebookMatch: true,
              parentCode: parentObj?.name ?? s.parentCode,
              documentId: doc.id,
              documentTitle: doc.title,
            });
          }
        }
      }
      setAiSuggestions(collected);
      setAiDocFilter('all');
      setStatusMessage(
        collected.length > 0
          ? lang === 'id'
            ? `Selesai membaca penuh ${qualitative.documents.length} dokumen (${totalParts} bagian teks): ditemukan ${collected.length} kecocokan logis dengan Codebook.`
            : `Read ${qualitative.documents.length} documents (${totalParts} sections): ${collected.length} codebook matches found.`
          : lang === 'id'
            ? `Sudah membaca penuh ${qualitative.documents.length} dokumen, belum ditemukan kutipan yang cocok dengan definisi Codebook.`
            : `No matching segments found for the current Codebook.`
      );
    } catch (err) {
      setAiError((err as Error).message);
    } finally {
      setAiBatchProgress(null);
      setAiLoading(false);
    }
  };

  const applyGeneratedCodebook = (andCodeDocuments = false) => {
    if (aiGeneratedGroups.length === 0) return;
    const nextCodes = [...qualitative.codes];
    let added = 0;

    aiGeneratedGroups.forEach((grp, gIdx) => {
      const grpColor =
        grp.color && /^#[0-9a-fA-F]{6}$/.test(grp.color)
          ? grp.color
          : CODE_PALETTE[gIdx % CODE_PALETTE.length];
      let parent = nextCodes.find((c) => c.name.toLowerCase() === grp.groupName.toLowerCase());
      if (!parent) {
        parent = {
          id: `code_p_${Date.now()}_${gIdx}`,
          name: grp.groupName,
          color: grpColor,
          parentId: null,
          definition: grp.definition,
        };
        nextCodes.push(parent);
        added++;
      }
      for (const child of grp.codes ?? []) {
        const exists = nextCodes.some((c) => c.name.toLowerCase() === child.name.toLowerCase());
        if (!exists) {
          nextCodes.push({
            id: `code_c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: child.name,
            color: grpColor,
            parentId: parent.id,
            definition: child.definition,
          });
          added++;
        }
      }
    });

    onUpdateQualitative({ ...qualitative, codes: nextCodes });
    setAiGeneratedGroups([]);
    setShowAiCodebookModal(false);
    setStatusMessage(
      lang === 'id'
        ? `${added} code tematik dari judul penelitian ditambahkan ke Codebook.`
        : `${added} generated codes added to Codebook.`
    );
    if (andCodeDocuments && qualitative.documents.length > 0) {
      setShowAiDrawer(true);
      void analyzeByCodebookAllDocuments(nextCodes);
    }
  };

  const resolveSuggestionIntoQuote = (
    sug: GeminiSuggestion,
    codesAccumulator: QualCode[],
    quotesAccumulator: QualQuotation[]
  ) => {
    const targetDoc =
      qualitative.documents.find((d) => d.id === sug.documentId) ?? activeDoc;
    if (!targetDoc) return;

    const { startOffset, endOffset, resolvedText } = findQuoteSpanInContent(
      targetDoc.content,
      sug.exactQuote
    );
    const resolvedQuote = resolvedText;

    let pageNumber: number | undefined = undefined;
    if (targetDoc.pageTexts && targetDoc.pageTexts.length > 0) {
      const pIdx = targetDoc.pageTexts.findIndex(
        (pt) => pt.includes(resolvedQuote) || pt.toLowerCase().includes(resolvedQuote.toLowerCase())
      );
      if (pIdx !== -1) pageNumber = pIdx + 1;
    }

    let targetCode =
      (sug.matchedCodeId
        ? codesAccumulator.find((c) => c.id === sug.matchedCodeId)
        : undefined) ?? matchCodebookEntry(sug.codeName, codesAccumulator);
    if (!targetCode) {
      let parentId: string | null = null;
      if (sug.parentCode?.trim()) {
        let p = codesAccumulator.find(
          (c) => c.name.toLowerCase() === sug.parentCode!.toLowerCase()
        );
        if (!p) {
          p = {
            id: `code_p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: sug.parentCode.trim(),
            color: CODE_PALETTE[codesAccumulator.length % CODE_PALETTE.length],
            parentId: null,
          };
          codesAccumulator.push(p);
        }
        parentId = p.id;
      }
      targetCode = {
        id: `code_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: sug.codeName,
        color: CODE_PALETTE[codesAccumulator.length % CODE_PALETTE.length],
        parentId,
        definition: sug.definition,
      };
      codesAccumulator.push(targetCode);
    }

    // Merge into existing quotation if it covers the exact same text span
    const existingSameSpanIdx = quotesAccumulator.findIndex(
      (q) =>
        q.documentId === targetDoc.id &&
        ((q.startOffset === startOffset && q.endOffset === endOffset) ||
          q.exactText.trim().toLowerCase() === resolvedQuote.trim().toLowerCase())
    );
    if (existingSameSpanIdx !== -1) {
      const existing = quotesAccumulator[existingSameSpanIdx];
      const hasCode = existing.codeIds.includes(targetCode!.id);
      const nextCodeIds = hasCode ? existing.codeIds : [...existing.codeIds, targetCode!.id];
      const nextComment =
        sug.rationale && (!existing.comment || !existing.comment.includes(sug.rationale))
          ? existing.comment
            ? `${existing.comment}\n• [#${targetCode!.name}] ${sug.rationale}`
            : sug.rationale
          : existing.comment;
      quotesAccumulator[existingSameSpanIdx] = {
        ...existing,
        codeIds: nextCodeIds,
        comment: nextComment,
      };
    } else {
      quotesAccumulator.push({
        id: `qt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        documentId: targetDoc.id,
        startOffset,
        endOffset,
        exactText: resolvedQuote,
        pageNumber,
        codeIds: [targetCode.id],
        comment: sug.rationale,
        createdAt: new Date().toISOString(),
      });
    }
  };

  const applyAiSuggestion = (sug: GeminiSuggestion) => {
    const nextCodes = [...qualitative.codes];
    const nextQuotes = [...qualitative.quotations];
    resolveSuggestionIntoQuote(sug, nextCodes, nextQuotes);
    onUpdateQualitative({
      ...qualitative,
      codes: nextCodes,
      quotations: nextQuotes,
    });
    setAiSuggestions((prev) => prev.filter((item) => item !== sug));
  };

  const applyAllFilteredSuggestions = (itemsToApply: GeminiSuggestion[]) => {
    if (itemsToApply.length === 0) return;
    const nextCodes = [...qualitative.codes];
    const nextQuotes = [...qualitative.quotations];
    for (const sug of itemsToApply) {
      resolveSuggestionIntoQuote(sug, nextCodes, nextQuotes);
    }
    const { relations: nextRels } = inferLocalCodeRelations({
      ...qualitative,
      codes: nextCodes,
      quotations: nextQuotes,
    });
    onUpdateQualitative({
      ...qualitative,
      codes: nextCodes,
      quotations: nextQuotes,
      relations: nextRels,
      nodePositions: computeAutoNetworkLayout(nextCodes),
    });
    const appliedSet = new Set(itemsToApply);
    setAiSuggestions((prev) => prev.filter((item) => !appliedSet.has(item)));
    setStatusMessage(
      lang === 'id'
        ? `${itemsToApply.length} kutipan & code berhasil diterapkan ke proyek dan Network View.`
        : `${itemsToApply.length} quotations & codes applied.`
    );
  };

  const handleSaveMemo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!memoTitle.trim() || !memoBody.trim()) return;
    const now = new Date().toISOString();
    if (editingMemoId) {
      onUpdateQualitative({
        ...qualitative,
        memos: qualitative.memos.map((m) =>
          m.id === editingMemoId ? { ...m, title: memoTitle.trim(), content: memoBody.trim(), updatedAt: now } : m
        ),
      });
    } else {
      const m: QualMemo = {
        id: `memo_${Date.now()}`,
        title: memoTitle.trim(),
        content: memoBody.trim(),
        linkedDocIds: activeDoc ? [activeDoc.id] : [],
        linkedCodeIds: [],
        linkedQuotationIds: [],
        createdAt: now,
        updatedAt: now,
      };
      onUpdateQualitative({
        ...qualitative,
        memos: [m, ...qualitative.memos],
      });
    }
    setMemoTitle('');
    setMemoBody('');
    setEditingMemoId(null);
  };

  const searchMatches = useMemo(() => {
    const q = querySearch.trim().toLowerCase();
    if (!q) return [];
    return qualitative.documents.flatMap((doc) => {
      const lines = doc.content.split('\n');
      return lines
        .map((line, i) => ({ docTitle: doc.title, docId: doc.id, lineNum: i + 1, line }))
        .filter((item) => item.line.toLowerCase().includes(q));
    });
  }, [qualitative.documents, querySearch]);

  const deleteCodeById = (codeId: string) => {
    onUpdateQualitative({
      ...qualitative,
      codes: qualitative.codes
        .filter((c) => c.id !== codeId)
        .map((c) => (c.parentId === codeId ? { ...c, parentId: null } : c)),
      quotations: qualitative.quotations
        .map((q) => ({
          ...q,
          codeIds: q.codeIds.filter((id) => id !== codeId),
        }))
        .filter((q) => q.codeIds.length > 0),
      relations: qualitative.relations.filter(
        (r) => r.sourceCodeId !== codeId && r.targetCodeId !== codeId
      ),
    });
  };

  const renderCodeRow = (code: QualCode, isChild = false) => {
    const count = hierarchicalCodes.freqMap.get(code.id) ?? 0;
    return (
      <div
        key={code.id}
        className={`group flex items-center justify-between gap-2 py-1.5 rounded-lg text-xs hover:bg-stone-50 dark:hover:bg-slate-800/50 ${
          isChild ? 'pl-6 pr-2' : 'px-2.5'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: code.color }}
          />
          <span
            className={`truncate ${
              isChild
                ? 'font-normal text-slate-700 dark:text-slate-300'
                : 'font-semibold text-slate-800 dark:text-slate-100'
            }`}
            title={code.definition || code.name}
          >
            {code.name}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono text-[11px] tabular-nums text-slate-400">{count}</span>
          <button
            type="button"
            onClick={() => deleteCodeById(code.id)}
            className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-red-600"
            aria-label={`Hapus code ${code.name}`}
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#FBFBF9] dark:bg-[#0F172A]">
      {/* Top Qualitative Action Bar (Single Clean Row) */}
      <div className="relative z-20 bg-white dark:bg-slate-900 border-b border-stone-200 dark:border-slate-800 px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {[
            { id: 'reader' as const, label: lang === 'id' ? 'Dokumen & Coding' : 'Reader & Coding', icon: <BookOpen className="w-3.5 h-3.5" /> },
            { id: 'network' as const, label: 'Network View', icon: <Network className="w-3.5 h-3.5" /> },
            { id: 'queries' as const, label: lang === 'id' ? 'Matriks & Word Cloud' : 'Matrices & Word Cloud', icon: <BarChart2 className="w-3.5 h-3.5" /> },
            { id: 'memos' as const, label: lang === 'id' ? 'Memo & Kutipan' : 'Memos & Quotes', icon: <StickyNote className="w-3.5 h-3.5" /> },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="qualTabPill"
                    transition={{ type: 'spring', stiffness: 440, damping: 32 }}
                    className="absolute inset-0 rounded-lg bg-[#0F766E]"
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  {tab.icon}
                  <span>{tab.label}</span>
                </span>
              </button>
            );
          })}
        </div>

        {/* Clean 3-Control Right Action Group */}
        <div className="flex items-center gap-1.5">
          {/* Hidden multi-file & codebook inputs */}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".txt,.md,.docx,.pdf"
            className="hidden"
            onChange={handleFileUpload}
          />
          <input
            ref={codebookInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,.tsv,.json"
            className="hidden"
            onChange={handleCodebookUpload}
          />

          {/* + Tambah Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setOpenExportMenu(false);
                setOpenAddMenu((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59] whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{lang === 'id' ? 'Tambah' : 'Add'}</span>
              <ChevronDown className="w-3 h-3 opacity-80" />
            </button>

            {openAddMenu && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setOpenAddMenu(false)} />
                <div className="absolute right-0 top-full mt-1.5 w-60 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 shadow-lg py-1.5 z-40 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenAddMenu(false);
                      setShowNewDocModal(true);
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span>{lang === 'id' ? 'Buat Transkrip Wawancara' : 'New Transcript'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenAddMenu(false);
                      fileInputRef.current?.click();
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span>{lang === 'id' ? 'Multi-Impor TXT / DOCX / PDF' : 'Multi-Import Docs'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenAddMenu(false);
                      codebookInputRef.current?.click();
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                  >
                    <Tag className="w-3.5 h-3.5 text-amber-600" />
                    <span>{lang === 'id' ? 'Impor Codebook (XLSX/CSV)' : 'Import Codebook'}</span>
                  </button>
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowAiDrawer((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
              showAiDrawer
                ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                : 'border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30'
            }`}
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>{lang === 'id' ? 'Asisten AI' : 'AI Assistant'}</span>
          </button>

          {/* Ekspor & Laporan Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setOpenAddMenu(false);
                setOpenExportMenu((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{lang === 'id' ? 'Ekspor' : 'Export'}</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>

            {openExportMenu && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setOpenExportMenu(false)} />
                <div className="absolute right-0 top-full mt-1.5 w-56 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 shadow-lg py-1.5 z-40 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenExportMenu(false);
                      const bytes = exportCodebookToXlsxBytes(qualitative);
                      triggerBlobDownload(
                        bytes,
                        `${projectName}_codebook.xlsx`,
                        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                      );
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-500" />
                    <span>Unduh Codebook (XLSX)</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setOpenExportMenu(false);
                      const bytes = await exportQualitativeToDocxBytes(projectName, qualitative);
                      triggerBlobDownload(
                        bytes,
                        `${projectName}_laporan_kualitatif.docx`,
                        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                      );
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-500" />
                    <span>Unduh Laporan (DOCX)</span>
                  </button>
                  {onNavigateModule && (
                    <>
                      <div className="my-1 border-t border-stone-200 dark:border-slate-800" />
                      <button
                        type="button"
                        onClick={() => {
                          setOpenExportMenu(false);
                          onNavigateModule('report');
                        }}
                        className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 font-semibold text-[#0F766E] dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/30"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>{lang === 'id' ? 'Susun Naskah Laporan' : 'Write Full Report'}</span>
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {statusMessage && (
        <div className="px-4 py-2 bg-teal-50 dark:bg-teal-950/40 text-xs text-[#0F766E] dark:text-teal-300 border-b border-teal-200 dark:border-teal-900 flex items-center justify-between">
          <span>{statusMessage}</span>
          <button type="button" onClick={() => setStatusMessage(null)} className="p-0.5">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {importError && (
        <div className="px-4 py-2 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 border-b border-red-200 dark:border-red-900 flex items-center justify-between">
          <span>{importError}</span>
          <button type="button" onClick={() => setImportError(null)} className="p-0.5">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Layout */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* LEFT EXPLORER: Documents + Hierarchical Codebook */}
        <aside className="w-full lg:w-76 shrink-0 bg-white dark:bg-slate-900 border-b lg:border-b-0 lg:border-r border-stone-200 dark:border-slate-800 flex flex-col min-h-0">
          {/* Documents & Document Groups section */}
          <div className="p-3 border-b border-stone-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="font-display text-xs font-bold text-slate-800 dark:text-slate-100">
                  {lang === 'id' ? 'Dokumen / Wawancara' : 'Documents / Interviews'}
                </span>
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  ({qualitative.documents.length})
                </span>
              </div>
              <button
                type="button"
                onClick={openCreateGroupModal}
                data-testid="add-doc-group-btn"
                title="Buat grup dokumen untuk membandingkan kategori narasumber (mis. Laki-laki vs Perempuan)"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 text-[#0F766E] dark:text-teal-300 hover:bg-teal-100/70"
              >
                <Users className="w-3 h-3" />
                <span>+ Grup</span>
              </button>
            </div>

            {/* Document Groups Filter Strip */}
            {documentGroups.length > 0 && (
              <div className="flex flex-wrap items-center gap-1" data-testid="doc-group-filter-bar">
                <button
                  type="button"
                  onClick={() => setActiveDocGroupFilter('all')}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors ${
                    activeDocGroupFilter === 'all'
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Semua
                </button>
                {documentGroups.map((grp) => {
                  const active = activeDocGroupFilter === grp.id;
                  return (
                    <div
                      key={grp.id}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors ${
                        active
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                          : 'border-stone-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveDocGroupFilter(active ? 'all' : grp.id)}
                        className="inline-flex items-center gap-1"
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: grp.color }}
                        />
                        <span>{grp.name}</span>
                        <span className="font-mono opacity-70">({grp.documentIds.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditGroupModal(grp)}
                        aria-label={`Kelola grup ${grp.name}`}
                        className="opacity-65 hover:opacity-100 ml-0.5"
                      >
                        <Edit3 className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="max-h-40 overflow-y-auto space-y-1">
              {filteredDocuments.length === 0 ? (
                <p className="text-[11px] text-slate-400 py-2">
                  {qualitative.documents.length === 0
                    ? lang === 'id'
                      ? 'Belum ada dokumen atau transkrip wawancara.'
                      : 'No interview documents yet.'
                    : lang === 'id'
                      ? 'Belum ada dokumen di grup ini.'
                      : 'No documents in this group.'}
                </p>
              ) : (
                filteredDocuments.map((doc) => {
                  const qCount = qualitative.quotations.filter((q) => q.documentId === doc.id).length;
                  const docGrps = documentGroups.filter((g) => g.documentIds.includes(doc.id));
                  const active = activeDoc?.id === doc.id;
                  return (
                    <div
                      key={doc.id}
                      onClick={() => {
                        setActiveDocId(doc.id);
                        setActiveTab('reader');
                      }}
                      className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs cursor-pointer transition-colors ${
                        active
                          ? 'bg-teal-50 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-300 font-semibold'
                          : 'hover:bg-stone-100 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{doc.title}</span>
                          {doc.sourceType === 'pdf' && (
                            <span className="text-[9px] font-mono uppercase px-1 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 shrink-0">
                              PDF
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate pl-5 flex items-center gap-1.5 flex-wrap">
                          <span>
                            {doc.attributes.participant
                              ? `${doc.attributes.participant} · `
                              : doc.pageCount
                                ? `${doc.pageCount} hal. · `
                                : ''}
                            {qCount} kutipan
                          </span>
                          {docGrps.map((g) => (
                            <span
                              key={g.id}
                              style={{ borderColor: `${g.color}55`, color: g.color }}
                              className="inline-flex items-center gap-1 px-1 py-0.2 rounded border bg-white/80 dark:bg-slate-900/80 text-[9px] font-semibold"
                            >
                              {g.name}
                            </span>
                          ))}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateQualitative({
                            ...qualitative,
                            documents: qualitative.documents.filter((d) => d.id !== doc.id),
                            documentGroups: documentGroups.map((g) => ({
                              ...g,
                              documentIds: g.documentIds.filter((id) => id !== doc.id),
                            })),
                            quotations: qualitative.quotations.filter((q) => q.documentId !== doc.id),
                          });
                        }}
                        aria-label={`Hapus ${doc.title}`}
                        className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Codebook section */}
          <div className="flex-1 min-h-0 flex flex-col p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="font-display text-xs font-bold text-slate-800 dark:text-slate-100">
                Codebook ({qualitative.codes.length})
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setCodeColor(CODE_PALETTE[qualitative.codes.length % CODE_PALETTE.length]);
                    setShowNewCodeModal(true);
                  }}
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#0F766E] dark:text-teal-400 hover:underline"
                >
                  <Plus className="w-3 h-3" />
                  <span>Code</span>
                </button>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setOpenCodebookMenu((v) => !v)}
                    aria-label="Opsi Codebook"
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-stone-200 dark:border-slate-700 text-[10px] font-medium hover:bg-stone-100 dark:hover:bg-slate-800"
                  >
                    <span>Opsi</span>
                    <ChevronDown className="w-2.5 h-2.5" />
                  </button>
                  {openCodebookMenu && (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setOpenCodebookMenu(false)} />
                      <div className="absolute right-0 top-full mt-1 w-48 rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 shadow-lg py-1 z-40 text-[11px]">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenCodebookMenu(false);
                            codebookInputRef.current?.click();
                          }}
                          className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                          <Upload className="w-3 h-3" />
                          <span>Impor Codebook (XLSX/CSV)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenCodebookMenu(false);
                            setAiStudyTitle(projectName);
                            setShowAiCodebookModal(true);
                          }}
                          className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                        >
                          <Wand2 className="w-3 h-3" />
                          <span>AI Susun dari Judul</span>
                        </button>
                        <button
                          type="button"
                          disabled={
                            aiLoading ||
                            qualitative.codes.length === 0 ||
                            qualitative.documents.length === 0
                          }
                          onClick={() => {
                            setOpenCodebookMenu(false);
                            setShowAiDrawer(true);
                            if (userGeminiKey.trim()) {
                              void analyzeByCodebookAllDocuments();
                            }
                          }}
                          className="w-full px-3 py-1.5 text-left flex items-center gap-2 font-semibold text-[#0F766E] dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/30 disabled:opacity-40"
                        >
                          <Tag className="w-3 h-3" />
                          <span>Auto-Coding Semua Dokumen</span>
                        </button>
                        <button
                          type="button"
                          disabled={aiLoading || qualitative.codes.length < 2}
                          onClick={() => {
                            setOpenCodebookMenu(false);
                            if (!userGeminiKey.trim()) setShowAiDrawer(true);
                            callGeminiQualitative('group_codebook');
                          }}
                          className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-40"
                        >
                          <FolderTree className="w-3 h-3" />
                          <span>Kelompokkan Kode (AI)</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-0.5">
              {qualitative.codes.length === 0 ? (
                <p className="text-[11px] text-slate-400 py-2">
                  {lang === 'id'
                    ? 'Blok teks di wawancara/PDF, impor codebook, atau buat dengan AI dari judul penelitian.'
                    : 'Highlight interview text, import a codebook, or generate one with AI.'}
                </p>
              ) : (
                hierarchicalCodes.roots.map((root) => {
                  const children = hierarchicalCodes.childrenByParent.get(root.id) ?? [];
                  return (
                    <div key={root.id} className="space-y-0.5">
                      {renderCodeRow(root, false)}
                      {children.map((child) => renderCodeRow(child, true))}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </aside>

        {/* CENTER MAIN WORKSPACE */}
        <main className="flex-1 min-w-0 min-h-0 overflow-y-auto p-4 sm:p-6">
          {/* TAB 1: READER & CODING */}
          {activeTab === 'reader' && (
            <>
              {!activeDoc ? (
                <div className="h-full flex items-center justify-center">
                  <motion.div
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 26 }}
                    className="max-w-3xl w-full rounded-2xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 overflow-hidden shadow-xs"
                  >
                    {/* Indonesian Fieldwork Banner */}
                    <div className="relative h-36 sm:h-40 overflow-hidden">
                      <img
                        src="/src/assets/images/indo_fieldwork_desk_1796217932920.jpg"
                        alt="Suasana kerja riset kualitatif Indonesia"
                        className="w-full h-full object-cover"
                      />
                      <div
                        className="absolute inset-0 bg-gradient-to-t from-slate-950/82 via-slate-950/42 to-transparent"
                        aria-hidden="true"
                      />
                      <div className="absolute bottom-4 left-5 right-5 text-white">
                        <div className="text-[11px] font-medium text-teal-200">
                          {lang === 'id' ? 'Panduan Riset Kualitatif · nothink by nad' : 'Qualitative Guide · nothink by nad'}
                        </div>
                        <h2 className="font-display text-lg sm:text-xl font-bold mt-0.5">
                          {lang === 'id' ? 'Mulai Analisis Wawancara & Dokumen' : 'Start Interview & Document Analysis'}
                        </h2>
                      </div>
                    </div>

                    <div className="p-5 sm:p-6 space-y-5">
                      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-stone-200 dark:divide-slate-800 text-xs">
                        <div className="py-2 sm:py-0 sm:pr-4">
                          <div className="font-display font-bold text-[#0F766E] dark:text-teal-400">
                            01. Masukkan Dokumen
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                            {lang === 'id'
                              ? 'Tulis transkrip wawancara atau multi-impor PDF, DOCX & TXT sekaligus.'
                              : 'Write interview transcripts or multi-import PDF, DOCX, and TXT files.'}
                          </p>
                        </div>
                        <div className="py-2 sm:py-0 sm:px-4">
                          <div className="font-display font-bold text-[#0F766E] dark:text-teal-400">
                            02. Tandai Kutipan
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                            {lang === 'id'
                              ? 'Blok kalimat untuk langsung muncul pop-up coding, atau minta Asisten AI meneliti semua file.'
                              : 'Highlight text to open coding pop-up, or run AI across all files.'}
                          </p>
                        </div>
                        <div className="py-2 sm:py-0 sm:pl-4">
                          <div className="font-display font-bold text-[#0F766E] dark:text-teal-400">
                            03. Network & Laporan
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                            {lang === 'id'
                              ? 'Lihat Network View, Word Cloud, lalu rangkum menjadi laporan penelitian utuh.'
                              : 'Inspect Network View, Word Cloud, and write your final report.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 pt-1">
                        <button
                          type="button"
                          onClick={() => setShowNewDocModal(true)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59] shadow-xs whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{lang === 'id' ? 'Buat Transkrip Wawancara' : 'New Transcript'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-stone-300 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 whitespace-nowrap"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>{lang === 'id' ? 'Multi-Impor TXT / DOCX / PDF' : 'Multi-Import Files'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAiStudyTitle(projectName);
                            setShowAiCodebookModal(true);
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 whitespace-nowrap"
                        >
                          <Wand2 className="w-3.5 h-3.5" />
                          <span>{lang === 'id' ? 'Susun Codebook dengan AI' : 'AI Codebook'}</span>
                        </button>
                      </div>
                    </div>
                  </motion.div>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Document Header */}
                  <div className="rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                        {activeDoc.title}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {activeDoc.attributes.participant
                          ? `Narasumber: ${activeDoc.attributes.participant}`
                          : activeDoc.sourceType.toUpperCase()}
                        {activeDoc.pageCount ? ` · ${activeDoc.pageCount} halaman` : ''}
                        {activeDoc.attributes.role ? ` · ${activeDoc.attributes.role}` : ''}
                        {activeDoc.attributes.location ? ` · ${activeDoc.attributes.location}` : ''}
                        {' · '}
                        {docQuotations.length} kutipan terkode
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      {qualitative.codes.length > 0 && (
                        <button
                          type="button"
                          disabled={aiLoading}
                          onClick={() => {
                            setShowAiDrawer(true);
                            if (userGeminiKey.trim()) {
                              void callGeminiQualitative('code_by_codebook');
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-50 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-300 border border-teal-200 dark:border-teal-800 hover:bg-teal-100/70 disabled:opacity-40"
                        >
                          <Tag className="w-3.5 h-3.5" />
                          <span>
                            {lang === 'id' ? 'Coding Sesuai Codebook (AI)' : 'Auto-Code by Codebook'}
                          </span>
                        </button>
                      )}
                      <span className="text-[11px] text-[#0F766E] dark:text-teal-400 font-medium">
                        {lang === 'id'
                          ? docQuotations.length > 0
                            ? 'Klik teks berwarna untuk lihat alasannya · Blok kalimat untuk coding manual'
                            : 'Tip: Blok kalimat pada dokumen untuk memunculkan Pop-Up Coding'
                          : 'Click highlighted text to inspect rationale · Select text to code'}
                      </span>
                    </div>
                  </div>

                  {/* Sticky Color Legend Bar while scrolling */}
                  {docCodeLegend.length > 0 && (
                    <div
                      data-testid="doc-color-legend"
                      className="sticky top-0 z-10 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border border-stone-200 dark:border-slate-800 px-3.5 py-2 shadow-xs flex flex-wrap items-center gap-2 text-xs"
                    >
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
                        {lang === 'id' ? 'Arti Warna:' : 'Color Legend:'}
                      </span>
                      {docCodeLegend.map(({ code, count, quoteIds }) => {
                        const isActiveInFocus = focusedQuote?.codeIds.includes(code.id) ?? false;
                        return (
                          <button
                            key={code.id}
                            type="button"
                            onClick={() => {
                              const currentIdx = focusedQuote ? quoteIds.indexOf(focusedQuote.id) : -1;
                              const nextId = quoteIds[(currentIdx + 1) % quoteIds.length];
                              const nextQ = docQuotations.find((q) => q.id === nextId) ?? null;
                              selectQuoteForInspection(nextQ);
                              if (nextQ) {
                                document
                                  .getElementById(`quote-mark-${nextQ.id}`)
                                  ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                              }
                            }}
                            title={code.definition || `Lompat ke kutipan #${code.name}`}
                            style={{
                              borderColor: isActiveInFocus ? code.color : `${code.color}55`,
                              backgroundColor: isActiveInFocus ? `${code.color}22` : `${code.color}12`,
                            }}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-all ${
                              isActiveInFocus ? 'ring-1 ring-amber-400 font-semibold' : 'hover:opacity-85'
                            }`}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: code.color }}
                            />
                            <span className="text-slate-800 dark:text-slate-100">{code.name}</span>
                            <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                              ({count})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Clean Document Reader + On-Click Right Explanation Inspector (no permanent Margin Stripes clutter) */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                    <div className={`${focusedQuote ? 'xl:col-span-8' : 'xl:col-span-12'} min-w-0`}>
                      {activeDoc.sourceType === 'pdf' && activeDoc.pdfBase64 ? (
                        <PdfVisualViewer
                          lang={lang}
                          pdfBase64={activeDoc.pdfBase64}
                          docContent={activeDoc.content}
                          pageTexts={activeDoc.pageTexts}
                          quotations={docQuotations}
                          codes={qualitative.codes}
                          focusedQuoteId={focusedQuoteId}
                          onSelectQuote={(qid) => {
                            const found = docQuotations.find((item) => item.id === qid) ?? null;
                            selectQuoteForInspection(found);
                          }}
                          onTextSelected={(sel) => openCodingPopup(sel)}
                        />
                      ) : (
                        <div
                          ref={transcriptRef}
                          onMouseUp={handleTranscriptMouseUp}
                          data-testid="transcript-reader"
                          className="rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-6 text-sm leading-7 whitespace-pre-wrap text-slate-800 dark:text-slate-200 select-text font-sans"
                        >
                          {renderedTranscript}
                        </div>
                      )}
                    </div>

                    {/* Right Quote Explanation Panel (appears cleanly only when user clicks a colored highlight) */}
                    <AnimatePresence>
                      {focusedQuote && (() => {
                        const linkedCodes = focusedQuote.codeIds
                          .map((cid) => qualitative.codes.find((c) => c.id === cid))
                          .filter(Boolean) as QualCode[];
                        const accentColor = linkedCodes[0]?.color ?? '#0F766E';
                        return (
                          <motion.aside
                            key={focusedQuote.id}
                            initial={{ opacity: 0, x: 16 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: 16 }}
                            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                            data-testid="quote-inspector-panel"
                            style={{ borderTop: `4px solid ${accentColor}` }}
                            className="xl:col-span-4 xl:sticky xl:top-14 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-4 shadow-md space-y-3.5"
                          >
                            <div className="flex items-center justify-between gap-2 border-b border-stone-100 dark:border-slate-800 pb-2.5">
                              <div>
                                <h3 className="font-display text-xs font-bold text-slate-900 dark:text-white">
                                  {lang === 'id' ? 'Penjelasan Kutipan Terpilih' : 'Selected Quote Details'}
                                </h3>
                                {focusedQuote.pageNumber && (
                                  <span className="text-[10px] font-mono text-slate-400">
                                    Halaman {focusedQuote.pageNumber}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => selectQuoteForInspection(null)}
                                aria-label="Tutup penjelasan kutipan"
                                className="p-1 rounded text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800 hover:text-slate-700"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>

                            {/* Linked Code(s) + Definition from Codebook */}
                            <div className="space-y-2">
                              {linkedCodes.map((c) => {
                                const parent = c.parentId
                                  ? qualitative.codes.find((p) => p.id === c.parentId)
                                  : undefined;
                                return (
                                  <div
                                    key={c.id}
                                    className="rounded-lg border border-stone-200 dark:border-slate-800 bg-[#FBFBF9] dark:bg-slate-950 p-2.5 space-y-1"
                                  >
                                    <div className="flex items-center gap-2 text-xs font-bold">
                                      <span
                                        className="w-3 h-3 rounded-xs shrink-0"
                                        style={{ backgroundColor: c.color }}
                                      />
                                      <span style={{ color: c.color }}>#{c.name}</span>
                                      {parent && (
                                        <span className="text-[10px] font-normal text-slate-500">
                                          · {parent.name}
                                        </span>
                                      )}
                                    </div>
                                    {c.definition && (
                                      <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed pl-5">
                                        {c.definition}
                                      </p>
                                    )}
                                  </div>
                                );
                              })}
                            </div>

                            {/* Verbatim Quote */}
                            <div
                              style={{ borderLeft: `3px solid ${accentColor}` }}
                              className="pl-3 py-1 bg-stone-50/70 dark:bg-slate-950/60 rounded-r-lg"
                            >
                              <div className="text-[10px] uppercase tracking-wide font-semibold text-slate-400 mb-0.5">
                                Kutipan Wawancara
                              </div>
                              <p className="text-xs italic text-slate-700 dark:text-slate-200 leading-relaxed">
                                &ldquo;{focusedQuote.exactText}&rdquo;
                              </p>
                            </div>

                            {/* Rationale / Alasan Kenapa Dipilih */}
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between">
                                <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
                                  {lang === 'id' ? 'Alasan / Penjelasan Dipilih:' : 'Why This Was Selected:'}
                                </span>
                                {!isEditingQuoteComment && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingQuoteComment(focusedQuote.comment ?? '');
                                      setIsEditingQuoteComment(true);
                                    }}
                                    className="text-[11px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline"
                                  >
                                    {focusedQuote.comment ? 'Edit' : '+ Tambah Alasan'}
                                  </button>
                                )}
                              </div>

                              {isEditingQuoteComment ? (
                                <div className="space-y-2">
                                  <textarea
                                    rows={3}
                                    value={editingQuoteComment}
                                    onChange={(e) => setEditingQuoteComment(e.target.value)}
                                    placeholder="Tulis penjelasan kenapa kalimat ini cocok dengan code tersebut..."
                                    className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-2 text-xs leading-relaxed"
                                  />
                                  <div className="flex justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setIsEditingQuoteComment(false)}
                                      className="px-2.5 py-1 rounded text-[11px] border border-stone-300 dark:border-slate-700"
                                    >
                                      Batal
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const cleaned = editingQuoteComment.trim();
                                        onUpdateQualitative({
                                          ...qualitative,
                                          quotations: qualitative.quotations.map((item) =>
                                            item.id === focusedQuote.id
                                              ? { ...item, comment: cleaned || undefined }
                                              : item
                                          ),
                                        });
                                        setIsEditingQuoteComment(false);
                                      }}
                                      className="px-2.5 py-1 rounded text-[11px] font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
                                    >
                                      Simpan Alasan
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="rounded-lg bg-amber-50/60 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-900/50 p-3 text-xs text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                                  {focusedQuote.comment?.trim()
                                    ? focusedQuote.comment
                                    : lang === 'id'
                                      ? 'Belum ada catatan alasan khusus untuk kutipan ini. Klik "+ Tambah Alasan" jika ingin menuliskan interpretasi peneliti.'
                                      : 'No rationale note added yet.'}
                                </div>
                              )}
                            </div>

                            {/* Delete Coding Action */}
                            <div className="pt-2 border-t border-stone-100 dark:border-slate-800 flex items-center justify-between">
                              <button
                                type="button"
                                onClick={() => {
                                  const removeId = focusedQuote.id;
                                  selectQuoteForInspection(null);
                                  onUpdateQualitative({
                                    ...qualitative,
                                    quotations: qualitative.quotations.filter((item) => item.id !== removeId),
                                  });
                                }}
                                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-red-600 hover:text-red-700"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Hapus Coding Kutipan Ini</span>
                              </button>
                            </div>
                          </motion.aside>
                        );
                      })()}
                    </AnimatePresence>
                  </div>
                </div>
              )}
            </>
          )}

          {/* TAB 2: LOGIC-DRIVEN INTERACTIVE NETWORK VIEW (AUTO + AI + MANUAL) */}
          {activeTab === 'network' && (
            <div className="space-y-4">
              <div className="rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      Peta Logika &amp; Relasi Konsep (Network View)
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Node berfrekuensi tinggi bertindak sebagai pusat pengaruh. Klik node atau garis panah untuk melihat logika sebab-akibat / mitigasinya.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={qualitative.codes.length === 0}
                      onClick={() => {
                        onUpdateQualitative({
                          ...qualitative,
                          nodePositions: computeAutoNetworkLayout(qualitative.codes),
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-stone-300 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-40"
                    >
                      <Wand2 className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>Rapikan Tata Letak</span>
                    </button>

                    <button
                      type="button"
                      disabled={qualitative.codes.length < 2}
                      onClick={() => {
                        const res = inferLocalCodeRelations(qualitative);
                        onUpdateQualitative({
                          ...qualitative,
                          relations: res.relations,
                          nodePositions: computeAutoNetworkLayout(qualitative.codes),
                        });
                        if (res.relations.length > 0) {
                          setSelectedRelationId(res.relations[res.relations.length - 1].id);
                        }
                        setStatusMessage(
                          lang === 'id'
                            ? `Auto-network logis menambahkan ${res.addedCount} relasi berbasis frekuensi, polaritas & co-occurrence.`
                            : `Local logic network added ${res.addedCount} relations.`
                        );
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59] disabled:opacity-40"
                    >
                      <Network className="w-3.5 h-3.5" />
                      <span>Auto-Hubungkan Logis</span>
                    </button>

                    <button
                      type="button"
                      disabled={aiLoading || qualitative.codes.length < 2}
                      onClick={() => {
                        if (!userGeminiKey.trim()) setShowAiDrawer(true);
                        callGeminiQualitative('build_network');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 hover:bg-amber-100/70 disabled:opacity-40"
                    >
                      <Network className="w-3.5 h-3.5" />
                      <span>AI Bangun Logika Network</span>
                    </button>

                    <button
                      type="button"
                      disabled={qualitative.codes.length < 2}
                      onClick={() => setShowManualRelForm((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors disabled:opacity-40 ${
                        showManualRelForm
                          ? 'border-[#0F766E] bg-teal-50 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-300'
                          : 'border-stone-300 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>+ Relasi Manual</span>
                    </button>
                  </div>
                </div>

                <AnimatePresence>
                  {showManualRelForm && (
                    <motion.form
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      onSubmit={handleAddRelation}
                      className="overflow-hidden space-y-2 pt-3 border-t border-stone-100 dark:border-slate-800"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={relSourceId}
                          onChange={(e) => setRelSourceId(e.target.value)}
                          aria-label="Pilih code sumber relasi"
                          className="rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                        >
                          <option value="">Code Sumber...</option>
                          {qualitative.codes.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <select
                          value={relType}
                          onChange={(e) => setRelType(e.target.value as QualRelationType)}
                          aria-label="Pilih jenis relasi"
                          className="rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                        >
                          {Object.entries(RELATION_LABELS).map(([k, info]) => (
                            <option key={k} value={k}>
                              {info.id}
                            </option>
                          ))}
                        </select>
                        <select
                          value={relTargetId}
                          onChange={(e) => setRelTargetId(e.target.value)}
                          aria-label="Pilih code tujuan relasi"
                          className="rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                        >
                          <option value="">Code Tujuan...</option>
                          {qualitative.codes.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <select
                          value={relStrengthInput}
                          onChange={(e) => setRelStrengthInput(e.target.value as 'high' | 'medium' | 'low')}
                          aria-label="Kekuatan hubungan"
                          className="rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                        >
                          <option value="high">Kuat (High)</option>
                          <option value="medium">Sedang (Medium)</option>
                          <option value="low">Lemah (Low)</option>
                        </select>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={relReasonInput}
                          onChange={(e) => setRelReasonInput(e.target.value)}
                          placeholder="Alasan logika hubungan (mis. Dukungan kader meringankan beban biaya transport warga)..."
                          className="flex-1 min-w-60 rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-1.5 text-xs"
                        />
                        <button
                          type="submit"
                          disabled={!relSourceId || !relTargetId || relSourceId === relTargetId}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59] disabled:opacity-40"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Hubungkan</span>
                        </button>
                      </div>
                    </motion.form>
                  )}
                </AnimatePresence>
              </div>

              <div className="rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-3.5 space-y-3">
                {qualitative.codes.length === 0 ? (
                  <div className="py-20 text-center text-xs text-slate-400">
                    Buat minimal 2 code pada dokumen wawancara untuk memvisualisasikan Network View.
                  </div>
                ) : (
                  <div className="relative">
                    <svg
                      ref={svgRef}
                      data-testid="network-view-svg"
                      viewBox="0 0 640 380"
                      onMouseMove={handleNetworkMouseMove}
                      onMouseUp={() => setDraggingCodeId(null)}
                      onMouseLeave={() => setDraggingCodeId(null)}
                      onClick={(e) => {
                        if ((e.target as Element).tagName === 'rect' && (e.target as Element).getAttribute('data-bg') === 'true') {
                          setSelectedNetworkCodeId(null);
                          setSelectedRelationId(null);
                        }
                      }}
                      className="w-full h-[460px] bg-[#FBFBF9] dark:bg-slate-950 rounded-xl border border-stone-200 dark:border-slate-800 select-none"
                    >
                      <defs>
                        <pattern id="netDotGrid" width="22" height="22" patternUnits="userSpaceOnUse">
                          <circle
                            cx="2"
                            cy="2"
                            r="1.1"
                            className="fill-stone-300/75 dark:fill-slate-700/65"
                          />
                        </pattern>
                        <filter id="netNodeShadow" x="-15%" y="-20%" width="130%" height="150%">
                          <feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#0F172A" floodOpacity="0.1" />
                        </filter>
                        {Object.entries(RELATION_LABELS).map(([k, info]) => (
                          <marker
                            key={k}
                            id={`arrow_${k}`}
                            markerWidth="9"
                            markerHeight="7"
                            refX="8"
                            refY="3.5"
                            orient="auto"
                          >
                            <polygon points="0 0.5, 8.5 3.5, 0 6.5" fill={info.color} />
                          </marker>
                        ))}
                      </defs>

                      <rect width="640" height="380" fill="url(#netDotGrid)" data-bg="true" />

                      {/* Curved border-clipped Bezier relations */}
                      {(() => {
                        const pairCounts = new Map<string, number>();
                        const clipToBoxBorder = (
                          from: { x: number; y: number },
                          toward: { x: number; y: number },
                          pad: number
                        ) => {
                          const vx = toward.x - from.x;
                          const vy = toward.y - from.y;
                          const hw = 78 + pad;
                          const hh = 21 + pad;
                          const sx = vx !== 0 ? hw / Math.abs(vx) : Infinity;
                          const sy = vy !== 0 ? hh / Math.abs(vy) : Infinity;
                          const t = Math.min(1, Math.min(sx, sy));
                          return { x: from.x + vx * t, y: from.y + vy * t };
                        };

                        const edgeData = qualitative.relations
                          .map((rel, relIdx) => {
                            const p1 = nodePositions[rel.sourceCodeId];
                            const p2 = nodePositions[rel.targetCodeId];
                            if (!p1 || !p2) return null;

                            const pairKey = [rel.sourceCodeId, rel.targetCodeId].sort().join('__');
                            const occ = pairCounts.get(pairKey) ?? 0;
                            pairCounts.set(pairKey, occ + 1);

                            const dx = p2.x - p1.x;
                            const dy = p2.y - p1.y;
                            const dist = Math.hypot(dx, dy) || 1;
                            const nx = -dy / dist;
                            const ny = dx / dist;

                            const isTightHorizontal = Math.abs(dy) < 28 && dist < 245;
                            let cx: number;
                            let cy: number;
                            if (isTightHorizontal) {
                              const midY = (p1.y + p2.y) / 2;
                              const archUp = midY > 95;
                              const archDist = 68 + occ * 24;
                              cx = (p1.x + p2.x) / 2;
                              cy = archUp ? midY - archDist : midY + archDist;
                            } else {
                              const dirSign = occ % 2 === 0 ? 1 : -1;
                              const bend =
                                dist < 20
                                  ? 0
                                  : occ > 0
                                    ? dirSign * (28 + Math.floor(occ / 2) * 18)
                                    : (relIdx % 2 === 0 ? 1 : -1) * 18;
                              cx = (p1.x + p2.x) / 2 + nx * bend;
                              cy = (p1.y + p2.y) / 2 + ny * bend;
                            }

                            const sPt = clipToBoxBorder(p1, { x: cx, y: cy }, 2);
                            const ePt = clipToBoxBorder(p2, { x: cx, y: cy }, 4);
                            const lx = 0.25 * sPt.x + 0.5 * cx + 0.25 * ePt.x;
                            const ly = 0.25 * sPt.y + 0.5 * cy + 0.25 * ePt.y;
                            const info = RELATION_LABELS[rel.relation] ?? RELATION_LABELS.associated_with;
                            const isEdgeSelected = selectedRelationId === rel.id;
                            const isConnectedToSelected = selectedRelationId
                              ? isEdgeSelected
                              : !selectedNetworkCodeId ||
                                rel.sourceCodeId === selectedNetworkCodeId ||
                                rel.targetCodeId === selectedNetworkCodeId;
                            const shortLabel = lang === 'id' ? info.shortId : info.en;
                            const pillW = Math.max(76, Math.round(shortLabel.length * 5.6 + 16));
                            const baseStroke =
                              rel.strength === 'high' ? 2.7 : rel.strength === 'low' ? 1.4 : 2.0;

                            return {
                              rel,
                              sPt,
                              ePt,
                              cx,
                              cy,
                              lx,
                              ly,
                              info,
                              isEdgeSelected,
                              isConnectedToSelected,
                              shortLabel,
                              pillW,
                              baseStroke,
                            };
                          })
                          .filter((x): x is NonNullable<typeof x> => x !== null);

                        return (
                          <>
                            {edgeData.map((ed) => {
                              const pathD = `M ${ed.sPt.x.toFixed(1)} ${ed.sPt.y.toFixed(1)} Q ${ed.cx.toFixed(1)} ${ed.cy.toFixed(1)} ${ed.ePt.x.toFixed(1)} ${ed.ePt.y.toFixed(1)}`;
                              return (
                                <g
                                  key={ed.rel.id}
                                  style={{ opacity: ed.isConnectedToSelected ? 1 : 0.16 }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedNetworkCodeId(null);
                                    setSelectedRelationId((prev) =>
                                      prev === ed.rel.id ? null : ed.rel.id
                                    );
                                  }}
                                  className="cursor-pointer transition-opacity duration-200"
                                >
                                  {/* Wide invisible hit target for easy arrow clicking */}
                                  <path d={pathD} fill="none" stroke="transparent" strokeWidth={14} />
                                  <path
                                    d={pathD}
                                    fill="none"
                                    stroke={ed.info.color}
                                    strokeWidth={
                                      ed.isEdgeSelected
                                        ? ed.baseStroke + 1.2
                                        : ed.isConnectedToSelected && selectedNetworkCodeId
                                          ? ed.baseStroke + 0.5
                                          : ed.baseStroke
                                    }
                                    strokeDasharray={
                                      ed.rel.relation === 'associated_with' ? '5 3' : undefined
                                    }
                                    markerEnd={`url(#arrow_${ed.rel.relation})`}
                                  />
                                  <rect
                                    x={ed.lx - ed.pillW / 2}
                                    y={ed.ly - 9}
                                    width={ed.pillW}
                                    height="18"
                                    rx="6"
                                    className="fill-white/95 dark:fill-slate-900/95"
                                    stroke={ed.info.color}
                                    strokeWidth={ed.isEdgeSelected ? 2 : 1}
                                  />
                                  <text
                                    x={ed.lx}
                                    y={ed.ly + 3}
                                    textAnchor="middle"
                                    fontSize="8.6"
                                    fontWeight="700"
                                    fill={ed.info.color}
                                  >
                                    {ed.shortLabel}
                                  </text>
                                </g>
                              );
                            })}
                          </>
                        );
                      })()}

                      {/* Modern Concept Cards with Hub Prominence */}
                      {(() => {
                        const maxFreq = Math.max(1, ...codeFreqs.map((f) => f.count));
                        const selectedRel = qualitative.relations.find((r) => r.id === selectedRelationId);
                        return qualitative.codes.map((c) => {
                          const pos = nodePositions[c.id];
                          const freq = qualitative.quotations.filter((q) => q.codeIds.includes(c.id)).length;
                          const isParent = !c.parentId;
                          const isHub = freq >= 2 && freq >= maxFreq * 0.65;
                          const isSelected = selectedNetworkCodeId === c.id;
                          const isEndpointOfRel =
                            selectedRel &&
                            (selectedRel.sourceCodeId === c.id || selectedRel.targetCodeId === c.id);
                          const isNeighbor = selectedRel
                            ? isEndpointOfRel
                            : !selectedNetworkCodeId ||
                              isSelected ||
                              qualitative.relations.some(
                                (r) =>
                                  (r.sourceCodeId === selectedNetworkCodeId && r.targetCodeId === c.id) ||
                                  (r.targetCodeId === selectedNetworkCodeId && r.sourceCodeId === c.id)
                              );

                          return (
                            <g
                              key={c.id}
                              transform={`translate(${pos.x}, ${pos.y})`}
                              onMouseDown={() => {
                                dragMovedRef.current = false;
                                setDraggingCodeId(c.id);
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!dragMovedRef.current) {
                                  setSelectedRelationId(null);
                                  setSelectedNetworkCodeId((prev) => (prev === c.id ? null : c.id));
                                }
                              }}
                              style={{ opacity: isNeighbor ? 1 : 0.25 }}
                              className="cursor-grab active:cursor-grabbing transition-opacity duration-200"
                            >
                              <rect
                                x="-78"
                                y="-21"
                                width="156"
                                height="42"
                                rx="10"
                                filter="url(#netNodeShadow)"
                                className="fill-white dark:fill-slate-900"
                                stroke={c.color}
                                strokeWidth={isSelected || isEndpointOfRel ? 3 : isHub || isParent ? 2.2 : 1.5}
                              />
                              <rect x="-72" y="-13" width="4" height="26" rx="2" fill={c.color} />
                              <text
                                x="-62"
                                y="-3"
                                textAnchor="start"
                                fontSize="10.5"
                                fontWeight={isParent || isHub ? '800' : '700'}
                                className="fill-slate-900 dark:fill-slate-100"
                              >
                                {c.name.length > 16 ? `${c.name.slice(0, 15)}…` : c.name}
                              </text>
                              <text
                                x="-62"
                                y="11"
                                textAnchor="start"
                                fontSize="8.5"
                                className="fill-slate-500 dark:fill-slate-400"
                              >
                                {isHub ? 'Hub Dominan' : isParent ? 'Tema Utama' : 'Sub-kode'}
                              </text>
                              <rect
                                x="42"
                                y="-12"
                                width="28"
                                height="16"
                                rx="6"
                                fill={isHub ? '#F59E0B28' : `${c.color}22`}
                              />
                              <text
                                x="56"
                                y="-1"
                                textAnchor="middle"
                                fontSize="9"
                                fontWeight="700"
                                fill={isHub ? '#B45309' : c.color}
                              >
                                {freq}x
                              </text>
                            </g>
                          );
                        });
                      })()}
                    </svg>

                    {/* Logic Inspector for Selected Relation Arrow */}
                    {selectedRelationId && (() => {
                      const selRel = qualitative.relations.find((r) => r.id === selectedRelationId);
                      if (!selRel) return null;
                      const src = qualitative.codes.find((c) => c.id === selRel.sourceCodeId);
                      const tgt = qualitative.codes.find((c) => c.id === selRel.targetCodeId);
                      const info = RELATION_LABELS[selRel.relation] ?? RELATION_LABELS.associated_with;
                      return (
                        <div
                          data-testid="network-relation-inspector"
                          className="mt-2.5 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 p-3.5 text-xs space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-slate-900 dark:text-white">
                                {src?.name ?? selRel.sourceCodeId}
                              </span>
                              <span
                                className="px-2 py-0.5 rounded-md font-bold text-white text-[11px]"
                                style={{ backgroundColor: info.color }}
                              >
                                {info.shortId}
                              </span>
                              <span className="font-bold text-slate-900 dark:text-white">
                                {tgt?.name ?? selRel.targetCodeId}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 text-[10px] font-semibold">
                                Kekuatan: {selRel.strength === 'high' ? 'Tinggi' : selRel.strength === 'low' ? 'Rendah' : 'Sedang'}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  const rid = selRel.id;
                                  setSelectedRelationId(null);
                                  onUpdateQualitative({
                                    ...qualitative,
                                    relations: qualitative.relations.filter((r) => r.id !== rid),
                                  });
                                }}
                                className="text-[11px] text-red-600 hover:underline font-medium"
                              >
                                Hapus Relasi
                              </button>
                              <button
                                type="button"
                                onClick={() => setSelectedRelationId(null)}
                                className="text-[11px] font-medium text-[#0F766E] dark:text-teal-300 hover:underline"
                              >
                                Tutup
                              </button>
                            </div>
                          </div>
                          <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                            <strong className="font-semibold text-slate-900 dark:text-white">
                              Logika Hubungan:{' '}
                            </strong>
                            {selRel.reason || 'Hubungan ditetapkan peneliti pada Network View.'}
                          </p>
                        </div>
                      );
                    })()}

                    {/* Floating inspector if a node is clicked */}
                    {selectedNetworkCodeId && (() => {
                      const selCode = qualitative.codes.find((c) => c.id === selectedNetworkCodeId);
                      if (!selCode) return null;
                      const connectedRels = qualitative.relations.filter(
                        (r) => r.sourceCodeId === selCode.id || r.targetCodeId === selCode.id
                      );
                      return (
                        <div className="mt-2.5 rounded-xl border border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 p-3 text-xs space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: selCode.color }}
                              />
                              <span className="font-bold text-slate-900 dark:text-white">
                                {selCode.name}
                              </span>
                              <span className="text-slate-500">· {connectedRels.length} relasi terhubung</span>
                              {selCode.definition && (
                                <span className="text-slate-600 dark:text-slate-300 hidden sm:inline">
                                  — {selCode.definition}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => setSelectedNetworkCodeId(null)}
                              className="text-[11px] font-medium text-[#0F766E] dark:text-teal-300 hover:underline"
                            >
                              Tampilkan Semua
                            </button>
                          </div>
                          {connectedRels.length > 0 && (
                            <div className="space-y-1 pt-1 border-t border-stone-200/70 dark:border-slate-800">
                              {connectedRels.map((r) => {
                                const s = qualitative.codes.find((c) => c.id === r.sourceCodeId)?.name;
                                const t = qualitative.codes.find((c) => c.id === r.targetCodeId)?.name;
                                const rInfo = RELATION_LABELS[r.relation] ?? RELATION_LABELS.associated_with;
                                return (
                                  <div key={r.id} className="text-[11px] text-slate-700 dark:text-slate-300">
                                    <span className="font-semibold">{s}</span>{' '}
                                    <span className="font-bold" style={{ color: rInfo.color }}>
                                      → {rInfo.shortId} →
                                    </span>{' '}
                                    <span className="font-semibold">{t}</span>
                                    {r.reason && <span className="text-slate-500"> — {r.reason}</span>}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Relation Color Legend + Active Relation Chips */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-stone-100 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                    {Object.entries(RELATION_LABELS).map(([k, info]) => (
                      <span key={k} className="inline-flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: info.color }}
                        />
                        <span>{info.shortId}</span>
                      </span>
                    ))}
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                    {qualitative.codes.length} node · {qualitative.relations.length} relasi
                  </span>
                </div>

                {qualitative.relations.length > 0 && (
                  <div className="pt-2 border-t border-stone-100 dark:border-slate-800">
                    <div className="flex flex-wrap gap-1.5">
                      {qualitative.relations.map((rel) => {
                        const sName =
                          qualitative.codes.find((c) => c.id === rel.sourceCodeId)?.name ?? rel.sourceCodeId;
                        const tName =
                          qualitative.codes.find((c) => c.id === rel.targetCodeId)?.name ?? rel.targetCodeId;
                        const info = RELATION_LABELS[rel.relation] ?? RELATION_LABELS.associated_with;
                        const activeRel = selectedRelationId === rel.id;
                        return (
                          <div
                            key={rel.id}
                            onClick={() => {
                              setSelectedNetworkCodeId(null);
                              setSelectedRelationId(activeRel ? null : rel.id);
                            }}
                            className={`cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] transition-colors ${
                              activeRel
                                ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30'
                                : 'border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 hover:bg-stone-100 dark:hover:bg-slate-900'
                            }`}
                          >
                            <span className="font-semibold">{sName}</span>
                            <span className="font-semibold" style={{ color: info.color }}>
                              → {info.shortId} →
                            </span>
                            <span className="font-semibold">{tName}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (selectedRelationId === rel.id) setSelectedRelationId(null);
                                onUpdateQualitative({
                                  ...qualitative,
                                  relations: qualitative.relations.filter((r) => r.id !== rel.id),
                                });
                              }}
                              aria-label={`Hapus relasi ${sName} ${tName}`}
                              className="text-slate-400 hover:text-red-600"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: REDESIGNED MATRIX & KETERIKATAN KODE + COMPACT WORD CLOUD + SEARCH */}
          {activeTab === 'queries' && (
            <div className="space-y-4">
              {/* MODERN MATRIX & KETERIKATAN EXPLORER */}
              <div
                data-testid="modern-matrix-section"
                className="rounded-2xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 dark:border-slate-800 pb-3">
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <Layers className="w-4 h-4 text-[#0F766E]" />
                      <span>Matriks Analisis &amp; Keterikatan Kode</span>
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Bandingkan kemunculan kode antar-tema, antar-grup dokumen (mis. Laki-laki vs Perempuan), atau per dokumen.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-950 p-0.5 text-xs">
                      {[
                        { id: 'code_x_code' as const, label: 'Keterikatan Kode' },
                        { id: 'code_x_group' as const, label: `Grup Dokumen (${documentGroups.length})` },
                        { id: 'code_x_doc' as const, label: 'Per Dokumen' },
                      ].map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => setMatrixViewMode(mode.id)}
                          className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                            matrixViewMode === mode.id
                              ? 'bg-[#0F766E] text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setMatrixShowPct((v) => !v)}
                      className="px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-slate-700 text-[11px] font-medium hover:bg-stone-50 dark:hover:bg-slate-800"
                    >
                      {matrixShowPct ? 'Tampilan: %' : 'Tampilan: Jumlah'}
                    </button>

                    <button
                      type="button"
                      onClick={openCreateGroupModal}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-[11px] font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-100/70"
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>+ Grup Dokumen</span>
                    </button>
                  </div>
                </div>

                {/* MODE A: CODE x CODE HEATMAP + PAIR LINKAGE INSPECTOR */}
                {matrixViewMode === 'code_x_code' && (
                  qualitative.codes.length < 2 ? (
                    <p className="text-xs text-slate-400 py-6 text-center">
                      Tambahkan minimal 2 kode pada Codebook untuk memetakan matriks dan keterikatan antar-kode.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                      {/* Heatmap Table */}
                      <div className="xl:col-span-7 overflow-x-auto rounded-xl border border-stone-200 dark:border-slate-800">
                        {(() => {
                          let maxOffDiag = 1;
                          for (let i = 0; i < coOccurrence.matrix.length; i++) {
                            for (let j = 0; j < coOccurrence.matrix[i].length; j++) {
                              if (i !== j && coOccurrence.matrix[i][j] > maxOffDiag) {
                                maxOffDiag = coOccurrence.matrix[i][j];
                              }
                            }
                          }
                          return (
                            <table className="w-full text-xs border-collapse">
                              <thead>
                                <tr className="bg-stone-50 dark:bg-slate-950 border-b border-stone-200 dark:border-slate-800">
                                  <th className="p-2.5 text-left font-bold text-slate-700 dark:text-slate-200 sticky left-0 bg-stone-50 dark:bg-slate-950 z-10 min-w-36">
                                    Kode
                                  </th>
                                  {coOccurrence.codes.map((c) => (
                                    <th
                                      key={c.id}
                                      title={c.name}
                                      className="p-2 text-center font-semibold text-slate-600 dark:text-slate-300 min-w-20"
                                    >
                                      <div className="flex items-center justify-center gap-1">
                                        <span
                                          className="w-2 h-2 rounded-full shrink-0"
                                          style={{ backgroundColor: c.color }}
                                        />
                                        <span className="truncate max-w-20">{c.name}</span>
                                      </div>
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                                {coOccurrence.codes.map((rc, i) => (
                                  <tr key={rc.id}>
                                    <td className="p-2.5 font-semibold text-slate-800 dark:text-slate-100 sticky left-0 bg-white dark:bg-slate-900 border-r border-stone-100 dark:border-slate-800">
                                      <div className="flex items-center gap-1.5">
                                        <span
                                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                                          style={{ backgroundColor: rc.color }}
                                        />
                                        <span className="truncate max-w-36">{rc.name}</span>
                                      </div>
                                    </td>
                                    {coOccurrence.matrix[i].map((val, j) => {
                                      const colCode = coOccurrence.codes[j];
                                      const isDiag = i === j;
                                      const isSelectedPair =
                                        !isDiag &&
                                        ((rc.id === effectivePairAId && colCode.id === effectivePairBId) ||
                                          (rc.id === effectivePairBId && colCode.id === effectivePairAId));
                                      const ratio = !isDiag && val > 0 ? Math.max(0.18, val / maxOffDiag) : 0;
                                      const diagCount = Math.max(1, coOccurrence.matrix[i][i]);
                                      const displayVal =
                                        matrixShowPct && !isDiag
                                          ? `${Math.round((val / diagCount) * 100)}%`
                                          : val;

                                      return (
                                        <td
                                          key={j}
                                          onClick={() => {
                                            if (!isDiag) {
                                              setPairCodeAId(rc.id);
                                              setPairCodeBId(colCode.id);
                                            }
                                          }}
                                          style={
                                            !isDiag && val > 0
                                              ? {
                                                  backgroundColor: `rgba(15, 118, 110, ${(ratio * 0.36).toFixed(2)})`,
                                                }
                                              : undefined
                                          }
                                          title={
                                            isDiag
                                              ? `Total kutipan "${rc.name}": ${val}`
                                              : `Klik untuk inspeksi keterikatan "${rc.name}" ↔ "${colCode.name}"`
                                          }
                                          className={`p-2 text-center font-mono tabular-nums transition-all ${
                                            isDiag
                                              ? 'bg-stone-50/80 dark:bg-slate-800/40 text-slate-400 font-medium'
                                              : `cursor-pointer hover:ring-2 hover:ring-inset hover:ring-[#0F766E] ${
                                                  val > 0
                                                    ? 'font-bold text-[#0F766E] dark:text-teal-200'
                                                    : 'text-slate-400 hover:bg-stone-50 dark:hover:bg-slate-800/30'
                                                } ${
                                                  isSelectedPair
                                                    ? 'ring-2 ring-inset ring-amber-500 bg-amber-50/40 dark:bg-amber-950/30'
                                                    : ''
                                                }`
                                          }`}
                                        >
                                          {isDiag ? `[${val}]` : displayVal}
                                        </td>
                                      );
                                    })}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          );
                        })()}
                      </div>

                      {/* Keterikatan Antar-Kode Inspector */}
                      <div
                        data-testid="code-linkage-inspector"
                        className="xl:col-span-5 rounded-xl border border-stone-200 dark:border-slate-800 bg-[#FBFBF9] dark:bg-slate-950 p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-display text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <Link2 className="w-3.5 h-3.5 text-[#0F766E]" />
                            <span>Inspektor Keterikatan Kode</span>
                          </h3>
                          {pairLinkage && (
                            <span className="px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 font-mono text-[10px] font-bold text-[#0F766E] dark:text-teal-300">
                              Keterikatan: {pairLinkage.jaccardPct}%
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-11 gap-2 items-center text-xs">
                          <select
                            value={effectivePairAId}
                            onChange={(e) => setPairCodeAId(e.target.value)}
                            aria-label="Pilih Kode Pertama"
                            className="sm:col-span-5 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-medium"
                          >
                            {qualitative.codes.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                          <div className="sm:col-span-1 flex justify-center text-slate-400">
                            <ArrowRight className="w-3.5 h-3.5" />
                          </div>
                          <select
                            value={effectivePairBId}
                            onChange={(e) => setPairCodeBId(e.target.value)}
                            aria-label="Pilih Kode Kedua"
                            className="sm:col-span-5 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-medium"
                          >
                            {qualitative.codes
                              .filter((c) => c.id !== effectivePairAId)
                              .map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                          </select>
                        </div>

                        {pairLinkage && (
                          <div className="space-y-3 text-xs">
                            <div className="grid grid-cols-3 gap-2 text-center">
                              <div className="rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-2">
                                <div className="text-[10px] text-slate-400">Kutipan Bersama</div>
                                <div className="font-mono font-bold text-sm text-[#0F766E] dark:text-teal-300">
                                  {pairLinkage.coOccurrenceQuotes.length}
                                </div>
                              </div>
                              <div className="rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-2">
                                <div className="text-[10px] text-slate-400">Dokumen Bersama</div>
                                <div className="font-mono font-bold text-sm text-amber-600 dark:text-amber-300">
                                  {pairLinkage.sharedDocuments.length}
                                </div>
                              </div>
                              <div className="rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-2">
                                <div className="text-[10px] text-slate-400">Frekuensi A / B</div>
                                <div className="font-mono font-bold text-sm text-slate-700 dark:text-slate-200">
                                  {pairLinkage.freqA} / {pairLinkage.freqB}
                                </div>
                              </div>
                            </div>

                            {/* Active Network relation or quick connect */}
                            {pairLinkage.existingRelations.length > 0 ? (
                              <div className="space-y-1.5">
                                <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                                  Relasi Network Aktif:
                                </div>
                                {pairLinkage.existingRelations.map((r) => {
                                  const sName =
                                    qualitative.codes.find((c) => c.id === r.sourceCodeId)?.name ?? '';
                                  const tName =
                                    qualitative.codes.find((c) => c.id === r.targetCodeId)?.name ?? '';
                                  const info =
                                    RELATION_LABELS[r.relation] ?? RELATION_LABELS.associated_with;
                                  return (
                                    <div
                                      key={r.id}
                                      className="rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-2.5 space-y-1"
                                    >
                                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                        <span className="font-bold">{sName}</span>
                                        <span
                                          className="px-1.5 py-0.5 rounded font-semibold text-white"
                                          style={{ backgroundColor: info.color }}
                                        >
                                          {info.shortId}
                                        </span>
                                        <span className="font-bold">{tName}</span>
                                      </div>
                                      {r.reason && (
                                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                          {r.reason}
                                        </p>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <div className="rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-2.5 space-y-2">
                                <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                                  Hubungkan Pasangan Kode Ini di Network View:
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  <select
                                    value={pairLinkRelType}
                                    onChange={(e) => setPairLinkRelType(e.target.value as QualRelationType)}
                                    className="flex-1 rounded border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2 py-1 text-[11px]"
                                  >
                                    {Object.entries(RELATION_LABELS).map(([k, info]) => (
                                      <option key={k} value={k}>
                                        {info.shortId}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const created: QualCodeRelation = {
                                        id: `rel_pair_${Date.now()}`,
                                        sourceCodeId: pairLinkage.codeA.id,
                                        targetCodeId: pairLinkage.codeB.id,
                                        relation: pairLinkRelType,
                                        reason:
                                          pairLinkReason.trim() ||
                                          `Teridentifikasi keterikatan (${pairLinkage.coOccurrenceQuotes.length} kutipan bersama, ${pairLinkage.sharedDocuments.length} dokumen bersama).`,
                                        strength:
                                          pairLinkage.coOccurrenceQuotes.length >= 2
                                            ? 'high'
                                            : pairLinkage.coOccurrenceQuotes.length >= 1
                                              ? 'medium'
                                              : 'low',
                                      };
                                      onUpdateQualitative({
                                        ...qualitative,
                                        relations: [...qualitative.relations, created],
                                      });
                                      setPairLinkReason('');
                                    }}
                                    className="px-2.5 py-1 rounded bg-[#0F766E] text-white font-semibold text-[11px] hover:bg-[#115E59]"
                                  >
                                    + Hubungkan
                                  </button>
                                </div>
                                <input
                                  type="text"
                                  value={pairLinkReason}
                                  onChange={(e) => setPairLinkReason(e.target.value)}
                                  placeholder="Catatan alasan logika (opsional)..."
                                  className="w-full rounded border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2 py-1 text-[11px]"
                                />
                              </div>
                            )}

                            {/* Co-occurring Quotes + Shared Docs */}
                            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                              {pairLinkage.coOccurrenceQuotes.length > 0 ? (
                                <>
                                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                                    Kutipan Bertemu Langsung ({pairLinkage.coOccurrenceQuotes.length}):
                                  </div>
                                  {pairLinkage.coOccurrenceQuotes.map((q) => {
                                    const dTitle =
                                      qualitative.documents.find((d) => d.id === q.documentId)?.title ?? '';
                                    return (
                                      <div
                                        key={q.id}
                                        className="rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-2 text-[11px] space-y-0.5"
                                      >
                                        <div className="font-semibold text-[#0F766E] dark:text-teal-400">
                                          {dTitle}
                                        </div>
                                        <p className="italic text-slate-700 dark:text-slate-300">
                                          &ldquo;{q.exactText}&rdquo;
                                        </p>
                                      </div>
                                    );
                                  })}
                                </>
                              ) : pairLinkage.sharedDocuments.length > 0 ? (
                                <>
                                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                                    Muncul di Dokumen yang Sama ({pairLinkage.sharedDocuments.length}):
                                  </div>
                                  {pairLinkage.sharedDocuments.map((sd) => (
                                    <div
                                      key={sd.document.id}
                                      className="rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-2 text-[11px]"
                                    >
                                      <span className="font-semibold">{sd.document.title}</span> —{' '}
                                      {sd.quotesA.length}× {pairLinkage.codeA.name}, {sd.quotesB.length}×{' '}
                                      {pairLinkage.codeB.name}
                                    </div>
                                  ))}
                                </>
                              ) : (
                                <p className="text-[11px] text-slate-400 italic">
                                  Belum ada kutipan atau dokumen yang memuat kedua kode ini secara bersamaan.
                                </p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                )}

                {/* MODE B: CODE x DOCUMENT GROUP MATRIX (e.g. Laki-laki vs Perempuan) */}
                {matrixViewMode === 'code_x_group' && (
                  groupMatrix.groups.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-stone-300 dark:border-slate-700 p-6 text-center space-y-2.5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Belum ada Grup Dokumen. Buat grup (misalnya <strong>Laki-laki</strong> &amp; <strong>Perempuan</strong>) untuk membandingkan distribusi tema antar-kelompok narasumber.
                      </p>
                      <button
                        type="button"
                        onClick={openCreateGroupModal}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
                      >
                        <Users className="w-3.5 h-3.5" />
                        <span>Buat Grup Dokumen Sekarang</span>
                      </button>
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-stone-200 dark:border-slate-800">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="bg-stone-50 dark:bg-slate-950 border-b border-stone-200 dark:border-slate-800">
                            <th className="p-2.5 text-left font-bold text-slate-700 dark:text-slate-200 sticky left-0 bg-stone-50 dark:bg-slate-950">
                              Kode Codebook
                            </th>
                            {groupMatrix.groups.map((grp) => (
                              <th key={grp.id} className="p-2.5 text-center font-bold">
                                <div className="inline-flex items-center gap-1.5">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full"
                                    style={{ backgroundColor: grp.color }}
                                  />
                                  <span>{grp.name}</span>
                                  <span className="font-mono text-[10px] text-slate-400">
                                    ({grp.documentIds.length} dok)
                                  </span>
                                </div>
                              </th>
                            ))}
                            <th className="p-2.5 text-right font-bold">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                          {groupMatrix.rows.map((row) => {
                            const maxRow = Math.max(1, ...row.countsByGroup);
                            return (
                              <tr key={row.code.id}>
                                <td className="p-2.5 font-semibold text-slate-800 dark:text-slate-100 sticky left-0 bg-white dark:bg-slate-900 border-r border-stone-100 dark:border-slate-800">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                                      style={{ backgroundColor: row.code.color }}
                                    />
                                    <span>{row.code.name}</span>
                                  </div>
                                </td>
                                {row.countsByGroup.map((cnt, gIdx) => {
                                  const pct = row.rowPctsByGroup[gIdx];
                                  const ratio = cnt > 0 ? Math.max(0.18, cnt / maxRow) : 0;
                                  return (
                                    <td
                                      key={groupMatrix.groups[gIdx].id}
                                      style={
                                        cnt > 0
                                          ? {
                                              backgroundColor: `rgba(245, 158, 11, ${(ratio * 0.34).toFixed(2)})`,
                                            }
                                          : undefined
                                      }
                                      className={`p-2.5 text-center font-mono tabular-nums ${
                                        cnt > 0
                                          ? 'font-bold text-slate-900 dark:text-white'
                                          : 'text-slate-400'
                                      }`}
                                    >
                                      {matrixShowPct ? `${pct}%` : `${cnt} (${pct}%)`}
                                    </td>
                                  );
                                })}
                                <td className="p-2.5 text-right font-mono tabular-nums font-bold text-[#0F766E] dark:text-teal-300">
                                  {row.total}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )
                )}

                {/* MODE C: CODE x DOCUMENT MATRIX */}
                {matrixViewMode === 'code_x_doc' && (
                  docMatrix.documents.length === 0 || docMatrix.rows.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center">
                      Tambahkan dokumen dan kode terlebih dahulu untuk melihat matriks per dokumen.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-stone-200 dark:border-slate-800">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="bg-stone-50 dark:bg-slate-950 border-b border-stone-200 dark:border-slate-800">
                            <th className="p-2.5 text-left font-bold sticky left-0 bg-stone-50 dark:bg-slate-950 min-w-36">
                              Kode
                            </th>
                            {docMatrix.documents.map((d) => (
                              <th key={d.id} className="p-2 text-center font-semibold min-w-28">
                                <span className="truncate block max-w-28" title={d.title}>
                                  {d.title}
                                </span>
                              </th>
                            ))}
                            <th className="p-2.5 text-right font-bold">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                          {docMatrix.rows.map((row) => (
                            <tr key={row.code.id}>
                              <td className="p-2.5 font-semibold sticky left-0 bg-white dark:bg-slate-900 border-r border-stone-100 dark:border-slate-800">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                                    style={{ backgroundColor: row.code.color }}
                                  />
                                  <span>{row.code.name}</span>
                                </div>
                              </td>
                              {row.countsByDoc.map((cnt, dIdx) => {
                                const doc = docMatrix.documents[dIdx];
                                const pct =
                                  row.total > 0 ? Math.round((cnt / row.total) * 100) : 0;
                                return (
                                  <td
                                    key={doc.id}
                                    onClick={() => {
                                      if (cnt > 0) {
                                        setActiveDocId(doc.id);
                                        setActiveTab('reader');
                                      }
                                    }}
                                    style={
                                      cnt > 0
                                        ? { backgroundColor: 'rgba(15, 118, 110, 0.14)' }
                                        : undefined
                                    }
                                    className={`p-2 text-center font-mono tabular-nums ${
                                      cnt > 0
                                        ? 'font-bold text-[#0F766E] dark:text-teal-300 cursor-pointer hover:underline'
                                        : 'text-slate-400'
                                    }`}
                                  >
                                    {matrixShowPct ? `${pct}%` : cnt}
                                  </td>
                                );
                              })}
                              <td className="p-2.5 text-right font-mono tabular-nums font-bold">
                                {row.total}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                )}
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                {/* LEFT / MAIN: FULL RECTANGULAR WORD CLOUD BOX */}
                <div className="xl:col-span-7">
                  <WordCloudPanel
                    lang={lang}
                    qualitative={qualitative}
                    onSelectWord={(word) => setQuerySearch(word)}
                  />
                </div>

                {/* RIGHT: TEXT SEARCH & CODE FREQUENCY SIDE-BY-SIDE */}
                <div className="xl:col-span-5 space-y-4">
                  <div className="rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-4 space-y-2.5">
                    <h2 className="font-display text-sm font-bold">
                      {lang === 'id' ? 'Pencarian Teks Lintas Wawancara' : 'Full-Text Interview Search'}
                    </h2>
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        value={querySearch}
                        onChange={(e) => setQuerySearch(e.target.value)}
                        placeholder={
                          lang === 'id'
                            ? 'Cari kata atau klik kata di Word Cloud...'
                            : 'Search across all interviews...'
                        }
                        className="w-full pl-9 pr-4 py-2 rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 text-xs"
                      />
                    </div>
                    {querySearch.trim() ? (
                      <div className="max-h-48 overflow-y-auto divide-y divide-stone-100 dark:divide-slate-800 text-xs">
                        {searchMatches.length === 0 ? (
                          <p className="text-slate-400 py-2">Tidak ditemukan kecocokan.</p>
                        ) : (
                          searchMatches.map((m, idx) => (
                            <div key={idx} className="py-2">
                              <span className="font-semibold text-[#0F766E] dark:text-teal-400">
                                {m.docTitle} (baris {m.lineNum}):
                              </span>{' '}
                              <span className="text-slate-700 dark:text-slate-300">{m.line}</span>
                            </div>
                          ))
                        )}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-400">
                        Klik salah satu kata di kotak Word Cloud untuk langsung melihat baris kalimatnya di seluruh dokumen.
                      </p>
                    )}
                  </div>

                  <div className="rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-4">
                    <h3 className="font-display text-sm font-bold mb-3">
                      {lang === 'id' ? 'Frekuensi Code' : 'Code Frequencies'}
                    </h3>
                    {codeFreqs.length === 0 ? (
                      <p className="text-xs text-slate-400">Belum ada code.</p>
                    ) : (
                      <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                        {codeFreqs.map(({ code, count }) => {
                          const maxC = Math.max(1, codeFreqs[0].count);
                          return (
                            <div key={code.id} className="space-y-1 text-xs">
                              <div className="flex justify-between">
                                <span className="font-medium">{code.name}</span>
                                <span className="font-mono tabular-nums">{count}</span>
                              </div>
                              <div className="h-2 rounded-full bg-stone-100 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${(count / maxC) * 100}%`,
                                    backgroundColor: code.color,
                                  }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: MEMOS & ALL QUOTATIONS */}
          {activeTab === 'memos' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-5 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-4">
                <h2 className="font-display text-sm font-bold mb-3">
                  {editingMemoId ? 'Edit Memo Analitik' : 'Tulis Memo Analitik Baru'}
                </h2>
                <form onSubmit={handleSaveMemo} className="space-y-3">
                  <input
                    type="text"
                    value={memoTitle}
                    onChange={(e) => setMemoTitle(e.target.value)}
                    placeholder="Judul memo (mis. Temuan Pola Kepercayaan)..."
                    className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                  <textarea
                    rows={6}
                    value={memoBody}
                    onChange={(e) => setMemoBody(e.target.value)}
                    placeholder="Tuliskan refleksi teoretis, catatan lapangan, atau sintesis..."
                    className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                  <div className="flex justify-end gap-2">
                    {editingMemoId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMemoId(null);
                          setMemoTitle('');
                          setMemoBody('');
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs border border-stone-300 dark:border-slate-700"
                      >
                        Batal
                      </button>
                    )}
                    <button
                      type="submit"
                      className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
                    >
                      Simpan Memo
                    </button>
                  </div>
                </form>
              </div>

              <div className="lg:col-span-7 space-y-3">
                <h2 className="font-display text-sm font-bold">
                  Daftar Memo Analitik ({qualitative.memos.length})
                </h2>
                {qualitative.memos.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-stone-300 dark:border-slate-700 p-6 text-center text-xs text-slate-400">
                    Belum ada memo analitik tersimpan.
                  </div>
                ) : (
                  qualitative.memos.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-4 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-sm font-bold">{m.title}</h3>
                        <div className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMemoId(m.id);
                              setMemoTitle(m.title);
                              setMemoBody(m.content);
                            }}
                            className="text-[#0F766E] dark:text-teal-400 hover:underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateQualitative({
                                ...qualitative,
                                memos: qualitative.memos.filter((item) => item.id !== m.id),
                              })
                            }
                            className="text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                        {m.content}
                      </p>
                    </div>
                  ))
                )}
              </div>

              {/* ALL QUOTATIONS GROUPED BY DOCUMENT */}
              <div className="lg:col-span-12 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-sm font-bold">
                      Semua Kutipan Terkode Berdasarkan Dokumen ({qualitative.quotations.length})
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Tinjau hasil coding dari seluruh transkrip wawancara atau filter per dokumen.
                    </p>
                  </div>
                  <select
                    value={quoteDocFilter}
                    onChange={(e) => setQuoteDocFilter(e.target.value)}
                    aria-label="Filter kutipan berdasarkan dokumen"
                    className="rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-1.5 text-xs"
                  >
                    <option value="all">Semua Dokumen ({qualitative.documents.length})</option>
                    {qualitative.documents.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title}
                      </option>
                    ))}
                  </select>
                </div>

                {qualitative.documents.length === 0 ? (
                  <p className="text-xs text-slate-400">Belum ada dokumen wawancara.</p>
                ) : (
                  <div className="space-y-3">
                    {qualitative.documents
                      .filter((d) => quoteDocFilter === 'all' || d.id === quoteDocFilter)
                      .map((doc) => {
                        const docQuotes = qualitative.quotations.filter(
                          (q) => q.documentId === doc.id
                        );
                        return (
                          <div
                            key={doc.id}
                            className="rounded-lg border border-stone-200 dark:border-slate-800 bg-[#FBFBF9] dark:bg-slate-950 p-3 space-y-2"
                          >
                            <div className="flex items-center justify-between">
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveDocId(doc.id);
                                  setActiveTab('reader');
                                }}
                                className="font-display text-xs font-bold text-[#0F766E] dark:text-teal-400 hover:underline"
                              >
                                {doc.title} ({doc.sourceType.toUpperCase()})
                              </button>
                              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                                {docQuotes.length} kutipan
                              </span>
                            </div>
                            {docQuotes.length === 0 ? (
                              <p className="text-[11px] text-slate-400">
                                Belum ada kutipan terkode pada dokumen ini.
                              </p>
                            ) : (
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                {docQuotes.map((q) => (
                                  <div
                                    key={q.id}
                                    className="rounded border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 text-xs space-y-1"
                                  >
                                    <div className="flex flex-wrap gap-1 font-semibold text-[11px]">
                                      {q.codeIds.map((cid) => {
                                        const c = qualitative.codes.find((x) => x.id === cid);
                                        if (!c) return null;
                                        return (
                                          <span key={cid} style={{ color: c.color }}>
                                            #{c.name}
                                          </span>
                                        );
                                      })}
                                      {q.pageNumber && (
                                        <span className="text-[10px] font-mono text-slate-400">
                                          · Hal. {q.pageNumber}
                                        </span>
                                      )}
                                    </div>
                                    <p className="italic text-slate-700 dark:text-slate-300">
                                      &ldquo;{q.exactText}&rdquo;
                                    </p>
                                    {q.comment && (
                                      <p className="text-[11px] text-slate-500">{q.comment}</p>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>
          )}
        </main>

        {/* RIGHT DRAWER: USER'S OWN GEMINI AI ASSISTANT */}
        <AnimatePresence>
          {showAiDrawer && (
            <motion.aside
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 24 }}
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
              className="w-full lg:w-96 shrink-0 bg-white dark:bg-slate-900 border-t lg:border-t-0 lg:border-l border-stone-200 dark:border-slate-800 flex flex-col min-h-0"
            >
            <div className="px-4 py-3 border-b border-stone-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wand2 className="w-4 h-4 text-amber-500" />
                <span className="font-display text-xs font-bold">
                  Asisten AI Gemini (Kunci Anda Sendiri)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowAiDrawer(false)}
                className="p-1 rounded text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              {/* Bring Your Own Gemini API Key */}
              <div className="rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 p-3 space-y-2">
                <label className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-200">
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Gemini API Key Pribadi (BYOK)</span>
                </label>
                <input
                  type="password"
                  value={userGeminiKey}
                  onChange={(e) => handleSaveGeminiKey(e.target.value)}
                  placeholder="AIzaSy... (hanya disimpan di sesi tab ini)"
                  className="w-full rounded-md border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono"
                />
                <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
                  Semua data bersifat lokal dan kami tidak menyimpan data Anda. Kunci API Anda tidak disimpan di server atau di file .nad. Pastikan pemahaman Anda dalam penggunaan AI analisis — kami tidak bertanggung jawab apabila data Anda bocor ke layanan AI.
                </p>
              </div>

              <div className="space-y-2">
                {qualitative.codes.length > 0 && (
                  <div className="rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50/50 dark:bg-teal-950/25 p-2.5 space-y-2">
                    <div className="text-[11px] font-bold text-[#0F766E] dark:text-teal-300">
                      Coding Berdasarkan Codebook ({qualitative.codes.length} kode)
                    </div>
                    <button
                      type="button"
                      disabled={
                        aiLoading ||
                        qualitative.documents.length === 0 ||
                        qualitative.codes.length === 0
                      }
                      onClick={() => analyzeByCodebookAllDocuments()}
                      className="w-full py-2.5 px-3 rounded-lg font-bold bg-[#0F766E] text-white hover:bg-[#115E59] disabled:opacity-40 text-left flex items-center justify-between gap-2"
                    >
                      <span>
                        Auto-Coding Semua Dokumen Sesuai Codebook ({qualitative.documents.length})
                      </span>
                      <Tag className="w-3.5 h-3.5 shrink-0" />
                    </button>
                    <button
                      type="button"
                      disabled={aiLoading || !activeDoc || qualitative.codes.length === 0}
                      onClick={() => callGeminiQualitative('code_by_codebook')}
                      className="w-full py-2 px-3 rounded-lg font-semibold border border-teal-300 dark:border-teal-800 bg-white dark:bg-slate-900 text-[#0F766E] dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 disabled:opacity-40 text-left flex items-center justify-between gap-2"
                    >
                      <span>Coding Dokumen Aktif Sesuai Codebook</span>
                      <Tag className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  disabled={aiLoading || qualitative.documents.length === 0}
                  onClick={analyzeAllDocumentsWithAi}
                  className="w-full py-2 px-3 rounded-lg font-semibold border border-stone-300 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-40 text-left flex items-center justify-between"
                >
                  <span>
                    Temukan Kode Baru (Semua Dokumen · {qualitative.documents.length})
                  </span>
                  <Tag className="w-3.5 h-3.5 text-amber-500" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAiStudyTitle(projectName);
                    setShowAiCodebookModal(true);
                  }}
                  className="w-full py-2 px-3 rounded-lg font-semibold border border-amber-300 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 text-left flex items-center justify-between"
                >
                  <span>Susun Codebook dari Judul Riset</span>
                  <Wand2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={aiLoading || qualitative.codes.length < 2}
                  onClick={() => callGeminiQualitative('group_codebook')}
                  className="w-full py-2 px-3 rounded-lg font-medium border border-stone-300 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-40 text-left flex items-center justify-between"
                >
                  <span>Kelompokkan Codebook Otomatis</span>
                  <FolderTree className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={aiLoading || !activeDoc}
                  onClick={() => callGeminiQualitative('suggest_codes')}
                  className="w-full py-2 px-3 rounded-lg font-medium border border-stone-300 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-40 text-left flex items-center justify-between"
                >
                  <span>Temukan Kode Baru (Dokumen Aktif)</span>
                  <Tag className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={aiLoading || !activeDoc}
                  onClick={() => callGeminiQualitative('summarize_interview')}
                  className="w-full py-2 px-3 rounded-lg font-medium border border-stone-300 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-40 text-left flex items-center justify-between"
                >
                  <span>Ringkas Wawancara Jadi Memo</span>
                  <StickyNote className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={aiLoading || qualitative.codes.length < 2}
                  onClick={() => callGeminiQualitative('build_network')}
                  className="w-full py-2 px-3 rounded-lg font-medium border border-stone-300 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-40 text-left flex items-center justify-between"
                >
                  <span>Bangun Network Relasi Otomatis</span>
                  <Network className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={aiLoading || qualitative.quotations.length === 0}
                  onClick={() => callGeminiQualitative('synthesize_themes')}
                  className="w-full py-2 px-3 rounded-lg font-medium border border-stone-300 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-40 text-left flex items-center justify-between"
                >
                  <span>Sintesis Tema Lintas Narasumber</span>
                  <Link2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {aiLoading && (
                <div className="p-3 rounded-lg bg-stone-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  {aiBatchProgress || 'Menghubungi Gemini untuk memproses analisis...'}
                </div>
              )}

              {aiError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300">
                  {aiError}
                </div>
              )}

              {aiSuggestions.length > 0 && (() => {
                const visibleSuggestions = aiSuggestions.filter(
                  (s) => aiDocFilter === 'all' || s.documentId === aiDocFilter
                );
                return (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-800 dark:text-slate-200">
                        Saran Coding ({visibleSuggestions.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => applyAllFilteredSuggestions(visibleSuggestions)}
                        className="px-2.5 py-1 rounded bg-amber-500 text-slate-950 font-semibold text-[11px] hover:bg-amber-400"
                      >
                        Terapkan Semua
                      </button>
                    </div>

                    <select
                      value={aiDocFilter}
                      onChange={(e) => setAiDocFilter(e.target.value)}
                      aria-label="Filter saran AI berdasarkan dokumen"
                      className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-[11px]"
                    >
                      <option value="all">Semua Dokumen ({aiSuggestions.length} saran)</option>
                      {qualitative.documents.map((d) => {
                        const c = aiSuggestions.filter((s) => s.documentId === d.id).length;
                        return (
                          <option key={d.id} value={d.id}>
                            {d.title} ({c} saran)
                          </option>
                        );
                      })}
                    </select>

                    {visibleSuggestions.map((s, idx) => {
                      const matchedCode = s.matchedCodeId
                        ? qualitative.codes.find((c) => c.id === s.matchedCodeId)
                        : undefined;
                      return (
                        <div
                          key={idx}
                          className="p-3 rounded-lg border border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 truncate">
                              {s.documentTitle}
                            </span>
                            {s.isCodebookMatch && (
                              <span className="px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 text-[10px] font-semibold text-[#0F766E] dark:text-teal-300 shrink-0">
                                Cocok Codebook
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 font-bold text-[#0F766E] dark:text-teal-300">
                            {matchedCode && (
                              <span
                                className="w-2.5 h-2.5 rounded-sm shrink-0"
                                style={{ backgroundColor: matchedCode.color }}
                              />
                            )}
                            <span>
                              #{s.codeName}
                              {s.parentCode ? ` (Induk: ${s.parentCode})` : ''}
                            </span>
                          </div>
                          <p className="italic text-slate-700 dark:text-slate-300">
                            &ldquo;{s.exactQuote}&rdquo;
                          </p>
                          {s.rationale && <p className="text-[11px] text-slate-500">{s.rationale}</p>}
                          <button
                            type="button"
                            onClick={() => applyAiSuggestion(s)}
                            className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0F766E] text-white text-[11px] font-semibold"
                          >
                            <Check className="w-3 h-3" />
                            <span>Terapkan</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {aiSynthesisText && (
                <div className="p-3 rounded-lg border border-teal-200 dark:border-teal-800 bg-teal-50/50 dark:bg-teal-950/30 space-y-2">
                  <div className="font-bold text-[#0F766E] dark:text-teal-300">
                    Sintesis Tema Lintas Narasumber
                  </div>
                  <p className="whitespace-pre-wrap leading-relaxed text-slate-700 dark:text-slate-200">
                    {aiSynthesisText}
                  </p>
                </div>
              )}
            </div>
          </motion.aside>
        )}
        </AnimatePresence>
      </div>

      {/* IMMEDIATE POP-UP CODING MODAL (triggered right on text highlight) */}
      <AnimatePresence>
        {pendingSelection && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
            data-testid="coding-popup-modal"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              role="dialog"
              aria-modal="true"
              aria-label="Pop-Up Coding Kutipan"
              className="w-full max-w-lg rounded-xl border-2 border-[#0F766E] bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4"
            >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-sm font-display font-bold text-[#0F766E] dark:text-teal-400">
                  <Tag className="w-4 h-4" />
                  <span>{lang === 'id' ? 'Tandai Kutipan & Codebook' : 'Code Selected Quotation'}</span>
                  {pendingSelection.pageNumber && (
                    <span className="text-[11px] font-mono font-normal px-1.5 py-0.5 rounded bg-stone-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      Hal. {pendingSelection.pageNumber}
                    </span>
                  )}
                </div>
                <blockquote className="mt-2 rounded-lg bg-[#FBFBF9] dark:bg-slate-950 border-l-4 border-[#F59E0B] px-3 py-2 text-xs italic text-slate-700 dark:text-slate-300 max-h-24 overflow-y-auto">
                  &ldquo;{pendingSelection.exactText}&rdquo;
                </blockquote>
              </div>
              <button
                type="button"
                onClick={() => setPendingSelection(null)}
                aria-label="Tutup pop-up coding"
                className="p-1 rounded-lg text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {qualitative.codes.length > 0 && (
              <div>
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Pilih Code dari Codebook:
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-0.5">
                  {qualitative.codes.map((c) => {
                    const active = selectedCodeIdsForQuote.includes(c.id);
                    const parent = qualitative.codes.find((p) => p.id === c.parentId);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() =>
                          setSelectedCodeIdsForQuote((prev) =>
                            prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                          )
                        }
                        style={
                          active
                            ? { backgroundColor: c.color, color: '#fff', borderColor: c.color }
                            : undefined
                        }
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                          active
                            ? ''
                            : 'border-stone-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: active ? '#fff' : c.color }}
                        />
                        <span>{parent ? `${parent.name} › ${c.name}` : c.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Inline Quick New Code + Group + Color */}
            <div className="rounded-lg border border-stone-200 dark:border-slate-800 bg-[#FBFBF9] dark:bg-slate-950 p-3 space-y-2.5">
              <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                + Buat Code Baru Langsung
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  autoFocus={qualitative.codes.length === 0}
                  value={quickNewCodeName}
                  onChange={(e) => setQuickNewCodeName(e.target.value)}
                  placeholder={lang === 'id' ? 'Nama code baru...' : 'New code name...'}
                  className="rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                />
                <select
                  value={quickNewCodeParentId}
                  onChange={(e) => setQuickNewCodeParentId(e.target.value)}
                  className="rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                >
                  <option value="">Induk / Kelompok (Opsional)</option>
                  {qualitative.codes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-500">Warna:</span>
                {CODE_PALETTE.map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() => setQuickNewCodeColor(col)}
                    style={{ backgroundColor: col }}
                    aria-label={`Pilih warna code cepat ${col}`}
                    className={`w-4 h-4 rounded-full ${
                      quickNewCodeColor === col ? 'ring-2 ring-offset-1 ring-slate-900 dark:ring-white' : ''
                    }`}
                  />
                ))}
              </div>
            </div>

            <input
              type="text"
              value={quoteComment}
              onChange={(e) => setQuoteComment(e.target.value)}
              placeholder={lang === 'id' ? 'Catatan analitik kutipan (opsional)...' : 'Quotation comment (optional)...'}
              className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs"
            />

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingSelection(null)}
                className="px-3.5 py-1.5 rounded-lg text-xs border border-stone-300 dark:border-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleCommitQuotation}
                disabled={selectedCodeIdsForQuote.length === 0 && !quickNewCodeName.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59] disabled:opacity-40"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{lang === 'id' ? 'Simpan Coding' : 'Apply Code'}</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* AI CODEBOOK GENERATOR MODAL (FROM STUDY TITLE) */}
      {showAiCodebookModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-xl rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wand2 className="w-4 h-4 text-amber-500" />
                <h3 className="font-display text-base font-bold">
                  Susun Codebook Otomatis dari Judul Penelitian (AI)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAiCodebookModal(false)}
                aria-label="Tutup modal AI codebook"
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!userGeminiKey.trim() && (
              <div className="rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 p-3 space-y-1.5">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Masukkan Gemini API Key Anda</span>
                </label>
                <input
                  type="password"
                  value={userGeminiKey}
                  onChange={(e) => handleSaveGeminiKey(e.target.value)}
                  placeholder="AIzaSy... (hanya di sesi tab browser)"
                  className="w-full rounded-md border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono"
                />
                <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
                  Semua data bersifat lokal &amp; kami tidak menyimpan data Anda. Pastikan pemahaman Anda dalam penggunaan AI analisis — kami tidak bertanggung jawab apabila data bocor ke layanan AI.
                </p>
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Judul Penelitian</label>
                <input
                  type="text"
                  value={aiStudyTitle}
                  onChange={(e) => setAiStudyTitle(e.target.value)}
                  placeholder="Contoh: Pengalaman Akses Layanan Kesehatan Ibu Hamil di Wilayah Pedesaan"
                  className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-medium mb-1">
                  Kata Kunci Topik (Bisa lebih dari 1)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={aiKeywordInput}
                    onChange={(e) => setAiKeywordInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddAiKeywords();
                      }
                    }}
                    placeholder="Ketik kata kunci lalu klik Tambah (mis. kader posyandu, stigma sosial)"
                    className="flex-1 rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2"
                  />
                  <button
                    type="button"
                    onClick={handleAddAiKeywords}
                    disabled={!aiKeywordInput.trim()}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg font-medium border border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 hover:bg-stone-100 dark:hover:bg-slate-700 disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah</span>
                  </button>
                </div>
                {aiKeywords.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {aiKeywords.map((kw) => (
                      <span
                        key={kw}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-200 font-medium"
                      >
                        <span>#{kw}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setAiKeywords((prev) => prev.filter((item) => item !== kw))
                          }
                          aria-label={`Hapus kata kunci ${kw}`}
                          className="text-teal-700/70 dark:text-teal-300/70 hover:text-red-600"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block font-medium mb-1">Fokus / Pertanyaan Penelitian (Opsional)</label>
                <textarea
                  rows={2}
                  value={aiResearchFocus}
                  onChange={(e) => setAiResearchFocus(e.target.value)}
                  placeholder="Misalnya: Fokus pada hambatan biaya, kepercayaan terhadap tenaga kesehatan, dan peran keluarga."
                  className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2"
                />
              </div>

              {aiError && (
                <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300">
                  {aiError}
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={
                    aiLoading ||
                    (!aiStudyTitle.trim() && aiKeywords.length === 0 && !aiKeywordInput.trim())
                  }
                  onClick={() => callGeminiQualitative('generate_codebook')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-semibold bg-[#0F766E] text-white hover:bg-[#115E59] disabled:opacity-40"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>{aiLoading ? 'Menyusun Codebook...' : 'Buat Draf Codebook'}</span>
                </button>
              </div>
            </div>

            {aiGeneratedGroups.length > 0 && (
              <div className="space-y-3 border-t border-stone-200 dark:border-slate-800 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    Pratinjau Codebook ({aiGeneratedGroups.length} Kelompok Tema)
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => applyGeneratedCodebook(false)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Terapkan Semua ke Codebook</span>
                    </button>
                    {qualitative.documents.length > 0 && (
                      <button
                        type="button"
                        onClick={() => applyGeneratedCodebook(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
                      >
                        <Tag className="w-3.5 h-3.5" />
                        <span>Terapkan &amp; Coding Dokumen</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-2.5 max-h-60 overflow-y-auto">
                  {aiGeneratedGroups.map((g, gi) => (
                    <div
                      key={gi}
                      className="rounded-lg border border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 p-3 space-y-1.5 text-xs"
                    >
                      <div className="font-bold text-[#0F766E] dark:text-teal-300">
                        {g.groupName}
                      </div>
                      {g.definition && <p className="text-[11px] text-slate-500">{g.definition}</p>}
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {g.codes?.map((c, ci) => (
                          <span
                            key={ci}
                            title={c.definition}
                            className="px-2 py-0.5 rounded border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                          >
                            #{c.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* NEW INTERVIEW TRANSCRIPT MODAL */}
      {showNewDocModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-6 shadow-xl"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-base font-bold">
                {lang === 'id' ? 'Buat Transkrip Wawancara Baru' : 'New Interview Transcript'}
              </h3>
              <button
                type="button"
                onClick={() => setShowNewDocModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateInterviewDoc} className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Judul Dokumen / Sesi</label>
                <input
                  type="text"
                  required
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="Contoh: Wawancara 01 — Pengalaman Layanan"
                  className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={docParticipant}
                  onChange={(e) => setDocParticipant(e.target.value)}
                  placeholder="Nama/Kode Narasumber"
                  className="rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={docRole}
                  onChange={(e) => setDocRole(e.target.value)}
                  placeholder="Peran / Jabatan"
                  className="rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={docLocation}
                  onChange={(e) => setDocLocation(e.target.value)}
                  placeholder="Lokasi"
                  className="rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Isi Transkrip Wawancara</label>
                <textarea
                  rows={8}
                  required
                  value={docContent}
                  onChange={(e) => setDocContent(e.target.value)}
                  placeholder="Tempel atau ketik transkrip tanya-jawab wawancara di sini..."
                  className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs leading-relaxed"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewDocModal(false)}
                  className="px-4 py-2 rounded-lg text-xs border border-stone-300 dark:border-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
                >
                  Simpan Transkrip
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* NEW CODE MODAL */}
      {showNewCodeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-6 shadow-xl"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-base font-bold">Tambah Code ke Codebook</h3>
              <button
                type="button"
                onClick={() => setShowNewCodeModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateCode} className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Nama Code</label>
                <input
                  type="text"
                  required
                  value={codeName}
                  onChange={(e) => setCodeName(e.target.value)}
                  placeholder="Contoh: Hambatan Akses"
                  className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Parent Code / Kelompok (Opsional)</label>
                <select
                  value={codeParentId}
                  onChange={(e) => setCodeParentId(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  <option value="">Tidak ada (Code / Kelompok Utama)</option>
                  {qualitative.codes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Warna Label</label>
                <div className="flex gap-2">
                  {CODE_PALETTE.map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setCodeColor(col)}
                      style={{ backgroundColor: col }}
                      className={`w-6 h-6 rounded-full ${
                        codeColor === col ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white' : ''
                      }`}
                      aria-label={`Pilih warna ${col}`}
                    />
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Definisi Operasional</label>
                <textarea
                  rows={2}
                  value={codeDef}
                  onChange={(e) => setCodeDef(e.target.value)}
                  placeholder="Kapan code ini diterapkan pada kutipan..."
                  className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewCodeModal(false)}
                  className="px-4 py-2 rounded-lg text-xs border border-stone-300 dark:border-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
                >
                  Simpan Code
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DOCUMENT GROUP MANAGER MODAL (e.g. Laki-laki vs Perempuan) */}
      {showGroupModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Kelola Grup Dokumen"
            data-testid="doc-group-modal"
            className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#0F766E]" />
                <h3 className="font-display text-base font-bold">
                  {editingGroupId ? 'Edit Grup Dokumen' : 'Buat Grup Dokumen Baru'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGroupModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveDocumentGroup} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Nama Grup</label>
                <input
                  type="text"
                  required
                  value={groupNameInput}
                  onChange={(e) => setGroupNameInput(e.target.value)}
                  placeholder="Contoh: Laki-laki, Perempuan, Kader, Kota..."
                  className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-medium mb-1">Warna Identitas Grup</label>
                <div className="flex gap-2">
                  {CODE_PALETTE.map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setGroupColorInput(col)}
                      style={{ backgroundColor: col }}
                      className={`w-6 h-6 rounded-full ${
                        groupColorInput === col
                          ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white'
                          : ''
                      }`}
                      aria-label={`Pilih warna grup ${col}`}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1">Deskripsi (Opsional)</label>
                <input
                  type="text"
                  value={groupDescInput}
                  onChange={(e) => setGroupDescInput(e.target.value)}
                  placeholder="Misal: Kelompok responden wawancara laki-laki"
                  className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-medium mb-1.5">
                  Pilih Dokumen Anggota Grup ({groupDocIdsInput.length}/{qualitative.documents.length})
                </label>
                {qualitative.documents.length === 0 ? (
                  <p className="text-[11px] text-slate-400">
                    Belum ada dokumen wawancara. Simpan grup ini terlebih dahulu atau impor dokumen dulu.
                  </p>
                ) : (
                  <div className="max-h-44 overflow-y-auto space-y-1 rounded-lg border border-stone-200 dark:border-slate-800 p-2 bg-[#FBFBF9] dark:bg-slate-950">
                    {qualitative.documents.map((doc) => {
                      const checked = groupDocIdsInput.includes(doc.id);
                      return (
                        <label
                          key={doc.id}
                          className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-white dark:hover:bg-slate-900 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setGroupDocIdsInput((prev) =>
                                prev.includes(doc.id)
                                  ? prev.filter((id) => id !== doc.id)
                                  : [...prev, doc.id]
                              )
                            }
                            className="rounded border-stone-300 text-[#0F766E]"
                          />
                          <span className="truncate font-medium">{doc.title}</span>
                          {doc.attributes.participant && (
                            <span className="text-[10px] text-slate-400 shrink-0">
                              ({doc.attributes.participant})
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2">
                {editingGroupId ? (
                  <button
                    type="button"
                    onClick={() => {
                      handleDeleteDocumentGroup(editingGroupId);
                      setShowGroupModal(false);
                    }}
                    className="inline-flex items-center gap-1 text-red-600 hover:underline font-medium"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus Grup</span>
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowGroupModal(false)}
                    className="px-4 py-2 rounded-lg border border-stone-300 dark:border-slate-700"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
                  >
                    Simpan Grup
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
