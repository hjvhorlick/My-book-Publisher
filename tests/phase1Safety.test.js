import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import path from 'node:path';
import fs from 'node:fs';

const testDbPath = path.join(process.cwd(), 'data', `phase1-safety-${Date.now()}.db`);
const testBackupDir = path.join(process.cwd(), 'data', `phase1-backups-${Date.now()}`);
const previousDemoMode = process.env.FOLIO_QUILL_DEMO_MODE;
const previousGeminiKey = process.env.GEMINI_API_KEY;
process.env.DB_PATH = testDbPath;
process.env.ASSET_BACKUP_DIR = testBackupDir;
delete process.env.FOLIO_QUILL_DEMO_MODE;
delete process.env.GEMINI_API_KEY;

const { createApp } = require('../server/index');
const { db, initDatabase } = require('../server/db');

const auth = (token) => ({ Authorization: `Bearer ${token}` });

describe('Phase 1 authentication, privacy, and asset safety', () => {
  let app;
  let token;

  beforeAll(async () => {
    app = createApp();
    const registration = await request(app)
      .post('/api/auth/register')
      .send({ email: 'phase1-safety@example.com', password: 'StrongPassword123!', name: 'Safety Author' });
    expect(registration.status).toBe(201);
    token = registration.body.token;
  });

  afterAll(() => {
    if (previousDemoMode === undefined) delete process.env.FOLIO_QUILL_DEMO_MODE;
    else process.env.FOLIO_QUILL_DEMO_MODE = previousDemoMode;
    if (previousGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGeminiKey;
    delete process.env.ASSET_BACKUP_DIR;
    for (const suffix of ['', '-wal', '-shm']) {
      try { if (fs.existsSync(`${testDbPath}${suffix}`)) fs.unlinkSync(`${testDbPath}${suffix}`); } catch { /* ignore */ }
    }
    try { if (fs.existsSync(testBackupDir)) fs.rmSync(testBackupDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  it('does not seed or fall back to a demo identity by default', async () => {
    expect(db.prepare('SELECT id FROM users WHERE id = ?').get('user-demo-clara')).toBeUndefined();

    const anonymousMe = await request(app).get('/api/auth/me');
    const anonymousProjects = await request(app).get('/api/projects');
    const invalidToken = await request(app).get('/api/auth/me').set('Authorization', 'Bearer invalid-token');
    expect(anonymousMe.status).toBe(401);
    expect(anonymousProjects.status).toBe(401);
    expect(invalidToken.status).toBe(401);

    const migrationStatus = await request(app).get('/api/auth/migration-status').set(auth(token));
    expect(migrationStatus.status).toBe(200);
    expect(migrationStatus.body.migrations.length).toBeGreaterThan(0);
    expect(migrationStatus.body.migrations[0].before).toBeUndefined();
    expect(migrationStatus.body.migrations[0].after).toBeUndefined();
  });

  it('allows the demo fallback only when explicitly enabled', async () => {
    process.env.FOLIO_QUILL_DEMO_MODE = 'true';
    initDatabase();
    expect(db.prepare('SELECT id FROM users WHERE id = ?').get('user-demo-clara')).toBeTruthy();
    const demo = await request(app).get('/api/auth/me');
    expect(demo.status).toBe(200);
    expect(demo.body.user.id).toBe('user-demo-clara');

    process.env.FOLIO_QUILL_DEMO_MODE = 'false';
    const disabled = await request(app).get('/api/auth/me');
    const invalid = await request(app).get('/api/auth/me').set('Authorization', 'Bearer expired-token');
    expect(disabled.status).toBe(401);
    expect(invalid.status).toBe(401);
    delete process.env.FOLIO_QUILL_DEMO_MODE;
  });

  it('reports local assistance separately from configured external generation', async () => {
    const local = await request(app).get('/api/ai/status').set(auth(token));
    expect(local.status).toBe(200);
    expect(local.body.cloudProviderConfigured).toBe(false);
    expect(local.body.endpoints.assist.mode).toBe('local_on_server');
    expect(local.body.endpoints.generate.mode).toBe('unavailable');

    const saved = await request(app)
      .put('/api/ai/providers/gemini')
      .set(auth(token))
      .send({ apiKey: 'AIza-phase1-test-key-000000000000', model: 'gemini-3.8-flash' });
    expect(saved.status).toBe(200);

    const external = await request(app).get('/api/ai/status').set(auth(token));
    expect(external.body.cloudProviderConfigured).toBe(true);
    expect(external.body.configuredProviders.map((provider) => provider.id)).toContain('gemini');
    expect(external.body.endpoints.assist.mode).toBe('local_on_server');
    expect(external.body.endpoints.generate.mode).toBe('external_on_explicit_action');
    expect(external.body.endpoints.generate.privacyNotice).toContain('explicit');
    expect(external.body.endpoints.assist.privacyNotice).toMatch(/local/i);

    process.env.GEMINI_API_KEY = 'AIza-phase1-environment-key-000000';
    const userPrecedence = await request(app).get('/api/ai/status').set(auth(token));
    expect(userPrecedence.body.configuredProviders.map((provider) => provider.id)).toEqual(['gemini']);
    expect(userPrecedence.body.configuredProviders.some((provider) => provider.source === 'environment')).toBe(false);

    const groqAttempt = await request(app)
      .put('/api/ai/providers/groq')
      .set(auth(token))
      .send({ apiKey: 'gsk_phase1_test_key_000000000000', model: 'openai/gpt-oss-20b' });
    expect(groqAttempt.status).toBe(404);

    await request(app).delete('/api/ai/providers/gemini').set(auth(token));
    const environmentOnly = await request(app).get('/api/ai/status').set(auth(token));
    expect(environmentOnly.body.configuredProviders).toEqual([
      expect.objectContaining({ id: 'gemini', source: 'environment' })
    ]);
    delete process.env.GEMINI_API_KEY;
  });

  it('protects nested/cover/introduction assets and makes cleanup report-first', async () => {
    const created = await request(app)
      .post('/api/projects')
      .set(auth(token))
      .send({
        title: 'Asset Safety Fixture',
        templateId: 'blank-manuscript',
        customChapters: [{
          title: 'Nested images',
          contentHtml: '<p>Root words</p>',
          structuredData: {
            pages: [{ id: 'page-1', contentHtml: '<p>Root words</p>', structuredData: { chapterText: '<p>Root words</p>' } }]
          }
        }]
      });
    expect(created.status).toBe(201);
    const projectId = created.body.project.id;
    const chapterId = created.body.chapters[0].id;

    const upload = async (name, encoded) => {
      const response = await request(app)
        .post(`/api/projects/${projectId}/assets`)
        .set(auth(token))
        .send({ originalName: name, dataUrl: `data:image/png;base64,${encoded}` });
      expect(response.status).toBe(201);
      return response.body.asset;
    };
    const nested = await upload('nested.png', 'TkVTVEVELQ==');
    const cover = await upload('cover.png', 'Q09WRVItRQ==');
    const introduction = await upload('introduction.png', 'SU5UUk8tRQ==');
    const unused = await upload('unused.png', 'VU5VU0VELQ==');

    const detail = await request(app).get(`/api/projects/${projectId}`).set(auth(token));
    const chapter = detail.body.chapters[0];
    const pages = [...chapter.structuredData.pages];
    pages[0] = {
      ...pages[0],
      structuredData: {
        ...pages[0].structuredData,
        captions: [{ imageUrl: nested.dataUrl, assetId: nested.id, title: 'Nested caption' }]
      }
    };
    const savedChapter = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapterId}`)
      .set(auth(token))
      .send({ structuredData: { ...chapter.structuredData, pages } });
    expect(savedChapter.status).toBe(200);

    const savedProject = await request(app)
      .put(`/api/projects/${projectId}`)
      .set(auth(token))
      .send({
        coverConfig: { ...detail.body.project.coverConfig, coverImageUrl: cover.dataUrl, coverImageAssetId: cover.id },
        introduction: {
          title: 'Introduction',
          contentHtml: '<p>Intro words</p>',
          assetRefs: [introduction.id]
        }
      });
    expect(savedProject.status).toBe(200);

    const assetList = await request(app).get(`/api/projects/${projectId}/assets`).set(auth(token));
    const byId = Object.fromEntries(assetList.body.assets.map((asset) => [asset.id, asset]));
    expect(byId[nested.id].isUnused).toBe(false);
    expect(byId[nested.id].usageLocations.some((location) => location.pageId === 'page-1')).toBe(true);
    expect(byId[cover.id].usageLocations.some((location) => location.type === 'cover')).toBe(true);
    expect(byId[introduction.id].usageLocations.some((location) => location.type === 'introduction')).toBe(true);
    expect(byId[unused.id].isUnused).toBe(true);

    const report = await request(app)
      .post(`/api/projects/${projectId}/assets/cleanup-unused`)
      .set(auth(token))
      .send({});
    expect(report.status).toBe(200);
    expect(report.body.confirmationRequired).toBe(true);
    expect(report.body.removedCount).toBe(0);
    expect(report.body.candidates.map((asset) => asset.id)).toEqual([unused.id]);
    expect(db.prepare('SELECT COUNT(*) AS count FROM assets WHERE project_id = ?').get(projectId).count).toBe(4);

    const cleaned = await request(app)
      .post(`/api/projects/${projectId}/assets/cleanup-unused`)
      .set(auth(token))
      .send({ confirmCleanup: true, assetIds: [nested.id, unused.id] });
    expect(cleaned.status).toBe(200);
    expect(cleaned.body.removedCount).toBe(1);
    expect(cleaned.body.skippedInUse.map((asset) => asset.id)).toContain(nested.id);
    expect(cleaned.body.backup.filename).toBeTruthy();
    const backupPath = path.join(testBackupDir, cleaned.body.backup.filename);
    expect(fs.existsSync(backupPath)).toBe(true);
    expect(JSON.parse(fs.readFileSync(backupPath, 'utf8')).projectId).toBe(projectId);
    expect(db.prepare('SELECT id FROM assets WHERE id = ?').get(nested.id)).toBeTruthy();
    expect(db.prepare('SELECT id FROM assets WHERE id = ?').get(unused.id)).toBeUndefined();

    const blockedDelete = await request(app)
      .delete(`/api/projects/${projectId}/assets/${nested.id}`)
      .set(auth(token))
      .send({});
    expect(blockedDelete.status).toBe(409);
    expect(blockedDelete.body.code).toBe('ASSET_IN_USE');
    expect(blockedDelete.body.asset.usageSignature).toBeTruthy();
    expect(db.prepare('SELECT id FROM assets WHERE id = ?').get(nested.id)).toBeTruthy();

    const staleConfirmation = await request(app)
      .delete(`/api/projects/${projectId}/assets/${nested.id}`)
      .set(auth(token))
      .send({ confirmDelete: true, usageSignature: 'stale-report' });
    expect(staleConfirmation.status).toBe(409);
    expect(staleConfirmation.body.code).toBe('ASSET_USAGE_CHANGED');
    expect(db.prepare('SELECT id FROM assets WHERE id = ?').get(nested.id)).toBeTruthy();

    const singleUnused = await upload('single-unused.png', 'U0lOR0xFLQ==');
    const singleReport = await request(app)
      .delete(`/api/projects/${projectId}/assets/${singleUnused.id}`)
      .set(auth(token))
      .send({});
    expect(singleReport.status).toBe(200);
    expect(singleReport.body.confirmationRequired).toBe(true);
    expect(singleReport.body.removedCount).toBe(0);
    expect(db.prepare('SELECT id FROM assets WHERE id = ?').get(singleUnused.id)).toBeTruthy();

    const singleDeleted = await request(app)
      .delete(`/api/projects/${projectId}/assets/${singleUnused.id}`)
      .set(auth(token))
      .send({
        confirmDelete: true,
        usageSignature: singleReport.body.asset.usageSignature
      });
    expect(singleDeleted.status).toBe(200);
    expect(singleDeleted.body.backup.filename).toBeTruthy();
    expect(fs.existsSync(path.join(testBackupDir, singleDeleted.body.backup.filename))).toBe(true);
    expect(db.prepare('SELECT id FROM assets WHERE id = ?').get(singleUnused.id)).toBeUndefined();

    const confirmedReferencedDelete = await request(app)
      .delete(`/api/projects/${projectId}/assets/${nested.id}`)
      .set(auth(token))
      .send({
        confirmDelete: true,
        usageSignature: blockedDelete.body.asset.usageSignature
      });
    expect(confirmedReferencedDelete.status).toBe(200);
    expect(confirmedReferencedDelete.body.removedAsset.wasInUse).toBe(true);
    expect(confirmedReferencedDelete.body.warning).toContain('remaining references');
    expect(confirmedReferencedDelete.body.backup.assetCount).toBe(1);
    expect(db.prepare('SELECT id FROM assets WHERE id = ?').get(nested.id)).toBeUndefined();
  });
});
