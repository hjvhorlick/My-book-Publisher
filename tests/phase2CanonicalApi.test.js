import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import path from 'node:path';
import fs from 'node:fs';
import JSZip from 'jszip';
import { finalizeBookForExport } from './helpers/finalizeBookForExport.js';
import {
  legacyChapterToCanonical,
  updateCanonicalBlock
} from '../shared/documentModel.mjs';
import { buildLegacyPageSavePatch } from '../shared/legacyContent.mjs';
import {
  buildCanonicalChapterSavePayload,
  buildChapterPagePatch
} from '../src/utils/chapterPages.js';
import { legacyDocumentFixture } from './fixtures/legacyDocumentFixtures.js';

const testDbPath = path.join(process.cwd(), 'data', `phase2-canonical-${Date.now()}.db`);
const previousDemoMode = process.env.FOLIO_QUILL_DEMO_MODE;
process.env.DB_PATH = testDbPath;
process.env.FOLIO_QUILL_DEMO_MODE = 'false';

const { createApp } = require('../server/index');
const { db } = require('../server/db');

const auth = (token) => ({ Authorization: `Bearer ${token}` });
const parseBuffer = (response, callback) => {
  const chunks = [];
  response.on('data', (chunk) => chunks.push(chunk));
  response.on('end', () => callback(null, Buffer.concat(chunks)));
};

