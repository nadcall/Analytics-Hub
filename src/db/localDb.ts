import Dexie, { Table } from 'dexie';
import { NadProject, ProjectSummary, UserProfile } from '../types/project';

interface StoredUser extends UserProfile {
  passwordHash: string;
  salt: string;
}

interface StoredSession {
  key: 'active';
  user: UserProfile;
}

interface StoredProject {
  projectId: string;
  projectType: 'quantitative' | 'qualitative' | 'mixed';
  name: string;
  description: string;
  author: string;
  rowCount: number;
  varCount: number;
  docCount: number;
  updatedAt: string;
  byteSize: number;
  encrypted: boolean;
  projectJson: string;
}

interface StoredFileHandle {
  projectId: string;
  handle: FileSystemFileHandle;
  fileName: string;
}

class AnalyticsHubDatabase extends Dexie {
  users!: Table<StoredUser, string>;
  sessions!: Table<StoredSession, string>;
  projects!: Table<StoredProject, string>;
  fileHandles!: Table<StoredFileHandle, string>;

  constructor() {
    super('AnalyticsHubLocalDB');
    this.version(1).stores({
      users: 'id, &email',
      sessions: 'key',
      projects: 'projectId, updatedAt, name',
      fileHandles: 'projectId',
    });
  }
}

export const db = new AnalyticsHubDatabase();

async function hashPassword(password: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function registerLocalUser(params: {
  name: string;
  email: string;
  institution: string;
  password: string;
}): Promise<UserProfile> {
  const email = params.email.trim().toLowerCase();
  const existing = await db.users.where('email').equals(email).first();
  if (existing) {
    throw new Error('Email sudah terdaftar. Silakan masuk dengan akun tersebut.');
  }

  const salt = crypto.randomUUID();
  const passwordHash = await hashPassword(params.password, salt);
  const profile: UserProfile = {
    id: `usr_${crypto.randomUUID().slice(0, 8)}`,
    name: params.name.trim(),
    email,
    institution: params.institution.trim() || 'Peneliti Independen',
    authProvider: 'local',
    createdAt: new Date().toISOString(),
  };

  await db.users.add({ ...profile, passwordHash, salt });
  await db.sessions.put({ key: 'active', user: profile });
  return profile;
}

export async function signInLocalUser(emailRaw: string, password: string): Promise<UserProfile> {
  const email = emailRaw.trim().toLowerCase();
  const record = await db.users.where('email').equals(email).first();
  if (!record) {
    throw new Error('Email belum terdaftar di perangkat ini.');
  }
  const hash = await hashPassword(password, record.salt);
  if (hash !== record.passwordHash) {
    throw new Error('Kata sandi tidak cocok.');
  }
  const profile: UserProfile = {
    id: record.id,
    name: record.name,
    email: record.email,
    institution: record.institution,
    authProvider: record.authProvider,
    createdAt: record.createdAt,
  };
  await db.sessions.put({ key: 'active', user: profile });
  return profile;
}

export async function signInLocalGuest(): Promise<UserProfile> {
  const profile: UserProfile = {
    id: 'local_researcher',
    name: 'Peneliti Lokal',
    email: 'lokal@analyticshub.nad',
    institution: 'Ruang Riset Pribadi',
    authProvider: 'local',
    createdAt: new Date().toISOString(),
  };
  await db.sessions.put({ key: 'active', user: profile });
  return profile;
}

export async function getActiveSession(): Promise<UserProfile | null> {
  const row = await db.sessions.get('active');
  return row?.user ?? null;
}

export async function clearActiveSession(): Promise<void> {
  await db.sessions.delete('active');
}

export async function saveProjectToIndexedDB(project: NadProject): Promise<ProjectSummary> {
  const json = JSON.stringify(project);
  const byteSize = new Blob([json]).size;
  const updatedAt = new Date().toISOString();
  const normalized: NadProject = {
    ...project,
    manifest: {
      ...project.manifest,
      updatedAt,
    },
  };

  const docCount = normalized.qualitative?.documents?.length ?? 0;

  const record: StoredProject = {
    projectId: normalized.manifest.projectId,
    projectType: normalized.manifest.projectType || 'quantitative',
    name: normalized.manifest.name,
    description: normalized.manifest.description,
    author: normalized.manifest.author,
    rowCount: normalized.rows.length,
    varCount: normalized.variables.length,
    docCount,
    updatedAt,
    byteSize,
    encrypted: normalized.manifest.encrypted,
    projectJson: JSON.stringify(normalized),
  };

  await db.projects.put(record);
  return {
    projectId: record.projectId,
    projectType: record.projectType,
    name: record.name,
    description: record.description,
    author: record.author,
    rowCount: record.rowCount,
    varCount: record.varCount,
    docCount: record.docCount,
    updatedAt: record.updatedAt,
    byteSize: record.byteSize,
    encrypted: record.encrypted,
  };
}

export async function listRecentProjects(): Promise<ProjectSummary[]> {
  const all = await db.projects.orderBy('updatedAt').reverse().toArray();
  return all.map((r) => ({
    projectId: r.projectId,
    projectType: r.projectType || 'quantitative',
    name: r.name,
    description: r.description,
    author: r.author,
    rowCount: r.rowCount,
    varCount: r.varCount,
    docCount: r.docCount ?? 0,
    updatedAt: r.updatedAt,
    byteSize: r.byteSize,
    encrypted: r.encrypted,
  }));
}

export async function loadProjectFromIndexedDB(projectId: string): Promise<NadProject | null> {
  const rec = await db.projects.get(projectId);
  if (!rec) return null;
  return JSON.parse(rec.projectJson) as NadProject;
}

export async function deleteProjectFromIndexedDB(projectId: string): Promise<void> {
  await db.projects.delete(projectId);
  await db.fileHandles.delete(projectId);
}

export async function saveFileHandleForProject(
  projectId: string,
  handle: FileSystemFileHandle
): Promise<void> {
  await db.fileHandles.put({ projectId, handle, fileName: handle.name });
}

export async function getFileHandleForProject(
  projectId: string
): Promise<{ handle: FileSystemFileHandle; fileName: string } | null> {
  const rec = await db.fileHandles.get(projectId);
  if (!rec) return null;
  return { handle: rec.handle, fileName: rec.fileName };
}

export async function getLocalStorageStats(): Promise<{
  projectCount: number;
  totalBytes: number;
  hasOpfs: boolean;
  hasFileSystemAccess: boolean;
}> {
  const projects = await db.projects.toArray();
  const totalBytes = projects.reduce((sum, p) => sum + p.byteSize, 0);
  return {
    projectCount: projects.length,
    totalBytes,
    hasOpfs: typeof navigator !== 'undefined' && 'storage' in navigator && 'getDirectory' in navigator.storage,
    hasFileSystemAccess: typeof window !== 'undefined' && 'showOpenFilePicker' in window,
  };
}
