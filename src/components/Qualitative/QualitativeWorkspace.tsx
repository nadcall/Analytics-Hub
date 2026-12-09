import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  ZoomIn,
  ZoomOut,
  Maximize2,
  GripVertical,
  EyeOff,
  Palette,
  BarChart3,
  Mic,
  Video,
  FileSpreadsheet,
  Database,
  Loader2,
  Boxes,
  GitBranch,
  LayoutGrid,
  GraduationCap,
  Sparkles,
  Tags,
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
  applyAiCaseClassificationToQualitative,
  buildCodeStatsSummaryForAi,
  buildDocumentsForCaseClassification,
  computeAutoNetworkLayout,
  computeCodeByDocumentMatrix,
  computeCodeByGroupMatrix,
  computeCodeCoOccurrence,
  computeCodeFrequencies,
  computeCodePairLinkage,
  computeWordFrequencies,
  detectSpeakersInTranscript,
  exportCodebookToXlsxBytes,
  exportQualitativeToDocxBytes,
  extractTextFromUploadedDocument,
  findSpeakerUtteranceSpans,
  inferLocalCaseClassifications,
  inferLocalCodeRelations,
  parseCodebookFile,
  type AiCaseClassificationResult,
} from '../../utils/qualitativeUtils';
import {
  exportQualitativeToFullXlsxBytes,
  exportQualitativeToQdcBytes,
  exportQualitativeToQdpxBytes,
  exportQualitativeToSpssSavBytes,
  parseSubtitleTranscriptText,
} from '../../utils/interchangeExporters';
import { triggerBlobDownload } from '../../utils/fileSystem';
import {
  AI_CONFIG_EVENT,
  AI_PROVIDER_META,
  AI_RETRY_EVENT,
  abortActiveAiRetries,
  getStoredAiKey,
  getStoredAiProvider,
  invokeQualitativeGemini,
  setStoredAiKey,
  setStoredAiProvider,
  transcribeMediaFile,
  type AiRetryStatus,
} from '../../utils/geminiClient';
import {
  splitTranscriptIntoChunks,
  type AiProvider,
} from '../../utils/geminiQualitativeSpec';
import { AiProviderIcon, AiProviderSelector } from '../Common/AiProviderSelector';
import { ReferenceAppIcon } from '../Common/ReferenceAppIcons';
import {
  importReferenceOrNoteFile,
  type ReferenceImportSource,
} from '../../utils/referenceImporters';
import { PdfVisualViewer } from './PdfVisualViewer';
import { WordCloudPanel } from './WordCloudPanel';

interface Props {
  lang: Language;
  projectName: string;
  qualitative: QualitativeWorkspaceData;
  onUpdateQualitative: (next: QualitativeWorkspaceData) => void;
  onNavigateModule?: (m: WorkspaceModule) => void;
}

type QualTab = 'reader' | 'network' | 'hierarchy' | 'queries' | 'memos';

const NETWORK_CANVAS_W = 1280;
const NETWORK_CANVAS_H = 820;
const NETWORK_LAYOUT_BOUNDS = {
  width: NETWORK_CANVAS_W,
  height: NETWORK_CANVAS_H,
  paddingX: 120,
  paddingY: 70,
};

