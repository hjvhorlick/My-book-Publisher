import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import path from 'node:path';
import fs from 'node:fs';
import JSZip from 'jszip';
import { decodedPdfText } from './helpers/pdfFixtureText.js';

const testDbPath = path.join(process.cwd(), 'data', `export-completion-${Date.now()}.db`);
process.env.DB_PATH = testDbPath;
process.env.FOLIO_QUILL_DEMO_MODE = 'false';
const { createApp } = require('../server/index');

function parseResponse(response, callback) {
  const chunks = [];
  response.on('data', (chunk) => chunks.push(chunk));
  response.on('end', () => {
    const body = Buffer.concat(chunks);
    if (String(response.headers['content-type'] || '').includes('application/json')) {
      try { callback(null, JSON.parse(body.toString('utf8'))); } catch { callback(null, body); }
      return;
    }
    callback(null, body);
  });
}

describe('completion-gated chapter and book exports', () => {
  let app;
  let auth;
  let projectId;
  let firstChapterId;
  let secondChapterId;

  const getExport = (format, chapterId = null) => {
    let call = request(app)
      .get(`/api/publishing/${projectId}/export/${format}`)
      .set(auth)
      .buffer(true)
      .parse(parseResponse);
    if (chapterId) call = call.query({ chapterId });
    return call;
  };

  const setChapterStatus = async (chapterId, status) => {
    const response = await request(app)
      .put(`/api/projects/${projectId}/chapters/${chapterId}`)
      .set(auth)
      .send({ status });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
  };

  const setProjectStatus = async (status) => {
    const response = await request(app)
      .put(`/api/projects/${projectId}`)
      .set(auth)
      .send({ status });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
  };

  beforeAll(async () => {
    app = createApp();
    const registration = await request(app).post('/api/auth/register').send({
      email: 'export-completion@example.com', password: 'StrongPassword123!', name: 'Completion Author'
    });
    auth = { Authorization: `Bearer ${registration.body.token}` };
    const created = await request(app).post('/api/projects').set(auth).send({
      title: 'Completion fixture', templateId: 'blank-manuscript', publicationType: 'book', bookType: 'book',
      coverConfig: { wordArt: { text: 'COVER-ONLY-TEXT', fillMode: 'solid', fillColor: '#123456' } },
      customChapters: [
        {
          stageKey: 'chapter-1', title: 'First completed chapter', sectionType: 'chapter', layoutId: 'longform-chapter',
          contentHtml: '<p>FIRST-CHAPTER-ONLY-TEXT</p>',
          structuredData: { pages: [{ id: 'page-first', contentHtml: '<p>FIRST-CHAPTER-ONLY-TEXT</p>', structuredData: { chapterText: '<p>FIRST-CHAPTER-ONLY-TEXT</p>', pageStructure: 0 } }] }
        },
        {
          stageKey: 'chapter-2', title: 'Second drafting chapter', sectionType: 'chapter', layoutId: 'longform-chapter',
          contentHtml: '<p>SECOND-CHAPTER-ONLY-TEXT</p>',
          structuredData: { pages: [{ id: 'page-second', contentHtml: '<p>SECOND-CHAPTER-ONLY-TEXT</p>', structuredData: { chapterText: '<p>SECOND-CHAPTER-ONLY-TEXT</p>', pageStructure: 0 } }] }
        }
      ]
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    projectId = created.body.project.id;
    firstChapterId = created.body.chapters[0].id;
    secondChapterId = created.body.chapters[1].id;
  });

  afterAll(() => {
    for (const suffix of ['', '-wal', '-shm']) {
      try { if (fs.existsSync(`${testDbPath}${suffix}`)) fs.unlinkSync(`${testDbPath}${suffix}`); } catch { /* ignore */ }
    }
  });

  it('enforces completion on the server and isolates completed chapter files', async () => {
    for (const format of ['docx', 'pdf', 'epub']) {
      const lockedBook = await getExport(format);
      expect(lockedBook.status).toBe(409);
      expect(lockedBook.body.code).toBe('BOOK_NOT_COMPLETED');
    }
    const lockedChapter = await getExport('epub', firstChapterId);
    expect(lockedChapter.status).toBe(409);
    expect(lockedChapter.body.code).toBe('CHAPTER_NOT_COMPLETED');

    // A JSON project backup is not a final publication file and remains available.
    const backup = await getExport('json');
    expect(backup.status).toBe(200);
    expect(backup.body.project.id).toBe(projectId);

    await setChapterStatus(firstChapterId, 'completed');
    for (const format of ['docx', 'pdf', 'epub']) {
      const chapterFile = await getExport(format, firstChapterId);
      expect(chapterFile.status, chapterFile.body?.toString?.()).toBe(200);
      if (format === 'docx') {
        const zip = await JSZip.loadAsync(chapterFile.body);
        const xml = await zip.file('word/document.xml').async('string');
        expect(xml).toContain('FIRST-CHAPTER-ONLY-TEXT');
        expect(xml).not.toContain('SECOND-CHAPTER-ONLY-TEXT');
        expect(xml).not.toContain('COVER-ONLY-TEXT');
        expect(xml).not.toContain('Contents');
      } else if (format === 'pdf') {
        const text = decodedPdfText(chapterFile.body);
        expect(text).toContain('FIRST-CHAPTER-ONLY-TEXT');
        expect(text).not.toContain('SECOND-CHAPTER-ONLY-TEXT');
        expect(text).not.toContain('COVER-ONLY-TEXT');
        expect(text).not.toContain('Index & Contents');
      } else {
        const zip = await JSZip.loadAsync(chapterFile.body);
        expect(zip.file('OEBPS/chapter-1.xhtml')).toBeTruthy();
        expect(zip.file('OEBPS/chapter-2.xhtml')).toBeNull();
        expect(zip.file('OEBPS/cover.xhtml')).toBeNull();
        expect(zip.file('OEBPS/title.xhtml')).toBeNull();
        expect(zip.file('OEBPS/index-toc.xhtml')).toBeNull();
        const xhtml = await zip.file('OEBPS/chapter-1.xhtml').async('string');
        expect(xhtml).toContain('FIRST-CHAPTER-ONLY-TEXT');
        expect(xhtml).not.toContain('SECOND-CHAPTER-ONLY-TEXT');
        expect(xhtml).not.toContain('Back to Index');
      }
    }

    // Project completion alone is insufficient while a required chapter is drafting.
    await setProjectStatus('completed');
    const unfinishedBook = await getExport('epub');
    expect(unfinishedBook.status).toBe(409);
    expect(unfinishedBook.body.code).toBe('BOOK_NOT_COMPLETED');
    expect(unfinishedBook.body.unfinishedChapters).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: secondChapterId })
    ]));

    await setChapterStatus(secondChapterId, 'completed');
    const completeBook = await getExport('epub');
    expect(completeBook.status, completeBook.body?.toString?.()).toBe(200);
    const bookZip = await JSZip.loadAsync(completeBook.body);
    expect(bookZip.file('OEBPS/cover.xhtml')).toBeTruthy();
    expect(bookZip.file('OEBPS/index-toc.xhtml')).toBeTruthy();
    expect(bookZip.file('OEBPS/chapter-1.xhtml')).toBeTruthy();
    expect(bookZip.file('OEBPS/chapter-2.xhtml')).toBeTruthy();

    // Skipped chapters are omitted, not resurrected by the legacy empty-state fallback.
    await setChapterStatus(secondChapterId, 'skipped');
    for (const format of ['docx', 'pdf', 'epub']) {
      const withSkippedChapter = await getExport(format);
      expect(withSkippedChapter.status, withSkippedChapter.body?.toString?.()).toBe(200);
      if (format === 'docx') {
        const zip = await JSZip.loadAsync(withSkippedChapter.body);
        const xml = await zip.file('word/document.xml').async('string');
        expect(xml).toContain('FIRST-CHAPTER-ONLY-TEXT');
        expect(xml).not.toContain('SECOND-CHAPTER-ONLY-TEXT');
      } else if (format === 'pdf') {
        const text = decodedPdfText(withSkippedChapter.body);
        expect(text).toContain('FIRST-CHAPTER-ONLY-TEXT');
        expect(text).not.toContain('SECOND-CHAPTER-ONLY-TEXT');
      } else {
        const zip = await JSZip.loadAsync(withSkippedChapter.body);
        expect(zip.file('OEBPS/chapter-1.xhtml')).toBeTruthy();
        expect(zip.file('OEBPS/chapter-2.xhtml')).toBeNull();
        const xhtml = await zip.file('OEBPS/chapter-1.xhtml').async('string');
        expect(xhtml).not.toContain('SECOND-CHAPTER-ONLY-TEXT');
      }
    }

    await setChapterStatus(firstChapterId, 'skipped');
    const allSkipped = await getExport('epub');
    expect(allSkipped.status).toBe(409);
    expect(allSkipped.body.code).toBe('BOOK_NOT_COMPLETED');
  }, 30000);
});