describe('Phase 2 canonical chapter API', () => {
  let app;
  let token;

  beforeAll(async () => {
    app = createApp();
    const registration = await request(app)
      .post('/api/auth/register')
      .send({ email: 'phase2-canonical@example.com', password: 'StrongPassword123!', name: 'Canonical Author' });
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
        title: 'Canonical API fixture',
        templateId: 'blank-manuscript',
        customChapters: [{
          stageKey: 'chapter-1',
          title: 'Canonical chapter',
          sectionType: 'chapter',
          layoutId: 'longform-chapter',
          contentHtml: '<p>Original canonical words.</p>',
          structuredData: {
            pageStructure: 0,
            futureField: { preserve: true },
            pages: [{
              id: 'page-canonical-1',
              contentHtml: '<p>Original canonical words.</p>',
              structuredData: { chapterText: '<p>Original canonical words.</p>', pageStructure: 0 }
            }]
          }
        }]
      });
    expect(created.status).toBe(201);
    return { projectId: created.body.project.id, chapter: created.body.chapters[0] };
  }

  async function getChapter(projectId, chapterId) {
    const response = await request(app).get(`/api/projects/${projectId}`).set(auth(token));
    expect(response.status).toBe(200);
    return response.body.chapters.find((chapter) => chapter.id === chapterId);
  }

  it('derives and reopens stable canonical data while preserving legacy unknown fields', async () => {
    const { projectId, chapter } = await createBook();
    const saved = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapter.id}`)
      .set(auth(token))
      .send({ structuredData: { futureField: { preserve: true, added: 'yes' } }, expectedVersion: chapter.version });
    expect(saved.status).toBe(200);
    expect(saved.body.chapter.canonicalData.schemaVersion).toBe(2);
    expect(saved.body.chapter.canonicalData.pages[0].id).toBe('page-canonical-1');
    expect(saved.body.chapter.canonicalData.pages[0].blocks.length).toBeGreaterThan(0);
    expect(saved.body.chapter.structuredData.futureField).toEqual({ preserve: true, added: 'yes' });

    const reopened = await getChapter(projectId, chapter.id);
    expect(reopened.canonicalData).toEqual(saved.body.chapter.canonicalData);
    const projected = legacyChapterToCanonical(reopened, { previousCanonical: reopened.canonicalData });
    expect(projected.pages[0].blocks.map((block) => block.id))
      .toEqual(reopened.canonicalData.pages[0].blocks.map((block) => block.id));
  });

  it('uses canonical blocks as the save source and exports their derived legacy content', async () => {
    const { projectId, chapter } = await createBook();
    const baseline = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapter.id}`)
      .set(auth(token))
      .send({ expectedVersion: chapter.version });
    expect(baseline.status).toBe(200);
    const current = baseline.body.chapter;
    const canonical = current.canonicalData;
    const page = canonical.pages[0];
    const block = page.blocks.find((item) => item.props.field === 'chapterText');
    const edited = updateCanonicalBlock(canonical, page.id, block.id, {
      value: '<p>Words edited through a canonical block.</p>'
    });

    const saved = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapter.id}`)
      .set(auth(token))
      .send({
        canonicalData: edited,
        expectedVersion: current.version,
        contentHtml: '<p>Legacy override must not win.</p>'
      });
    expect(saved.status).toBe(200);
    expect(saved.body.chapter.contentHtml).toContain('Words edited through a canonical block.');
    expect(saved.body.chapter.contentHtml).not.toContain('Legacy override must not win.');
    expect(saved.body.chapter.canonicalData.pages[0].blocks.find((item) => item.id === block.id).props.value)
      .toBe('<p>Words edited through a canonical block.</p>');

    const reopened = await getChapter(projectId, chapter.id);
    expect(reopened.contentHtml).toContain('Words edited through a canonical block.');
    await finalizeBookForExport(app, token, projectId);
    const epub = await request(app)
      .get(`/api/publishing/${projectId}/export/epub`)
      .set(auth(token))
      .buffer(true)
      .parse(parseBuffer);
    expect(epub.status).toBe(200);
    const zip = await JSZip.loadAsync(epub.body);
    const xhtml = await zip.file('OEBPS/chapter-1.xhtml').async('string');
    expect(xhtml).toContain('Words edited through a canonical block.');
    expect(xhtml).not.toContain('Legacy override must not win.');
  });

  it('restores canonical blocks and legacy content from a complete design snapshot', async () => {
    const { projectId, chapter } = await createBook();
    const baseline = await getChapter(projectId, chapter.id);
    const canonical = baseline.canonicalData || legacyChapterToCanonical(baseline);
    const page = canonical.pages[0];
    const block = page.blocks.find((item) => item.props.field === 'chapterText');
    const edited = updateCanonicalBlock(canonical, page.id, block.id, {
      value: '<p>Canonical snapshot words survive restore.</p>'
    });
    const checkpoint = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapter.id}`)
      .set(auth(token))
      .send({ canonicalData: edited, expectedVersion: baseline.version, createSnapshot: true, snapshotLabel: 'Canonical checkpoint' });
    expect(checkpoint.status).toBe(200);

    const changed = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapter.id}`)
      .set(auth(token))
      .send({ contentHtml: '<p>Later words must be rolled back.</p>', expectedVersion: checkpoint.body.chapter.version });
    expect(changed.status).toBe(200);
    const history = await request(app)
      .get(`/api/projects/${projectId}/chapters/${chapter.id}/versions?includeDesign=true`)
      .set(auth(token));
    const version = history.body.versions.find((item) => item.label === 'Canonical checkpoint');
    expect(version).toBeTruthy();
    expect(version.hasCompleteDesign).toBe(true);
    expect(version.design.chapter.canonicalData.pages[0].blocks.find((item) => item.id === block.id).props.value)
      .toBe('<p>Canonical snapshot words survive restore.</p>');

    const restored = await request(app)
      .post(`/api/projects/${projectId}/chapters/${chapter.id}/restore/${version.id}`)
      .set(auth(token))
      .send({ expectedVersion: changed.body.chapter.version });
    expect(restored.status).toBe(200);
    expect(restored.body.restoreMode).toBe('complete');
    const reopened = await getChapter(projectId, chapter.id);
    expect(reopened.contentHtml).toContain('Canonical snapshot words survive restore.');
    expect(reopened.contentHtml).not.toContain('Later words must be rolled back.');
    expect(reopened.canonicalData.pages[0].blocks.find((item) => item.id === block.id).props.value)
      .toBe('<p>Canonical snapshot words survive restore.</p>');
  });

  it('edits, saves, reloads, reopens, and exports every category through the browser payload contract', async () => {
    const cases = [
      { fixtureId: 'ch-fixture-photo', categoryId: 'photobook', field: 'curatorialNote' },
      { fixtureId: 'ch-fixture-cookbook', categoryId: 'cookbook', field: 'ingredientsHtml' },
      { fixtureId: 'ch-fixture-magazine', categoryId: 'magazine', field: 'articleBody' },
      { fixtureId: 'ch-fixture-storybook', categoryId: 'storybook', field: 'storyText' },
      { fixtureId: 'ch-fixture-informational', categoryId: 'informational', field: 'overview' },
      { fixtureId: 'ch-fixture-book', categoryId: 'book', field: 'chapterText' }
    ];

    for (const testCase of cases) {
      const fixture = legacyDocumentFixture.chapters.find((item) => item.id === testCase.fixtureId);
      const created = await request(app)
        .post('/api/projects')
        .set(auth(token))
        .send({
          title: `Persistence ${testCase.categoryId}`,
          templateId: 'blank-manuscript',
          bookType: testCase.categoryId,
          publicationType: testCase.categoryId,
          customChapters: [{
            stageKey: 'category-chapter',
            title: fixture.title,
            subtitle: fixture.subtitle,
            sectionType: fixture.section_type,
            layoutId: fixture.layout_id,
            contentHtml: fixture.content_html,
            structuredData: fixture.structuredData
          }]
        });
      expect(created.status, testCase.categoryId).toBe(201);
      const current = created.body.chapters[0];
      const edited = `<p>Persisted ${testCase.categoryId} category words.</p>`;
      const rendererPatch = buildLegacyPageSavePatch({
        categoryId: testCase.categoryId,
        titleValue: current.title,
        subtitleValue: current.subtitle,
        dataValue: { ...current.structuredData, [testCase.field]: edited },
        sectionType: current.sectionType,
        layoutId: current.layoutId
      });
      const legacyPatch = buildChapterPagePatch(current, 0, rendererPatch);
      const payload = buildCanonicalChapterSavePayload(current, legacyPatch, { categoryId: testCase.categoryId });
      const saved = await request(app)
        .put(`/api/projects/${created.body.project.id}/chapters/${current.id}`)
        .set(auth(token))
        .send({ ...payload, expectedVersion: current.version });
      expect(saved.status, `${testCase.categoryId}: ${JSON.stringify(saved.body)}`).toBe(200);

      const reloaded = await request(app)
        .get(`/api/projects/${created.body.project.id}`)
        .set(auth(token));
      expect(reloaded.status).toBe(200);
      const reopened = reloaded.body.chapters.find((chapter) => chapter.id === current.id);
      const firstPage = reopened.structuredData.pages?.[0];
      expect(firstPage?.structuredData?.[testCase.field] ?? reopened.structuredData[testCase.field], testCase.categoryId)
        .toBe(edited);
      expect(reopened.title).toBe(current.title);
      expect(reopened.layoutId).toBe(current.layoutId);
      expect(reopened.contentHtml).toContain(`Persisted ${testCase.categoryId} category words.`);
      const canonicalPage = reopened.canonicalData.pages[0];
      expect(canonicalPage.blocks.find((block) => block.props.field === testCase.field)?.props.value)
        .toBe(edited);

      await finalizeBookForExport(app, token, created.body.project.id);
      const epub = await request(app)
        .get(`/api/publishing/${created.body.project.id}/export/epub`)
        .set(auth(token))
        .buffer(true)
        .parse(parseBuffer);
      expect(epub.status, testCase.categoryId).toBe(200);
      const zip = await JSZip.loadAsync(epub.body);
      const xhtml = await zip.file('OEBPS/chapter-1.xhtml').async('string');
      expect(xhtml, testCase.categoryId).toContain(`Persisted ${testCase.categoryId} category words.`);
    }
  });

  it('keeps a non-first-page heading separate from the persisted chapter Index title', async () => {
    const created = await request(app)
      .post('/api/projects')
      .set(auth(token))
      .send({
        title: 'Non-first page fixture',
        templateId: 'blank-manuscript',
        bookType: 'book',
        publicationType: 'book',
        customChapters: [{
          stageKey: 'chapter-1',
          title: 'Original Index title',
          sectionType: 'chapter',
          layoutId: 'longform-chapter',
          contentHtml: '<p>First page words.</p>',
          structuredData: {
            pageStructure: 0,
            chapterText: '<p>First page words.</p>',
            pages: [
              { id: 'page-first', contentHtml: '<p>First page words.</p>', structuredData: { pageStructure: 0, chapterText: '<p>First page words.</p>' } },
              { id: 'page-later', title: 'Original later heading', contentHtml: '<p>Later words.</p>', structuredData: { pageStructure: 2, marginNote: '<p>Later words.</p>' } }
            ]
          }
        }]
      });
    expect(created.status).toBe(201);
    const current = created.body.chapters[0];
    const laterPage = current.structuredData.pages[1];
    const rendererPatch = buildLegacyPageSavePatch({
      categoryId: 'book',
      titleValue: 'Edited later heading',
      subtitleValue: '',
      dataValue: { ...laterPage.structuredData, marginNote: '<p>Edited later words.</p>' },
      sectionType: current.sectionType,
      layoutId: current.layoutId
    });
    const legacyPatch = buildChapterPagePatch(current, 1, rendererPatch);
    const payload = buildCanonicalChapterSavePayload(current, legacyPatch, { categoryId: 'book' });
    const saved = await request(app)
      .put(`/api/projects/${created.body.project.id}/chapters/${current.id}`)
      .set(auth(token))
      .send({ ...payload, expectedVersion: current.version });
    expect(saved.status).toBe(200);
    expect(saved.body.chapter.title).toBe('Original Index title');
    expect(saved.body.chapter.structuredData.pages[1].title).toBe('Edited later heading');
    expect(saved.body.chapter.structuredData.pages[1].contentHtml).toContain('Edited later words.');

    const reloaded = await request(app)
      .get(`/api/projects/${created.body.project.id}`)
      .set(auth(token));
    const reopened = reloaded.body.chapters[0];
    expect(reopened.title).toBe('Original Index title');
    expect(reopened.structuredData.pages[1].title).toBe('Edited later heading');
    expect(reopened.canonicalData.pages[1].title).toBe('Edited later heading');

    await finalizeBookForExport(app, token, created.body.project.id);
    const epub = await request(app)
      .get(`/api/publishing/${created.body.project.id}/export/epub`)
      .set(auth(token))
      .buffer(true)
      .parse(parseBuffer);
    const zip = await JSZip.loadAsync(epub.body);
    const index = await zip.file('OEBPS/index-toc.xhtml').async('string');
    expect(index).toContain('Original Index title');
    expect(index).not.toContain('Edited later heading');
  });

  it('rejects stale and malformed canonical writes without changing the stored chapter', async () => {
    const { projectId, chapter } = await createBook();
    const current = await getChapter(projectId, chapter.id);
    const stale = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapter.id}`)
      .set(auth(token))
      .send({ canonicalData: legacyChapterToCanonical(current), expectedVersion: current.version + 10 });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('REVISION_CONFLICT');

    const malformed = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapter.id}`)
      .set(auth(token))
      .send({ canonicalData: { schemaVersion: 2, id: chapter.id }, expectedVersion: current.version });
    expect(malformed.status).toBe(400);
    expect(malformed.body.code).toBe('INVALID_CANONICAL_DOCUMENT');
    expect((await getChapter(projectId, chapter.id)).version).toBe(current.version);

    db.prepare('UPDATE chapters SET canonical_data_json = ? WHERE id = ?').run('{"pages":', chapter.id);
    const before = db.prepare('SELECT * FROM chapters WHERE id = ?').get(chapter.id);
    const rejected = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapter.id}`)
      .set(auth(token))
      .send({ title: 'Must not replace malformed canonical JSON', expectedVersion: before.version });
    expect(rejected.status).toBe(409);
    expect(rejected.body.code).toBe('INVALID_CANONICAL_JSON');
    expect(db.prepare('SELECT canonical_data_json FROM chapters WHERE id = ?').get(chapter.id).canonical_data_json)
      .toBe('{"pages":');
  });
});
