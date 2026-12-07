import JSZip from 'jszip';
import { NadManifest, NadProject } from '../types/project';

export const CURRENT_NAD_FORMAT_VERSION = '1.0.0';

function getCryptoSubtle(): SubtleCrypto {
  const g = globalThis as typeof globalThis & { crypto?: Crypto };
  if (!g.crypto || !g.crypto.subtle) {
    throw new Error('Web Crypto API tidak tersedia di lingkungan ini.');
  }
  return g.crypto.subtle;
}

async function deriveAesKey(password: string, salt: Uint8Array, usage: KeyUsage[]): Promise<CryptoKey> {
  const subtle = getCryptoSubtle();
  const baseKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 120000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

export async function encryptBytesAesGcm(plain: Uint8Array, password: string): Promise<Uint8Array> {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(password, salt, ['encrypt']);
  const cipherBuf = await getCryptoSubtle().encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    plain as BufferSource
  );
  const cipher = new Uint8Array(cipherBuf);
  const out = new Uint8Array(4 + 16 + 12 + cipher.length);
  out.set(new TextEncoder().encode('NAD1'), 0);
  out.set(salt, 4);
  out.set(iv, 20);
  out.set(cipher, 32);
  return out;
}

export async function decryptBytesAesGcm(payload: Uint8Array, password: string): Promise<Uint8Array> {
  const magic = new TextDecoder().decode(payload.subarray(0, 4));
  if (magic !== 'NAD1' || payload.length < 33) {
    throw new Error('Payload terenkripsi .nad tidak valid.');
  }
  const salt = payload.subarray(4, 20);
  const iv = payload.subarray(20, 32);
  const cipher = payload.subarray(32);
  const key = await deriveAesKey(password, salt, ['decrypt']);
  try {
    const plainBuf = await getCryptoSubtle().decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      cipher as BufferSource
    );
    return new Uint8Array(plainBuf);
  } catch {
    throw new Error('Kata sandi salah atau file .nad rusak.');
  }
}

export function migrateNadProject(
  raw: Omit<Partial<NadProject>, 'manifest'> & { manifest?: Partial<NadManifest> }
): NadProject {
  const now = new Date().toISOString();
  const incomingVer = raw.manifest?.formatVersion ?? '0.9.0';
  const migrationsApplied = [...(raw.manifest?.migrationsApplied ?? [])];

  if (incomingVer !== CURRENT_NAD_FORMAT_VERSION) {
    migrationsApplied.push(`${incomingVer}->${CURRENT_NAD_FORMAT_VERSION}`);
  }

  const manifest: NadManifest = {
    formatVersion: CURRENT_NAD_FORMAT_VERSION,
    app: 'AnalyticsHub',
    brand: raw.manifest?.brand === 'nothink by nad' ? 'nothing. by nad' : raw.manifest?.brand || 'nothing. by nad',
    projectId: raw.manifest?.projectId || `nad_${Date.now()}`,
    projectType: raw.manifest?.projectType || 'quantitative',
    name: raw.manifest?.name || 'Proyek Tanpa Judul',
    description: raw.manifest?.description || '',
    author:
      raw.manifest?.author && raw.manifest.author !== 'Peneliti Lokal'
        ? raw.manifest.author
        : 'Tim Riset',
    createdAt: raw.manifest?.createdAt || now,
    updatedAt: raw.manifest?.updatedAt || now,
    encrypted: Boolean(raw.manifest?.encrypted),
    migrationsApplied,
  };

  const variables = (raw.variables ?? []).map((v, idx) => ({
    id: v.id || `var_migrated_${idx}`,
    name: v.name || `var_${idx + 1}`,
    type: v.type || 'numeric',
    width: v.width ?? 10,
    decimals: v.decimals ?? (v.type === 'numeric' ? 2 : 0),
    label: v.label ?? '',
    valueLabels: v.valueLabels ?? {},
    missingValues: v.missingValues ?? [],
    columns: v.columns ?? 12,
    align: v.align ?? (v.type === 'numeric' ? 'right' : 'left'),
    measure: v.measure ?? (v.type === 'numeric' ? 'scale' : 'nominal'),
    role: v.role ?? 'input',
  }));

  return {
    manifest,
    variables,
    rows: raw.rows ?? [],
    activeFilter: raw.activeFilter ?? '',
    analyses: raw.analyses ?? [],
    qualitative: {
      documents: raw.qualitative?.documents ?? [],
      documentGroups: raw.qualitative?.documentGroups ?? [],
      codes: raw.qualitative?.codes ?? [],
      quotations: raw.qualitative?.quotations ?? [],
      memos: raw.qualitative?.memos ?? [],
      relations: raw.qualitative?.relations ?? [],
      nodePositions: raw.qualitative?.nodePositions ?? {},
    },
    scripts: raw.scripts ?? [],
    reports: raw.reports ?? [],
  };
}

