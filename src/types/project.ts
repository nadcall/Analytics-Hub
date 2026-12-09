export type VariableType = 'numeric' | 'string' | 'date';
export type MeasureLevel = 'nominal' | 'ordinal' | 'scale';
export type VariableAlign = 'left' | 'center' | 'right';
export type VariableRole = 'input' | 'target' | 'both' | 'none';

export type ValueLabelMap = Record<string, string>;

export interface VariableMeta {
  id: string;
  name: string;
  type: VariableType;
  width: number;
  decimals: number;
  label: string;
  valueLabels: ValueLabelMap;
  missingValues: (string | number)[];
  columns: number;
  align: VariableAlign;
  measure: MeasureLevel;
  role: VariableRole;
}

export type CellValue = string | number | null;
export type DataRow = Record<string, CellValue>;

export type ProjectType = 'quantitative' | 'qualitative' | 'mixed';

// ============================================================================
// QUALITATIVE (ATLAS.ti / NVivo) TYPES
// ============================================================================

export interface QualDocument {
  id: string;
  title: string;
  sourceType:
    | 'interview'
    | 'txt'
    | 'docx'
    | 'pdf'
    | 'audio'
    | 'video'
    | 'evernote'
    | 'mendeley'
    | 'zotero';
  content: string;
  pdfBase64?: string;
  mediaMimeType?: string;
  mediaFileName?: string;
  pageCount?: number;
  pageTexts?: string[];
  createdAt: string;
  attributes: {
    caseClassification?: string;
    participant?: string;
    role?: string;
    location?: string;
    interviewDate?: string;
    [key: string]: string | undefined;
  };
}

export interface QualCode {
  id: string;
  name: string;
  color: string;
  parentId?: string | null;
  definition?: string;
}

export interface QualQuotation {
  id: string;
  documentId: string;
  startOffset: number;
  endOffset: number;
  exactText: string;
  pageNumber?: number;
  codeIds: string[];
  comment?: string;
  createdAt: string;
}

export interface QualMemo {
  id: string;
  title: string;
  content: string;
  linkedDocIds: string[];
  linkedCodeIds: string[];
  linkedQuotationIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface QualDocumentGroup {
  id: string;
  name: string;
  color: string;
  classificationName?: string;
  description?: string;
  documentIds: string[];
}

export type QualRelationType =
  | 'associated_with'
  | 'causes'
  | 'influences'
  | 'mitigates'
  | 'is_part_of'
  | 'contradicts'
  | 'supports';

export interface QualCodeRelation {
  id: string;
  sourceCodeId: string;
  targetCodeId: string;
  relation: QualRelationType;
  reason?: string;
  strength?: 'high' | 'medium' | 'low';
}

export interface QualitativeWorkspaceData {
  documents: QualDocument[];
  documentGroups?: QualDocumentGroup[];
  codes: QualCode[];
  quotations: QualQuotation[];
  memos: QualMemo[];
  relations: QualCodeRelation[];
  nodePositions?: Record<string, { x: number; y: number }>;
  studyProgram?: string;
  degreeLevel?: 'skripsi' | 'tesis' | 'disertasi';
  researchAspects?: string[];
}

// ============================================================================
// SAVED ANALYSES & PROJECT CONTAINER
// ============================================================================

export interface SavedAnalysisRecord {
  id: string;
  title: string;
  testType: string;
  createdAt: string;
  summaryText: string;
  tables: {
    title: string;
    headers: string[];
    rows: (string | number)[][];
    note?: string;
  }[];
  interpretationId: string;
  interpretationEn: string;
  syntax: {
    r: string;
    python: string;
    stata: string;
  };
}

export interface NadManifest {
  formatVersion: string;
  app: 'AnalyticsHub';
  brand: 'nothink by nad' | 'nothing. by nad';
  projectId: string;
  projectType: ProjectType;
  name: string;
  description: string;
  author: string;
  createdAt: string;
  updatedAt: string;
  encrypted: boolean;
  migrationsApplied?: string[];
}

export interface ReportDocument {
  id: string;
  title: string;
  contentMarkdown: string;
  updatedAt: string;
  generatedBy?: 'local_template' | 'gemini_ai';
}

export interface NadProject {
  manifest: NadManifest;
  variables: VariableMeta[];
  rows: DataRow[];
  activeFilter?: string;
  analyses: SavedAnalysisRecord[];
  qualitative: QualitativeWorkspaceData;
  scripts: {
    id: string;
    name: string;
    language: 'r' | 'python' | 'stata';
    content: string;
  }[];
  reports: ReportDocument[];
}

export type WorkspaceModule = 'data' | 'stats' | 'console' | 'qualitative' | 'report';
export type InterfaceStyle = 'unified' | 'spss' | 'jasp' | 'stata' | 'r';
export type Language = 'id' | 'en';
export type ThemeMode = 'light' | 'dark';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  institution: string;
  authProvider: 'local' | 'clerk' | 'supabase';
  createdAt: string;
}

export interface ProjectSummary {
  projectId: string;
  projectType: ProjectType;
  name: string;
  description: string;
  author: string;
  rowCount: number;
  varCount: number;
  docCount: number;
  updatedAt: string;
  byteSize: number;
  encrypted: boolean;
}
