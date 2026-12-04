import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURRENT_NAD_FORMAT_VERSION,
  migrateNadProject,
  packNadFile,
  unpackNadFile,
  packPlainZipBackup,
  unpackPlainZipBackup,
} from './nadFormat';
import { NadProject } from '../types/project';

function createFixtureProject(type: 'quantitative' | 'qualitative' = 'quantitative'): NadProject {
  const now = new Date().toISOString();
  return {
    manifest: {
      formatVersion: CURRENT_NAD_FORMAT_VERSION,
      app: 'AnalyticsHub',
      brand: 'nothing. by nad',
      projectId: `test_${type}_1`,
      projectType: type,
      name: `Uji Proyek ${type}`,
      description: 'Fixture uji unit',
      author: 'Peneliti Uji',
      createdAt: now,
      updatedAt: now,
      encrypted: false,
    },
    variables: [
      {
        id: 'v1',
        name: 'skor',
        type: 'numeric',
        width: 8,
        decimals: 0,
        label: 'Skor',
        valueLabels: {},
        missingValues: [],
        columns: 10,
        align: 'right',
        measure: 'scale',
        role: 'input',
      },
    ],
    rows: [{ skor: 75 }, { skor: 85 }],
    activeFilter: '',
    analyses: [],
    qualitative: {
      documents:
        type === 'qualitative'
          ? [
              {
                id: 'doc1',
                title: 'Wawancara Narasumber 1',
                sourceType: 'interview',
                content: 'Saya merasa sistem ini sangat membantu pekerjaan harian.',
                createdAt: now,
                attributes: { participant: 'P1', role: 'Guru' },
              },
            ]
          : [],
      codes:
        type === 'qualitative'
          ? [{ id: 'c1', name: 'Manfaat Sistem', color: '#0F766E' }]
          : [],
      quotations: [],
      memos: [],
      relations: [],
      nodePositions: {},
    },
    scripts: [],
    reports: [],
  };
}

test('migrateNadProject upgrades legacy v0.9.0 project to current version', () => {
  const migrated = migrateNadProject({
    manifest: {
      formatVersion: '0.9.0',
      name: 'Proyek Lama',
    },
    variables: [
      {
        id: 'v1',
        name: 'nilai',
        type: 'numeric',
        width: 8,
        decimals: 0,
        label: '',
        valueLabels: {},
        missingValues: [],
        columns: 10,
        align: 'right',
        measure: 'scale',
        role: 'input',
      },
    ],
    rows: [{ nilai: 88 }],
  });

  assert.equal(migrated.manifest.formatVersion, CURRENT_NAD_FORMAT_VERSION);
  assert.equal(migrated.manifest.projectType, 'quantitative');
  assert.deepEqual(migrated.manifest.migrationsApplied, ['0.9.0->1.0.0']);
  assert.equal(migrated.rows[0].nilai, 88);
});

test('packNadFile and unpackNadFile preserve quantitative and qualitative data', async () => {
  const qualProj = createFixtureProject('qualitative');
  const bytes = await packNadFile(qualProj);
  const res = await unpackNadFile(bytes);
  assert.equal(res.status, 'ok');
  if (res.status === 'ok') {
    assert.equal(res.project.manifest.projectType, 'qualitative');
    assert.equal(res.project.qualitative.documents.length, 1);
    assert.equal(res.project.qualitative.codes[0].name, 'Manfaat Sistem');
  }
});

test('packNadFile and unpackNadFile support AES-GCM password encryption', async () => {
  const proj = createFixtureProject('quantitative');
  const bytes = await packNadFile(proj, 'rahasia-riset-2026');

  const promptRes = await unpackNadFile(bytes);
  assert.equal(promptRes.status, 'needs_password');

  await assert.rejects(async () => {
    await unpackNadFile(bytes, 'password-salah');
  });

  const okRes = await unpackNadFile(bytes, 'rahasia-riset-2026');
  assert.equal(okRes.status, 'ok');
  if (okRes.status === 'ok') {
    assert.equal(okRes.project.rows.length, 2);
    assert.equal(okRes.project.manifest.encrypted, true);
  }
});

test('packPlainZipBackup and unpackPlainZipBackup round-trip cleanly', async () => {
  const proj = createFixtureProject('quantitative');
  const zipBytes = await packPlainZipBackup(proj);
  const restored = await unpackPlainZipBackup(zipBytes);
  assert.equal(restored.rows.length, 2);
  assert.equal(restored.manifest.encrypted, false);
});