function buildContainerZip(project: NadProject): JSZip {
  const zip = new JSZip();
  const updatedManifest: NadManifest = {
    ...project.manifest,
    formatVersion: CURRENT_NAD_FORMAT_VERSION,
    app: 'AnalyticsHub',
    brand:
      project.manifest.brand === 'nothink by nad'
        ? 'nothing. by nad'
        : project.manifest.brand || 'nothing. by nad',
    updatedAt: new Date().toISOString(),
  };

  zip.file('manifest.json', JSON.stringify(updatedManifest, null, 2));
  zip.folder('data')?.file(
    'dataset.json',
    JSON.stringify(
      {
        variables: project.variables,
        rows: project.rows,
        activeFilter: project.activeFilter ?? '',
      },
      null,
      2
    )
  );
  zip.folder('analyses')?.file('index.json', JSON.stringify(project.analyses ?? [], null, 2));
  zip.folder('qualitative')?.file(
    'index.json',
    JSON.stringify(
      project.qualitative ?? {
        documents: [],
        documentGroups: [],
        codes: [],
        quotations: [],
        memos: [],
        relations: [],
        nodePositions: {},
      },
      null,
      2
    )
  );
  zip.folder('scripts')?.file('index.json', JSON.stringify(project.scripts ?? [], null, 2));
  zip.folder('reports')?.file('index.json', JSON.stringify(project.reports ?? [], null, 2));

  return zip;
}

export async function packNadFile(project: NadProject, password?: string): Promise<Uint8Array> {
  const isEncrypted = Boolean(password && password.trim().length > 0);
  const projectToPack: NadProject = {
    ...project,
    manifest: {
      ...project.manifest,
      encrypted: isEncrypted,
    },
  };

  const innerZip = buildContainerZip(projectToPack);

  if (!isEncrypted) {
    return innerZip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }

  const innerBytes = await innerZip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  const encryptedPayload = await encryptBytesAesGcm(innerBytes, password!);

  const outerZip = new JSZip();
  outerZip.file(
    'manifest.json',
    JSON.stringify(
      {
        ...projectToPack.manifest,
        formatVersion: CURRENT_NAD_FORMAT_VERSION,
        app: 'AnalyticsHub',
        brand: 'nothing. by nad',
        encrypted: true,
        updatedAt: new Date().toISOString(),
      },
      null,
      2
    )
  );
  outerZip.file('encrypted.nadbin', encryptedPayload);
  return outerZip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export type UnpackNadResult =
  | { status: 'ok'; project: NadProject }
  | { status: 'needs_password'; manifest: NadManifest };

export async function unpackNadFile(
  bytes: Uint8Array | ArrayBuffer,
  password?: string
): Promise<UnpackNadResult> {
  const zip = await JSZip.loadAsync(bytes);
  const manifestFile = zip.file('manifest.json');
  if (!manifestFile) {
    throw new Error('File .nad tidak memiliki manifest.json yang valid.');
  }
  const manifestRaw = JSON.parse(await manifestFile.async('string')) as NadManifest;

  const encryptedEntry = zip.file('encrypted.nadbin');
  if (manifestRaw.encrypted || encryptedEntry) {
    if (!password) {
      return { status: 'needs_password', manifest: manifestRaw };
    }
    if (!encryptedEntry) {
      throw new Error('Arsip terenkripsi tidak lengkap (encrypted.nadbin hilang).');
    }
    const encBytes = await encryptedEntry.async('uint8array');
    const decryptedZipBytes = await decryptBytesAesGcm(encBytes, password);
    const innerZip = await JSZip.loadAsync(decryptedZipBytes);
    return {
      status: 'ok',
      project: await readProjectFromUnencryptedZip(innerZip, manifestRaw),
    };
  }

  return {
    status: 'ok',
    project: await readProjectFromUnencryptedZip(zip, manifestRaw),
  };
}

async function readProjectFromUnencryptedZip(
  zip: JSZip,
  fallbackManifest: NadManifest
): Promise<NadProject> {
  const manifestText = await zip.file('manifest.json')?.async('string');
  const manifest = manifestText ? (JSON.parse(manifestText) as NadManifest) : fallbackManifest;

  const dataText = await zip.file('data/dataset.json')?.async('string');
  const dataJson = dataText ? JSON.parse(dataText) : { variables: [], rows: [], activeFilter: '' };

  const analysesText = await zip.file('analyses/index.json')?.async('string');
  const qualText = await zip.file('qualitative/index.json')?.async('string');
  const scriptsText = await zip.file('scripts/index.json')?.async('string');
  const reportsText = await zip.file('reports/index.json')?.async('string');

  return migrateNadProject({
    manifest,
    variables: dataJson.variables ?? [],
    rows: dataJson.rows ?? [],
    activeFilter: dataJson.activeFilter ?? '',
    analyses: analysesText ? JSON.parse(analysesText) : [],
    qualitative: qualText
      ? JSON.parse(qualText)
      : { documents: [], documentGroups: [], codes: [], quotations: [], memos: [], relations: [], nodePositions: {} },
    scripts: scriptsText ? JSON.parse(scriptsText) : [],
    reports: reportsText ? JSON.parse(reportsText) : [],
  });
}

export async function packPlainZipBackup(project: NadProject): Promise<Uint8Array> {
  const unencrypted: NadProject = {
    ...project,
    manifest: { ...project.manifest, encrypted: false },
  };
  return buildContainerZip(unencrypted).generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export async function unpackPlainZipBackup(bytes: Uint8Array | ArrayBuffer): Promise<NadProject> {
  const res = await unpackNadFile(bytes);
  if (res.status === 'needs_password') {
    throw new Error('Backup ini terenkripsi dan memerlukan kata sandi.');
  }
  return res.project;
}
