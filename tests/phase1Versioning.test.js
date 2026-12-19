import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import path from 'node:path';
import fs from 'node:fs';
import JSZip from 'jszip';
import { finalizeBookForExport } from './helpers/finalizeBookForExport.js';

const testDbPath = path.join(process.cwd(), 'data', `phase1-versioning-${Date.now()}.db`);
const previousDemoMode = process.env.FOLIO_QUILL_DEMO_MODE;
process.env.DB_PATH = testDbPath;
process.env.FOLIO_QUILL_DEMO_MODE = 'false';

const { createApp } = require('../server/index');
const { db } = require('../server/db');
const { collectChapterContent } = require('../server/documentTraversal');

const auth = (token) => ({ Authorization: `Bearer ${token}` });
const parseBuffer = (response, callback) => {
  const chunks = [];
  response.on('data', (chunk) => chunks.push(chunk));
  response.on('end', () => callback(null, Buffer.concat(chunks)));
};

describe('Phase 1 structured saves, revisions, traversal, and design restore', () => {
  let app;
  let token;

  beforeAll(async () => {
    app = createApp();
    const registration = await request(app)
      .post('/api/auth/register')
      .send({ email: 'phase1-versioning@example.com', password: 'StrongPassword123!', name: 'Version Author' });
    token = registration.body.token;
  });

  afterAll(() => {
    if (previousDemoMode === undefined) delete process.env.FOLIO_QUILL_DEMO_MODE;
    else process.env.FOLIO_QUILL_DEMO_MODE = previousDemoMode;
    for (const suffix of ['', '-wal', '-shm']) {
      try { if (fs.existsSync(`${testDbPath}${suffix}`)) fs.unlinkSync(`${testDbPath}${suffix}`); } catch { /* ignore */ }
    }
  });

  async function createBook() {
    const created = await request(app)
      .post('/api/projects')
      .set(auth(token))
      .send({
        title: 'Versioned design fixture',
        templateId: 'blank-manuscript',
        customChapters: [{
          stageKey: 'chapter-1',
          title: 'Original title',
          sectionType: 'chapter',
          layoutId: 'longform-chapter',
          purpose: 'Original purpose',
          completionCriteria: ['Opening', 'Closing'],
          contentHtml: '<p>Original first page.</p>',
          structuredData: {
            pageStructure: 0,
            nested: { keep: 'yes', replace: 'old' },
            list: [1, 2],
            futureField: { unknown: true },
            pages: [
              {
                id: 'page-1',
                contentHtml: '<p>Original first page.</p>',
                structuredData: { chapterText: '<p>Original first page.</p>', pageStructure: 0 }
              },
              {
                id: 'page-2',
                contentHtml: '<p>Original second page unique.</p>',
                structuredData: { marginNote: '<p>Original margin note.</p>', pageStructure: 2 }
              }
            ]
          }
        }]
      });
    expect(created.status).toBe(201);
    return {
      projectId: created.body.project.id,
      chapter: created.body.chapters[0]
    };
  }

  async function getChapter(projectId, chapterId) {
    const response = await request(app).get(`/api/projects/${projectId}`).set(auth(token));
    expect(response.status).toBe(200);
    return response.body.chapters.find((chapter) => chapter.id === chapterId);
  }

  it('deep-merges nested patches and replaces arrays without dropping unknown fields', async () => {
    const { projectId, chapter } = await createBook();
    const merged = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapter.id}`)
      .set(auth(token))
      .send({ structuredData: { nested: { replace: 'new' } } });
    expect(merged.status).toBe(200);
    expect(merged.body.chapter.structuredData.nested).toEqual({ keep: 'yes', replace: 'new' });
    expect(merged.body.chapter.structuredData.pages).toHaveLength(2);
    expect(merged.body.chapter.structuredData.futureField).toEqual({ unknown: true });

    const replaced = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapter.id}`)
      .set(auth(token))
      .send({ structuredData: { list: [3] } });
    expect(replaced.body.chapter.structuredData.list).toEqual([3]);
    expect(replaced.body.chapter.structuredData.nested.keep).toBe('yes');
    expect(replaced.body.chapter.structuredData.pages).toHaveLength(2);
  });

  it('rejects stale expected versions without changing content', async () => {
    const { projectId, chapter } = await createBook();
    const current = await getChapter(projectId, chapter.id);
    const stale = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapter.id}`)
      .set(auth(token))
      .send({ expectedVersion: current.version + 20, title: 'Must not persist' });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('REVISION_CONFLICT');
    expect((await getChapter(projectId, chapter.id)).title).toBe('Original title');

    const accepted = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapter.id}`)
      .set(auth(token))
      .send({ expectedVersion: current.version, title: 'Accepted revision' });
    expect(accepted.status).toBe(200);
    expect(accepted.body.chapter.title).toBe('Accepted revision');

    const staleAgain = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapter.id}`)
      .set(auth(token))
      .send({ expectedVersion: current.version, title: 'Stale again' });
    expect(staleAgain.status).toBe(409);
    expect((await getChapter(projectId, chapter.id)).title).toBe('Accepted revision');
  });

  it('uses shared traversal for review and guidance, including later pages', async () => {
    const { projectId, chapter } = await createBook();
    const current = await getChapter(projectId, chapter.id);
    const pages = current.structuredData.pages.map((page, index) => index === 1
      ? {
          ...page,
          structuredData: {
            ...page.structuredData,
            marginNote: '<p>TODO nested placeholder and extra review words.</p>'
          }
        }
      : page);
    const saved = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapter.id}`)
      .set(auth(token))
      .send({ structuredData: { ...current.structuredData, pages } });
    expect(saved.status).toBe(200);

    const row = db.prepare('SELECT * FROM chapters WHERE id = ?').get(chapter.id);
    const expected = collectChapterContent(row);
    expect(saved.body.chapter.wordCount).toBe(expected.wordCount);
    expect(expected.pages.some((page) => page.pageId === 'page-2' && page.wordCount > 0)).toBe(true);

    const review = await request(app).get(`/api/publishing/${projectId}/review`).set(auth(token));
    expect(review.status).toBe(200);
    expect(review.body.review.statistics.totalWords).toBe(expected.wordCount);
    const placeholder = review.body.review.issues.find((issue) => issue.id.startsWith('placeholder-'));
    expect(placeholder).toBeTruthy();
    expect(placeholder.pageId).toBe('page-2');

    const guidance = await request(app)
      .get(`/api/templates/guidance/${projectId}/${chapter.id}`)
      .set(auth(token));
    expect(guidance.status).toBe(200);
    expect(guidance.body.guidance.wordCount).toBe(expected.wordCount);
  });

  it('restores complete pages, layout, guidance, and unknown fields with conflict protection', async () => {
    const { projectId, chapter } = await createBook();
    const baseline = await getChapter(projectId, chapter.id);
    const versionsBefore = await request(app)
      .get(`/api/projects/${projectId}/chapters/${chapter.id}/versions?includeDesign=true`)
      .set(auth(token));
    expect(versionsBefore.status).toBe(200);
    const baselineVersion = versionsBefore.body.versions.find((version) => version.label === 'Page created');
    expect(baselineVersion).toBeTruthy();
    expect(baselineVersion.hasCompleteDesign).toBe(true);
    expect(baselineVersion.design.chapter.structuredData.pages).toHaveLength(2);

    const changedPages = baseline.structuredData.pages.map((page, index) => index === 1
      ? { ...page, contentHtml: '<p>Changed second page text.</p>' }
      : page);
    const changed = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapter.id}`)
      .set(auth(token))
      .send({
        title: 'Changed title',
        layoutId: 'changed-layout',
        contentHtml: '<p>Changed first page.</p>',
        structuredData: { ...baseline.structuredData, pages: changedPages },
        guidance: { purpose: 'Changed purpose' },
        createSnapshot: true,
        snapshotLabel: 'Changed design'
      });
    expect(changed.status).toBe(200);

    const staleRestore = await request(app)
      .post(`/api/projects/${projectId}/chapters/${chapter.id}/restore/${baselineVersion.id}`)
      .set(auth(token))
      .send({ expectedVersion: baseline.version });
    expect(staleRestore.status).toBe(409);
    expect((await getChapter(projectId, chapter.id)).title).toBe('Changed title');

    const restored = await request(app)
      .post(`/api/projects/${projectId}/chapters/${chapter.id}/restore/${baselineVersion.id}`)
      .set(auth(token))
      .send({ expectedVersion: changed.body.chapter.version });
    expect(restored.status).toBe(200);
    expect(restored.body.restoreMode).toBe('complete');

    const after = await getChapter(projectId, chapter.id);
    expect(after.title).toBe(baseline.title);
    expect(after.layoutId).toBe(baseline.layoutId);
    expect(after.contentHtml).toBe(baseline.contentHtml);
    expect(after.structuredData).toEqual(baseline.structuredData);
    expect(after.guidance).toEqual(baseline.guidance);
    expect(after.version).toBeGreaterThan(changed.body.chapter.version);

    const history = await request(app)
      .get(`/api/projects/${projectId}/chapters/${chapter.id}/versions`)
      .set(auth(token));
    expect(history.body.versions.some((version) => version.label.startsWith('Before restore from v'))).toBe(true);

    await finalizeBookForExport(app, token, projectId);
    const epub = await request(app)
      .get(`/api/publishing/${projectId}/export/epub`)
      .set(auth(token))
      .buffer(true)
      .parse(parseBuffer);
    expect(epub.status).toBe(200);
    const zip = await JSZip.loadAsync(epub.body);
    const xhtml = await zip.file('OEBPS/chapter-1.xhtml').async('string');
    expect(xhtml).toContain('Original second page unique.');
    expect(xhtml).not.toContain('Changed second page text.');
  });

  it('creates a complete baseline when a chapter is duplicated', async () => {
    const { projectId, chapter } = await createBook();
    const duplicated = await request(app)
      .post(`/api/projects/${projectId}/chapters/${chapter.id}/duplicate`)
      .set(auth(token))
      .send({});
    expect(duplicated.status).toBe(201);
    expect(duplicated.body.chapter.id).not.toBe(chapter.id);
    expect(duplicated.body.chapter.structuredData).toEqual(chapter.structuredData);

    const history = await request(app)
      .get(`/api/projects/${projectId}/chapters/${duplicated.body.chapter.id}/versions`)
      .set(auth(token));
    expect(history.status).toBe(200);
    expect(history.body.versions[0]).toEqual(expect.objectContaining({
      label: 'Duplicated page baseline',
      hasCompleteDesign: true
    }));
  });

  it('rejects malformed legacy JSON writes without replacing stored payloads', async () => {
    const { projectId, chapter } = await createBook();
    const malformedStructured = '{"pages":[{"id":"page-1"';
    const malformedGuidance = '{"purpose":';
    const malformedCover = '{"coverImageUrl":';
    db.prepare('UPDATE chapters SET structured_data_json = ?, guidance_json = ? WHERE id = ?')
      .run(malformedStructured, malformedGuidance, chapter.id);
    db.prepare('UPDATE projects SET cover_config_json = ? WHERE id = ?').run(malformedCover, projectId);
    const templateBefore = db.prepare('SELECT template_id FROM projects WHERE id = ?').get(projectId).template_id;

    const chapterSave = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapter.id}`)
      .set(auth(token))
      .send({ title: 'Must not replace malformed JSON' });
    expect(chapterSave.status).toBe(409);
    expect(chapterSave.body.code).toBe('INVALID_LEGACY_JSON');
    expect(chapterSave.body.fields.map((field) => field.field).sort()).toEqual(['guidance', 'structuredData']);

    const projectSave = await request(app)
      .put(`/api/projects/${projectId}`)
      .set(auth(token))
      .send({ title: 'Must not replace malformed cover JSON' });
    expect(projectSave.status).toBe(409);
    expect(projectSave.body.code).toBe('INVALID_LEGACY_JSON');
    expect(projectSave.body.fields[0].field).toBe('coverConfig');

    const templateSwitch = await request(app)
      .post(`/api/projects/${projectId}/switch-template`)
      .set(auth(token))
      .send({ templateId: 'blank-manuscript' });
    expect(templateSwitch.status).toBe(409);
    expect(templateSwitch.body.code).toBe('INVALID_LEGACY_JSON');

    const persistedChapter = db.prepare('SELECT * FROM chapters WHERE id = ?').get(chapter.id);
    expect(persistedChapter.structured_data_json).toBe(malformedStructured);
    expect(persistedChapter.guidance_json).toBe(malformedGuidance);
    expect(persistedChapter.title).toBe('Original title');
    expect(db.prepare('SELECT cover_config_json FROM projects WHERE id = ?').get(projectId).cover_config_json).toBe(malformedCover);
    expect(db.prepare('SELECT template_id FROM projects WHERE id = ?').get(projectId).template_id).toBe(templateBefore);
  });

  it('keeps legacy HTML-only restores explicit and preserves current structured design', async () => {
    const { projectId, chapter } = await createBook();
    const before = await getChapter(projectId, chapter.id);
    const legacyId = 'ver-legacy-phase1';
    db.prepare(`
      INSERT INTO chapter_versions (
        id, chapter_id, project_id, title, content_html, word_count,
        version_number, label, created_at, design_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      legacyId, chapter.id, projectId, 'Legacy title', '<p>Legacy HTML only.</p>', 3,
      1, 'Legacy snapshot', new Date().toISOString(), '{}'
    );

    const restored = await request(app)
      .post(`/api/projects/${projectId}/chapters/${chapter.id}/restore/${legacyId}`)
      .set(auth(token))
      .send({});
    expect(restored.status).toBe(200);
    expect(restored.body.restoreMode).toBe('legacy-partial');
    expect(restored.body.warning).toContain('structured');

    const after = await getChapter(projectId, chapter.id);
    expect(after.title).toBe('Legacy title');
    expect(after.contentHtml).toBe('<p>Legacy HTML only.</p>');
    expect(after.structuredData).toEqual(before.structuredData);
    expect(after.layoutId).toBe(before.layoutId);
    const persistedAfter = db.prepare('SELECT * FROM chapters WHERE id = ?').get(chapter.id);
    expect(after.wordCount).toBe(collectChapterContent(persistedAfter).wordCount);
  });
});