function normalizeAiRelationType(raw: string | undefined): QualRelationType {
  const s = (raw ?? '').trim().toLowerCase();
  if (
    s === 'causes' ||
    s === 'influences' ||
    s === 'mitigates' ||
    s === 'supports' ||
    s === 'contradicts' ||
    s === 'is_part_of' ||
    s === 'associated_with'
  ) {
    return s;
  }
  if (/caus|sebab|akibat|dampak|picu|trigger/.test(s)) return 'causes';
  if (/mitigat|ringan|redam|kurang|atas/.test(s)) return 'mitigates';
  if (/support|dukung|kuat|dorong/.test(s)) return 'supports';
  if (/contradict|hambat|tentang|kontras|lemah/.test(s)) return 'contradicts';
  if (/part|bagian|sub/.test(s)) return 'is_part_of';
  if (/influen|pengaruh|bentuk/.test(s)) return 'influences';
  return 'associated_with';
}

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

  // Network View drag, zoom/pan, drop & connector builder
  const svgRef = useRef<SVGSVGElement | null>(null);
  const networkViewportRef = useRef<HTMLDivElement | null>(null);
  const dragMovedRef = useRef(false);
  const panAnchorRef = useRef<{
    clientX: number;
    clientY: number;
    panX: number;
    panY: number;
  } | null>(null);
  const [draggingCodeId, setDraggingCodeId] = useState<string | null>(null);
  const [draggingFromCodebookId, setDraggingFromCodebookId] = useState<string | null>(null);
  const [isNetworkDropOver, setIsNetworkDropOver] = useState(false);
  const [networkZoom, setNetworkZoom] = useState<number>(1);
  const [networkPan, setNetworkPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const networkZoomRef = useRef<number>(1);
  const networkPanRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanningNetwork, setIsPanningNetwork] = useState(false);
  const [hiddenNetworkCodeIds, setHiddenNetworkCodeIds] = useState<string[]>([]);
  const [pinnedNetworkCodeIds, setPinnedNetworkCodeIds] = useState<string[]>([]);
  const [networkViewScope, setNetworkViewScope] = useState<'focused' | 'grounded' | 'all'>('focused');
  const [networkTopicFilter, setNetworkTopicFilter] = useState<string>('');
  const [networkSelectedDocIds, setNetworkSelectedDocIds] = useState<string[]>([]);
  const [compactOvercrowdedNetwork, setCompactOvercrowdedNetwork] = useState<boolean>(true);
  const [connectingLine, setConnectingLine] = useState<{
    sourceCodeId: string;
    x: number;
    y: number;
  } | null>(null);
  const [hoveredConnectTargetId, setHoveredConnectTargetId] = useState<string | null>(null);
  const [pendingQuickRelation, setPendingQuickRelation] = useState<{
    sourceId: string;
    targetId: string;
  } | null>(null);
  const [quickRelReason, setQuickRelReason] = useState('');

  const [selectedNetworkCodeId, setSelectedNetworkCodeId] = useState<string | null>(null);
  const [selectedRelationId, setSelectedRelationId] = useState<string | null>(null);
  const [showManualRelForm, setShowManualRelForm] = useState(false);
  const [relSourceId, setRelSourceId] = useState<string>('');
  const [relTargetId, setRelTargetId] = useState<string>('');
  const [relType, setRelType] = useState<QualRelationType>('causes');
  const [relReasonInput, setRelReasonInput] = useState<string>('');
  const [relStrengthInput, setRelStrengthInput] = useState<'high' | 'medium' | 'low'>('medium');

  // Document Groups & Case Classifications ("Grup Dokumen & Klasifikasi Kasus")
  const [activeDocGroupFilter, setActiveDocGroupFilter] = useState<string>('all');
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupNameInput, setGroupNameInput] = useState('');
  const [groupClassificationInput, setGroupClassificationInput] = useState('');
  const [groupColorInput, setGroupColorInput] = useState(CODE_PALETTE[2]);
  const [groupDescInput, setGroupDescInput] = useState('');
  const [groupDocIdsInput, setGroupDocIdsInput] = useState<string[]>([]);
  const [showCasePanel, setShowCasePanel] = useState(false);
  const [newCaseAttrKey, setNewCaseAttrKey] = useState('');
  const [newCaseAttrVal, setNewCaseAttrVal] = useState('');

  // Matrix, Charts & Hierarchy Explorer (custom shapes & colors)
  const [matrixViewMode, setMatrixViewMode] = useState<'code_x_code' | 'code_x_group' | 'code_x_doc'>('code_x_code');
  const [matrixShowPct, setMatrixShowPct] = useState(false);
  const [matrixCellStyle, setMatrixCellStyle] = useState<'heatmap' | 'bars' | 'dots' | 'tree_grouped'>('heatmap');
  const [matrixCustomColor, setMatrixCustomColor] = useState<string>('#0F766E');
  const [chartType, setChartType] = useState<'bar_h' | 'bar_v' | 'donut' | 'group_compare'>('bar_h');
  const [chartMetric, setChartMetric] = useState<'code_freq' | 'doc_quotes' | 'word_top'>('code_freq');
  const [hierarchySearch, setHierarchySearch] = useState('');
  const [hierarchyLayoutMode, setHierarchyLayoutMode] = useState<'nested_nvivo' | 'tree_diagram' | 'matrix_grid'>('nested_nvivo');
  const [hierarchyBoxShape, setHierarchyBoxShape] = useState<'sharp' | 'rounded' | 'soft'>('rounded');
  const [hierarchySelectedCodeId, setHierarchySelectedCodeId] = useState<string | null>(null);
  const [hierarchyDragCodeId, setHierarchyDragCodeId] = useState<string | null>(null);
  const [hierarchyDropTargetId, setHierarchyDropTargetId] = useState<string | null>(null);
  const [pairCodeAId, setPairCodeAId] = useState<string>('');
  const [pairCodeBId, setPairCodeBId] = useState<string>('');
  const [pairLinkRelType, setPairLinkRelType] = useState<QualRelationType>('supports');
  const [pairLinkReason, setPairLinkReason] = useState('');

  // Speaker Auto-Block Classification ("Klasifikasi Pembicara") on Single Transcript
  const [showSpeakerPanel, setShowSpeakerPanel] = useState(false);
  const [speakerInputName, setSpeakerInputName] = useState('');
  const [speakerClassLabel, setSpeakerClassLabel] = useState('');
  const [speakerColor, setSpeakerColor] = useState(CODE_PALETTE[2]);
  const [speakerIncludePrefix, setSpeakerIncludePrefix] = useState(true);
  const [editingSpeakerCodeId, setEditingSpeakerCodeId] = useState<string | null>(null);
  const [editingSpeakerDraft, setEditingSpeakerDraft] = useState('');

  // Query search
  const [querySearch, setQuerySearch] = useState('');

  // Memo editor
  const [memoTitle, setMemoTitle] = useState('');
  const [memoBody, setMemoBody] = useState('');
  const [editingMemoId, setEditingMemoId] = useState<string | null>(null);

  // User-supplied AI Provider & API Key (sessionStorage ONLY — never stored on server)
  const [aiProvider, setAiProvider] = useState<AiProvider>(() => getStoredAiProvider());
  const [userGeminiKey, setUserGeminiKey] = useState<string>(() =>
    getStoredAiKey(getStoredAiProvider())
  );
  useEffect(() => {
    const syncConfig = () => {
      const nextProvider = getStoredAiProvider();
      setAiProvider(nextProvider);
      setUserGeminiKey(getStoredAiKey(nextProvider));
    };
    window.addEventListener(AI_CONFIG_EVENT, syncConfig);
    return () => window.removeEventListener(AI_CONFIG_EVENT, syncConfig);
  }, []);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiBatchProgress, setAiBatchProgress] = useState<string | null>(null);
  const [aiProgressPct, setAiProgressPct] = useState<number>(0);
  const [aiRetryStatus, setAiRetryStatus] = useState<AiRetryStatus | null>(null);
  const [aiDocFilter, setAiDocFilter] = useState<string>('all');
  const [quoteDocFilter, setQuoteDocFilter] = useState<string>('all');
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    const onRetry = (ev: Event) => {
      const detail = (ev as CustomEvent<AiRetryStatus>).detail;
      setAiRetryStatus(detail?.active ? detail : null);
    };
    window.addEventListener(AI_RETRY_EVENT, onRetry);
    return () => window.removeEventListener(AI_RETRY_EVENT, onRetry);
  }, []);
  const [aiSuggestions, setAiSuggestions] = useState<GeminiSuggestion[]>([]);
  const [aiSynthesisText, setAiSynthesisText] = useState<string>('');

  // AI Codebook Generator from study title + multiple keywords + Jurusan & Jenjang
  const [aiStudyTitle, setAiStudyTitle] = useState<string>(projectName);
  const [aiStudyProgram, setAiStudyProgram] = useState<string>(qualitative.studyProgram ?? '');
  const [aiDegreeLevel, setAiDegreeLevel] = useState<'skripsi' | 'tesis' | 'disertasi'>(
    qualitative.degreeLevel ?? 'skripsi'
  );
  const [aiKeywords, setAiKeywords] = useState<string[]>([]);
  const [aiKeywordInput, setAiKeywordInput] = useState<string>('');
  const [aiResearchFocus, setAiResearchFocus] = useState<string>('');
  const [aiGeneratedGroups, setAiGeneratedGroups] = useState<GeneratedCodebookGroup[]>([]);

  useEffect(() => {
    setAiStudyProgram(qualitative.studyProgram ?? '');
  }, [qualitative.studyProgram]);

  useEffect(() => {
    if (qualitative.degreeLevel) {
      setAiDegreeLevel(qualitative.degreeLevel);
    }
  }, [qualitative.degreeLevel]);

  const syncAcademicProfileToProject = (
    nextProgram: string,
    nextDegree: 'skripsi' | 'tesis' | 'disertasi'
  ) => {
    const cleanProdi = nextProgram.trim() || undefined;
    if (qualitative.studyProgram === cleanProdi && qualitative.degreeLevel === nextDegree) {
      return;
    }
    onUpdateQualitative({
      ...qualitative,
      studyProgram: cleanProdi,
      degreeLevel: nextDegree,
    });
  };

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const codebookInputRef = useRef<HTMLInputElement | null>(null);
  const evernoteInputRef = useRef<HTMLInputElement | null>(null);
  const mendeleyInputRef = useRef<HTMLInputElement | null>(null);
  const zoteroInputRef = useRef<HTMLInputElement | null>(null);
  const [mediaImportingName, setMediaImportingName] = useState<string | null>(null);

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

  // Hierarchical Codebook grouping for sidebar, NVivo nested boxes & Tree Matrix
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

    const clusterFreqMap = new Map<string, number>();
    const calcCluster = (id: string, visited = new Set<string>()): number => {
      if (visited.has(id)) return 0;
      visited.add(id);
      let sum = freqMap.get(id) ?? 0;
      for (const ch of childrenByParent.get(id) ?? []) {
        sum += calcCluster(ch.id, visited);
      }
      clusterFreqMap.set(id, sum);
      return sum;
    };
    roots.forEach((r) => calcCluster(r.id));

    const treeOrder: { code: QualCode; depth: number; parentName?: string }[] = [];
    const walkTree = (c: QualCode, depth: number, pName?: string, seen = new Set<string>()) => {
      if (seen.has(c.id)) return;
      seen.add(c.id);
      treeOrder.push({ code: c, depth, parentName: pName });
      for (const ch of childrenByParent.get(c.id) ?? []) {
        walkTree(ch, depth + 1, c.name, seen);
      }
    };
    roots.forEach((r) => walkTree(r, 0));

    return { roots, childrenByParent, freqMap, clusterFreqMap, treeOrder };
  }, [qualitative.codes, codeFreqs]);

  // Speaker auto-detection & classification helpers for single-document interviews/FGDs
  const detectedSpeakers = useMemo(
    () => (activeDoc ? detectSpeakersInTranscript(activeDoc.content) : []),
    [activeDoc]
  );

  const speakerParentCode = useMemo(
    () =>
      qualitative.codes.find(
        (c) => c.name.trim().toLowerCase() === 'klasifikasi pembicara' && !c.parentId
      ) ?? null,
    [qualitative.codes]
  );

  const speakerClassCodes = useMemo(
    () =>
      speakerParentCode
        ? qualitative.codes.filter((c) => c.parentId === speakerParentCode.id)
        : [],
    [qualitative.codes, speakerParentCode]
  );

  const liveMatchedSpeakerSpans = useMemo(() => {
    if (!activeDoc || !speakerInputName.trim()) return [];
    return findSpeakerUtteranceSpans(activeDoc.content, speakerInputName, {
      includeSpeakerPrefix: speakerIncludePrefix,
    });
  }, [activeDoc, speakerInputName, speakerIncludePrefix]);

  const hexToRgbTuple = (hex: string): string => {
    const clean = hex.replace('#', '');
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '15, 118, 110';
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `${r}, ${g}, ${b}`;
  };

  const handleAutoBlockSpeaker = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeDoc || !speakerInputName.trim()) return;
    const spans = findSpeakerUtteranceSpans(activeDoc.content, speakerInputName, {
      includeSpeakerPrefix: speakerIncludePrefix,
    });
    if (spans.length === 0) {
      setStatusMessage(
        `Tidak ditemukan baris pembicara "${speakerInputName.trim()}:" pada dokumen ini.`
      );
      return;
    }

    const nextCodes = [...qualitative.codes];
    let parent = nextCodes.find(
      (c) => c.name.trim().toLowerCase() === 'klasifikasi pembicara' && !c.parentId
    );
    if (!parent) {
      parent = {
        id: `code_spk_parent_${Date.now()}`,
        name: 'Klasifikasi Pembicara',
        color: '#0284C7',
        parentId: null,
        definition: 'Grup klasifikasi peran & identitas pembicara pada transkrip.',
      };
      nextCodes.push(parent);
    }

    const labelName = (speakerClassLabel.trim() || speakerInputName.trim()).trim();
    let spkCode = nextCodes.find(
      (c) => c.parentId === parent!.id && c.name.trim().toLowerCase() === labelName.toLowerCase()
    );
    if (!spkCode) {
      spkCode = {
        id: `code_spk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        name: labelName,
        color: speakerColor,
        parentId: parent.id,
        definition: `Blok tuturan pembicara "${speakerInputName.trim()}"`,
      };
      nextCodes.push(spkCode);
    } else {
      const idx = nextCodes.findIndex((c) => c.id === spkCode!.id);
      if (idx !== -1) {
        spkCode = { ...spkCode, color: speakerColor };
        nextCodes[idx] = spkCode;
      }
    }

    const nextQuotes = [...qualitative.quotations];
    let addedCount = 0;
    let updatedCount = 0;
    const nowIso = new Date().toISOString();

    for (const span of spans) {
      const sameIdx = nextQuotes.findIndex(
        (q) =>
          q.documentId === activeDoc.id &&
          q.startOffset === span.startOffset &&
          q.endOffset === span.endOffset
      );
      if (sameIdx !== -1) {
        const existing = nextQuotes[sameIdx];
        if (!existing.codeIds.includes(spkCode.id)) {
          nextQuotes[sameIdx] = {
            ...existing,
            codeIds: [...existing.codeIds, spkCode.id],
          };
          updatedCount++;
        }
      } else {
        nextQuotes.push({
          id: `qt_spk_${Date.now()}_${addedCount}_${Math.random().toString(36).slice(2, 5)}`,
          documentId: activeDoc.id,
          startOffset: span.startOffset,
          endOffset: span.endOffset,
          exactText: span.exactText,
          codeIds: [spkCode.id],
          comment: `Klasifikasi pembicara: ${labelName}`,
          createdAt: nowIso,
        });
        addedCount++;
      }
    }

    onUpdateQualitative({
      ...qualitative,
      codes: nextCodes,
      quotations: nextQuotes,
    });
    setSpeakerColor(CODE_PALETTE[(nextCodes.length + 1) % CODE_PALETTE.length]);
    setStatusMessage(
      `${spans.length} giliran bicara "${speakerInputName.trim()}" otomatis diblok ke klasifikasi "${labelName}" (${addedCount} baru${updatedCount > 0 ? `, ${updatedCount} diperbarui` : ''}).`
    );
  };

  const handleRenameSpeakerCode = (codeId: string) => {
    const cleaned = editingSpeakerDraft.trim();
    if (!cleaned) return;
    onUpdateQualitative({
      ...qualitative,
      codes: qualitative.codes.map((c) =>
        c.id === codeId
          ? { ...c, name: cleaned, definition: `Blok tuturan pembicara "${cleaned}"` }
          : c
      ),
    });
    setEditingSpeakerCodeId(null);
    setEditingSpeakerDraft('');
  };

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

  // Multi-File Document & Media Import (TXT / DOCX / PDF / Audio / Video / SRT / VTT)
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    setImportError(null);
    setStatusMessage(null);

    const importedDocs: QualDocument[] = [];
    const failedMessages: string[] = [];

    const AUDIO_EXTS = new Set(['mp3', 'wav', 'm4a', 'ogg', 'oga', 'flac', 'aac', 'weba']);
    const VIDEO_EXTS = new Set(['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v']);

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
        const isSubtitle = ext === 'srt' || ext === 'vtt';
        const isAudio = file.type.startsWith('audio/') || AUDIO_EXTS.has(ext);
        const isVideo = file.type.startsWith('video/') || VIDEO_EXTS.has(ext);

        try {
          const isRefExport = ['enex', 'ris', 'bib', 'bibtex', 'rdf'].includes(ext);

          if (isRefExport) {
            const refRes = await importReferenceOrNoteFile(file);
            importedDocs.push(...refRes.documents);
          } else if (isSubtitle) {
            const raw = await file.text();
            const transcript = parseSubtitleTranscriptText(raw);
            if (!transcript.trim()) {
              failedMessages.push(`${file.name}: tidak berisi teks transkrip/subtitle`);
              continue;
            }
            importedDocs.push({
              id: `qdoc_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
              title: file.name.replace(/\.[^.]+$/, ''),
              sourceType: 'audio',
              mediaFileName: file.name,
              mediaMimeType: ext === 'vtt' ? 'text/vtt' : 'application/x-subrip',
              content: transcript,
              createdAt: new Date().toISOString(),
              attributes: {},
            });
          } else if (isAudio || isVideo) {
            setMediaImportingName(file.name);
            const res = await transcribeMediaFile(file, {
              lang,
              studyProgram: aiStudyProgram.trim() || qualitative.studyProgram,
              userApiKey: userGeminiKey,
            });
            if (!res.transcript.trim()) {
              failedMessages.push(`${file.name}: transkripsi media menghasilkan teks kosong`);
              continue;
            }
            importedDocs.push({
              id: `qdoc_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
              title: file.name.replace(/\.[^.]+$/, ''),
              sourceType: res.sourceType,
              mediaMimeType: res.mimeType || file.type || undefined,
              mediaFileName: file.name,
              content: res.transcript,
              createdAt: new Date().toISOString(),
              attributes: {},
            });
          } else {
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
          }
        } catch (err) {
          const msg = (err as Error).message;
          failedMessages.push(`${file.name}: ${msg}`);
          if (/api key|kunci|kuota|quota|429|openai|gemini/i.test(msg)) {
            setShowAiDrawer(true);
          }
        }
      }
    } finally {
      setMediaImportingName(null);
    }

    if (importedDocs.length > 0) {
      onUpdateQualitative({
        ...qualitative,
        documents: [...qualitative.documents, ...importedDocs],
      });
      setActiveDocId(importedDocs[0].id);
      setActiveTab('reader');
      const mediaCount = importedDocs.filter(
        (d) => d.sourceType === 'audio' || d.sourceType === 'video'
      ).length;
      setStatusMessage(
        lang === 'id'
          ? mediaCount > 0
            ? `${importedDocs.length} sumber berhasil diimpor (${mediaCount} media audio/video ditranskrip verbatim).`
            : `${importedDocs.length} dokumen berhasil diimpor.`
          : `${importedDocs.length} document(s) imported.`
      );
    }
    if (failedMessages.length > 0) {
      setImportError(failedMessages.join(' | '));
    }
  };

  // Evernote (.enex), Mendeley (.ris/.bib/.json/.xml), & Zotero (.ris/.bib/.json/.rdf/.csv) Importer
  const handleReferenceAppUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    sourceApp: ReferenceImportSource
  ) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    setImportError(null);
    setStatusMessage(null);

    const importedDocs: QualDocument[] = [];
    const failedMessages: string[] = [];

    for (const file of files) {
      try {
        const res = await importReferenceOrNoteFile(file, sourceApp);
        importedDocs.push(...res.documents);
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
      const appTitle =
        sourceApp === 'evernote' ? 'Evernote' : sourceApp === 'mendeley' ? 'Mendeley' : 'Zotero';
      setStatusMessage(
        lang === 'id'
          ? `${importedDocs.length} catatan/referensi dari ${appTitle} berhasil diimpor ke korpus kualitatif.`
          : `Imported ${importedDocs.length} item(s) from ${appTitle}.`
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

  // Render highlighted transcript segments with overlap-safe boundary slicing
  const renderedTranscript = useMemo(() => {
    if (!activeDoc) return null;
    const text = activeDoc.content;
    if (docQuotations.length === 0) return text;

    const boundaries = new Set<number>([0, text.length]);
    const validQuotes = docQuotations.filter(
      (q) => q.endOffset > q.startOffset && q.startOffset >= 0 && q.endOffset <= text.length
    );
    if (validQuotes.length === 0) return text;

    for (const q of validQuotes) {
      boundaries.add(Math.max(0, q.startOffset));
      boundaries.add(Math.min(text.length, q.endOffset));
    }
    const sortedBounds = Array.from(boundaries).sort((a, b) => a - b);
    const speakerCodeIdSet = new Set(speakerClassCodes.map((c) => c.id));

    const nodes: React.ReactNode[] = [];
    for (let bIdx = 0; bIdx < sortedBounds.length - 1; bIdx++) {
      const segStart = sortedBounds[bIdx];
      const segEnd = sortedBounds[bIdx + 1];
      if (segEnd <= segStart) continue;

      const covering = validQuotes.filter(
        (q) => q.startOffset <= segStart && q.endOffset >= segEnd
      );
      if (covering.length === 0) {
        nodes.push(<span key={`txt_${segStart}`}>{text.slice(segStart, segEnd)}</span>);
        continue;
      }

      // Prefer thematic (non-speaker) or shortest quote as primary focus, while preserving speaker underline if nested
      const sortedCov = [...covering].sort((a, b) => {
        const aIsSpeakerOnly = a.codeIds.every((id) => speakerCodeIdSet.has(id));
        const bIsSpeakerOnly = b.codeIds.every((id) => speakerCodeIdSet.has(id));
        if (aIsSpeakerOnly !== bIsSpeakerOnly) return aIsSpeakerOnly ? 1 : -1;
        return a.endOffset - a.startOffset - (b.endOffset - b.startOffset);
      });

      const primaryQuote = sortedCov[0];
      const speakerQuote = sortedCov.find((q) =>
        q.codeIds.some((id) => speakerCodeIdSet.has(id))
      );

      const allCodes = covering.flatMap((q) =>
        q.codeIds
          .map((cid) => qualitative.codes.find((c) => c.id === cid))
          .filter(Boolean) as QualCode[]
      );
      const primaryCode =
        primaryQuote.codeIds
          .map((cid) => qualitative.codes.find((c) => c.id === cid))
          .find(Boolean) ?? allCodes[0];
      const speakerCode = speakerQuote
        ? speakerQuote.codeIds
            .map((cid) => qualitative.codes.find((c) => c.id === cid))
            .find((c) => c && speakerCodeIdSet.has(c.id))
        : undefined;

      const bgColor = primaryCode?.color ?? '#0F766E';
      const underlineColor = speakerCode?.color ?? bgColor;
      const isFocused = covering.some((q) => q.id === focusedQuoteId);
      const isStartOfPrimary = segStart === primaryQuote.startOffset;
      const codeNamesStr = Array.from(new Set(allCodes.map((c) => `#${c.name}`))).join(', ');

      nodes.push(
        <mark
          key={`seg_${segStart}_${primaryQuote.id}`}
          id={isStartOfPrimary ? `quote-mark-${primaryQuote.id}` : undefined}
          role="button"
          tabIndex={0}
          onClick={(e) => {
            if ((window.getSelection()?.toString().trim().length ?? 0) >= 2) return;
            e.stopPropagation();
            selectQuoteForInspection(primaryQuote);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              selectQuoteForInspection(primaryQuote);
            }
          }}
          title={`${codeNamesStr} — Klik untuk melihat alasan pemilihan`}
          style={{
            backgroundColor: isFocused ? `${bgColor}44` : `${bgColor}24`,
            borderBottom: `2px solid ${underlineColor}`,
          }}
          className={`rounded-xs px-0.5 cursor-pointer text-inherit transition-all hover:brightness-95 ${
            isFocused ? 'ring-2 ring-amber-500 ring-offset-1' : ''
          }`}
        >
          {text.slice(segStart, segEnd)}
        </mark>
      );
    }
    return nodes;
  }, [activeDoc, docQuotations, qualitative.codes, speakerClassCodes, focusedQuoteId]);

  const hiddenNetworkSet = useMemo(() => new Set(hiddenNetworkCodeIds), [hiddenNetworkCodeIds]);
  const pinnedNetworkSet = useMemo(() => new Set(pinnedNetworkCodeIds), [pinnedNetworkCodeIds]);

  const networkFocusTokens = useMemo(() => {
    const raw = networkTopicFilter.trim().toLowerCase();
    if (!raw) return [];
    const stop = new Set(['dan', 'yang', 'di', 'ke', 'dari', 'pada', 'untuk', 'atau', 'dengan', 'the', 'and', 'of']);
    return raw
      .split(/[,;\s]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2 && !stop.has(t));
  }, [networkTopicFilter]);

  const validNetworkSelectedDocIds = useMemo(() => {
    const docIdSet = new Set(qualitative.documents.map((d) => d.id));
    return networkSelectedDocIds.filter((id) => docIdSet.has(id));
  }, [networkSelectedDocIds, qualitative.documents]);

  const networkScopedQual = useMemo<QualitativeWorkspaceData>(() => {
    if (validNetworkSelectedDocIds.length === 0) return qualitative;
    const docSet = new Set(validNetworkSelectedDocIds);
    const scopedDocs = qualitative.documents.filter((d) => docSet.has(d.id));
    const scopedQuotes = qualitative.quotations.filter((q) => docSet.has(q.documentId));
    const usedCodeIds = new Set<string>();
    for (const q of scopedQuotes) {
      for (const cid of q.codeIds) usedCodeIds.add(cid);
    }
    const scopedCodes = qualitative.codes.filter((c) => usedCodeIds.has(c.id));
    return {
      ...qualitative,
      documents: scopedDocs,
      quotations: scopedQuotes,
      codes: scopedCodes,
    };
  }, [qualitative, validNetworkSelectedDocIds]);

  const codeFreqMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of networkScopedQual.quotations) {
      for (const cid of q.codeIds) {
        map.set(cid, (map.get(cid) ?? 0) + 1);
      }
    }
    return map;
  }, [networkScopedQual.quotations]);

  const networkParentThemeChips = useMemo(() => {
    const parentsWithChildren = qualitative.codes.filter(
      (c) => !c.parentId && qualitative.codes.some((ch) => ch.parentId === c.id)
    );
    const base = [
      ...(qualitative.studyProgram ? [qualitative.studyProgram] : []),
      ...(qualitative.researchAspects ?? []),
      ...parentsWithChildren.map((p) => p.name),
    ];
    return Array.from(new Map(base.map((item) => [item.toLowerCase(), item])).values()).slice(0, 8);
  }, [qualitative.codes, qualitative.studyProgram, qualitative.researchAspects]);

  const { visibleNetworkCodes, visibleNetworkRelations } = useMemo(() => {
    const codeById = new Map(qualitative.codes.map((c) => [c.id, c]));
    const docScopedMode = validNetworkSelectedDocIds.length > 0;
    const notHidden = qualitative.codes.filter((c) => !hiddenNetworkSet.has(c.id));
    const docFilteredBase = docScopedMode
      ? notHidden.filter(
          (c) =>
            (codeFreqMap.get(c.id) ?? 0) > 0 ||
            pinnedNetworkSet.has(c.id) ||
            networkViewScope === 'all'
        )
      : notHidden;
    const eligibleIds = new Set(docFilteredBase.map((c) => c.id));

    const matchesFocusToken = (c: QualCode): boolean => {
      if (networkFocusTokens.length === 0) return false;
      const parentName = c.parentId ? codeById.get(c.parentId)?.name ?? '' : '';
      const hay = `${c.name} ${c.definition ?? ''} ${parentName}`.toLowerCase();
      return networkFocusTokens.some((tok) => hay.includes(tok));
    };

    const activeRelsAll = qualitative.relations.filter(
      (r) => eligibleIds.has(r.sourceCodeId) && eligibleIds.has(r.targetCodeId)
    );

    const strengthScore = (s?: 'high' | 'medium' | 'low') => (s === 'high' ? 6 : s === 'low' ? 1 : 3);
    const scoreRelation = (r: QualCodeRelation) => {
      const src = codeById.get(r.sourceCodeId);
      const tgt = codeById.get(r.targetCodeId);
      const manualBonus = r.id.startsWith('rel_manual_') ? 25 : 0;
      const focusBonus =
        (src && matchesFocusToken(src) ? 14 : 0) + (tgt && matchesFocusToken(tgt) ? 14 : 0);
      const causalBonus = r.relation === 'is_part_of' ? 0 : 4;
      const freqBonus =
        Math.min(6, (codeFreqMap.get(r.sourceCodeId) ?? 0) + (codeFreqMap.get(r.targetCodeId) ?? 0));
      return manualBonus + focusBonus + strengthScore(r.strength) + causalBonus + freqBonus;
    };

    let filteredRels = activeRelsAll;
    if (networkFocusTokens.length > 0) {
      const seedIds = new Set(docFilteredBase.filter(matchesFocusToken).map((c) => c.id));
      filteredRels = activeRelsAll.filter(
        (r) => seedIds.has(r.sourceCodeId) || seedIds.has(r.targetCodeId)
      );
    }

    if (
      compactOvercrowdedNetwork &&
      networkViewScope === 'focused' &&
      filteredRels.length > 14
    ) {
      filteredRels = [...filteredRels]
        .sort((a, b) => scoreRelation(b) - scoreRelation(a))
        .slice(0, 14);
    }

    const relEndpointIds = new Set<string>();
    for (const r of filteredRels) {
      relEndpointIds.add(r.sourceCodeId);
      relEndpointIds.add(r.targetCodeId);
    }

    let finalCodes: QualCode[] = [];
    if (networkFocusTokens.length > 0) {
      const seedIds = new Set(docFilteredBase.filter(matchesFocusToken).map((c) => c.id));
      finalCodes = docFilteredBase.filter(
        (c) => seedIds.has(c.id) || relEndpointIds.has(c.id) || pinnedNetworkSet.has(c.id)
      );
    } else if (networkViewScope === 'focused') {
      if (filteredRels.length > 0) {
        finalCodes = docFilteredBase.filter(
          (c) => relEndpointIds.has(c.id) || pinnedNetworkSet.has(c.id)
        );
      } else {
        const grounded = docFilteredBase
          .filter((c) => (codeFreqMap.get(c.id) ?? 0) > 0 || pinnedNetworkSet.has(c.id))
          .sort((a, b) => (codeFreqMap.get(b.id) ?? 0) - (codeFreqMap.get(a.id) ?? 0));
        if (grounded.length > 0) {
          finalCodes = grounded.slice(0, 12);
        } else {
          finalCodes = docFilteredBase.slice(0, 12);
        }
      }
    } else if (networkViewScope === 'grounded') {
      finalCodes = docFilteredBase.filter(
        (c) =>
          (codeFreqMap.get(c.id) ?? 0) > 0 ||
          relEndpointIds.has(c.id) ||
          pinnedNetworkSet.has(c.id)
      );
    } else {
      finalCodes = docFilteredBase;
    }

    const finalCodeIds = new Set(finalCodes.map((c) => c.id));
    const finalRels = filteredRels.filter(
      (r) => finalCodeIds.has(r.sourceCodeId) && finalCodeIds.has(r.targetCodeId)
    );

    return {
      visibleNetworkCodes: finalCodes,
      visibleNetworkRelations: finalRels,
    };
  }, [
    qualitative.codes,
    qualitative.relations,
    validNetworkSelectedDocIds.length,
    hiddenNetworkSet,
    pinnedNetworkSet,
    networkFocusTokens,
    networkViewScope,
    compactOvercrowdedNetwork,
    codeFreqMap,
  ]);

  // Network positions helper (relation-aware spacious default + zoom/pan coordinate helpers)
  const fallbackAutoPositions = useMemo(
    () =>
      computeAutoNetworkLayout(
        visibleNetworkCodes.length > 0 ? visibleNetworkCodes : qualitative.codes,
        visibleNetworkRelations.length > 0 ? visibleNetworkRelations : qualitative.relations,
        NETWORK_LAYOUT_BOUNDS
      ),
    [visibleNetworkCodes, visibleNetworkRelations, qualitative.codes, qualitative.relations]
  );

  const nodePositions = useMemo(() => {
    const existing = qualitative.nodePositions ?? {};
    const out: Record<string, { x: number; y: number }> = {};
    qualitative.codes.forEach((c) => {
      if (existing[c.id]) {
        out[c.id] = existing[c.id];
      } else if (fallbackAutoPositions[c.id]) {
        out[c.id] = fallbackAutoPositions[c.id];
      } else {
        out[c.id] = { x: NETWORK_CANVAS_W / 2, y: NETWORK_CANVAS_H / 2 };
      }
    });
    return out;
  }, [qualitative.codes, qualitative.nodePositions, fallbackAutoPositions]);

  const clientToSvgCoords = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: NETWORK_CANVAS_W / 2, y: NETWORK_CANVAS_H / 2 };
    const rect = svg.getBoundingClientRect();
    const scale =
      Math.min(rect.width / NETWORK_CANVAS_W, rect.height / NETWORK_CANVAS_H) || 1;
    const renderedW = NETWORK_CANVAS_W * scale;
    const renderedH = NETWORK_CANVAS_H * scale;
    const offsetX = rect.left + (rect.width - renderedW) / 2;
    const offsetY = rect.top + (rect.height - renderedH) / 2;
    return {
      x: (clientX - offsetX) / scale,
      y: (clientY - offsetY) / scale,
    };
  };

  const clientToWorldCoords = (clientX: number, clientY: number) => {
    const svgPt = clientToSvgCoords(clientX, clientY);
    return {
      x: (svgPt.x - networkPan.x) / networkZoom,
      y: (svgPt.y - networkPan.y) / networkZoom,
    };
  };

  networkZoomRef.current = networkZoom;
  networkPanRef.current = networkPan;

  const applyNetworkZoom = (nextZoomRaw: number, focalSvg?: { x: number; y: number }) => {
    const curZoom = networkZoomRef.current;
    const curPan = networkPanRef.current;
    const clamped = Math.max(0.35, Math.min(2.4, Number(nextZoomRaw.toFixed(2))));
    const fx = focalSvg?.x ?? NETWORK_CANVAS_W / 2;
    const fy = focalSvg?.y ?? NETWORK_CANVAS_H / 2;
    const worldX = (fx - curPan.x) / curZoom;
    const worldY = (fy - curPan.y) / curZoom;
    const nextPan = {
      x: fx - worldX * clamped,
      y: fy - worldY * clamped,
    };
    networkZoomRef.current = clamped;
    networkPanRef.current = nextPan;
    setNetworkZoom(clamped);
    setNetworkPan(nextPan);
  };

  useEffect(() => {
    const container = networkViewportRef.current;
    if (!container || activeTab !== 'network') return;
    const handleNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      const svgPt = clientToSvgCoords(e.clientX, e.clientY);
      applyNetworkZoom(networkZoomRef.current + delta, svgPt);
    };
    container.addEventListener('wheel', handleNativeWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleNativeWheel);
  }, [activeTab, qualitative.codes.length > 0]);

  const handleResetNetworkViewport = () => {
    networkZoomRef.current = 1;
    networkPanRef.current = { x: 0, y: 0 };
    setNetworkZoom(1);
    setNetworkPan({ x: 0, y: 0 });
  };

  const handleRemoveBoxFromNetwork = (codeId: string, codeName?: string) => {
    setHiddenNetworkCodeIds((prev) => (prev.includes(codeId) ? prev : [...prev, codeId]));
    setPinnedNetworkCodeIds((prev) => prev.filter((id) => id !== codeId));
    setSelectedNetworkCodeId((prev) => (prev === codeId ? null : prev));
    setSelectedRelationId(null);
    if (codeName) {
      setStatusMessage(
        lang === 'id'
          ? `Kotak "${codeName}" dihapus dari kanvas Network (tetap tersimpan di Codebook kiri & bisa diseret ulang kapan saja).`
          : `Node "${codeName}" removed from Network canvas.`
      );
    }
  };

  const handleNetworkMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (connectingLine) {
      const world = clientToWorldCoords(e.clientX, e.clientY);
      setConnectingLine((prev) => (prev ? { ...prev, x: world.x, y: world.y } : null));
      const hitTarget = visibleNetworkCodes.find((c) => {
        if (c.id === connectingLine.sourceCodeId) return false;
        const p = nodePositions[c.id];
        if (!p) return false;
        return Math.abs(world.x - p.x) <= 92 && Math.abs(world.y - p.y) <= 30;
      });
      setHoveredConnectTargetId(hitTarget?.id ?? null);
      return;
    }

    if (draggingCodeId) {
      dragMovedRef.current = true;
      const world = clientToWorldCoords(e.clientX, e.clientY);
      const x = Math.max(-420, Math.min(NETWORK_CANVAS_W + 420, world.x));
      const y = Math.max(-280, Math.min(NETWORK_CANVAS_H + 280, world.y));
      onUpdateQualitative({
        ...qualitative,
        nodePositions: {
          ...nodePositions,
          [draggingCodeId]: { x: Math.round(x), y: Math.round(y) },
        },
      });
      return;
    }

    if (isPanningNetwork && panAnchorRef.current && svgRef.current) {
      const rect = svgRef.current.getBoundingClientRect();
      const scale =
        Math.min(rect.width / NETWORK_CANVAS_W, rect.height / NETWORK_CANVAS_H) || 1;
      const dx = (e.clientX - panAnchorRef.current.clientX) / scale;
      const dy = (e.clientY - panAnchorRef.current.clientY) / scale;
      if (Math.hypot(dx, dy) > 2) dragMovedRef.current = true;
      setNetworkPan({
        x: panAnchorRef.current.panX + dx,
        y: panAnchorRef.current.panY + dy,
      });
    }
  };

  const handleNetworkMouseUp = () => {
    if (connectingLine) {
      if (
        hoveredConnectTargetId &&
        hoveredConnectTargetId !== connectingLine.sourceCodeId
      ) {
        setPendingQuickRelation({
          sourceId: connectingLine.sourceCodeId,
          targetId: hoveredConnectTargetId,
        });
        setQuickRelReason('');
      }
      setConnectingLine(null);
      setHoveredConnectTargetId(null);
    }
    setDraggingCodeId(null);
    setIsPanningNetwork(false);
    panAnchorRef.current = null;
  };

  const handleNetworkCanvasDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsNetworkDropOver(false);
    const codeId =
      e.dataTransfer.getData('application/x-qual-code-id') ||
      e.dataTransfer.getData('text/plain') ||
      draggingFromCodebookId;
    setDraggingFromCodebookId(null);
    if (!codeId || !qualitative.codes.some((c) => c.id === codeId)) return;

    const world = clientToWorldCoords(e.clientX, e.clientY);
    const x = Math.round(Math.max(-360, Math.min(NETWORK_CANVAS_W + 360, world.x)));
    const y = Math.round(Math.max(-220, Math.min(NETWORK_CANVAS_H + 220, world.y)));

    setHiddenNetworkCodeIds((prev) => prev.filter((id) => id !== codeId));
    setPinnedNetworkCodeIds((prev) => (prev.includes(codeId) ? prev : [...prev, codeId]));
    onUpdateQualitative({
      ...qualitative,
      nodePositions: {
        ...nodePositions,
        [codeId]: { x, y },
      },
    });
    setSelectedRelationId(null);
    setSelectedNetworkCodeId(codeId);
  };

  const handleUpdateCodeColor = (codeId: string, nextColor: string) => {
    onUpdateQualitative({
      ...qualitative,
      codes: qualitative.codes.map((c) =>
        c.id === codeId ? { ...c, color: nextColor } : c
      ),
    });
  };

  const handleCreateQuickRelation = (
    sourceId: string,
    targetId: string,
    relation: QualRelationType,
    reason?: string
  ) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    const rel: QualCodeRelation = {
      id: `rel_manual_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      sourceCodeId: sourceId,
      targetCodeId: targetId,
      relation,
      reason: reason?.trim() || undefined,
      strength: 'medium',
    };
    onUpdateQualitative({
      ...qualitative,
      relations: [...qualitative.relations, rel],
    });
    setPendingQuickRelation(null);
    setQuickRelReason('');
    setSelectedNetworkCodeId(null);
    setSelectedRelationId(rel.id);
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
    setGroupClassificationInput('');
    setGroupColorInput(CODE_PALETTE[documentGroups.length % CODE_PALETTE.length]);
    setGroupDescInput('');
    setGroupDocIdsInput([]);
    setShowGroupModal(true);
  };

  const openEditGroupModal = (grp: QualDocumentGroup) => {
    setEditingGroupId(grp.id);
    setGroupNameInput(grp.name);
    setGroupClassificationInput(grp.classificationName ?? '');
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
          classificationName: groupClassificationInput.trim() || undefined,
          color: groupColorInput,
          description: groupDescInput.trim() || undefined,
          documentIds: groupDocIdsInput,
        };
      }
    } else {
      const created: QualDocumentGroup = {
        id: `dgrp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        name: groupNameInput.trim(),
        classificationName: groupClassificationInput.trim() || undefined,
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

  const handleClearDocCaseClassification = (docId: string) => {
    const targetDoc = qualitative.documents.find((d) => d.id === docId);
    if (!targetDoc) return;
    const nextAttrs = { ...targetDoc.attributes };
    delete nextAttrs.caseClassification;
    onUpdateQualitative({
      ...qualitative,
      documents: qualitative.documents.map((d) =>
        d.id === docId ? { ...d, attributes: nextAttrs } : d
      ),
    });
    setStatusMessage(
      lang === 'id'
        ? `Klasifikasi kasus pada "${targetDoc.title}" dihapus.`
        : `Cleared case classification for "${targetDoc.title}".`
    );
  };

  const handleResetDocCaseAttributes = (docId: string) => {
    const targetDoc = qualitative.documents.find((d) => d.id === docId);
    if (!targetDoc) return;
    const preserved: QualDocument['attributes'] = {};
    if (targetDoc.attributes.participant) preserved.participant = targetDoc.attributes.participant;
    if (targetDoc.attributes.interviewDate) preserved.interviewDate = targetDoc.attributes.interviewDate;
    onUpdateQualitative({
      ...qualitative,
      documents: qualitative.documents.map((d) =>
        d.id === docId ? { ...d, attributes: preserved } : d
      ),
    });
    setStatusMessage(
      lang === 'id'
        ? `Klasifikasi & atribut kasus pada "${targetDoc.title}" telah direset.`
        : `Reset case classification & attributes for "${targetDoc.title}".`
    );
  };

  const handleClearAllCaseClassificationsAndGroups = (includeGroups = true) => {
    setActiveDocGroupFilter('all');
    onUpdateQualitative({
      ...qualitative,
      documentGroups: includeGroups ? [] : documentGroups,
      documents: qualitative.documents.map((d) => {
        const preserved: QualDocument['attributes'] = {};
        if (d.attributes.participant) preserved.participant = d.attributes.participant;
        if (d.attributes.interviewDate) preserved.interviewDate = d.attributes.interviewDate;
        return { ...d, attributes: preserved };
      }),
    });
    setStatusMessage(
      lang === 'id'
        ? includeGroups
          ? 'Semua grup dokumen dan klasifikasi kasus telah dihapus.'
          : 'Semua klasifikasi kasus dokumen telah direset.'
        : includeGroups
          ? 'Cleared all document groups and case classifications.'
          : 'Cleared all document case classifications.'
    );
  };

  const updateActiveDocAttributes = (
    patch: Record<string, string | undefined>
  ) => {
    if (!activeDoc) return;
    const nextAttrs = { ...activeDoc.attributes };
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || v === '') {
        delete nextAttrs[k];
      } else {
        nextAttrs[k] = v;
      }
    }
    onUpdateQualitative({
      ...qualitative,
      documents: qualitative.documents.map((d) =>
        d.id === activeDoc.id ? { ...d, attributes: nextAttrs } : d
      ),
    });
  };

  const toggleActiveDocGroupMembership = (grpId: string) => {
    if (!activeDoc) return;
    const nextGroups = documentGroups.map((g) => {
      if (g.id !== grpId) return g;
      const exists = g.documentIds.includes(activeDoc.id);
      return {
        ...g,
        documentIds: exists
          ? g.documentIds.filter((id) => id !== activeDoc.id)
          : [...g.documentIds, activeDoc.id],
      };
    });
    onUpdateQualitative({
      ...qualitative,
      documentGroups: nextGroups,
    });
  };

  const handleLocalQuickClassifyCases = () => {
    if (qualitative.documents.length === 0) return;
    const inferred = inferLocalCaseClassifications(qualitative);
    const { nextQualitative, classifiedCount, groupsCount } =
      applyAiCaseClassificationToQualitative(qualitative, inferred);
    onUpdateQualitative(nextQualitative);
    setStatusMessage(
      lang === 'id'
        ? `Klasifikasi Kasus lokal selesai: ${classifiedCount} dokumen diperbarui ke ${groupsCount} grup klasifikasi.`
        : `Local case classification complete: ${classifiedCount} docs mapped to ${groupsCount} groups.`
    );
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
      | 'classify_cases'
  ) => {
    setAiError(null);
    setAiBatchProgress(
      `Menyiapkan konteks & mengirim permintaan ke ${AI_PROVIDER_META[aiProvider].shortName}...`
    );
    setAiProgressPct(18);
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

      const quoteSourceForSummary =
        action === 'build_network' ? networkScopedQual.quotations : qualitative.quotations;
      const quotesSummary = quoteSourceForSummary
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
          setAiProgressPct(Math.round(((cIdx + 0.5) / Math.max(1, chunks.length)) * 88));
          setAiBatchProgress(
            lang === 'id'
              ? `Membaca penuh "${activeDoc.title}" (Bagian ${cIdx + 1}/${chunks.length})...`
              : `Reading full "${activeDoc.title}" (Part ${cIdx + 1}/${chunks.length})...`
          );
          const chunkData = (await invokeQualitativeGemini(
            {
              action,
              provider: aiProvider,
              transcriptText: chunks[cIdx],
              documentTitle: activeDoc.title,
              chunkIndex: cIdx,
              totalChunks: chunks.length,
              existingCodes: Array.from(knownCodes),
              codebookDetails: details,
              studyProgram: aiStudyProgram.trim() || qualitative.studyProgram || undefined,
              degreeLevel: aiDegreeLevel,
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

      const focusedNetworkCodes =
        action === 'build_network'
          ? (() => {
              const sourcePool =
                validNetworkSelectedDocIds.length > 0 && networkScopedQual.codes.length >= 2
                  ? networkScopedQual.codes
                  : qualitative.codes;
              const filtered = sourcePool.filter((c) => {
                if (networkFocusTokens.length > 0) {
                  const pName = c.parentId
                    ? qualitative.codes.find((p) => p.id === c.parentId)?.name ?? ''
                    : '';
                  const hay = `${c.name} ${c.definition ?? ''} ${pName}`.toLowerCase();
                  if (networkFocusTokens.some((tok) => hay.includes(tok))) return true;
                }
                return (codeFreqMap.get(c.id) ?? 0) > 0;
              });
              return (filtered.length >= 2 ? filtered : sourcePool).slice(0, 24);
            })()
          : qualitative.codes;

      const selectedDocNames =
        validNetworkSelectedDocIds.length > 0
          ? networkScopedQual.documents.map((d) => d.title).join(', ')
          : '';

      const combinedFocusPrompt = [
        selectedDocNames ? `Dokumen pilihan Network: ${selectedDocNames}` : '',
        networkTopicFilter.trim() ? `Fokus topik Network: ${networkTopicFilter.trim()}` : '',
        aiResearchFocus.trim(),
      ]
        .filter(Boolean)
        .join(' — ');

      if (action === 'classify_cases') {
        if (qualitative.documents.length === 0) {
          throw new Error('Minimal perlu 1 dokumen untuk melakukan Klasifikasi Kasus otomatis.');
        }
        setAiProgressPct(38);
        setAiBatchProgress(
          lang === 'id'
            ? `Menganalisis ${qualitative.documents.length} dokumen untuk Case Classification & Grup Otomatis...`
            : `Classifying ${qualitative.documents.length} documents into Cases & Groups...`
        );
        const caseData = (await invokeQualitativeGemini(
          {
            action: 'classify_cases',
            provider: aiProvider,
            studyTitle: aiStudyTitle.trim() || projectName,
            studyProgram: aiStudyProgram.trim() || qualitative.studyProgram || undefined,
            degreeLevel: aiDegreeLevel,
            researchAspects: qualitative.researchAspects,
            documentsForClassification: buildDocumentsForCaseClassification(qualitative.documents),
          },
          userGeminiKey
        )) as AiCaseClassificationResult;

        const effectiveResult =
          (caseData.cases?.length ?? 0) > 0
            ? caseData
            : inferLocalCaseClassifications(qualitative);
        const { nextQualitative, classifiedCount, groupsCount } =
          applyAiCaseClassificationToQualitative(qualitative, effectiveResult);
        onUpdateQualitative(nextQualitative);
        setAiProgressPct(100);
        setStatusMessage(
          lang === 'id'
            ? `Case Classification selesai: ${classifiedCount} dokumen diklasifikasi ke ${groupsCount} grup kasus otomatis.`
            : `Case Classification done: ${classifiedCount} documents grouped into ${groupsCount} case groups.`
        );
        return;
      }

      const data = (await invokeQualitativeGemini(
        {
          action,
          provider: aiProvider,
          transcriptText: activeDoc?.content ?? '',
          documentTitle: activeDoc?.title ?? '',
          existingCodes: focusedNetworkCodes.map((c) => c.name),
          codebookDetails:
            action === 'build_network' ? buildCodebookDetails(focusedNetworkCodes) : undefined,
          codeStatsSummary:
            action === 'build_network' ? buildCodeStatsSummaryForAi(networkScopedQual) : undefined,
          documentGroupsSummary:
            action === 'build_network' && docGroupsSummary ? docGroupsSummary : undefined,
          quotationsSummary: quotesSummary,
          studyTitle: aiStudyTitle.trim() || (action === 'generate_codebook' ? '' : projectName),
          studyProgram: aiStudyProgram.trim() || qualitative.studyProgram || undefined,
          degreeLevel: aiDegreeLevel,
          researchAspects: qualitative.researchAspects,
          researchFocus: combinedFocusPrompt,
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
        // Keep user manual links and replace previous overcrowded AI/auto links cleanly
        const nextRels = qualitative.relations.filter((r) => r.id.startsWith('rel_manual_'));
        let added = 0;
        for (const r of aiRels.slice(0, 12)) {
          const src = matchCodebookEntry(r.sourceCodeName ?? '', qualitative.codes);
          const tgt = matchCodebookEntry(r.targetCodeName ?? '', qualitative.codes);
          if (!src || !tgt || src.id === tgt.id) continue;
          const relTypeVal = normalizeAiRelationType(r.relation);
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
        const linkedIds = new Set<string>();
        for (const nr of nextRels) {
          linkedIds.add(nr.sourceCodeId);
          linkedIds.add(nr.targetCodeId);
        }
        const connectedNodes = qualitative.codes.filter((c) => linkedIds.has(c.id));
        const autoLayout = computeAutoNetworkLayout(
          connectedNodes.length > 0 ? connectedNodes : qualitative.codes,
          nextRels,
          NETWORK_LAYOUT_BOUNDS
        );
        setHiddenNetworkCodeIds([]);
        setPinnedNetworkCodeIds([]);
        setNetworkViewScope('focused');
        setCompactOvercrowdedNetwork(true);
        setNetworkZoom(1);
        setNetworkPan({ x: 0, y: 0 });
        onUpdateQualitative({
          ...qualitative,
          relations: nextRels,
          nodePositions: { ...(qualitative.nodePositions ?? {}), ...autoLayout },
        });
        setSelectedRelationId(nextRels[nextRels.length - 1]?.id ?? null);
        setActiveTab('network');
        setStatusMessage(
          lang === 'id'
            ? `Network View difokuskan (${connectedNodes.length} kode inti, ${added} relasi terstruktur yang relevan).`
            : `Focused Network built (${connectedNodes.length} core codes, ${added} key relations).`
        );
      }
    } catch (err) {
      const msg = (err as Error).message;
      if (/api key|quota|429|kunci/i.test(msg)) setShowAiDrawer(true);
      setAiError(msg);
    } finally {
      setAiProgressPct(0);
      setAiBatchProgress(null);
      setAiLoading(false);
    }
  };

  // Batch AI analysis across ALL documents (100% chunked reading)
  const analyzeAllDocumentsWithAi = async () => {
    if (qualitative.documents.length === 0) return;
    setAiError(null);
    setAiProgressPct(10);
    setAiLoading(true);
    const collected: GeminiSuggestion[] = [];
    const seenKeys = new Set<string>();
    const knownCodeNames = new Set(qualitative.codes.map((c) => c.name));

    try {
      for (let i = 0; i < qualitative.documents.length; i++) {
        const doc = qualitative.documents[i];
        const chunks = splitTranscriptIntoChunks(doc.content, 7500, 450);
        for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
          const frac = (i + (cIdx + 0.5) / Math.max(1, chunks.length)) / qualitative.documents.length;
          setAiProgressPct(Math.max(10, Math.min(95, Math.round(frac * 92))));
          setAiBatchProgress(
            lang === 'id'
              ? `Mencari kode baru · Dokumen ${i + 1}/${qualitative.documents.length}${chunks.length > 1 ? ` (Bagian ${cIdx + 1}/${chunks.length})` : ''}: ${doc.title}...`
              : `Analyzing document ${i + 1}/${qualitative.documents.length}: ${doc.title}...`
          );
          const data = (await invokeQualitativeGemini(
            {
              action: 'suggest_codes',
              provider: aiProvider,
              transcriptText: chunks[cIdx],
              documentTitle: doc.title,
              chunkIndex: cIdx,
              totalChunks: chunks.length,
              existingCodes: Array.from(knownCodeNames),
              studyProgram: aiStudyProgram.trim() || qualitative.studyProgram || undefined,
              degreeLevel: aiDegreeLevel,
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
      setAiProgressPct(100);
      setAiSuggestions(collected);
      setAiDocFilter('all');
      setStatusMessage(
        lang === 'id'
          ? `Selesai meneliti penuh ${qualitative.documents.length} dokumen: ditemukan ${collected.length} saran kode & kutipan.`
          : `Analyzed ${qualitative.documents.length} documents: ${collected.length} suggestions found.`
      );
    } catch (err) {
      const msg = (err as Error).message;
      if (/api key|quota|429|kunci/i.test(msg)) setShowAiDrawer(true);
      setAiError(msg);
    } finally {
      setAiProgressPct(0);
      setAiBatchProgress(null);
      setAiLoading(false);
    }
  };

  // Deductive AI auto-coding strictly against the existing Codebook across 100% of ALL documents
  const analyzeByCodebookAllDocuments = async (overrideCodes?: QualCode[]) => {
    const targetCodes = overrideCodes ?? qualitative.codes;
    if (qualitative.documents.length === 0 || targetCodes.length === 0) return;
    setAiError(null);
    setAiProgressPct(10);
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
          const frac = (i + (cIdx + 0.5) / Math.max(1, chunks.length)) / qualitative.documents.length;
          setAiProgressPct(Math.max(10, Math.min(95, Math.round(frac * 92))));
          setAiBatchProgress(
            lang === 'id'
              ? `Mencocokkan Codebook · Dokumen ${i + 1}/${qualitative.documents.length}${chunks.length > 1 ? ` (Bagian ${cIdx + 1}/${chunks.length})` : ''}: ${doc.title}...`
              : `Matching Codebook · Doc ${i + 1}/${qualitative.documents.length} (Part ${cIdx + 1}/${chunks.length}): ${doc.title}...`
          );
          const data = (await invokeQualitativeGemini(
            {
              action: 'code_by_codebook',
              provider: aiProvider,
              transcriptText: chunks[cIdx],
              documentTitle: doc.title,
              chunkIndex: cIdx,
              totalChunks: chunks.length,
              existingCodes: codeNames,
              codebookDetails: details,
              studyProgram: aiStudyProgram.trim() || qualitative.studyProgram || undefined,
              degreeLevel: aiDegreeLevel,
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
      setAiProgressPct(100);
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
      const msg = (err as Error).message;
      if (/api key|quota|429|kunci/i.test(msg)) setShowAiDrawer(true);
      setAiError(msg);
    } finally {
      setAiProgressPct(0);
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

    onUpdateQualitative({
      ...qualitative,
      codes: nextCodes,
      studyProgram: aiStudyProgram.trim() || qualitative.studyProgram,
      degreeLevel: aiDegreeLevel,
    });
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
      nodePositions: computeAutoNetworkLayout(
        nextCodes,
        nextRels,
        NETWORK_LAYOUT_BOUNDS
      ),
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
    const isHiddenOnNetwork = hiddenNetworkSet.has(code.id);
    return (
      <div
        key={code.id}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('application/x-qual-code-id', code.id);
          e.dataTransfer.setData('text/plain', code.id);
          e.dataTransfer.effectAllowed = 'copyMove';
          setDraggingFromCodebookId(code.id);
        }}
        onDragEnd={() => {
          setDraggingFromCodebookId(null);
          setIsNetworkDropOver(false);
        }}
        title={
          activeTab === 'network'
            ? `${code.name} — Seret ke kanvas Network View`
            : code.definition || code.name
        }
        className={`group flex items-center justify-between gap-2 py-1.5 rounded-lg text-xs cursor-grab active:cursor-grabbing hover:bg-stone-50 dark:hover:bg-slate-800/50 ${
          isChild ? 'pl-5 pr-2' : 'px-2'
        } ${
          selectedNetworkCodeId === code.id && activeTab === 'network'
            ? 'bg-teal-50/70 dark:bg-teal-950/30 ring-1 ring-teal-500/40'
            : ''
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <GripVertical className="w-3 h-3 text-slate-300 dark:text-slate-600 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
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
          >
            {code.name}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {activeTab === 'network' && isHiddenOnNetwork && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setHiddenNetworkCodeIds((prev) => prev.filter((id) => id !== code.id));
                setSelectedNetworkCodeId(code.id);
              }}
              className="p-0.5 text-[#0F766E] hover:text-[#115E59]"
              title="Tambahkan ke Kanvas Network"
              aria-label={`Tambahkan ${code.name} ke Network`}
            >
              <Plus className="w-3 h-3" />
            </button>
          )}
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
            { id: 'hierarchy' as const, label: lang === 'id' ? 'Kotak Hierarki' : 'Hierarchy Boxes', icon: <FolderTree className="w-3.5 h-3.5" /> },
            { id: 'queries' as const, label: lang === 'id' ? 'Matriks, Chart & Kata' : 'Matrices & Charts', icon: <BarChart2 className="w-3.5 h-3.5" /> },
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
          {/* Hidden multi-file, audio/video media, reference/note app, & codebook inputs */}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".txt,.md,.docx,.pdf,.srt,.vtt,.enex,.ris,.bib,.bibtex,.rdf"
            className="hidden"
            onChange={handleFileUpload}
          />
          <input
            ref={mediaInputRef}
            type="file"
            multiple
            accept="audio/*,video/*,.mp3,.wav,.m4a,.ogg,.aac,.flac,.mp4,.mov,.webm,.mkv,.avi,.m4v,.srt,.vtt"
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
          <input
            ref={evernoteInputRef}
            type="file"
            multiple
            accept=".enex,.xml"
            className="hidden"
            onChange={(e) => handleReferenceAppUpload(e, 'evernote')}
          />
          <input
            ref={mendeleyInputRef}
            type="file"
            multiple
            accept=".ris,.bib,.bibtex,.json,.xml,.csv"
            className="hidden"
            onChange={(e) => handleReferenceAppUpload(e, 'mendeley')}
          />
          <input
            ref={zoteroInputRef}
            type="file"
            multiple
            accept=".ris,.bib,.bibtex,.json,.rdf,.xml,.csv"
            className="hidden"
            onChange={(e) => handleReferenceAppUpload(e, 'zotero')}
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
                <div className="absolute right-0 top-full mt-1.5 w-68 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 shadow-lg py-1.5 z-40 text-xs">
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
                      mediaInputRef.current?.click();
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-teal-50 dark:hover:bg-teal-950/30 text-teal-800 dark:text-teal-300 font-medium"
                  >
                    <Video className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                    <div>
                      <div>
                        {lang === 'id'
                          ? 'Impor Audio / Video (Transkrip AI)'
                          : 'Import Audio / Video (AI Transcript)'}
                      </div>
                      <div className="text-[10px] font-normal text-slate-500">
                        MP3 · WAV · M4A · MP4 · MOV · SRT/VTT
                      </div>
                    </div>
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

                  <div className="my-1 border-t border-stone-200 dark:border-slate-800" />
                  <div className="px-3.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {lang === 'id' ? 'Impor Catatan & Referensi' : 'Notes & Reference Managers'}
                  </div>
                  <button
                    type="button"
                    data-testid="import-evernote-btn"
                    onClick={() => {
                      setOpenAddMenu(false);
                      evernoteInputRef.current?.click();
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/30"
                  >
                    <ReferenceAppIcon app="evernote" className="w-4 h-4 shrink-0" />
                    <div>
                      <div className="font-semibold text-slate-800 dark:text-slate-100">Evernote</div>
                      <div className="text-[10px] text-slate-500">Ekspor catatan (.enex)</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    data-testid="import-mendeley-btn"
                    onClick={() => {
                      setOpenAddMenu(false);
                      mendeleyInputRef.current?.click();
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-rose-50/70 dark:hover:bg-rose-950/30"
                  >
                    <ReferenceAppIcon app="mendeley" className="w-4 h-4 shrink-0" />
                    <div>
                      <div className="font-semibold text-slate-800 dark:text-slate-100">Mendeley</div>
                      <div className="text-[10px] text-slate-500">RIS · BibTeX · CSL-JSON · XML</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    data-testid="import-zotero-btn"
                    onClick={() => {
                      setOpenAddMenu(false);
                      zoteroInputRef.current?.click();
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-red-50/70 dark:hover:bg-red-950/30"
                  >
                    <ReferenceAppIcon app="zotero" className="w-4 h-4 shrink-0" />
                    <div>
                      <div className="font-semibold text-slate-800 dark:text-slate-100">Zotero</div>
                      <div className="text-[10px] text-slate-500">RIS · BibTeX · RDF · JSON · CSV</div>
                    </div>
                  </button>
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowAiDrawer((v) => !v)}
            title={
              userGeminiKey.trim()
                ? `Kunci ${AI_PROVIDER_META[aiProvider].shortName} pribadi aktif di sesi ini`
                : `Kunci ${AI_PROVIDER_META[aiProvider].shortName} belum diisi`
            }
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
              showAiDrawer
                ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                : 'border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30'
            }`}
          >
            <AiProviderIcon provider={aiProvider} className="w-3.5 h-3.5 shrink-0" />
            <span>
              {lang === 'id'
                ? `Asisten AI · ${AI_PROVIDER_META[aiProvider].shortName}`
                : `AI · ${AI_PROVIDER_META[aiProvider].shortName}`}
            </span>
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                userGeminiKey.trim() ? 'bg-emerald-500' : 'bg-amber-400'
              }`}
            />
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
                <div className="absolute right-0 top-full mt-1.5 w-72 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 shadow-lg py-1.5 z-40 text-xs">
                    <div className="px-3.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    CAQDAS · NVivo & ATLAS.ti
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      setOpenExportMenu(false);
                      const bytes = await exportQualitativeToQdpxBytes(projectName, qualitative);
                      triggerBlobDownload(
                        bytes,
                        `${projectName}_nvivo_atlasti.qdpx`,
                        'application/zip'
                      );
                      setStatusMessage(
                        'Paket proyek REFI-QDA (.qdpx) selesai diunduh. Di NVivo 12 Pro: buka File → Open → Browse lalu pilih format REFI-QDA Project (*.qdpx).'
                      );
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-start gap-2.5 hover:bg-teal-50 dark:hover:bg-teal-950/30"
                  >
                    <Boxes className="w-3.5 h-3.5 text-[#0F766E] mt-0.5 shrink-0" />
                    <div>
                      <div className="font-semibold text-slate-800 dark:text-slate-100">
                        NVivo / ATLAS.ti (.qdpx)
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Proyek utuh REFI-QDA 1.0: dokumen, kode, kutipan &amp; memo
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenExportMenu(false);
                      const bytes = exportQualitativeToQdcBytes(qualitative);
                      triggerBlobDownload(
                        bytes,
                        `${projectName}_codebook_refi.qdc`,
                        'application/xml'
                      );
                      setStatusMessage(
                        'Codebook REFI-QDA (.qdc) siap diimpor langsung lewat menu Import Codebook di NVivo / ATLAS.ti.'
                      );
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-start gap-2.5 hover:bg-teal-50 dark:hover:bg-teal-950/30"
                  >
                    <Tag className="w-3.5 h-3.5 text-amber-600 mt-0.5 shrink-0" />
                    <div>
                      <div className="font-semibold text-slate-800 dark:text-slate-100">
                        Codebook NVivo / ATLAS.ti (.qdc)
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Hierarki kode &amp; definisi berstandar REFI-QDA Codebook
                      </div>
                    </div>
                  </button>

                  <div className="my-1 border-t border-stone-200 dark:border-slate-800" />
                  <div className="px-3.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Statistik · Excel &amp; SPSS
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenExportMenu(false);
                      const bytes = exportQualitativeToFullXlsxBytes(qualitative);
                      triggerBlobDownload(
                        bytes,
                        `${projectName}_lengkap_kualitatif.xlsx`,
                        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                      );
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-start gap-2.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
                    <div>
                      <div className="font-semibold">Excel Lengkap 6-Sheet (.xlsx)</div>
                      <div className="text-[10px] text-slate-500">
                        Codebook, kutipan, matriks dokumen, co-occurrence, word count
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenExportMenu(false);
                      const bytes = exportQualitativeToSpssSavBytes(projectName, qualitative);
                      triggerBlobDownload(
                        bytes,
                        `${projectName}_matriks_koding.sav`,
                        'application/x-spss-sav'
                      );
                      setStatusMessage(
                        'Matriks frekuensi koding per dokumen berhasil diekspor ke SPSS (.sav).'
                      );
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-start gap-2.5 hover:bg-stone-100 dark:hover:bg-slate-800"
                  >
                    <Database className="w-3.5 h-3.5 text-sky-600 mt-0.5 shrink-0" />
                    <div>
                      <div className="font-semibold">Matriks Koding → SPSS (.sav)</div>
                      <div className="text-[10px] text-slate-500">
                        Tabel kuantifikasi frekuensi kode siap uji di SPSS / JASP
                      </div>
                    </div>
                  </button>

                  <div className="my-1 border-t border-stone-200 dark:border-slate-800" />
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
                    <span>Unduh Codebook Ringkas (XLSX)</span>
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

      {mediaImportingName && (
        <div className="px-4 py-2 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-200 border-b border-amber-200 dark:border-amber-900 flex items-center gap-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>
            Mentranskrip media audio/video <strong>{mediaImportingName}</strong> ke teks wawancara berlabel waktu...
          </span>
        </div>
      )}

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
                title="Kelola grup dokumen & Case Classification (manual atau otomatis AI)"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 text-[#0F766E] dark:text-teal-300 hover:bg-teal-100/70 shrink-0"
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
                      <button
                        type="button"
                        onClick={() => handleDeleteDocumentGroup(grp.id)}
                        aria-label={`Hapus grup ${grp.name}`}
                        className="opacity-60 hover:opacity-100 hover:text-red-500 ml-0.5"
                      >
                        <X className="w-2.5 h-2.5" />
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
                          {doc.sourceType === 'audio' ? (
                            <Mic className="w-3.5 h-3.5 shrink-0 text-teal-600" />
                          ) : doc.sourceType === 'video' ? (
                            <Video className="w-3.5 h-3.5 shrink-0 text-indigo-500" />
                          ) : doc.sourceType === 'evernote' ||
                            doc.sourceType === 'mendeley' ||
                            doc.sourceType === 'zotero' ? (
                            <ReferenceAppIcon app={doc.sourceType} className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <FileText className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span className="truncate">{doc.title}</span>
                          {doc.sourceType === 'pdf' && (
                            <span className="text-[9px] font-mono uppercase px-1 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 shrink-0">
                              PDF
                            </span>
                          )}
                          {doc.sourceType === 'audio' && (
                            <span className="text-[9px] font-mono uppercase px-1 py-0.5 rounded bg-teal-100 dark:bg-teal-900/40 text-teal-800 dark:text-teal-300 shrink-0">
                              AUDIO
                            </span>
                          )}
                          {doc.sourceType === 'video' && (
                            <span className="text-[9px] font-mono uppercase px-1 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/40 text-indigo-800 dark:text-indigo-300 shrink-0">
                              VIDEO
                            </span>
                          )}
                          {doc.sourceType === 'evernote' && (
                            <span className="text-[9px] font-mono uppercase px-1 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 shrink-0">
                              EVERNOTE
                            </span>
                          )}
                          {doc.sourceType === 'mendeley' && (
                            <span className="text-[9px] font-mono uppercase px-1 py-0.5 rounded bg-rose-100 dark:bg-rose-900/40 text-rose-800 dark:text-rose-300 shrink-0">
                              MENDELEY
                            </span>
                          )}
                          {doc.sourceType === 'zotero' && (
                            <span className="text-[9px] font-mono uppercase px-1 py-0.5 rounded bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-300 shrink-0">
                              ZOTERO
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
                          {doc.attributes.caseClassification && (
                            <span className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[9px] font-semibold">
                              <Tags className="w-2.5 h-2.5" />
                              <span>{doc.attributes.caseClassification}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleClearDocCaseClassification(doc.id);
                                }}
                                aria-label={`Hapus klasifikasi ${doc.attributes.caseClassification}`}
                                className="opacity-60 hover:opacity-100 hover:text-red-600 ml-0.5"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </span>
                          )}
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
                          {lang === 'id' ? 'Panduan Riset Kualitatif · nothing. by nad' : 'Qualitative Guide · nothing. by nad'}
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
                          onClick={() => mediaInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-teal-300 dark:border-teal-800 text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/30 whitespace-nowrap"
                        >
                          <Video className="w-3.5 h-3.5" />
                          <span>{lang === 'id' ? 'Impor Audio / Video (AI)' : 'Import Audio / Video (AI)'}</span>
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

                      <div className="pt-2 border-t border-stone-100 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                          {lang === 'id' ? 'Impor langsung dari:' : 'Import directly from:'}
                        </span>
                        <button
                          type="button"
                          onClick={() => evernoteInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:border-emerald-400 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/20 whitespace-nowrap"
                        >
                          <ReferenceAppIcon app="evernote" className="w-4 h-4 shrink-0" />
                          <span>Evernote (.enex)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => mendeleyInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:border-rose-400 hover:bg-rose-50/50 dark:hover:bg-rose-950/20 whitespace-nowrap"
                        >
                          <ReferenceAppIcon app="mendeley" className="w-4 h-4 shrink-0" />
                          <span>Mendeley (.ris/.bib/.json)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => zoteroInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:border-red-400 hover:bg-red-50/50 dark:hover:bg-red-950/20 whitespace-nowrap"
                        >
                          <ReferenceAppIcon app="zotero" className="w-4 h-4 shrink-0" />
                          <span>Zotero (.ris/.bib/.rdf/.csv)</span>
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
                      <div className="flex flex-wrap items-center gap-2">
                        {(activeDoc.sourceType === 'evernote' ||
                          activeDoc.sourceType === 'mendeley' ||
                          activeDoc.sourceType === 'zotero') && (
                          <ReferenceAppIcon app={activeDoc.sourceType} className="w-4 h-4 shrink-0" />
                        )}
                        <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                          {activeDoc.title}
                        </h2>
                        {activeDoc.attributes.caseClassification && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                            <Tags className="w-3 h-3" />
                            <span>{activeDoc.attributes.caseClassification}</span>
                            <button
                              type="button"
                              onClick={() => handleClearDocCaseClassification(activeDoc.id)}
                              aria-label="Hapus klasifikasi kasus dokumen"
                              className="opacity-60 hover:opacity-100 hover:text-red-600 ml-0.5"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        )}
                      </div>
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
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="toggle-case-classifier-btn"
                        onClick={() => setShowCasePanel((v) => !v)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                          showCasePanel
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-indigo-300 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100/80'
                        }`}
                      >
                        <Tags className="w-3.5 h-3.5" />
                        <span>{lang === 'id' ? 'Klasifikasi Kasus' : 'Case Classification'}</span>
                      </button>

                      <button
                        type="button"
                        data-testid="toggle-speaker-classifier-btn"
                        onClick={() => setShowSpeakerPanel((v) => !v)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                          showSpeakerPanel
                            ? 'border-[#0F766E] bg-[#0F766E] text-white'
                            : 'border-sky-300 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 text-sky-800 dark:text-sky-200 hover:bg-sky-100/80'
                        }`}
                      >
                        <Mic className="w-3.5 h-3.5" />
                        <span>
                          {lang === 'id' ? 'Klasifikasi Pembicara (Auto-Blok)' : 'Speaker Classifier'}
                        </span>
                        {detectedSpeakers.length > 0 && (
                          <span className="font-mono text-[10px] opacity-85 tabular-nums">
                            ({detectedSpeakers.length})
                          </span>
                        )}
                      </button>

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
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-50 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-300 border border-teal-200 dark:border-teal-800 hover:bg-teal-100/70 disabled:opacity-40 whitespace-nowrap"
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

                  {/* CASE CLASSIFICATION & DOCUMENT ATTRIBUTES PANEL */}
                  {showCasePanel && (
                    <div
                      data-testid="case-classification-panel"
                      className="rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 p-4 space-y-3 shadow-xs text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 dark:border-slate-800 pb-2.5">
                        <div>
                          <h3 className="font-display text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <Tags className="w-3.5 h-3.5 text-indigo-600" />
                            <span>Klasifikasi Kasus &amp; Atribut Dokumen (Case Classification)</span>
                          </h3>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Kelompokkan dokumen ke kategori kasus, lengkapi atribut responden, atau gunakan AI untuk mengklasifikasikan semua dokumen secara otomatis.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={aiLoading || qualitative.documents.length === 0}
                            onClick={() => callGeminiQualitative('classify_cases')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>Auto Klasifikasi Kasus (AI)</span>
                          </button>
                          <button
                            type="button"
                            disabled={qualitative.documents.length === 0}
                            onClick={handleLocalQuickClassifyCases}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border border-stone-300 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800"
                          >
                            <span>Ekstrak Lokal Cepat</span>
                          </button>
                          {(activeDoc.attributes.caseClassification ||
                            activeDoc.attributes.role ||
                            activeDoc.attributes.location ||
                            Object.keys(activeDoc.attributes).some(
                              (k) =>
                                Boolean(activeDoc.attributes[k]) &&
                                !['caseClassification', 'participant', 'role', 'location', 'interviewDate'].includes(k)
                            )) && (
                            <button
                              type="button"
                              onClick={() => handleResetDocCaseAttributes(activeDoc.id)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Hapus Klasifikasi Dokumen</span>
                            </button>
                          )}
                          {(documentGroups.length > 0 ||
                            qualitative.documents.some((d) => Boolean(d.attributes.caseClassification))) && (
                            <button
                              type="button"
                              onClick={() => handleClearAllCaseClassificationsAndGroups(true)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium text-red-600/90 hover:bg-red-50 dark:hover:bg-red-950/30"
                            >
                              <span>Reset Semua</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setShowCasePanel(false)}
                            aria-label="Tutup panel klasifikasi kasus"
                            className="p-1 rounded text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                            Klasifikasi Kasus (Case Type)
                          </label>
                          <input
                            type="text"
                            value={activeDoc.attributes.caseClassification ?? ''}
                            onChange={(e) =>
                              updateActiveDocAttributes({ caseClassification: e.target.value })
                            }
                            placeholder="Mis. Mahasiswa S2, Informan Kunci"
                            className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                            Narasumber / ID Kasus
                          </label>
                          <input
                            type="text"
                            value={activeDoc.attributes.participant ?? ''}
                            onChange={(e) =>
                              updateActiveDocAttributes({ participant: e.target.value })
                            }
                            placeholder="Mis. R1 / Ibu Sari"
                            className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                            Peran / Kategori
                          </label>
                          <input
                            type="text"
                            value={activeDoc.attributes.role ?? ''}
                            onChange={(e) =>
                              updateActiveDocAttributes({ role: e.target.value })
                            }
                            placeholder="Mis. Dosen, Kader, Mahasiswa"
                            className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                            Lokasi / Instansi
                          </label>
                          <input
                            type="text"
                            value={activeDoc.attributes.location ?? ''}
                            onChange={(e) =>
                              updateActiveDocAttributes({ location: e.target.value })
                            }
                            placeholder="Mis. Fakultas Psikologi, Bandung"
                            className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      </div>

                      {/* Custom Case Attributes + Group Membership */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            Atribut Kasus Tambahan (mis. gender, semester, usia)
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {Object.entries(activeDoc.attributes)
                              .filter(
                                ([k, v]) =>
                                  Boolean(v) &&
                                  !['caseClassification', 'participant', 'role', 'location', 'interviewDate'].includes(k)
                              )
                              .map(([k, v]) => (
                                <span
                                  key={k}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-stone-100 dark:bg-slate-800 text-[11px]"
                                >
                                  <span className="font-semibold">{k}:</span>
                                  <span>{v}</span>
                                  <button
                                    type="button"
                                    onClick={() => updateActiveDocAttributes({ [k]: undefined })}
                                    className="text-slate-400 hover:text-red-600"
                                    aria-label={`Hapus atribut ${k}`}
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </span>
                              ))}
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={newCaseAttrKey}
                              onChange={(e) => setNewCaseAttrKey(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && newCaseAttrKey.trim() && newCaseAttrVal.trim()) {
                                  e.preventDefault();
                                  updateActiveDocAttributes({
                                    [newCaseAttrKey.trim()]: newCaseAttrVal.trim(),
                                  });
                                  setNewCaseAttrKey('');
                                  setNewCaseAttrVal('');
                                }
                              }}
                              placeholder="Atribut (mis. gender)"
                              className="w-28 sm:w-32 min-w-0 rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-[11px]"
                            />
                            <input
                              type="text"
                              value={newCaseAttrVal}
                              onChange={(e) => setNewCaseAttrVal(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && newCaseAttrKey.trim() && newCaseAttrVal.trim()) {
                                  e.preventDefault();
                                  updateActiveDocAttributes({
                                    [newCaseAttrKey.trim()]: newCaseAttrVal.trim(),
                                  });
                                  setNewCaseAttrKey('');
                                  setNewCaseAttrVal('');
                                }
                              }}
                              placeholder="Nilai (mis. Perempuan)"
                              className="flex-1 min-w-0 rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-[11px]"
                            />
                            <button
                              type="button"
                              disabled={!newCaseAttrKey.trim() || !newCaseAttrVal.trim()}
                              onClick={() => {
                                if (!newCaseAttrKey.trim() || !newCaseAttrVal.trim()) return;
                                updateActiveDocAttributes({
                                  [newCaseAttrKey.trim()]: newCaseAttrVal.trim(),
                                });
                                setNewCaseAttrKey('');
                                setNewCaseAttrVal('');
                              }}
                              className="inline-flex items-center gap-1 px-1 py-1 text-[11px] font-semibold text-[#0F766E] dark:text-teal-400 hover:text-[#115E59] hover:underline whitespace-nowrap shrink-0 disabled:opacity-40 disabled:no-underline"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Atribut</span>
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                              Keanggotaan Grup Kasus ({documentGroups.length})
                            </span>
                            <button
                              type="button"
                              onClick={openCreateGroupModal}
                              className="text-[11px] font-semibold text-[#0F766E] hover:underline"
                            >
                              + Grup Baru
                            </button>
                          </div>
                          {documentGroups.length === 0 ? (
                            <p className="text-[11px] text-slate-400">
                              Belum ada grup dokumen. Klik &ldquo;Auto Klasifikasi Kasus (AI)&rdquo; atau &ldquo;+ Grup Baru&rdquo;.
                            </p>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {documentGroups.map((g) => {
                                const member = g.documentIds.includes(activeDoc.id);
                                return (
                                  <button
                                    key={g.id}
                                    type="button"
                                    onClick={() => toggleActiveDocGroupMembership(g.id)}
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                                      member
                                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                                        : 'border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800'
                                    }`}
                                  >
                                    <span
                                      className="w-2 h-2 rounded-full"
                                      style={{ backgroundColor: g.color }}
                                    />
                                    <span>{g.name}</span>
                                    {member && <Check className="w-3 h-3" />}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* SPEAKER AUTO-BLOCK CLASSIFICATION PANEL (1-SHEET INTERVIEW / FGD TURN CLASSIFIER) */}
                  {showSpeakerPanel && (
                    <div
                      data-testid="speaker-classifier-panel"
                      className="rounded-xl bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-800 p-4 space-y-3 shadow-xs text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 dark:border-slate-800 pb-2.5">
                        <div>
                          <h3 className="font-display text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <Mic className="w-3.5 h-3.5 text-sky-600" />
                            <span>
                              Klasifikasi Pembicara &amp; Auto-Blok Transkrip Tunggal
                            </span>
                          </h3>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Klik pembicara terdeteksi atau ketik nama (mis. <strong>Pembawa Acara</strong>, <strong>Pembicara 1</strong>, <strong>Ibu Sari</strong>) untuk otomatis memblok semua ucapannya dan masuk ke Klasifikasi Pembicara.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowSpeakerPanel(false)}
                          aria-label="Tutup panel pembicara"
                          className="p-1 rounded text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {detectedSpeakers.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-slate-500 mr-1">
                            Terdeteksi di dokumen:
                          </span>
                          {detectedSpeakers.map((sp) => {
                            const selected =
                              speakerInputName.trim().toLowerCase() === sp.name.toLowerCase();
                            return (
                              <button
                                key={sp.name}
                                type="button"
                                onClick={() => {
                                  setSpeakerInputName(sp.name);
                                  setSpeakerClassLabel(sp.name);
                                }}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                                  selected
                                    ? 'border-sky-600 bg-sky-600 text-white'
                                    : 'border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:border-sky-400'
                                }`}
                              >
                                <span>{sp.name}</span>
                                <span className="font-mono text-[10px] opacity-80 tabular-nums">
                                  ({sp.turnCount}x · {sp.wordCount} kata)
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <form
                        onSubmit={handleAutoBlockSpeaker}
                        className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end"
                      >
                        <div className="md:col-span-4">
                          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                            Nama Pembicara di Transkrip
                          </label>
                          <input
                            type="text"
                            value={speakerInputName}
                            onChange={(e) => setSpeakerInputName(e.target.value)}
                            placeholder="Contoh: Pembawa Acara, Pembicara 1, Ibu Sari..."
                            data-testid="speaker-name-input"
                            className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div className="md:col-span-3">
                          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                            Label Klasifikasi (Opsional)
                          </label>
                          <input
                            type="text"
                            value={speakerClassLabel}
                            onChange={(e) => setSpeakerClassLabel(e.target.value)}
                            placeholder={speakerInputName.trim() || 'Samakan nama pembicara'}
                            className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                            Warna Blok
                          </label>
                          <div className="flex items-center gap-1.5 h-[30px]">
                            {CODE_PALETTE.slice(0, 4).map((col) => (
                              <button
                                key={col}
                                type="button"
                                onClick={() => setSpeakerColor(col)}
                                style={{ backgroundColor: col }}
                                aria-label={`Pilih warna pembicara ${col}`}
                                className={`w-4 h-4 rounded-xs ${
                                  speakerColor.toLowerCase() === col.toLowerCase()
                                    ? 'ring-2 ring-offset-1 ring-slate-900 dark:ring-white'
                                    : 'opacity-75 hover:opacity-100'
                                }`}
                              />
                            ))}
                            <input
                              type="color"
                              value={speakerColor}
                              onChange={(e) => setSpeakerColor(e.target.value)}
                              aria-label="Warna kustom pembicara"
                              className="w-6 h-6 rounded cursor-pointer border border-stone-300 dark:border-slate-700 p-0 bg-transparent"
                            />
                          </div>
                        </div>
                        <div className="md:col-span-3 flex items-center gap-2 justify-end">
                          <button
                            type="submit"
                            data-testid="speaker-autoblock-submit"
                            disabled={!speakerInputName.trim() || liveMatchedSpeakerSpans.length === 0}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59] disabled:opacity-40 whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>
                              Blok Otomatis ({liveMatchedSpeakerSpans.length})
                            </span>
                          </button>
                        </div>
                      </form>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={speakerIncludePrefix}
                            onChange={(e) => setSpeakerIncludePrefix(e.target.checked)}
                            className="rounded border-stone-300 text-[#0F766E]"
                          />
                          <span>Sertakan label nama pembicara dalam blok highlight</span>
                        </label>
                        {speakerInputName.trim() && (
                          <span className="font-mono tabular-nums text-[#0F766E] dark:text-teal-400 font-semibold">
                            {liveMatchedSpeakerSpans.length > 0
                              ? `${liveMatchedSpeakerSpans.length} giliran bicara cocok di "${activeDoc.title}"`
                              : `Tidak ada baris diawali "${speakerInputName.trim()}:" di dokumen ini`}
                          </span>
                        )}
                      </div>

                      {speakerClassCodes.length > 0 && (
                        <div className="pt-2 border-t border-stone-100 dark:border-slate-800 space-y-1.5">
                          <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                            Daftar Pembicara Terklasifikasi ({speakerClassCodes.length}):
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {speakerClassCodes.map((sc) => {
                              const docTurns = docQuotations.filter((q) =>
                                q.codeIds.includes(sc.id)
                              );
                              const isEditingThis = editingSpeakerCodeId === sc.id;
                              return (
                                <div
                                  key={sc.id}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1 text-[11px]"
                                >
                                  <input
                                    type="color"
                                    value={sc.color}
                                    onChange={(e) => handleUpdateCodeColor(sc.id, e.target.value)}
                                    aria-label={`Ubah warna ${sc.name}`}
                                    className="w-4 h-4 rounded border-0 p-0 bg-transparent cursor-pointer shrink-0"
                                  />
                                  {isEditingThis ? (
                                    <div className="inline-flex items-center gap-1">
                                      <input
                                        type="text"
                                        value={editingSpeakerDraft}
                                        onChange={(e) => setEditingSpeakerDraft(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            handleRenameSpeakerCode(sc.id);
                                          }
                                        }}
                                        className="w-28 rounded border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-0.5 text-[11px]"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => handleRenameSpeakerCode(sc.id)}
                                        className="text-emerald-600 hover:text-emerald-700"
                                        aria-label="Simpan nama pembicara"
                                      >
                                        <Check className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingSpeakerCodeId(null)}
                                        className="text-slate-400 hover:text-slate-600"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </div>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (docTurns[0]) {
                                            selectQuoteForInspection(docTurns[0]);
                                            document
                                              .getElementById(`quote-mark-${docTurns[0].id}`)
                                              ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                          }
                                        }}
                                        className="font-semibold text-slate-800 dark:text-slate-100 hover:underline"
                                      >
                                        {sc.name}
                                      </button>
                                      <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                                        ({docTurns.length}x)
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingSpeakerCodeId(sc.id);
                                          setEditingSpeakerDraft(sc.name);
                                        }}
                                        aria-label={`Edit nama pembicara ${sc.name}`}
                                        className="text-slate-400 hover:text-[#0F766E]"
                                      >
                                        <Edit3 className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => deleteCodeById(sc.id)}
                                        aria-label={`Hapus klasifikasi ${sc.name}`}
                                        className="text-slate-400 hover:text-red-600"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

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

          {/* TAB 2: LOGIC-DRIVEN INTERACTIVE NETWORK VIEW (AUTO + AI + MANUAL + DRAG-DROP + ZOOM) */}
          {activeTab === 'network' && (
            <div className="space-y-4">
              <div className="rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      Peta Logika &amp; Relasi Konsep (Network View)
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Seret code dari Codebook ke kanvas, pilih box lalu tarik kotak kecil di atasnya untuk membuat garis relasi, atau gunakan Auto/AI.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={qualitative.codes.length === 0}
                      onClick={() => {
                        setHiddenNetworkCodeIds([]);
                        handleResetNetworkViewport();
                        const targetCodes =
                          visibleNetworkCodes.length > 0 ? visibleNetworkCodes : qualitative.codes;
                        const targetRels =
                          visibleNetworkRelations.length > 0
                            ? visibleNetworkRelations
                            : qualitative.relations;
                        onUpdateQualitative({
                          ...qualitative,
                          nodePositions: {
                            ...(qualitative.nodePositions ?? {}),
                            ...computeAutoNetworkLayout(targetCodes, targetRels, NETWORK_LAYOUT_BOUNDS),
                          },
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-stone-300 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                    >
                      <Wand2 className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>Rapikan Tata Letak</span>
                    </button>

                    <button
                      type="button"
                      disabled={qualitative.codes.length < 2}
                      onClick={() => {
                        const sourceQual =
                          validNetworkSelectedDocIds.length > 0 ? networkScopedQual : qualitative;
                        const res = inferLocalCodeRelations(sourceQual, {
                          focusTerms: networkFocusTokens,
                          maxCrossRelations: 10,
                          maxDegreePerCode: 3,
                          replaceAutoRelations: true,
                        });
                        const mergedRelations =
                          validNetworkSelectedDocIds.length > 0
                            ? [
                                ...qualitative.relations.filter((r) => !r.id.startsWith('rel_auto_')),
                                ...res.relations.filter(
                                  (r) =>
                                    !qualitative.relations.some(
                                      (ex) =>
                                        !ex.id.startsWith('rel_auto_') &&
                                        ex.sourceCodeId === r.sourceCodeId &&
                                        ex.targetCodeId === r.targetCodeId &&
                                        ex.relation === r.relation
                                    )
                                ),
                              ]
                            : res.relations;
                        const linked = new Set<string>();
                        res.relations.forEach((r) => {
                          linked.add(r.sourceCodeId);
                          linked.add(r.targetCodeId);
                        });
                        const focusNodes = sourceQual.codes.filter((c) => linked.has(c.id));
                        setHiddenNetworkCodeIds([]);
                        setPinnedNetworkCodeIds([]);
                        setNetworkViewScope('focused');
                        setCompactOvercrowdedNetwork(true);
                        handleResetNetworkViewport();
                        onUpdateQualitative({
                          ...qualitative,
                          relations: mergedRelations,
                          nodePositions: {
                            ...(qualitative.nodePositions ?? {}),
                            ...computeAutoNetworkLayout(
                              focusNodes.length > 0 ? focusNodes : sourceQual.codes,
                              res.relations,
                              NETWORK_LAYOUT_BOUNDS
                            ),
                          },
                        });
                        if (res.relations.length > 0) {
                          setSelectedRelationId(res.relations[res.relations.length - 1].id);
                        }
                        setStatusMessage(
                          lang === 'id'
                            ? `Auto-network fokus${validNetworkSelectedDocIds.length > 0 ? ` (${validNetworkSelectedDocIds.length} dokumen pilihan)` : ''} menampilkan ${focusNodes.length} kode relevan & ${res.relations.length} relasi inti.`
                            : `Focused local network built with ${res.relations.length} core relations.`
                        );
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59] disabled:opacity-40 whitespace-nowrap"
                    >
                      <Network className="w-3.5 h-3.5" />
                      <span>Auto-Hubungkan Fokus</span>
                    </button>

                    <button
                      type="button"
                      disabled={aiLoading || qualitative.codes.length < 2}
                      onClick={() => {
                        if (!userGeminiKey.trim()) setShowAiDrawer(true);
                        callGeminiQualitative('build_network');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 hover:bg-amber-100/70 disabled:opacity-40 whitespace-nowrap"
                    >
                      <Network className="w-3.5 h-3.5" />
                      <span>AI Bangun Logika Network</span>
                    </button>

                    <button
                      type="button"
                      disabled={qualitative.codes.length < 2}
                      onClick={() => setShowManualRelForm((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors disabled:opacity-40 whitespace-nowrap ${
                        showManualRelForm
                          ? 'border-[#0F766E] bg-teal-50 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-300'
                          : 'border-stone-300 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>+ Relasi Manual</span>
                    </button>

                    {hiddenNetworkCodeIds.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => setHiddenNetworkCodeIds([])}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-teal-300 dark:border-teal-800 text-[#0F766E] dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/30 whitespace-nowrap"
                      >
                        <span>Reset Sembunyi ({hiddenNetworkCodeIds.length})</span>
                      </button>
                    ) : (
                      qualitative.codes.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedNetworkCodeId(null);
                            setSelectedRelationId(null);
                            setPinnedNetworkCodeIds([]);
                            setHiddenNetworkCodeIds(qualitative.codes.map((c) => c.id));
                          }}
                          title="Kosongkan kanvas agar bisa seret & lepas code dari Codebook satu per satu"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800 whitespace-nowrap"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Bersihkan Kanvas</span>
                        </button>
                      )
                    )}
                  </div>
                </div>

                {/* Network Relevance & Focus Filter Bar */}
                {qualitative.codes.length > 0 && (
                  <div
                    data-testid="network-focus-bar"
                    className="pt-3 border-t border-stone-100 dark:border-slate-800 flex flex-wrap items-center gap-2.5 text-xs"
                  >
                    <div className="inline-flex rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-950 p-0.5">
                      {(
                        [
                          { id: 'focused', label: `Fokus Relasi (${visibleNetworkCodes.length})` },
                          { id: 'grounded', label: 'Kode Terpakai' },
                          { id: 'all', label: `Semua (${qualitative.codes.length})` },
                        ] as const
                      ).map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          data-testid={`network-scope-${mode.id}`}
                          onClick={() => setNetworkViewScope(mode.id)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                            networkViewScope === mode.id
                              ? 'bg-[#0F766E] text-white'
                              : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800'
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>

                    <div className="relative flex-1 min-w-[210px] max-w-sm">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        data-testid="network-topic-filter"
                        value={networkTopicFilter}
                        onChange={(e) => setNetworkTopicFilter(e.target.value)}
                        placeholder="Filter topik yang diteliti (mis. psikologi, stres, kader)..."
                        className="w-full rounded-lg border border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 pl-8 pr-7 py-1.5 text-xs focus:outline-none focus:border-[#0F766E]"
                      />
                      {networkTopicFilter && (
                        <button
                          type="button"
                          onClick={() => setNetworkTopicFilter('')}
                          aria-label="Hapus filter topik network"
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {qualitative.relations.length > 14 && networkViewScope === 'focused' && (
                      <button
                        type="button"
                        data-testid="toggle-compact-network"
                        onClick={() => setCompactOvercrowdedNetwork((v) => !v)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold whitespace-nowrap ${
                          compactOvercrowdedNetwork
                            ? 'border-teal-300 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-300'
                            : 'border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {compactOvercrowdedNetwork
                          ? `Ringkas: ${visibleNetworkRelations.length}/${qualitative.relations.length} relasi inti`
                          : `Tampilkan Semua (${qualitative.relations.length} relasi)`}
                      </button>
                    )}

                    {networkParentThemeChips.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 w-full">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Saring cepat tema/aspek:
                        </span>
                        {networkParentThemeChips.map((chip) => {
                          const isActive =
                            networkTopicFilter.trim().toLowerCase() === chip.toLowerCase();
                          return (
                            <button
                              key={chip}
                              type="button"
                              onClick={() => setNetworkTopicFilter(isActive ? '' : chip)}
                              className={`px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                                isActive
                                  ? 'border-[#0F766E] bg-[#0F766E] text-white'
                                  : 'border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-teal-400'
                              }`}
                            >
                              {chip}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {qualitative.documents.length > 0 && (
                      <div
                        data-testid="network-doc-selector"
                        className="flex flex-wrap items-center gap-1.5 w-full pt-1.5 border-t border-stone-100/80 dark:border-slate-800/80"
                      >
                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          Pilih Dokumen Network:
                        </span>
                        <button
                          type="button"
                          onClick={() => setNetworkSelectedDocIds([])}
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold transition-colors whitespace-nowrap ${
                            validNetworkSelectedDocIds.length === 0
                              ? 'border-[#0F766E] bg-[#0F766E] text-white'
                              : 'border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-teal-400'
                          }`}
                        >
                          Semua ({qualitative.documents.length})
                        </button>
                        {activeDoc && qualitative.documents.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setNetworkSelectedDocIds([activeDoc.id])}
                            className={`px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                              validNetworkSelectedDocIds.length === 1 &&
                              validNetworkSelectedDocIds[0] === activeDoc.id
                                ? 'border-amber-500 bg-amber-500 text-slate-950'
                                : 'border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 hover:border-amber-400'
                            }`}
                          >
                            Dokumen Aktif Saja
                          </button>
                        )}
                        {qualitative.documents.map((doc) => {
                          const isChecked = validNetworkSelectedDocIds.includes(doc.id);
                          const qCount = qualitative.quotations.filter(
                            (q) => q.documentId === doc.id
                          ).length;
                          return (
                            <button
                              key={doc.id}
                              type="button"
                              data-testid={`network-doc-chip-${doc.id}`}
                              onClick={() =>
                                setNetworkSelectedDocIds((prev) =>
                                  prev.includes(doc.id)
                                    ? prev.filter((id) => id !== doc.id)
                                    : [...prev, doc.id]
                                )
                              }
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                                isChecked
                                  ? 'border-[#0F766E] bg-teal-50 dark:bg-teal-950/50 text-[#0F766E] dark:text-teal-300 font-semibold'
                                  : 'border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-teal-400'
                              }`}
                            >
                              <FileText className="w-3 h-3 shrink-0" />
                              <span className="max-w-[140px] truncate">{doc.title}</span>
                              <span className="text-[10px] opacity-70 tabular-nums">({qCount})</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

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
                  <div
                    ref={networkViewportRef}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'copy';
                      if (!isNetworkDropOver) setIsNetworkDropOver(true);
                    }}
                    onDragLeave={() => setIsNetworkDropOver(false)}
                    onDrop={handleNetworkCanvasDrop}
                    className={`relative rounded-xl overscroll-contain transition-all ${
                      isNetworkDropOver ? 'ring-2 ring-[#0F766E] ring-offset-2 dark:ring-offset-slate-900' : ''
                    }`}
                  >
                    {/* Zoom In / Zoom Out / Reset Viewport Controls */}
                    <div className="absolute top-3 right-3 z-10 inline-flex items-center gap-1 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-stone-200 dark:border-slate-700 px-1.5 py-1 shadow-xs text-xs">
                      <button
                        type="button"
                        onClick={() => applyNetworkZoom(networkZoom - 0.15)}
                        title="Zoom Out (Perkecil)"
                        aria-label="Zoom Out Network"
                        className="p-1 rounded hover:bg-stone-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                      >
                        <ZoomOut className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-1.5 font-mono text-[11px] tabular-nums font-semibold text-slate-700 dark:text-slate-200 min-w-11 text-center">
                        {Math.round(networkZoom * 100)}%
                      </span>
                      <button
                        type="button"
                        onClick={() => applyNetworkZoom(networkZoom + 0.15)}
                        title="Zoom In (Perbesar)"
                        aria-label="Zoom In Network"
                        className="p-1 rounded hover:bg-stone-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleResetNetworkViewport}
                        title="Reset Posisi & Zoom (100%)"
                        aria-label="Reset Zoom Network"
                        className="p-1 rounded hover:bg-stone-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border-l border-stone-200 dark:border-slate-700 pl-1.5 ml-0.5"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Canvas empty / drag-drop prompt */}
                    {visibleNetworkCodes.length === 0 && (
                      <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
                        <div className="rounded-xl border border-dashed border-stone-300 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 px-5 py-4 text-center text-xs text-slate-600 dark:text-slate-300 max-w-sm">
                          Kanvas Network kosong. Seret code dari daftar <strong>Codebook</strong> di sebelah kiri ke area ini untuk menaruhnya secara manual.
                        </div>
                      </div>
                    )}

                    <svg
                      ref={svgRef}
                      data-testid="network-view-svg"
                      viewBox={`0 0 ${NETWORK_CANVAS_W} ${NETWORK_CANVAS_H}`}
                      onMouseDown={(e) => {
                        const targetEl = e.target as Element;
                        if (targetEl.getAttribute('data-bg') === 'true') {
                          dragMovedRef.current = false;
                          setIsPanningNetwork(true);
                          panAnchorRef.current = {
                            clientX: e.clientX,
                            clientY: e.clientY,
                            panX: networkPan.x,
                            panY: networkPan.y,
                          };
                        }
                      }}
                      onMouseMove={handleNetworkMouseMove}
                      onMouseUp={handleNetworkMouseUp}
                      onMouseLeave={handleNetworkMouseUp}
                      onClick={(e) => {
                        const targetEl = e.target as Element;
                        if (targetEl.getAttribute('data-bg') === 'true' && !dragMovedRef.current) {
                          setSelectedNetworkCodeId(null);
                          setSelectedRelationId(null);
                        }
                      }}
                      className={`w-full h-[560px] bg-[#FBFBF9] dark:bg-slate-950 rounded-xl border border-stone-200 dark:border-slate-800 select-none ${
                        isPanningNetwork
                          ? 'cursor-grabbing'
                          : connectingLine
                            ? 'cursor-crosshair'
                            : 'cursor-default'
                      }`}
                    >
                      <defs>
                        <pattern id="netDotGrid" width="28" height="28" patternUnits="userSpaceOnUse">
                          <circle
                            cx="2"
                            cy="2"
                            r="1.3"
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
                        <marker
                          id="arrow_preview"
                          markerWidth="9"
                          markerHeight="7"
                          refX="8"
                          refY="3.5"
                          orient="auto"
                        >
                          <polygon points="0 0.5, 8.5 3.5, 0 6.5" fill="#0F766E" />
                        </marker>
                      </defs>

                      <rect
                        width={NETWORK_CANVAS_W}
                        height={NETWORK_CANVAS_H}
                        fill="url(#netDotGrid)"
                        data-bg="true"
                      />

                      <g transform={`translate(${networkPan.x}, ${networkPan.y}) scale(${networkZoom})`}>
                        {/* Curved border-clipped Bezier relations */}
                        {(() => {
                          const visibleSet = new Set(visibleNetworkCodes.map((c) => c.id));
                          const pairCounts = new Map<string, number>();
                          const clipToBoxBorder = (
                            from: { x: number; y: number },
                            toward: { x: number; y: number },
                            pad: number
                          ) => {
                            const vx = toward.x - from.x;
                            const vy = toward.y - from.y;
                            const hw = 84 + pad;
                            const hh = 23 + pad;
                            const sx = vx !== 0 ? hw / Math.abs(vx) : Infinity;
                            const sy = vy !== 0 ? hh / Math.abs(vy) : Infinity;
                            const t = Math.min(1, Math.min(sx, sy));
                            return { x: from.x + vx * t, y: from.y + vy * t };
                          };

                          const edgeData = visibleNetworkRelations
                            .filter(
                              (rel) =>
                                visibleSet.has(rel.sourceCodeId) &&
                                visibleSet.has(rel.targetCodeId)
                            )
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

                              const isTightHorizontal = Math.abs(dy) < 32 && dist < 290;
                              let cx: number;
                              let cy: number;
                              if (isTightHorizontal) {
                                const midY = (p1.y + p2.y) / 2;
                                const archUp = midY > 120;
                                const archDist = 76 + occ * 28;
                                cx = (p1.x + p2.x) / 2;
                                cy = archUp ? midY - archDist : midY + archDist;
                              } else {
                                const dirSign = occ % 2 === 0 ? 1 : -1;
                                const bend =
                                  dist < 24
                                    ? 0
                                    : occ > 0
                                      ? dirSign * (34 + Math.floor(occ / 2) * 22)
                                      : (relIdx % 2 === 0 ? 1 : -1) * 20;
                                cx = (p1.x + p2.x) / 2 + nx * bend;
                                cy = (p1.y + p2.y) / 2 + ny * bend;
                              }

                              const sPt = clipToBoxBorder(p1, { x: cx, y: cy }, 2);
                              const ePt = clipToBoxBorder(p2, { x: cx, y: cy }, 5);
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
                              const pillW = Math.max(82, Math.round(shortLabel.length * 6.0 + 18));
                              const baseStroke =
                                rel.strength === 'high' ? 2.8 : rel.strength === 'low' ? 1.5 : 2.1;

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
                                    <path d={pathD} fill="none" stroke="transparent" strokeWidth={16} />
                                    <path
                                      d={pathD}
                                      fill="none"
                                      stroke={ed.info.color}
                                      strokeWidth={
                                        ed.isEdgeSelected
                                          ? ed.baseStroke + 1.3
                                          : ed.isConnectedToSelected && selectedNetworkCodeId
                                            ? ed.baseStroke + 0.6
                                            : ed.baseStroke
                                      }
                                      strokeDasharray={
                                        ed.rel.relation === 'associated_with' ? '6 4' : undefined
                                      }
                                      markerEnd={`url(#arrow_${ed.rel.relation})`}
                                    />
                                    <rect
                                      x={ed.lx - ed.pillW / 2}
                                      y={ed.ly - 10}
                                      width={ed.pillW}
                                      height="20"
                                      rx="6"
                                      className="fill-white/95 dark:fill-slate-900/95"
                                      stroke={ed.info.color}
                                      strokeWidth={ed.isEdgeSelected ? 2 : 1}
                                    />
                                    <text
                                      x={ed.lx}
                                      y={ed.ly + 3.5}
                                      textAnchor="middle"
                                      fontSize="9.5"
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

                        {/* Live dashed connector line when dragging from small square handle */}
                        {connectingLine && (() => {
                          const srcPos = nodePositions[connectingLine.sourceCodeId];
                          if (!srcPos) return null;
                          const sx = srcPos.x;
                          const sy = srcPos.y - 39;
                          const tx = connectingLine.x;
                          const ty = connectingLine.y;
                          return (
                            <line
                              x1={sx}
                              y1={sy}
                              x2={tx}
                              y2={ty}
                              stroke="#0F766E"
                              strokeWidth="2.5"
                              strokeDasharray="6 4"
                              markerEnd="url(#arrow_preview)"
                              pointerEvents="none"
                            />
                          );
                        })()}

                        {/* Concept Cards with Small Square Handle Above Selected Box */}
                        {(() => {
                          const maxFreq = Math.max(1, ...codeFreqs.map((f) => f.count));
                            const selectedRel = visibleNetworkRelations.find((r) => r.id === selectedRelationId);
                            return visibleNetworkCodes.map((c) => {
                              const pos = nodePositions[c.id];
                              const freq = codeFreqMap.get(c.id) ?? 0;
                              const isParent = !c.parentId;
                              const isHub = freq >= 2 && freq >= maxFreq * 0.65;
                              const isSelected = selectedNetworkCodeId === c.id;
                              const isConnectTarget = hoveredConnectTargetId === c.id;
                              const isEndpointOfRel =
                                selectedRel &&
                                (selectedRel.sourceCodeId === c.id || selectedRel.targetCodeId === c.id);
                              const isNeighbor = selectedRel
                                ? isEndpointOfRel
                                : !selectedNetworkCodeId ||
                                  isSelected ||
                                  Boolean(connectingLine) ||
                                  visibleNetworkRelations.some(
                                    (r) =>
                                      (r.sourceCodeId === selectedNetworkCodeId && r.targetCodeId === c.id) ||
                                      (r.targetCodeId === selectedNetworkCodeId && r.sourceCodeId === c.id)
                                  );

                            return (
                              <g
                                key={c.id}
                                transform={`translate(${pos.x}, ${pos.y})`}
                                onMouseDown={(e) => {
                                  e.stopPropagation();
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
                                {isConnectTarget && (
                                  <rect
                                    x="-90"
                                    y="-29"
                                    width="180"
                                    height="58"
                                    rx="13"
                                    fill="none"
                                    stroke="#0F766E"
                                    strokeWidth="2.5"
                                    strokeDasharray="5 3"
                                  />
                                )}
                                <rect
                                  x="-84"
                                  y="-23"
                                  width="168"
                                  height="46"
                                  rx="10"
                                  filter="url(#netNodeShadow)"
                                  className="fill-white dark:fill-slate-900"
                                  stroke={c.color}
                                  strokeWidth={isSelected || isEndpointOfRel ? 3 : isHub || isParent ? 2.2 : 1.5}
                                />
                                <rect x="-77" y="-14" width="4.5" height="28" rx="2" fill={c.color} />
                                <text
                                  x="-66"
                                  y="-3"
                                  textAnchor="start"
                                  fontSize="11"
                                  fontWeight={isParent || isHub ? '800' : '700'}
                                  className="fill-slate-900 dark:fill-slate-100"
                                >
                                  {c.name.length > 17 ? `${c.name.slice(0, 16)}…` : c.name}
                                </text>
                                <text
                                  x="-66"
                                  y="12"
                                  textAnchor="start"
                                  fontSize="9"
                                  className="fill-slate-500 dark:fill-slate-400"
                                >
                                  {isHub ? 'Hub Dominan' : isParent ? 'Tema Utama' : 'Sub-kode'}
                                </text>
                                <rect
                                  x="46"
                                  y="-12"
                                  width="30"
                                  height="17"
                                  rx="6"
                                  fill={isHub ? '#F59E0B28' : `${c.color}22`}
                                />
                                <text
                                  x="61"
                                  y="-0.5"
                                  textAnchor="middle"
                                  fontSize="9.5"
                                  fontWeight="700"
                                  fill={isHub ? '#B45309' : c.color}
                                >
                                  {freq}x
                                </text>

                                {/* Small Square Connector Handle + Individual Box Delete Button on Selected Code Box */}
                                {isSelected && (
                                  <>
                                    <g
                                      data-testid="network-connector-handle"
                                      onMouseDown={(e) => {
                                        e.stopPropagation();
                                        setConnectingLine({
                                          sourceCodeId: c.id,
                                          x: pos.x,
                                          y: pos.y - 39,
                                        });
                                      }}
                                      onClick={(e) => e.stopPropagation()}
                                      className="cursor-crosshair"
                                    >
                                      <title>Tarik kotak kecil ini ke box code lain untuk menarik garis relasi</title>
                                      <line
                                        x1="0"
                                        y1="-23"
                                        x2="0"
                                        y2="-33"
                                        stroke={c.color}
                                        strokeWidth="2"
                                      />
                                      <rect
                                        x="-7"
                                        y="-46"
                                        width="14"
                                        height="14"
                                        rx="2.5"
                                        className="fill-white dark:fill-slate-900"
                                        stroke={c.color}
                                        strokeWidth="2"
                                      />
                                      <rect
                                        x="-2.5"
                                        y="-41.5"
                                        width="5"
                                        height="5"
                                        rx="0.5"
                                        fill={c.color}
                                      />
                                    </g>

                                    {/* Individual Box Delete (×) Badge on Top-Right of Selected Box */}
                                    <g
                                      data-testid={`network-delete-node-${c.id}`}
                                      transform="translate(82, -23)"
                                      onMouseDown={(e) => e.stopPropagation()}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleRemoveBoxFromNetwork(c.id, c.name);
                                      }}
                                      className="cursor-pointer"
                                    >
                                      <title>Hapus kotak "{c.name}" dari peta Network</title>
                                      <circle cx="0" cy="0" r="10" fill="#DC2626" stroke="#ffffff" strokeWidth="1.8" />
                                      <path
                                        d="M -3.5 -3.5 L 3.5 3.5 M 3.5 -3.5 L -3.5 3.5"
                                        stroke="#ffffff"
                                        strokeWidth="1.8"
                                        strokeLinecap="round"
                                      />
                                    </g>
                                  </>
                                )}
                              </g>
                            );
                          });
                        })()}
                      </g>
                    </svg>

                    {/* Quick Relation Type Picker after dragging from the small square handle */}
                    {pendingQuickRelation && (() => {
                      const src = qualitative.codes.find((c) => c.id === pendingQuickRelation.sourceId);
                      const tgt = qualitative.codes.find((c) => c.id === pendingQuickRelation.targetId);
                      if (!src || !tgt) return null;
                      return (
                        <div
                          data-testid="quick-connector-picker"
                          className="mt-2.5 rounded-xl border border-[#0F766E] bg-teal-50/70 dark:bg-teal-950/30 p-3.5 text-xs space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                              <Link2 className="w-3.5 h-3.5 text-[#0F766E]" />
                              <span>
                                Pilih jenis garis relasi: <strong>{src.name}</strong> →{' '}
                                <strong>{tgt.name}</strong>
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setPendingQuickRelation(null)}
                              className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                            >
                              Batal
                            </button>
                          </div>
                          <input
                            type="text"
                            value={quickRelReason}
                            onChange={(e) => setQuickRelReason(e.target.value)}
                            placeholder="Opsional: tulis alasan hubungan logis..."
                            className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
                          />
                          <div className="flex flex-wrap gap-1.5">
                            {(Object.entries(RELATION_LABELS) as [QualRelationType, typeof RELATION_LABELS['causes']][]).map(
                              ([k, info]) => (
                                <button
                                  key={k}
                                  type="button"
                                  onClick={() =>
                                    handleCreateQuickRelation(src.id, tgt.id, k, quickRelReason)
                                  }
                                  style={{ borderColor: info.color, color: info.color }}
                                  className="px-2.5 py-1 rounded-lg border bg-white dark:bg-slate-900 text-[11px] font-bold hover:opacity-85 whitespace-nowrap"
                                >
                                  {info.shortId}
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      );
                    })()}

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
                              <select
                                value={selRel.relation}
                                onChange={(e) => {
                                  const nextType = e.target.value as QualRelationType;
                                  onUpdateQualitative({
                                    ...qualitative,
                                    relations: qualitative.relations.map((r) =>
                                      r.id === selRel.id ? { ...r, relation: nextType } : r
                                    ),
                                  });
                                }}
                                aria-label="Ubah tipe relasi"
                                style={{ backgroundColor: info.color }}
                                className="px-2 py-0.5 rounded-md font-bold text-white text-[11px] cursor-pointer"
                              >
                                {Object.entries(RELATION_LABELS).map(([k, item]) => (
                                  <option key={k} value={k} className="text-slate-900 bg-white">
                                    {item.shortId}
                                  </option>
                                ))}
                              </select>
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

                    {/* Floating inspector + Color Picker if a node box is selected */}
                    {selectedNetworkCodeId && (() => {
                      const selCode = qualitative.codes.find((c) => c.id === selectedNetworkCodeId);
                      if (!selCode) return null;
                      const connectedRels = qualitative.relations.filter(
                        (r) => r.sourceCodeId === selCode.id || r.targetCodeId === selCode.id
                      );
                      return (
                        <div
                          data-testid="network-node-inspector"
                          className="mt-2.5 rounded-xl border border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 p-3.5 text-xs space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className="w-3 h-3 rounded-full shrink-0"
                                style={{ backgroundColor: selCode.color }}
                              />
                              <span className="font-bold text-slate-900 dark:text-white">
                                {selCode.name}
                              </span>
                              <span className="text-slate-500">· {connectedRels.length} relasi</span>
                              <span className="text-[11px] text-[#0F766E] dark:text-teal-400">
                                (Tarik kotak kecil di atas box untuk hubungkan garis)
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                data-testid="btn-remove-node-network"
                                onClick={() => handleRemoveBoxFromNetwork(selCode.id, selCode.name)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 whitespace-nowrap"
                              >
                                <X className="w-3 h-3" />
                                <span>Hapus Kotak dari Peta</span>
                              </button>
                              <button
                                type="button"
                                data-testid="btn-delete-code-permanent"
                                onClick={() => {
                                  const cid = selCode.id;
                                  const cname = selCode.name;
                                  setSelectedNetworkCodeId(null);
                                  deleteCodeById(cid);
                                  setStatusMessage(
                                    lang === 'id'
                                      ? `Code & kotak "${cname}" dihapus permanen dari proyek.`
                                      : `Code "${cname}" permanently deleted.`
                                  );
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-stone-200 dark:border-slate-700 text-[11px] font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 whitespace-nowrap"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Hapus Code Permanen</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setSelectedNetworkCodeId(null)}
                                className="text-[11px] font-medium text-[#0F766E] dark:text-teal-300 hover:underline px-1"
                              >
                                Tutup
                              </button>
                            </div>
                          </div>

                          {/* Color Swatch Picker for Selected Box */}
                          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-stone-200/70 dark:border-slate-800">
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                              <Palette className="w-3.5 h-3.5" />
                              <span>Warna Box:</span>
                            </span>
                            {CODE_PALETTE.map((col) => (
                              <button
                                key={col}
                                type="button"
                                onClick={() => handleUpdateCodeColor(selCode.id, col)}
                                aria-label={`Ganti warna box menjadi ${col}`}
                                style={{ backgroundColor: col }}
                                className={`w-5 h-5 rounded-md transition-transform ${
                                  selCode.color.toLowerCase() === col.toLowerCase()
                                    ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white scale-110'
                                    : 'hover:scale-105'
                                }`}
                              />
                            ))}
                            <label className="inline-flex items-center gap-1 text-[11px] text-slate-500 cursor-pointer ml-1">
                              <span>Custom</span>
                              <input
                                type="color"
                                value={selCode.color}
                                onChange={(e) => handleUpdateCodeColor(selCode.id, e.target.value)}
                                aria-label="Pilih warna custom box"
                                className="w-6 h-5 rounded border border-stone-300 dark:border-slate-700 bg-transparent cursor-pointer"
                              />
                            </label>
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
                    {visibleNetworkCodes.length}/{qualitative.codes.length} node · {qualitative.relations.length} relasi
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

          {/* TAB 2B: REDESIGNED CLEAR & INTUITIVE NVIVO HIERARCHY BOXES */}
          {activeTab === 'hierarchy' && (() => {
            const shapeClass =
              hierarchyBoxShape === 'sharp'
                ? 'rounded-sm'
                : hierarchyBoxShape === 'soft'
                  ? 'rounded-2xl'
                  : 'rounded-xl';

            const qFilter = hierarchySearch.trim().toLowerCase();
            const matchesSubtree = (node: QualCode, visited = new Set<string>()): boolean => {
              if (!qFilter) return true;
              if (visited.has(node.id)) return false;
              visited.add(node.id);
              if (
                node.name.toLowerCase().includes(qFilter) ||
                (node.definition ?? '').toLowerCase().includes(qFilter)
              ) {
                return true;
              }
              return (hierarchicalCodes.childrenByParent.get(node.id) ?? []).some((ch) =>
                matchesSubtree(ch, visited)
              );
            };

            const wouldCreateCycle = (draggedId: string, candidateParentId: string): boolean => {
              if (draggedId === candidateParentId) return true;
              let curr: string | null | undefined = candidateParentId;
              const seen = new Set<string>();
              while (curr && !seen.has(curr)) {
                if (curr === draggedId) return true;
                seen.add(curr);
                curr = qualitative.codes.find((c) => c.id === curr)?.parentId;
              }
              return false;
            };

            const assignCodeParent = (childId: string, newParentId: string | null) => {
              if (newParentId && wouldCreateCycle(childId, newParentId)) return;
              onUpdateQualitative({
                ...qualitative,
                codes: qualitative.codes.map((c) =>
                  c.id === childId ? { ...c, parentId: newParentId } : c
                ),
              });
            };

            const filteredRoots = hierarchicalCodes.roots.filter((r) => matchesSubtree(r));
            const parentGroups = filteredRoots.filter(
              (r) => (hierarchicalCodes.childrenByParent.get(r.id)?.length ?? 0) > 0
            );
            const standaloneCodes = filteredRoots.filter(
              (r) => (hierarchicalCodes.childrenByParent.get(r.id)?.length ?? 0) === 0
            );
            const totalQuotesAll = Math.max(1, qualitative.quotations.length);
            const nestedChildCount = qualitative.codes.filter((c) => Boolean(c.parentId)).length;

            const renderNvivoNestedBox = (
              code: QualCode,
              depth: number,
              parentClusterTotal: number,
              visited = new Set<string>()
            ): React.ReactNode => {
              if (visited.has(code.id)) return null;
              const nextVisited = new Set(visited);
              nextVisited.add(code.id);

              const children = hierarchicalCodes.childrenByParent.get(code.id) ?? [];
              const directFreq = hierarchicalCodes.freqMap.get(code.id) ?? 0;
              const clusterFreq = hierarchicalCodes.clusterFreqMap.get(code.id) ?? directFreq;
              const isSelected = hierarchySelectedCodeId === code.id;
              const isDropHover = hierarchyDropTargetId === code.id;
              const rgb = hexToRgbTuple(code.color);
              const sharePct =
                parentClusterTotal > 0 ? Math.round((clusterFreq / parentClusterTotal) * 100) : 0;

              const flexWeight = Math.max(1, clusterFreq + children.length * 1.5);
              const minBasis = depth === 0 ? (children.length > 0 ? 340 : 230) : children.length > 0 ? 220 : 170;

              return (
                <div
                  key={code.id}
                  draggable
                  onDragStart={(e) => {
                    e.stopPropagation();
                    setHierarchyDragCodeId(code.id);
                    e.dataTransfer.setData('text/plain', code.id);
                  }}
                  onDragEnd={() => {
                    setHierarchyDragCodeId(null);
                    setHierarchyDropTargetId(null);
                  }}
                  onDragOver={(e) => {
                    if (!hierarchyDragCodeId || wouldCreateCycle(hierarchyDragCodeId, code.id)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (hierarchyDropTargetId !== code.id) setHierarchyDropTargetId(code.id);
                  }}
                  onDragLeave={(e) => {
                    e.stopPropagation();
                    if (hierarchyDropTargetId === code.id) setHierarchyDropTargetId(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const draggedId = hierarchyDragCodeId || e.dataTransfer.getData('text/plain');
                    setHierarchyDragCodeId(null);
                    setHierarchyDropTargetId(null);
                    if (draggedId && !wouldCreateCycle(draggedId, code.id)) {
                      assignCodeParent(draggedId, code.id);
                    }
                  }}
                  data-testid={depth === 0 ? `nvivo-root-box-${code.id}` : `nvivo-child-box-${code.id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setHierarchySelectedCodeId((prev) => (prev === code.id ? null : code.id));
                  }}
                  style={{
                    flex: `${flexWeight} 1 ${minBasis}px`,
                    borderColor: code.color,
                    backgroundColor:
                      depth === 0
                        ? `rgba(${rgb}, 0.05)`
                        : depth === 1
                          ? `rgba(${rgb}, 0.12)`
                          : `rgba(${rgb}, 0.19)`,
                  }}
                  className={`${shapeClass} border-2 flex flex-col justify-between transition-all cursor-pointer overflow-hidden ${
                    isDropHover
                      ? 'ring-2 ring-[#0F766E] ring-offset-2 scale-[1.01]'
                      : isSelected
                        ? 'ring-2 ring-amber-500 ring-offset-1 shadow-sm'
                        : 'hover:shadow-sm'
                  }`}
                >
                  {/* Clear Box Header with Role Label (Tema Induk vs Sub-kode) */}
                  <div
                    style={{
                      backgroundColor: `rgba(${rgb}, ${depth === 0 ? 0.16 : 0.22})`,
                      borderBottom: `1px solid rgba(${rgb}, 0.28)`,
                    }}
                    className="px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="color"
                        value={code.color}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => handleUpdateCodeColor(code.id, e.target.value)}
                        title={`Ubah warna kotak "${code.name}"`}
                        aria-label={`Warna kustom ${code.name}`}
                        className="w-4 h-4 rounded border-0 p-0 bg-transparent cursor-pointer shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            style={{ color: code.color }}
                            className="text-[9px] font-extrabold uppercase tracking-wider"
                          >
                            {children.length > 0
                              ? 'Tema Induk'
                              : depth > 0
                                ? `Sub-kode Lv.${depth}`
                                : 'Kode Mandiri'}
                          </span>
                        </div>
                        <div
                          className={`truncate ${
                            depth === 0 ? 'font-display text-xs font-bold' : 'text-[11px] font-bold'
                          } text-slate-900 dark:text-white`}
                          title={code.name}
                        >
                          {code.name}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col items-end shrink-0">
                      <span
                        style={{ backgroundColor: code.color }}
                        className="px-2 py-0.5 rounded text-[10px] font-bold text-white tabular-nums whitespace-nowrap"
                      >
                        {children.length > 0 ? `${clusterFreq} kutipan total` : `${directFreq} kutipan`}
                      </span>
                      {parentClusterTotal > 0 && depth > 0 && (
                        <span className="text-[9px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums mt-0.5">
                          {sharePct}% dari induk
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Inner Content: Nested Children Boxes Inside Parent Box OR Leaf Code Controls */}
                  {children.length > 0 ? (
                    <div className="p-2.5 flex-1 flex flex-wrap gap-2.5 items-stretch content-stretch">
                      {children.map((ch) => renderNvivoNestedBox(ch, depth + 1, Math.max(1, clusterFreq), nextVisited))}
                    </div>
                  ) : (
                    <div className="p-2.5 flex-1 flex flex-col justify-between gap-2 text-[11px]">
                      <div className="space-y-1.5">
                        {/* Proportional visual share bar */}
                        <div className="h-1.5 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${Math.max(4, Math.min(100, sharePct))}%`,
                              backgroundColor: code.color,
                            }}
                          />
                        </div>
                        {code.definition ? (
                          <p className="text-slate-600 dark:text-slate-300 leading-snug line-clamp-2 text-[11px]">
                            {code.definition}
                          </p>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400 text-[10px]">
                            Klik kotak untuk baca {directFreq} kutipan atau seret ke kotak lain untuk jadikan sub-kode.
                          </span>
                        )}
                      </div>

                      <div
                        className="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t border-black/10 dark:border-white/10"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center gap-1">
                          {depth > 0 ? (
                            <button
                              type="button"
                              onClick={() => assignCodeParent(code.id, null)}
                              className="px-1.5 py-0.5 rounded border border-stone-300 dark:border-slate-700 bg-white/90 dark:bg-slate-900 text-[10px] font-medium text-slate-700 dark:text-slate-200 hover:bg-white whitespace-nowrap"
                            >
                              Keluarkan ke Induk
                            </button>
                          ) : (
                            <select
                              value={code.parentId ?? ''}
                              onChange={(e) => assignCodeParent(code.id, e.target.value || null)}
                              aria-label={`Masukkan ${code.name} ke tema induk`}
                              className="rounded border border-stone-300 dark:border-slate-700 bg-white/95 dark:bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-700 dark:text-slate-200 max-w-36"
                            >
                              <option value="">Jadikan Sub-kode dari...</option>
                              {qualitative.codes
                                .filter((other) => other.id !== code.id && !wouldCreateCycle(code.id, other.id))
                                .map((other) => (
                                  <option key={other.id} value={other.id}>
                                    Masuk ke: {other.name}
                                  </option>
                                ))}
                            </select>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setCodeParentId(code.id);
                            setCodeColor(code.color);
                            setShowNewCodeModal(true);
                          }}
                          className="px-1.5 py-0.5 rounded border border-stone-300 dark:border-slate-700 bg-white/90 dark:bg-slate-900 text-[10px] font-semibold text-[#0F766E] dark:text-teal-300 hover:bg-white whitespace-nowrap"
                        >
                          + Sub-kode
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Footer Controls for Parent Container */}
                  {children.length > 0 && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="px-3 py-1.5 border-t border-black/10 dark:border-white/10 bg-white/70 dark:bg-slate-900/70 flex flex-wrap items-center justify-between gap-2 text-[10px]"
                    >
                      <span className="text-slate-600 dark:text-slate-300 font-medium tabular-nums">
                        Berisi <strong>{children.length}</strong> sub-kode ·{' '}
                        {directFreq > 0 ? `${directFreq} kutipan langsung di induk · ` : ''}
                        {Math.round((clusterFreq / totalQuotesAll) * 100)}% dari seluruh korpus
                      </span>
                      <div className="flex items-center gap-1.5">
                        {depth > 0 && (
                          <button
                            type="button"
                            onClick={() => assignCodeParent(code.id, null)}
                            className="px-1.5 py-0.5 rounded border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:brightness-95 font-medium"
                          >
                            Lepas Induk
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setCodeParentId(code.id);
                            setCodeColor(code.color);
                            setShowNewCodeModal(true);
                          }}
                          className="px-2 py-0.5 rounded border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:brightness-95 font-semibold"
                        >
                          + Sub-kode
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedNetworkCodeId(code.id);
                            setActiveTab('network');
                          }}
                          className="px-2 py-0.5 rounded border border-teal-200 dark:border-teal-800 bg-teal-50/80 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-300 font-semibold hover:brightness-95"
                        >
                          Lihat di Network →
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            };

            const renderTreeBranchNode = (
              code: QualCode,
              depth: number,
              visited = new Set<string>()
            ): React.ReactNode => {
              if (visited.has(code.id)) return null;
              const nextVisited = new Set(visited);
              nextVisited.add(code.id);
              const children = hierarchicalCodes.childrenByParent.get(code.id) ?? [];
              const freq = hierarchicalCodes.freqMap.get(code.id) ?? 0;
              const clusterFreq = hierarchicalCodes.clusterFreqMap.get(code.id) ?? freq;
              return (
                <div key={code.id} className="space-y-2">
                  <div
                    onClick={() =>
                      setHierarchySelectedCodeId((prev) => (prev === code.id ? null : code.id))
                    }
                    style={{
                      borderColor: code.color,
                      backgroundColor: `rgba(${hexToRgbTuple(code.color)}, 0.1)`,
                    }}
                    className={`${shapeClass} border-2 px-3 py-2 flex items-center justify-between gap-2 cursor-pointer`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="color"
                        value={code.color}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => handleUpdateCodeColor(code.id, e.target.value)}
                        aria-label={`Warna tree ${code.name}`}
                        className="w-4 h-4 rounded border-0 p-0 bg-transparent cursor-pointer shrink-0"
                      />
                      <span className="font-semibold text-xs text-slate-900 dark:text-white truncate">
                        {code.name}
                      </span>
                    </div>
                    <span
                      style={{ color: code.color }}
                      className="font-mono text-[11px] font-bold tabular-nums shrink-0"
                    >
                      {children.length > 0 ? `${clusterFreq} (${freq} langsung)` : `${freq} kutipan`}
                    </span>
                  </div>
                  {children.length > 0 && (
                    <div className="pl-5 ml-3 border-l-2 border-stone-300 dark:border-slate-700 space-y-2">
                      {children.map((ch) => (
                        <div key={ch.id} className="relative pl-3">
                          <span
                            aria-hidden="true"
                            className="absolute left-0 top-4 w-3 h-0.5 bg-stone-300 dark:bg-slate-700"
                          />
                          {renderTreeBranchNode(ch, depth + 1, nextVisited)}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            };

            const selectedHierCode = hierarchySelectedCodeId
              ? qualitative.codes.find((c) => c.id === hierarchySelectedCodeId) ?? null
              : null;
            const selectedHierQuotes = selectedHierCode
              ? qualitative.quotations.filter((q) => q.codeIds.includes(selectedHierCode.id))
              : [];

            return (
              <div className="space-y-4">
                <div className="rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <LayoutGrid className="w-4 h-4 text-[#0F766E]" />
                        <span>
                          {lang === 'id'
                            ? 'Kotak Hierarki Tema (Gaya NVivo: Tema Induk → Sub-kode)'
                            : 'Theme Hierarchy Chart (Parent → Nested Sub-codes)'}
                        </span>
                      </h2>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                        <strong>Cara kerja:</strong> Kotak luar adalah <strong>Tema Induk</strong>, kotak di dalamnya adalah <strong>Sub-kode</strong>, dan ukuran kotak mewakili banyaknya kutipan wawancara.{' '}
                        <span className="text-[#0F766E] dark:text-teal-400 font-medium">
                          Seret kotak ke kotak lain untuk mengelompokkannya, atau klik kotak untuk baca kutipan.
                        </span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="search"
                          value={hierarchySearch}
                          onChange={(e) => setHierarchySearch(e.target.value)}
                          placeholder="Filter tema / kode..."
                          className="pl-8 pr-3 py-1.5 rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 text-xs w-44"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={aiLoading || qualitative.codes.length < 2}
                        onClick={() => {
                          if (!userGeminiKey.trim()) setShowAiDrawer(true);
                          callGeminiQualitative('group_codebook');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 hover:bg-amber-100/70 disabled:opacity-40 whitespace-nowrap"
                      >
                        <FolderTree className="w-3.5 h-3.5" />
                        <span>Kelompokkan Otomatis (AI)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowNewCodeModal(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59] whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>+ Tema / Sub-kode</span>
                      </button>
                    </div>
                  </div>

                  {/* Quick Summary Badges + View Mode & Shape Switcher */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-stone-100 dark:border-slate-800 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-950 p-0.5">
                        {[
                          { id: 'nested_nvivo' as const, label: 'Kotak Bersarang (NVivo)' },
                          { id: 'tree_diagram' as const, label: 'Pohon Cabang (Tree)' },
                          { id: 'matrix_grid' as const, label: 'Tabel Hierarki' },
                        ].map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setHierarchyLayoutMode(m.id)}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                              hierarchyLayoutMode === m.id
                                ? 'bg-[#0F766E] text-white'
                                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                      <span className="text-[11px] text-slate-500 tabular-nums px-1">
                        {parentGroups.length} tema induk · {nestedChildCount} sub-kode · {standaloneCodes.length} kode mandiri
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold text-slate-500">Bentuk Kotak:</span>
                      <div className="inline-flex rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-950 p-0.5">
                        {[
                          { id: 'sharp' as const, label: 'Tegas' },
                          { id: 'rounded' as const, label: 'Membulat' },
                          { id: 'soft' as const, label: 'Lembut' },
                        ].map((sh) => (
                          <button
                            key={sh.id}
                            type="button"
                            onClick={() => setHierarchyBoxShape(sh.id)}
                            className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                              hierarchyBoxShape === sh.id
                                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                            }`}
                          >
                            {sh.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Friendly guidance when all codes are currently flat (no parent-child groups yet) */}
                {qualitative.codes.length >= 2 && nestedChildCount === 0 && (
                  <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-amber-900 dark:text-amber-200">
                      <strong>Info:</strong> Saat ini semua kode masih berdiri sendiri (belum disusun jadi <em>Tema Induk → Sub-kode</em>). Pilih <strong>&ldquo;Jadikan Sub-kode dari...&rdquo;</strong> di kotak, seret kotak satu ke atas kotak lain, atau klik <strong>Kelompokkan Otomatis (AI)</strong>.
                    </span>
                  </div>
                )}

                {qualitative.codes.length === 0 ? (
                  <div className="rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-12 text-center text-xs text-slate-400">
                    Belum ada kode pada proyek ini. Tambahkan kode atau impor Codebook untuk melihat Kotak Hierarki NVivo.
                  </div>
                ) : hierarchyLayoutMode === 'nested_nvivo' ? (
                  <div data-testid="hierarchy-box-grid" className="space-y-4">
                    {parentGroups.length > 0 && (
                      <div className="rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-4 space-y-3">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-display font-bold text-slate-800 dark:text-slate-100">
                            Kelompok Tema Induk &amp; Sub-kode Bersarang ({parentGroups.length})
                          </span>
                          <span className="text-[11px] text-slate-400">
                            Kotak di dalam = sub-tema penyusun induk
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-3.5 items-stretch content-stretch">
                          {parentGroups.map((root) => renderNvivoNestedBox(root, 0, totalQuotesAll))}
                        </div>
                      </div>
                    )}

                    {standaloneCodes.length > 0 && (
                      <div className="rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-4 space-y-3">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-display font-bold text-slate-800 dark:text-slate-100">
                            Kode Mandiri / Belum Dikelompokkan ({standaloneCodes.length})
                          </span>
                          <span className="text-[11px] text-slate-400">
                            Seret ke Tema Induk di atas atau klik &ldquo;+ Sub-kode&rdquo; untuk menjadikannya Tema Induk
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          {standaloneCodes.map((root) => renderNvivoNestedBox(root, 0, totalQuotesAll))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : hierarchyLayoutMode === 'tree_diagram' ? (
                  <div
                    data-testid="hierarchy-tree-grid"
                    className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start"
                  >
                    {filteredRoots.map((root) => (
                      <div
                        key={root.id}
                        className="rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-4"
                      >
                        {renderTreeBranchNode(root, 0)}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div
                    data-testid="hierarchy-matrix-table"
                    className="overflow-x-auto rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800"
                  >
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-stone-50 dark:bg-slate-950 border-b border-stone-200 dark:border-slate-800">
                          <th className="p-2.5 text-left font-bold">Struktur Tema &amp; Sub-kode</th>
                          <th className="p-2.5 text-center font-bold">Warna</th>
                          <th className="p-2.5 text-center font-bold">Jumlah Kutipan</th>
                          <th className="p-2.5 text-left font-bold">Pindah Tema Induk</th>
                          <th className="p-2.5 text-left font-bold">Definisi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                        {hierarchicalCodes.treeOrder
                          .filter(({ code }) => !qFilter || code.name.toLowerCase().includes(qFilter))
                          .map(({ code, depth }) => {
                            const freq = hierarchicalCodes.freqMap.get(code.id) ?? 0;
                            const rgb = hexToRgbTuple(code.color);
                            return (
                              <tr
                                key={code.id}
                                style={
                                  depth === 0
                                    ? { backgroundColor: `rgba(${rgb}, 0.08)` }
                                    : undefined
                                }
                              >
                                <td className="p-2.5">
                                  <div
                                    style={{ paddingLeft: `${depth * 20}px` }}
                                    className="flex items-center gap-2"
                                  >
                                    {depth > 0 && (
                                      <span className="font-mono text-slate-400">└─</span>
                                    )}
                                    <span
                                      className={`${shapeClass} px-2 py-0.5 font-semibold border text-slate-900 dark:text-white`}
                                      style={{
                                        borderColor: code.color,
                                        backgroundColor: `rgba(${rgb}, 0.14)`,
                                      }}
                                    >
                                      {code.name}
                                    </span>
                                  </div>
                                </td>
                                <td className="p-2.5 text-center">
                                  <input
                                    type="color"
                                    value={code.color}
                                    onChange={(e) => handleUpdateCodeColor(code.id, e.target.value)}
                                    aria-label={`Ubah warna ${code.name}`}
                                    className="w-6 h-5 rounded border border-stone-300 cursor-pointer p-0 bg-transparent"
                                  />
                                </td>
                                <td className="p-2.5 text-center font-mono tabular-nums font-bold">
                                  {freq} kutipan
                                </td>
                                <td className="p-2.5">
                                  <select
                                    value={code.parentId ?? ''}
                                    onChange={(e) => assignCodeParent(code.id, e.target.value || null)}
                                    aria-label={`Atur induk ${code.name}`}
                                    className="rounded border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                                  >
                                    <option value="">Tema Induk Mandiri</option>
                                    {qualitative.codes
                                      .filter((other) => other.id !== code.id && !wouldCreateCycle(code.id, other.id))
                                      .map((other) => (
                                        <option key={other.id} value={other.id}>
                                          Sub-kode dari: {other.name}
                                        </option>
                                      ))}
                                  </select>
                                </td>
                                <td className="p-2.5 text-slate-600 dark:text-slate-300">
                                  {code.definition || '-'}
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Selected Hierarchy Box Verbatim Quotes Inspector */}
                {selectedHierCode && (
                  <div className="rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                        <span
                          className="w-3 h-3 rounded-xs shrink-0"
                          style={{ backgroundColor: selectedHierCode.color }}
                        />
                        <span>Kutipan pada &ldquo;{selectedHierCode.name}&rdquo; ({selectedHierQuotes.length})</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            const id = selectedHierCode.id;
                            setHierarchySelectedCodeId(null);
                            deleteCodeById(id);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] text-red-600 hover:underline font-medium"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Hapus Kode</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setHierarchySelectedCodeId(null)}
                          className="text-[11px] text-slate-500 hover:text-slate-800"
                        >
                          Tutup
                        </button>
                      </div>
                    </div>
                    {selectedHierQuotes.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        Belum ada kutipan langsung pada kotak kode ini.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-52 overflow-y-auto">
                        {selectedHierQuotes.map((q) => {
                          const docTitle =
                            qualitative.documents.find((d) => d.id === q.documentId)?.title ?? '';
                          return (
                            <div
                              key={q.id}
                              className="rounded-lg border border-stone-200 dark:border-slate-800 bg-[#FBFBF9] dark:bg-slate-950 p-2.5 text-xs space-y-1"
                            >
                              <div className="text-[10px] font-semibold text-[#0F766E] dark:text-teal-400">
                                {docTitle}
                              </div>
                              <p className="italic text-slate-700 dark:text-slate-200">
                                &ldquo;{q.exactText}&rdquo;
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* TAB 3: REDESIGNED MATRIX (WITH CUSTOM SHAPES & COLORS) & CHARTS + WORD CLOUD + SEARCH */}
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
                      Bandingkan antar-kode, antar-grup, atau per dokumen — atur bentuk sel (Heatmap/Bar/Dot/Tree) &amp; warna kustom.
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
                          className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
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
                      className="px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-slate-700 text-[11px] font-medium hover:bg-stone-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      {matrixShowPct ? 'Tampilan: %' : 'Tampilan: Jumlah'}
                    </button>

                    <button
                      type="button"
                      onClick={openCreateGroupModal}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-[11px] font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-100/70 whitespace-nowrap"
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>+ Grup Dokumen</span>
                    </button>
                  </div>
                </div>

                {/* MATRIX SHAPE (TREE / HEATMAP / BARS / DOTS) & CUSTOM COLOR BAR */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-[#FBFBF9] dark:bg-slate-950 border border-stone-200 dark:border-slate-800 px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-slate-500">Bentuk Matriks:</span>
                    <div className="inline-flex flex-wrap rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
                      {[
                        { id: 'heatmap' as const, label: 'Heatmap Warna' },
                        { id: 'bars' as const, label: 'Bar Sel' },
                        { id: 'dots' as const, label: 'Bubble / Dot' },
                        { id: 'tree_grouped' as const, label: 'Susunan Tree (Induk→Sub)' },
                      ].map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setMatrixCellStyle(st.id)}
                          className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                            matrixCellStyle === st.id
                              ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-500">Warna Matriks:</span>
                    {CODE_PALETTE.slice(0, 6).map((col) => (
                      <button
                        key={col}
                        type="button"
                        onClick={() => setMatrixCustomColor(col)}
                        style={{ backgroundColor: col }}
                        aria-label={`Warna matriks ${col}`}
                        className={`w-4 h-4 rounded-xs ${
                          matrixCustomColor.toLowerCase() === col.toLowerCase()
                            ? 'ring-2 ring-offset-1 ring-slate-900 dark:ring-white'
                            : 'opacity-75 hover:opacity-100'
                        }`}
                      />
                    ))}
                    <input
                      type="color"
                      value={matrixCustomColor}
                      onChange={(e) => setMatrixCustomColor(e.target.value)}
                      aria-label="Pilih warna kustom matriks"
                      className="w-6 h-5 rounded border border-stone-300 dark:border-slate-700 p-0 bg-transparent cursor-pointer"
                    />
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
                          const rgbMatrix = hexToRgbTuple(matrixCustomColor);
                          const displayOrder =
                            matrixCellStyle === 'tree_grouped'
                              ? hierarchicalCodes.treeOrder.map((t) => ({
                                  origIdx: coOccurrence.codes.findIndex((c) => c.id === t.code.id),
                                  depth: t.depth,
                                }))
                              : coOccurrence.codes.map((_, i) => ({ origIdx: i, depth: 0 }));

                          return (
                            <table className="w-full text-xs border-collapse">
                              <thead>
                                <tr className="bg-stone-50 dark:bg-slate-950 border-b border-stone-200 dark:border-slate-800">
                                  <th className="p-2.5 text-left font-bold text-slate-700 dark:text-slate-200 sticky left-0 bg-stone-50 dark:bg-slate-950 z-10 min-w-40">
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
                                {displayOrder.map(({ origIdx: i, depth }) => {
                                  if (i < 0) return null;
                                  const rc = coOccurrence.codes[i];
                                  return (
                                    <tr key={rc.id}>
                                      <td className="p-2.5 font-semibold text-slate-800 dark:text-slate-100 sticky left-0 bg-white dark:bg-slate-900 border-r border-stone-100 dark:border-slate-800">
                                        <div
                                          style={{ paddingLeft: `${depth * 14}px` }}
                                          className="flex items-center gap-1.5"
                                        >
                                          {depth > 0 && (
                                            <span className="font-mono text-[10px] text-slate-400">└</span>
                                          )}
                                          <input
                                            type="color"
                                            value={rc.color}
                                            onChange={(e) => handleUpdateCodeColor(rc.id, e.target.value)}
                                            aria-label={`Warna baris matriks ${rc.name}`}
                                            className="w-3.5 h-3.5 rounded border-0 p-0 bg-transparent cursor-pointer shrink-0"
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
                                        const ratio = !isDiag && val > 0 ? Math.max(0.16, val / maxOffDiag) : 0;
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
                                              !isDiag && val > 0 && (matrixCellStyle === 'heatmap' || matrixCellStyle === 'tree_grouped')
                                                ? {
                                                    backgroundColor: `rgba(${rgbMatrix}, ${(ratio * 0.36).toFixed(2)})`,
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
                                                      ? 'font-bold text-slate-900 dark:text-slate-100'
                                                      : 'text-slate-400 hover:bg-stone-50 dark:hover:bg-slate-800/30'
                                                  } ${
                                                    isSelectedPair
                                                      ? 'ring-2 ring-inset ring-amber-500 bg-amber-50/40 dark:bg-amber-950/30'
                                                      : ''
                                                  }`
                                            }`}
                                          >
                                            {isDiag ? (
                                              `[${val}]`
                                            ) : matrixCellStyle === 'bars' ? (
                                              <div className="flex flex-col items-center gap-0.5">
                                                <span className="text-[10px]">{displayVal}</span>
                                                <div className="w-14 h-1.5 rounded-full bg-stone-200 dark:bg-slate-800 overflow-hidden">
                                                  <div
                                                    className="h-full rounded-full"
                                                    style={{
                                                      width: `${Math.round(ratio * 100)}%`,
                                                      backgroundColor: matrixCustomColor,
                                                    }}
                                                  />
                                                </div>
                                              </div>
                                            ) : matrixCellStyle === 'dots' ? (
                                              val > 0 ? (
                                                <span
                                                  style={{
                                                    backgroundColor: matrixCustomColor,
                                                    transform: `scale(${(0.8 + ratio * 0.4).toFixed(2)})`,
                                                  }}
                                                  className="inline-flex items-center justify-center min-w-6 h-6 px-1.5 rounded-full text-[10px] font-bold text-white"
                                                >
                                                  {displayVal}
                                                </span>
                                              ) : (
                                                <span className="text-slate-300 dark:text-slate-700">·</span>
                                              )
                                            ) : (
                                              displayVal
                                            )}
                                          </td>
                                        );
                                      })}
                                    </tr>
                                  );
                                })}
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
                        Belum ada Grup Dokumen / Case Classification. Buat grup (misalnya <strong>Laki-laki</strong> &amp; <strong>Perempuan</strong>) atau biarkan AI mengelompokkan otomatis untuk membandingkan distribusi tema antar-kasus.
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {qualitative.documents.length > 0 && (
                          <button
                            type="button"
                            disabled={aiLoading}
                            onClick={() => {
                              setShowAiDrawer(true);
                              void callGeminiQualitative('classify_cases');
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Auto Klasifikasi Kasus (AI)</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={openCreateGroupModal}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#115E59]"
                        >
                          <Users className="w-3.5 h-3.5" />
                          <span>Buat Grup Dokumen Sekarang</span>
                        </button>
                      </div>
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
                          {(() => {
                            const rgbMatrix = hexToRgbTuple(matrixCustomColor);
                            const orderedRows =
                              matrixCellStyle === 'tree_grouped'
                                ? hierarchicalCodes.treeOrder
                                    .map((t) => ({
                                      row: groupMatrix.rows.find((r) => r.code.id === t.code.id),
                                      depth: t.depth,
                                    }))
                                    .filter((x): x is { row: (typeof groupMatrix.rows)[number]; depth: number } => Boolean(x.row))
                                : groupMatrix.rows.map((row) => ({ row, depth: 0 }));

                            return orderedRows.map(({ row, depth }) => {
                              const maxRow = Math.max(1, ...row.countsByGroup);
                              return (
                                <tr key={row.code.id}>
                                  <td className="p-2.5 font-semibold text-slate-800 dark:text-slate-100 sticky left-0 bg-white dark:bg-slate-900 border-r border-stone-100 dark:border-slate-800">
                                    <div
                                      style={{ paddingLeft: `${depth * 14}px` }}
                                      className="flex items-center gap-1.5"
                                    >
                                      {depth > 0 && (
                                        <span className="font-mono text-[10px] text-slate-400">└</span>
                                      )}
                                      <input
                                        type="color"
                                        value={row.code.color}
                                        onChange={(e) => handleUpdateCodeColor(row.code.id, e.target.value)}
                                        aria-label={`Warna ${row.code.name}`}
                                        className="w-3.5 h-3.5 rounded border-0 p-0 bg-transparent cursor-pointer shrink-0"
                                      />
                                      <span>{row.code.name}</span>
                                    </div>
                                  </td>
                                  {row.countsByGroup.map((cnt, gIdx) => {
                                    const pct = row.rowPctsByGroup[gIdx];
                                    const ratio = cnt > 0 ? Math.max(0.18, cnt / maxRow) : 0;
                                    const textVal = matrixShowPct ? `${pct}%` : `${cnt} (${pct}%)`;
                                    return (
                                      <td
                                        key={groupMatrix.groups[gIdx].id}
                                        style={
                                          cnt > 0 && (matrixCellStyle === 'heatmap' || matrixCellStyle === 'tree_grouped')
                                            ? {
                                                backgroundColor: `rgba(${rgbMatrix}, ${(ratio * 0.34).toFixed(2)})`,
                                              }
                                            : undefined
                                        }
                                        className={`p-2.5 text-center font-mono tabular-nums ${
                                          cnt > 0
                                            ? 'font-bold text-slate-900 dark:text-white'
                                            : 'text-slate-400'
                                        }`}
                                      >
                                        {matrixCellStyle === 'bars' ? (
                                          <div className="flex flex-col items-center gap-0.5">
                                            <span className="text-[10px]">{textVal}</span>
                                            <div className="w-16 h-1.5 rounded-full bg-stone-200 dark:bg-slate-800 overflow-hidden">
                                              <div
                                                className="h-full rounded-full"
                                                style={{
                                                  width: `${Math.round(ratio * 100)}%`,
                                                  backgroundColor: matrixCustomColor,
                                                }}
                                              />
                                            </div>
                                          </div>
                                        ) : matrixCellStyle === 'dots' ? (
                                          cnt > 0 ? (
                                            <span
                                              style={{ backgroundColor: matrixCustomColor }}
                                              className="inline-flex items-center justify-center px-2 py-0.5 rounded-full text-[10px] font-bold text-white"
                                            >
                                              {textVal}
                                            </span>
                                          ) : (
                                            textVal
                                          )
                                        ) : (
                                          textVal
                                        )}
                                      </td>
                                    );
                                  })}
                                  <td
                                    style={{ color: matrixCustomColor }}
                                    className="p-2.5 text-right font-mono tabular-nums font-bold"
                                  >
                                    {row.total}
                                  </td>
                                </tr>
                              );
                            });
                          })()}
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
                            <th className="p-2.5 text-left font-bold sticky left-0 bg-stone-50 dark:bg-slate-950 min-w-40">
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
                          {(() => {
                            const rgbMatrix = hexToRgbTuple(matrixCustomColor);
                            const orderedRows =
                              matrixCellStyle === 'tree_grouped'
                                ? hierarchicalCodes.treeOrder
                                    .map((t) => ({
                                      row: docMatrix.rows.find((r) => r.code.id === t.code.id),
                                      depth: t.depth,
                                    }))
                                    .filter((x): x is { row: (typeof docMatrix.rows)[number]; depth: number } => Boolean(x.row))
                                : docMatrix.rows.map((row) => ({ row, depth: 0 }));

                            return orderedRows.map(({ row, depth }) => {
                              const maxRow = Math.max(1, ...row.countsByDoc);
                              return (
                                <tr key={row.code.id}>
                                  <td className="p-2.5 font-semibold sticky left-0 bg-white dark:bg-slate-900 border-r border-stone-100 dark:border-slate-800">
                                    <div
                                      style={{ paddingLeft: `${depth * 14}px` }}
                                      className="flex items-center gap-1.5"
                                    >
                                      {depth > 0 && (
                                        <span className="font-mono text-[10px] text-slate-400">└</span>
                                      )}
                                      <input
                                        type="color"
                                        value={row.code.color}
                                        onChange={(e) => handleUpdateCodeColor(row.code.id, e.target.value)}
                                        aria-label={`Warna ${row.code.name}`}
                                        className="w-3.5 h-3.5 rounded border-0 p-0 bg-transparent cursor-pointer shrink-0"
                                      />
                                      <span>{row.code.name}</span>
                                    </div>
                                  </td>
                                  {row.countsByDoc.map((cnt, dIdx) => {
                                    const doc = docMatrix.documents[dIdx];
                                    const pct =
                                      row.total > 0 ? Math.round((cnt / row.total) * 100) : 0;
                                    const ratio = cnt > 0 ? Math.max(0.18, cnt / maxRow) : 0;
                                    const dispVal = matrixShowPct ? `${pct}%` : cnt;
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
                                          cnt > 0 && (matrixCellStyle === 'heatmap' || matrixCellStyle === 'tree_grouped')
                                            ? { backgroundColor: `rgba(${rgbMatrix}, ${(ratio * 0.32).toFixed(2)})` }
                                            : undefined
                                        }
                                        className={`p-2 text-center font-mono tabular-nums ${
                                          cnt > 0
                                            ? 'font-bold text-slate-900 dark:text-white cursor-pointer hover:underline'
                                            : 'text-slate-400'
                                        }`}
                                      >
                                        {matrixCellStyle === 'bars' ? (
                                          <div className="flex flex-col items-center gap-0.5">
                                            <span className="text-[10px]">{dispVal}</span>
                                            <div className="w-14 h-1.5 rounded-full bg-stone-200 dark:bg-slate-800 overflow-hidden">
                                              <div
                                                className="h-full rounded-full"
                                                style={{
                                                  width: `${Math.round(ratio * 100)}%`,
                                                  backgroundColor: matrixCustomColor,
                                                }}
                                              />
                                            </div>
                                          </div>
                                        ) : matrixCellStyle === 'dots' ? (
                                          cnt > 0 ? (
                                            <span
                                              style={{ backgroundColor: matrixCustomColor }}
                                              className="inline-flex items-center justify-center min-w-6 h-6 px-1.5 rounded-full text-[10px] font-bold text-white"
                                            >
                                              {dispVal}
                                            </span>
                                          ) : (
                                            '·'
                                          )
                                        ) : (
                                          dispVal
                                        )}
                                      </td>
                                    );
                                  })}
                                  <td
                                    style={{ color: matrixCustomColor }}
                                    className="p-2.5 text-right font-mono tabular-nums font-bold"
                                  >
                                    {row.total}
                                  </td>
                                </tr>
                              );
                            });
                          })()}
                        </tbody>
                      </table>
                    </div>
                  )
                )}
              </div>

              {/* INTERACTIVE CHART BUILDER (CHOOSE CHART TYPE & METRIC) */}
              <div
                data-testid="qualitative-chart-builder"
                className="rounded-2xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 dark:border-slate-800 pb-3">
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <BarChart3 className="w-4 h-4 text-[#0F766E]" />
                      <span>{lang === 'id' ? 'Visualisasi Chart Kualitatif' : 'Qualitative Chart Builder'}</span>
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Pilih jenis chart dan sumber data yang ingin Anda tampilkan untuk laporan atau presentasi.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex flex-wrap rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-950 p-0.5 text-xs">
                      {[
                        { id: 'bar_h' as const, label: 'Batang Horizontal' },
                        { id: 'bar_v' as const, label: 'Kolom Vertikal' },
                        { id: 'donut' as const, label: 'Donut Proporsi' },
                        { id: 'group_compare' as const, label: 'Perbandingan Grup' },
                      ].map((ct) => (
                        <button
                          key={ct.id}
                          type="button"
                          onClick={() => setChartType(ct.id)}
                          className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                            chartType === ct.id
                              ? 'bg-[#0F766E] text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                          }`}
                        >
                          {ct.label}
                        </button>
                      ))}
                    </div>

                    {chartType !== 'group_compare' && (
                      <select
                        value={chartMetric}
                        onChange={(e) =>
                          setChartMetric(e.target.value as 'code_freq' | 'doc_quotes' | 'word_top')
                        }
                        aria-label="Pilih sumber data chart"
                        className="rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium"
                      >
                        <option value="code_freq">Data: Frekuensi Code</option>
                        <option value="doc_quotes">Data: Kutipan per Dokumen</option>
                        <option value="word_top">Data: Top 12 Kata</option>
                      </select>
                    )}
                  </div>
                </div>

                {(() => {
                  if (chartType === 'group_compare') {
                    const useGroups = documentGroups.length > 0;
                    const series = useGroups
                      ? documentGroups.map((g) => ({
                          id: g.id,
                          label: g.name,
                          color: g.color,
                          docIds: new Set(g.documentIds),
                        }))
                      : qualitative.documents.slice(0, 5).map((d, i) => ({
                          id: d.id,
                          label: d.title,
                          color: CODE_PALETTE[i % CODE_PALETTE.length],
                          docIds: new Set([d.id]),
                        }));

                    const topCodes = codeFreqs.slice(0, 8).map((f) => f.code);
                    if (topCodes.length === 0 || series.length === 0) {
                      return (
                        <p className="text-xs text-slate-400 py-8 text-center">
                          Tambahkan kode dan dokumen/grup terlebih dahulu untuk melihat chart perbandingan.
                        </p>
                      );
                    }

                    const rows = topCodes.map((code) => {
                      const vals = series.map((s) =>
                        qualitative.quotations.filter(
                          (q) => q.codeIds.includes(code.id) && s.docIds.has(q.documentId)
                        ).length
                      );
                      return { code, vals, sum: vals.reduce((a, b) => a + b, 0) };
                    });
                    const maxCell = Math.max(1, ...rows.flatMap((r) => r.vals));

                    return (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-3 text-xs">
                          <span className="text-slate-500">
                            {useGroups ? 'Kelompok Dokumen:' : 'Perbandingan Dokumen (Top 5):'}
                          </span>
                          {series.map((s) => (
                            <span key={s.id} className="inline-flex items-center gap-1.5 font-medium">
                              <span
                                className="w-2.5 h-2.5 rounded-xs"
                                style={{ backgroundColor: s.color }}
                              />
                              <span className="truncate max-w-40">{s.label}</span>
                            </span>
                          ))}
                        </div>
                        <div className="space-y-3">
                          {rows.map((r) => (
                            <div key={r.code.id} className="space-y-1 text-xs">
                              <div className="flex items-center justify-between">
                                <span className="font-semibold text-slate-800 dark:text-slate-100">
                                  {r.code.name}
                                </span>
                                <span className="font-mono tabular-nums text-slate-500">
                                  Total: {r.sum}
                                </span>
                              </div>
                              <div className="space-y-1 pl-2 border-l-2 border-stone-200 dark:border-slate-700">
                                {series.map((s, sIdx) => {
                                  const v = r.vals[sIdx];
                                  return (
                                    <div key={s.id} className="flex items-center gap-2">
                                      <span className="w-28 truncate text-[11px] text-slate-500">
                                        {s.label}
                                      </span>
                                      <div className="flex-1 h-2.5 rounded-full bg-stone-100 dark:bg-slate-800 overflow-hidden">
                                        <div
                                          className="h-full rounded-full transition-all"
                                          style={{
                                            width: `${(v / maxCell) * 100}%`,
                                            backgroundColor: s.color,
                                          }}
                                        />
                                      </div>
                                      <span className="w-8 text-right font-mono text-[11px] tabular-nums font-semibold">
                                        {v}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  }

                  const chartItems: { id: string; label: string; value: number; color: string }[] =
                    chartMetric === 'code_freq'
                      ? codeFreqs.slice(0, 12).map(({ code, count }) => ({
                          id: code.id,
                          label: code.name,
                          value: count,
                          color: code.color,
                        }))
                      : chartMetric === 'doc_quotes'
                        ? qualitative.documents.slice(0, 12).map((d, idx) => ({
                            id: d.id,
                            label: d.title,
                            value: qualitative.quotations.filter((q) => q.documentId === d.id).length,
                            color: CODE_PALETTE[idx % CODE_PALETTE.length],
                          }))
                        : computeWordFrequencies(qualitative, 12).map((w, idx) => ({
                            id: w.word,
                            label: w.word,
                            value: w.count,
                            color: CODE_PALETTE[idx % CODE_PALETTE.length],
                          }));

                  if (chartItems.length === 0) {
                    return (
                      <p className="text-xs text-slate-400 py-8 text-center">
                        Belum ada data yang cukup untuk divisualisasikan pada chart ini.
                      </p>
                    );
                  }

                  const maxVal = Math.max(1, ...chartItems.map((i) => i.value));
                  const totalVal = Math.max(1, chartItems.reduce((acc, i) => acc + i.value, 0));

                  if (chartType === 'bar_h') {
                    return (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2.5">
                        {chartItems.map((item) => {
                          const pct = Math.round((item.value / totalVal) * 100);
                          return (
                            <div key={item.id} className="space-y-1 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium truncate text-slate-800 dark:text-slate-100">
                                  {item.label}
                                </span>
                                <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                                  {item.value} ({pct}%)
                                </span>
                              </div>
                              <div className="h-2.5 rounded-full bg-stone-100 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full rounded-full transition-all"
                                  style={{
                                    width: `${(item.value / maxVal) * 100}%`,
                                    backgroundColor: item.color,
                                  }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  }

                  if (chartType === 'bar_v') {
                    const svgW = Math.max(560, chartItems.length * 64 + 60);
                    const svgH = 260;
                    const plotTop = 26;
                    const plotBottom = 200;
                    const plotH = plotBottom - plotTop;
                    const barW = Math.min(36, Math.max(18, (svgW - 80) / chartItems.length - 18));

                    return (
                      <div className="overflow-x-auto">
                        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full min-w-[520px] h-64">
                          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                            const y = plotBottom - t * plotH;
                            const tickVal = Math.round(maxVal * t);
                            return (
                              <g key={t}>
                                <line
                                  x1="40"
                                  y1={y}
                                  x2={svgW - 16}
                                  y2={y}
                                  className="stroke-stone-200 dark:stroke-slate-800"
                                  strokeDasharray={t === 0 ? undefined : '3 3'}
                                />
                                <text
                                  x="34"
                                  y={y + 3}
                                  textAnchor="end"
                                  fontSize="9"
                                  className="fill-slate-400 font-mono"
                                >
                                  {tickVal}
                                </text>
                              </g>
                            );
                          })}
                          {chartItems.map((item, idx) => {
                            const slotW = (svgW - 60) / chartItems.length;
                            const cx = 46 + idx * slotW + slotW / 2;
                            const h = (item.value / maxVal) * plotH;
                            const y = plotBottom - h;
                            return (
                              <g key={item.id}>
                                <rect
                                  x={cx - barW / 2}
                                  y={y}
                                  width={barW}
                                  height={Math.max(2, h)}
                                  rx="4"
                                  fill={item.color}
                                />
                                <text
                                  x={cx}
                                  y={Math.max(14, y - 5)}
                                  textAnchor="middle"
                                  fontSize="10"
                                  fontWeight="700"
                                  className="fill-slate-700 dark:fill-slate-200 font-mono"
                                >
                                  {item.value}
                                </text>
                                <text
                                  x={cx}
                                  y={plotBottom + 14}
                                  textAnchor="end"
                                  transform={`rotate(-22 ${cx} ${plotBottom + 14})`}
                                  fontSize="9.5"
                                  className="fill-slate-600 dark:fill-slate-300"
                                >
                                  {item.label.length > 13 ? `${item.label.slice(0, 12)}…` : item.label}
                                </text>
                              </g>
                            );
                          })}
                        </svg>
                      </div>
                    );
                  }

                  // Donut Chart
                  const radius = 72;
                  const circumference = 2 * Math.PI * radius;
                  let accLen = 0;

                  return (
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
                      <div className="md:col-span-5 flex justify-center">
                        <svg viewBox="0 0 210 210" className="w-48 h-48">
                          <circle
                            cx="105"
                            cy="105"
                            r={radius}
                            fill="none"
                            strokeWidth="26"
                            className="stroke-stone-100 dark:stroke-slate-800"
                          />
                          {chartItems.map((item) => {
                            const segLen = (item.value / totalVal) * circumference;
                            const offset = -accLen;
                            accLen += segLen;
                            return (
                              <circle
                                key={item.id}
                                cx="105"
                                cy="105"
                                r={radius}
                                fill="none"
                                stroke={item.color}
                                strokeWidth="26"
                                strokeDasharray={`${segLen} ${circumference}`}
                                strokeDashoffset={offset}
                                transform="rotate(-90 105 105)"
                              />
                            );
                          })}
                          <text
                            x="105"
                            y="101"
                            textAnchor="middle"
                            fontSize="20"
                            fontWeight="800"
                            className="fill-slate-900 dark:fill-white font-mono"
                          >
                            {totalVal}
                          </text>
                          <text
                            x="105"
                            y="118"
                            textAnchor="middle"
                            fontSize="10"
                            className="fill-slate-500 dark:fill-slate-400"
                          >
                            Total Kemunculan
                          </text>
                        </svg>
                      </div>
                      <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        {chartItems.map((item) => {
                          const pct = ((item.value / totalVal) * 100).toFixed(1);
                          return (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 dark:border-slate-800 bg-[#FBFBF9] dark:bg-slate-950 px-2.5 py-1.5"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                                  style={{ backgroundColor: item.color }}
                                />
                                <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                                  {item.label}
                                </span>
                              </div>
                              <span className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                                {item.value} ({pct}%)
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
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
                <AiProviderIcon provider={aiProvider} className="w-4 h-4 shrink-0" />
                <span className="font-display text-xs font-bold">
                  Asisten AI · {AI_PROVIDER_META[aiProvider].shortName} (BYOK)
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
              {/* Bring Your Own AI Provider & Key */}
              <AiProviderSelector
                provider={aiProvider}
                apiKey={userGeminiKey}
                onChangeProvider={handleChangeAiProvider}
                onChangeApiKey={handleSaveGeminiKey}
                lang={lang}
              />

              {/* Konteks Jurusan & Jenjang Kuliah untuk Klasifikasi AI */}
              <div className="rounded-lg border border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-950/60 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    <GraduationCap className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
                    <span>Klasifikasi Jurusan &amp; Jenjang</span>
                  </span>
                  <div className="inline-flex rounded border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
                    {(['skripsi', 'tesis', 'disertasi'] as const).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => {
                          setAiDegreeLevel(lvl);
                          syncAcademicProfileToProject(aiStudyProgram, lvl);
                        }}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase transition-colors ${
                          aiDegreeLevel === lvl
                            ? 'bg-[#0F766E] text-white'
                            : 'text-slate-500 dark:text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {lvl === 'skripsi' ? 'S1' : lvl === 'tesis' ? 'S2' : 'S3'}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="text"
                  value={aiStudyProgram}
                  onChange={(e) => setAiStudyProgram(e.target.value)}
                  onBlur={() => syncAcademicProfileToProject(aiStudyProgram, aiDegreeLevel)}
                  placeholder="Jurusan/Prodi (mis. Psikologi, Komunikasi, Kesmas)"
                  className="w-full rounded-md border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px] focus:outline-none focus:border-[#0F766E]"
                />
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
                  disabled={aiLoading || qualitative.documents.length === 0}
                  onClick={() => callGeminiQualitative('classify_cases')}
                  data-testid="ai-classify-cases-drawer-btn"
                  className="w-full py-2 px-3 rounded-lg font-semibold border border-indigo-300 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/25 text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100/70 disabled:opacity-40 text-left flex items-center justify-between"
                >
                  <span>
                    Klasifikasi Kasus &amp; Grup Dokumen ({qualitative.documents.length})
                  </span>
                  <Tags className="w-3.5 h-3.5" />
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
                  disabled={aiLoading || Boolean(mediaImportingName)}
                  onClick={() => mediaInputRef.current?.click()}
                  data-testid="ai-transcribe-media-drawer-btn"
                  className="w-full py-2 px-3 rounded-lg font-semibold border border-teal-300 dark:border-teal-800 bg-teal-50/50 dark:bg-teal-950/25 text-[#0F766E] dark:text-teal-300 hover:bg-teal-100/60 disabled:opacity-40 text-left flex items-center justify-between gap-2"
                >
                  <div>
                    <div>Transkrip Audio / Video dengan AI</div>
                    <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                      MP3, WAV, M4A, MP4, MOV → Teks berlabel [MM:SS] ({aiProvider === 'openai' ? 'OpenAI Whisper' : 'Gemini AI'})
                    </div>
                  </div>
                  <Mic className="w-3.5 h-3.5 shrink-0" />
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

              {mediaImportingName && (
                <div className="p-3 rounded-lg bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 space-y-1.5 text-[11px] font-semibold text-[#0F766E] dark:text-teal-300">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span className="truncate">
                        Mentranskrip media AI: {mediaImportingName}...
                      </span>
                    </div>
                    {aiRetryStatus?.active && (
                      <button
                        type="button"
                        onClick={() => abortActiveAiRetries()}
                        className="px-2 py-0.5 rounded bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-300 text-[10px] font-semibold hover:bg-red-200 shrink-0"
                      >
                        Hentikan
                      </button>
                    )}
                  </div>
                  {aiRetryStatus?.active && (
                    <div className="text-[10px] font-medium text-amber-700 dark:text-amber-300">
                      Server sibuk — auto-reload percobaan ke-{aiRetryStatus.attempt} (jeda {(aiRetryStatus.waitMs / 1000).toFixed(1)} dtk)...
                    </div>
                  )}
                </div>
              )}

              {aiLoading && (
                <div
                  data-testid="qual-ai-progress"
                  className="p-3 rounded-lg bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#0F766E] dark:text-teal-300">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-[#0F766E] animate-pulse shrink-0" />
                      <span className="truncate">
                        {aiBatchProgress || 'Menghubungi Gemini untuk memproses analisis...'}
                      </span>
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono tabular-nums">
                        {aiProgressPct > 0 ? `${aiProgressPct}%` : '...'}
                      </span>
                      <button
                        type="button"
                        onClick={() => abortActiveAiRetries()}
                        className="px-2 py-0.5 rounded bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-300 text-[10px] font-semibold hover:bg-red-200"
                      >
                        Hentikan
                      </button>
                    </div>
                  </div>
                  {aiRetryStatus?.active && (
                    <div className="text-[10px] font-medium text-amber-700 dark:text-amber-300">
                      Server {AI_PROVIDER_META[aiRetryStatus.provider].shortName} sibuk — auto-reload percobaan ke-{aiRetryStatus.attempt} dalam {(aiRetryStatus.waitMs / 1000).toFixed(1)} dtk...
                    </div>
                  )}
                  <div className="h-1.5 w-full rounded-full bg-teal-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#0F766E] transition-all duration-300"
                      style={{ width: `${Math.max(12, aiProgressPct || 35)}%` }}
                    />
                  </div>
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

            <AiProviderSelector
              provider={aiProvider}
              apiKey={userGeminiKey}
              onChangeProvider={handleChangeAiProvider}
              onChangeApiKey={handleSaveGeminiKey}
              compact
              lang={lang}
            />

            <div className="space-y-3 text-xs">
              <div className="rounded-lg border border-teal-200/80 dark:border-teal-900/70 bg-teal-50/40 dark:bg-teal-950/20 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="ai-codebook-prodi-input"
                    className="inline-flex items-center gap-1.5 font-bold text-[#0F766E] dark:text-teal-300"
                  >
                    <GraduationCap className="w-3.5 h-3.5" />
                    <span>Jurusan / Program Studi &amp; Jenjang Kuliah</span>
                  </label>
                  <div className="inline-flex rounded-md border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-0.5">
                    {(
                      [
                        { id: 'skripsi', label: 'S1 · Skripsi' },
                        { id: 'tesis', label: 'S2 · Tesis' },
                        { id: 'disertasi', label: 'S3 · Disertasi' },
                      ] as const
                    ).map((lvl) => (
                      <button
                        key={lvl.id}
                        type="button"
                        data-testid={`ai-codebook-degree-${lvl.id}`}
                        onClick={() => {
                          setAiDegreeLevel(lvl.id);
                          syncAcademicProfileToProject(aiStudyProgram, lvl.id);
                        }}
                        className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
                          aiDegreeLevel === lvl.id
                            ? 'bg-[#0F766E] text-white'
                            : 'text-slate-600 dark:text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {lvl.label}
                      </button>
                    ))}
                  </div>
                </div>

                <input
                  id="ai-codebook-prodi-input"
                  data-testid="ai-codebook-prodi-input"
                  type="text"
                  value={aiStudyProgram}
                  onChange={(e) => setAiStudyProgram(e.target.value)}
                  onBlur={() => syncAcademicProfileToProject(aiStudyProgram, aiDegreeLevel)}
                  placeholder="Contoh: Psikologi, Ilmu Komunikasi, Kesehatan Masyarakat, Pendidikan, Manajemen..."
                  className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Pilih cepat:</span>
                  {['Psikologi', 'Ilmu Komunikasi', 'Kesehatan Masyarakat', 'Pendidikan', 'Manajemen'].map(
                    (prodi) => {
                      const active = aiStudyProgram.trim().toLowerCase() === prodi.toLowerCase();
                      return (
                        <button
                          key={prodi}
                          type="button"
                          onClick={() => {
                            setAiStudyProgram(prodi);
                            syncAcademicProfileToProject(prodi, aiDegreeLevel);
                          }}
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'border-[#0F766E] bg-[#0F766E] text-white'
                              : 'border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-teal-400'
                          }`}
                        >
                          {prodi}
                        </button>
                      );
                    }
                  )}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  AI akan mengklasifikasikan konstruk, istilah teori, dan tema codebook sesuai bidang ilmu &amp; kedalaman jenjang yang dipilih (mis. <em>Psikologi</em> mengelompokkan aspek afektif, kognitif, koping, efikasi, dan perilaku).
                </p>
              </div>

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

              {aiLoading && (
                <div className="p-2.5 rounded-lg bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#0F766E] dark:text-teal-300">
                    <span className="truncate">{aiBatchProgress || 'Menyusun Codebook bersama Gemini AI...'}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono tabular-nums">
                        {aiProgressPct > 0 ? `${aiProgressPct}%` : '...'}
                      </span>
                      <button
                        type="button"
                        onClick={() => abortActiveAiRetries()}
                        className="px-2 py-0.5 rounded bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-300 text-[10px] font-semibold hover:bg-red-200"
                      >
                        Hentikan
                      </button>
                    </div>
                  </div>
                  {aiRetryStatus?.active && (
                    <div className="text-[10px] font-medium text-amber-700 dark:text-amber-300">
                      Server {AI_PROVIDER_META[aiRetryStatus.provider].shortName} sibuk — auto-reload percobaan ke-{aiRetryStatus.attempt} dalam {(aiRetryStatus.waitMs / 1000).toFixed(1)} dtk...
                    </div>
                  )}
                  <div className="h-1.5 w-full rounded-full bg-teal-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#0F766E] transition-all duration-300"
                      style={{ width: `${Math.max(20, aiProgressPct || 40)}%` }}
                    />
                  </div>
                </div>
              )}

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
                    (!aiStudyTitle.trim() &&
                      !aiStudyProgram.trim() &&
                      aiKeywords.length === 0 &&
                      !aiKeywordInput.trim())
                  }
                  onClick={() => {
                    syncAcademicProfileToProject(aiStudyProgram, aiDegreeLevel);
                    void callGeminiQualitative('generate_codebook');
                  }}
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

      {/* DOCUMENT GROUP & CASE CLASSIFICATION MANAGER MODAL */}
      {showGroupModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Kelola Grup Dokumen dan Klasifikasi Kasus"
            data-testid="doc-group-modal"
            className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#0F766E]" />
                <h3 className="font-display text-base font-bold">
                  {editingGroupId
                    ? 'Edit Grup / Klasifikasi Kasus'
                    : 'Grup Dokumen & Case Classification'}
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

            {!editingGroupId && qualitative.documents.length > 0 && (
              <div className="rounded-lg border border-teal-200 dark:border-teal-800 bg-teal-50/60 dark:bg-teal-950/25 p-3 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-[11px] text-slate-700 dark:text-slate-200 leading-relaxed">
                    <span className="font-bold text-[#0F766E] dark:text-teal-300 block">
                      Otomatisasi Case Classification &amp; Grup (AI)
                    </span>
                    Biarkan AI membaca seluruh dokumen lalu mengelompokkan kategori kasus &amp; atribut narasumber secara otomatis.
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={aiLoading}
                    data-testid="modal-ai-classify-cases-btn"
                    onClick={() => {
                      setShowGroupModal(false);
                      setShowAiDrawer(true);
                      void callGeminiQualitative('classify_cases');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] text-white text-[11px] font-semibold hover:bg-[#115E59] disabled:opacity-40"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Klasifikasikan Otomatis (AI)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleLocalQuickClassifyCases();
                      setShowGroupModal(false);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium hover:bg-stone-100 dark:hover:bg-slate-800"
                  >
                    <span>Ekstrak Lokal Cepat</span>
                  </button>
                  {(documentGroups.length > 0 ||
                    qualitative.documents.some((d) => Boolean(d.attributes.caseClassification))) && (
                    <button
                      type="button"
                      onClick={() => {
                        handleClearAllCaseClassificationsAndGroups(true);
                        setShowGroupModal(false);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium text-red-600 hover:underline ml-auto"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Hapus Semua Klasifikasi</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {!editingGroupId && documentGroups.length > 0 && (
              <div className="space-y-1.5 text-xs">
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Grup &amp; Klasifikasi Tersimpan ({documentGroups.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {documentGroups.map((grp) => (
                    <div
                      key={grp.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-stone-200 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 text-[11px]"
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: grp.color }}
                      />
                      <button
                        type="button"
                        onClick={() => openEditGroupModal(grp)}
                        className="font-medium hover:underline"
                      >
                        {grp.name} ({grp.documentIds.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteDocumentGroup(grp.id)}
                        aria-label={`Hapus grup ${grp.name}`}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleSaveDocumentGroup} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-medium mb-1">Nama Grup / Kasus</label>
                  <input
                    type="text"
                    required
                    value={groupNameInput}
                    onChange={(e) => setGroupNameInput(e.target.value)}
                    placeholder="Contoh: Laki-laki, Perempuan, Kader..."
                    className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">
                    Kategori Klasifikasi (Opsional)
                  </label>
                  <input
                    type="text"
                    value={groupClassificationInput}
                    onChange={(e) => setGroupClassificationInput(e.target.value)}
                    placeholder="Mis. Jenis Kelamin, Peran, Jenjang"
                    className="w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-[#FBFBF9] dark:bg-slate-950 px-3 py-2"
                  />
                </div>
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
