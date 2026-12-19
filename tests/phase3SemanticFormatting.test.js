import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import JSZip from 'jszip';
import request from 'supertest';
import {
  canonicalChapterToLegacy,
  legacyChapterToCanonical,
  synchronizeCanonicalCompatibility
} from '../shared/documentModel.mjs';
import {
  applyCanonicalSemanticPatch,
  getBlockFormatCapabilities,
  updateFigureBlock
} from '../shared/semanticFormatting.mjs';
import {
  normalizeBlockStyle,
  resetBlockStyle,
  sanitizeLinkHref
} from '../shared/semanticSchema.mjs';
import { sanitizeRichHtml, sanitizeSemanticHtml } from '../shared/richText.mjs';
import { legacyDocumentFixture } from './fixtures/legacyDocumentFixtures.js';
import { buildCanonicalChapterSavePayload, buildChapterPagePatch } from '../src/utils/chapterPages.js';
import { decodedPdfText } from './helpers/pdfFixtureText.js';
import { finalizeBookForExport } from './helpers/finalizeBookForExport.js';

const testDbPath = path.join(process.cwd(), 'data', `phase3-semantic-${Date.now()}.db`);
process.env.DB_PATH = testDbPath;
process.env.FOLIO_QUILL_DEMO_MODE = 'false';
const { sanitizeRichHtmlServer } = require('../server/db');
const { chapterForLegacyExport } = require('../server/exportAdapter');
const {
  generateDocxExport,
  generatePdfExport,
  generateEpubExport
} = require('../server/exportEngine');

const VALID_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGM4UaGBFTEMLQkAUtVaAV8W4QQAAAAASUVORK5CYII=';
const WEBP = 'data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA';
const MISSING_IMAGE = '/missing-phase3-image.png';
const INLINE_HTML = '<p>Readable <strong>bold</strong> <s>strike</s> <sup>up</sup> <sub>down</sub> <mark>highlight</mark> <a href="https://example.com">link</a> <a href="/relative">Root words</a> <a href="#local">Fragment words</a> <a href="chapter.html">Relative words</a> <a href="./guide.html">Dot words</a> <a href="../up.html">Parent words</a> <a href="?mode=read">Query words</a>.</p>';

function apiFixture(id) {
  const fixture = legacyDocumentFixture.chapters.find((chapter) => chapter.id === id);
  return {
    ...fixture,
    projectId: fixture.project_id,
    sectionType: fixture.section_type,
    layoutId: fixture.layout_id,
    contentHtml: fixture.content_html,
    structuredData: fixture.structuredData
  };
}

function semanticRow(legacy, canonical) {
  const derived = canonicalChapterToLegacy(canonical, legacy);
  const synchronized = synchronizeCanonicalCompatibility(canonical, derived);
  const {
    structuredData, contentHtml, projectId, sectionType, layoutId, canonicalData, // API-only duplicates must not shadow persisted JSON.
    ...row
  } = legacy;
  return {
    ...row,
    project_id: projectId,
    section_type: sectionType,
    layout_id: layoutId,
    structured_data_json: JSON.stringify(derived.structuredData),
    content_html: derived.contentHtml,
    canonical_data_json: JSON.stringify(synchronized)
  };
}

function bookChapter() {
  const legacy = {
    id: 'ch-semantic-book', projectId: 'project-semantic', title: 'Semantic chapter', subtitle: '',
    sectionType: 'chapter', layoutId: 'longform-chapter', status: 'drafting', guidance: {},
    contentHtml: INLINE_HTML,
    structuredData: { pages: [{ id: 'page-semantic-book', contentHtml: INLINE_HTML, structuredData: { chapterText: INLINE_HTML, pageStructure: 0 } }] }
  };
  const canonical = legacyChapterToCanonical(legacy, { categoryId: 'book' });
  const page = canonical.pages[0];
  const block = page.blocks.find((item) => item.props.field === 'chapterText');
  const edited = applyCanonicalSemanticPatch(canonical, {
    pageId: page.id,
    blocks: [{ id: block.id, style: {
      spaceBeforePt: 12, spaceAfterPt: 6, lineSpacing: 1.8,
      indentPt: 18, firstLineIndentPt: -6, alignment: 'center',
      keepWithNext: true, dropCap: true, textArt: true
    } }]
  });
  return semanticRow(legacy, edited);
}

function tableChapter() {
  const legacy = {
    id: 'ch-semantic-table', projectId: 'project-semantic', title: 'Semantic table', subtitle: '',
    sectionType: 'informational_unit', layoutId: 'info-reference-unit', status: 'drafting', guidance: {},
    contentHtml: '<p>Guide overview</p>',
    structuredData: { pages: [{ id: 'page-semantic-table', contentHtml: '<p>Guide overview</p>', structuredData: {
      overview: '<p>Guide overview</p>',
      dataTable: { caption: 'Old caption', headers: ['Old'], rows: [['Old cell']], summary: '' },
      pageStructure: 0
    } }] }
  };
  const canonical = legacyChapterToCanonical(legacy, { categoryId: 'informational' });
  const page = canonical.pages[0];
  const block = page.blocks.find((item) => item.props.field === 'dataTable');
  const table = {
    caption: 'Comparison caption',
    headers: ['Plan', 'Benefit'],
    rows: [['Basic', 'Readable fallback'], ['Plus', 'Semantic header cells']],
    summary: 'Two plans compared by benefit.'
  };
  const edited = applyCanonicalSemanticPatch(canonical, {
    pageId: page.id,
    blocks: [{ id: block.id, props: { value: table, ...table }, style: { spaceAfterPt: 9 } }]
  });
  return semanticRow(legacy, edited);
}

function figureChapter() {
  const legacy = {
    id: 'ch-semantic-figure', projectId: 'project-semantic', title: 'Semantic figure', subtitle: '',
    sectionType: 'photo_spread', layoutId: 'photo-gallery-grid', status: 'drafting', guidance: {},
    contentHtml: '<p>Gallery note</p>',
    structuredData: { pages: [{ id: 'page-semantic-figure', contentHtml: '<p>Gallery note</p>', structuredData: {
      curatorialNote: '<p>Gallery note</p>',
      captions: [
        { imageUrl: VALID_PNG, title: 'Original caption', altText: 'Original alt' },
        { imageUrl: VALID_PNG, title: 'Second caption', altText: 'Second alternative', rights: { creator: 'Second creator', note: 'Second permission' } },
        { imageUrl: WEBP, title: 'WebP caption', altText: 'WebP alternative', rights: { creator: 'WebP creator', note: 'WebP permission' } },
        { imageUrl: MISSING_IMAGE, title: 'Missing caption', altText: 'Missing alternative', rights: { creator: 'Missing creator', note: 'Missing permission' } }
      ],
      pageStructure: 0
    } }] }
  };
  const canonical = legacyChapterToCanonical(legacy, { categoryId: 'photobook' });
  const page = canonical.pages[0];
  const block = page.blocks.find((item) => item.props.field === 'captions');
  const updated = updateFigureBlock(block, 0, {
    assetId: 'asset-figure-1', src: VALID_PNG, alt: 'Accessible alternative',
    caption: 'Accessible caption', location: 'Benoni',
    crop: { zoom: 1.25, focalX: 0.4, focalY: 0.6, sourceRect: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 } },
    rights: { creator: 'A. Photographer', license: 'CC BY 4.0', licenseUrl: 'https://example.com/license', sourceUrl: 'https://example.com/photo', note: 'Permission recorded' }
  });
  const edited = applyCanonicalSemanticPatch(canonical, { pageId: page.id, blocks: [{ id: block.id, props: updated.props }] });
  return semanticRow(legacy, edited);
}

describe('Phase 3 semantic model and sanitization', () => {
  it('uses identical client/server inline sanitization and removes unsafe links cleanly', () => {
    const fixtures = [
      '<p onclick="bad()"><strong>Safe</strong><script>alert(1)</script></p>',
      '<p><a href="javascript:bad()">bad</a><a href="https://example.com?a=1&amp;b=2">good</a></p>',
      '<p><sup>2</sup><sub>3</sub><s>old</s><mark>marked</mark><span style="background-color:#FFF3B0;color:#123456">styled</span></p>',
      '<img src=x onerror=bad()<p>Readable &lt;text&gt;</p>'
    ];
    for (const fixture of fixtures) expect(sanitizeRichHtmlServer(fixture)).toBe(sanitizeRichHtml(fixture));
    expect(sanitizeRichHtml(fixtures[1])).not.toContain('javascript:');
    expect(sanitizeRichHtml(fixtures[1])).toContain('<a href="https://example.com?a=1&amp;b=2">good</a>');
    expect(sanitizeLinkHref('javascript:alert(1)')).toBe('');
    expect(sanitizeLinkHref('#section')).toBe('#section');
    for (const href of ['chapter.html', './guide.html', '../up.html', '?mode=read', '/relative', '#section']) {
      expect(sanitizeLinkHref(href), href).toBe(href);
    }
    for (const href of ['//other.example/path', 'javascript:alert(1)', 'data:text/html,bad', '\\\\other.example\\path']) {
      expect(sanitizeLinkHref(href), href).toBe('');
    }
    const publicationLinks = sanitizeSemanticHtml(INLINE_HTML, { linkPolicy: 'publication' });
    expect(publicationLinks).toContain('<a href="https://example.com">link</a>');
    for (const text of ['Root words', 'Fragment words', 'Relative words', 'Dot words', 'Parent words', 'Query words']) {
      expect(publicationLinks).toContain(text);
    }
    for (const href of ['/relative', '#local', 'chapter.html', './guide.html', '../up.html', '?mode=read']) {
      expect(publicationLinks).not.toContain(`href="${href}"`);
    }
    expect(sanitizeSemanticHtml('<table><caption>Cap</caption><tr><th scope="col">H</th></tr></table><img src="x" onerror="bad" />'))
      .toContain('<table>');
  });

  it('preserves untouched legacy bytes, derives style edits, and resets to inheritance', () => {
    const legacy = apiFixture('ch-fixture-book');
    const canonical = legacyChapterToCanonical(legacy);
    expect(JSON.stringify(canonicalChapterToLegacy(canonical, legacy))).toBe(JSON.stringify(legacy));
    const page = canonical.pages[0];
    const block = page.blocks.find((item) => item.props.field === 'chapterText');
    const styled = applyCanonicalSemanticPatch(canonical, { pageId: page.id, blocks: [{ id: block.id, style: { spaceAfterPt: 12, alignment: 'right' } }] });
    expect(canonicalChapterToLegacy(styled, legacy).contentHtml).toContain('margin-bottom:12pt');
    expect(canonicalChapterToLegacy(styled, legacy).contentHtml).toContain('text-align:right');
    const reset = resetBlockStyle({ ...normalizeBlockStyle(styled.pages[0].blocks.find((item) => item.id === block.id).style), futureField: { keep: true } });
    expect(reset).toEqual({ futureField: { keep: true } });
  });

  it('warns before saving for PDF and internal-link fallbacks without losing original text', () => {
    const block = {
      id: 'block-warning', type: 'paragraph', props: { field: 'chapterText' },
      style: { keepWithNext: true, dropCap: true, textArt: true },
      children: [{ id: 'inline-1', type: 'text', text: 'Original words', marks: ['superscript', 'highlight', { type: 'link', href: '#local' }] }]
    };
    const pdf = getBlockFormatCapabilities(block).find((item) => item.format === 'pdf');
    expect(pdf.status).toBe('fallback');
    expect(pdf.message).not.toBe('');
    expect(pdf.message).toMatch(/readable|normal pagination|cross-references/);
    expect(getBlockFormatCapabilities(block).find((item) => item.format === 'json').status).toBe('supported');
  });

  it('warns before saving for unsupported image formats and unresolved publication links', () => {
    const figure = {
      id: 'figure-webp', type: 'figure', children: [],
      props: { value: { src: WEBP, alt: 'WebP alternative', caption: 'WebP caption', rights: { creator: 'WebP creator' } } }
    };
    for (const format of ['docx', 'pdf', 'epub']) {
      const result = getBlockFormatCapabilities(figure).find((item) => item.format === format);
      expect(result.status).toBe('fallback');
      expect(result.message).toMatch(/not-embedded|not embed/);
      expect(result.message).toMatch(/alternative-text|alternative text/);
    }
    const linked = {
      id: 'linked-root', type: 'paragraph', children: [],
      props: { value: '<p><a href="/relative">Root words</a> <a href="#local">Fragment words</a> <a href="chapter.html">Relative words</a> <a href="./guide.html">Dot words</a> <a href="../up.html">Parent words</a> <a href="?mode=read">Query words</a></p>' }
    };
    for (const format of ['docx', 'pdf', 'epub']) {
      const result = getBlockFormatCapabilities(linked, linked.props.value).find((item) => item.format === format);
      expect(result.status).toBe('fallback');
      expect(result.message).toMatch(/readable text/);
      expect(result.message).toMatch(/Relative, query, fragment, and root-relative/);
    }
  });
});

describe('Phase 3 DOCX/PDF/EPUB semantic exports', () => {
  let docxZip;
  let epubZip;
  let pdfBuffer;

  beforeAll(async () => {
    const chapters = [bookChapter(), tableChapter(), figureChapter()].map((row) => chapterForLegacyExport(row, [{ id: 'asset-figure-1', data_url: VALID_PNG }]));
    const project = {
      id: 'project-semantic', title: 'Semantic export fixture', author_name: 'Test Author',
      coverConfig: { wordArt: { text: 'Real cover words', fillMode: 'solid', fillColor: '#123456' }, coverBlurb: 'Readable blurb', coverAuthorName: 'Cover Author' }
    };
    const formatting = { includeToc: false, fontSizePt: 11.5, lineSpacing: 1.45 };
    const metadata = { frontMatter: {}, backMatter: {}, language: 'en' };
    const [docx, pdf, epub] = await Promise.all([
      generateDocxExport({ project, chapters, formatting, metadata }),
      generatePdfExport({ project, chapters, formatting, metadata }),
      generateEpubExport({ project, chapters, formatting, metadata, assets: [{ id: 'asset-figure-1', data_url: VALID_PNG }] })
    ]);
    docxZip = await JSZip.loadAsync(docx);
    epubZip = await JSZip.loadAsync(epub);
    pdfBuffer = pdf;
    if (process.env.PHASE3_ARTIFACT_DIR) {
      const artifactDir = path.resolve(process.env.PHASE3_ARTIFACT_DIR);
      fs.mkdirSync(artifactDir, { recursive: true });
      fs.writeFileSync(path.join(artifactDir, 'semantic.docx'), docx);
      fs.writeFileSync(path.join(artifactDir, 'semantic.pdf'), pdf);
      fs.writeFileSync(path.join(artifactDir, 'semantic.epub'), epub);
    }
  }, 30000);

  it('writes inline marks, links, block styles, drop cap, and a semantic DOCX table', async () => {
    const xml = await docxZip.file('word/document.xml').async('string');
    const rels = await docxZip.file('word/_rels/document.xml.rels').async('string');
    expect(xml).toContain('Readable');
    expect(xml).toContain('<w:strike/>');
    expect(xml).toContain('w:val="superscript"');
    expect(xml).toContain('w:val="subscript"');
    expect(xml).toContain('w:fill="FFF3B0"');
    expect(xml).toContain('w:dropCap');
    expect(xml).toContain('<w:keepNext/>');
    expect(xml).toContain('w:before="240"');
    expect(xml).toContain('w:after="120"');
    expect(xml).toContain('<w:tbl>');
    expect(xml).toContain('<w:tblHeader/>');
    expect(xml).toContain('Comparison caption');
    expect(xml).toContain('Semantic header cells');
    expect(xml).toContain('Summary: Two plans compared by benefit.');
    expect(xml).toContain('Real cover words');
    expect(xml).toContain('descr="Accessible alternative"');
    expect(xml).toContain('A. Photographer');
    expect(xml).toContain('https://example.com/license');
    expect(xml).toContain('Second alternative');
    expect(xml).toContain('Second caption');
    expect(xml).toContain('Second creator');
    expect(xml).toContain('Image not embedded');
    expect(xml).toContain('WebP alternative');
    expect(xml).toContain('WebP caption');
    expect(xml).toContain('WebP creator');
    expect(xml).toContain('Missing alternative');
    expect(xml).toContain('Missing caption');
    expect(xml).toContain('Missing creator');
    expect(xml).not.toContain('descr="WebP alternative"');
    expect(xml).not.toContain('descr="Missing alternative"');
    for (const text of ['Root words', 'Fragment words', 'Relative words', 'Dot words', 'Parent words', 'Query words']) {
      expect(xml).toContain(text);
    }
    expect(rels).toContain('https://example.com');
    for (const href of ['/relative', '#local', 'chapter.html', './guide.html', '../up.html', '?mode=read']) {
      expect(rels).not.toContain(href);
    }
  });

  it('writes semantic EPUB tables, links, original text, and figure accessibility/rights', async () => {
    const book = await epubZip.file('OEBPS/chapter-1.xhtml').async('string');
    const table = await epubZip.file('OEBPS/chapter-2.xhtml').async('string');
    const figure = await epubZip.file('OEBPS/chapter-3.xhtml').async('string');
    expect(book).toContain('<a href="https://example.com">link</a>');
    for (const text of ['Root words', 'Fragment words', 'Relative words', 'Dot words', 'Parent words', 'Query words']) {
      expect(book).toContain(text);
    }
    for (const href of ['/relative', '#local', 'chapter.html', './guide.html', '../up.html', '?mode=read']) {
      expect(book).not.toContain(`href="${href}"`);
    }
    expect(book).toContain('<sup>up</sup>');
    expect(book).toContain('<sub>down</sub>');
    expect(book).toContain('<mark>highlight</mark>');
    expect(book).toContain('semantic-drop-cap');
    expect(book).toContain('semantic-text-art');
    expect(book).toContain('Readable');
    expect(table).toContain('<table');
    expect(table).toContain('<caption>Comparison caption</caption>');
    expect(table).toContain('<th scope="col">Plan</th>');
    expect(table).toContain('aria-describedby=');
    expect(table).toContain('Two plans compared by benefit.');
    expect(figure).toContain('alt="Accessible alternative"');
    expect(figure).toContain('Accessible caption');
    expect(figure).toContain('A. Photographer');
    expect(figure).toContain('CC BY 4.0');
    expect(figure).toContain('https://example.com/license');
    expect(figure).toContain('data-asset-id="asset-figure-1"');
    expect(figure).toContain('alt="Second alternative"');
    expect(figure).toContain('Second caption');
    expect(figure).toContain('Second creator');
    expect(figure).toContain('Second permission');
    expect(figure).toContain('Image not embedded');
    expect(figure).toContain('Alternative text: WebP alternative');
    expect(figure).toContain('WebP caption');
    expect(figure).toContain('WebP creator');
    expect(figure).toContain('Alternative text: Missing alternative');
    expect(figure).toContain('Missing caption');
    expect(figure).toContain('Missing creator');
    expect(figure).not.toContain('alt="WebP alternative"');
    expect(figure).not.toContain('alt="Missing alternative"');
    const opf = await epubZip.file('OEBPS/content.opf').async('string');
    expect(opf).not.toContain('image/webp');
    expect(opf).not.toContain('missing-phase3-image');
  });

  it('generates a real PDF with an external link annotation and readable cover fallback', () => {
    const raw = pdfBuffer.toString('latin1');
    expect(raw.startsWith('%PDF-')).toBe(true);
    expect(pdfBuffer.length).toBeGreaterThan(5000);
    expect(raw).toContain('/URI');
    expect(raw).toContain('https://example.com');
    const text = decodedPdfText(pdfBuffer);
    for (const words of ['Root words', 'Fragment words', 'Relative words', 'Dot words', 'Parent words', 'Query words']) {
      expect(text).toContain(words);
    }
    for (const href of ['/relative', '#local', 'chapter.html', './guide.html', '../up.html', '?mode=read']) {
      expect(raw).not.toContain(href);
    }
    expect(text).toContain('Second caption');
    expect(text).toContain('Alternative text: Second alternative');
    expect(text).toContain('Second creator');
    expect(text).toContain('Image not embedded');
    expect(text).toContain('Alternative text: WebP alternative');
    expect(text).toContain('WebP caption');
    expect(text).toContain('WebP creator');
    expect(text).toContain('Alternative text: Missing alternative');
    expect(text).toContain('Missing caption');
    expect(text).toContain('Missing creator');
  });
});

describe('Phase 3 browser payload and chapter API round-trip', () => {
  it('saves inspector semantics atomically, reopens them, and exports the persisted row', async () => {
    const { createApp } = require('../server/index');
    const app = createApp();
    const registration = await request(app).post('/api/auth/register').send({
      email: 'phase3-semantic@example.com', password: 'StrongPassword123!', name: 'Semantic Author'
    });
    const token = registration.body.token;
    const auth = { Authorization: `Bearer ${token}` };
    const created = await request(app).post('/api/projects').set(auth).send({
      title: 'Semantic API fixture', templateId: 'blank-manuscript', publicationType: 'book', bookType: 'book',
      customChapters: [{
        stageKey: 'chapter-1', title: 'API semantic chapter', sectionType: 'chapter', layoutId: 'longform-chapter',
        contentHtml: INLINE_HTML,
        structuredData: { pages: [{ id: 'page-api-semantic', contentHtml: INLINE_HTML, structuredData: { chapterText: INLINE_HTML, pageStructure: 0 } }] }
      }]
    });
    expect(created.status).toBe(201);
    const projectId = created.body.project.id;
    const chapterId = created.body.chapters[0].id;
    const detail = await request(app).get(`/api/projects/${projectId}`).set(auth);
    const chapter = detail.body.chapters.find((item) => item.id === chapterId);
    const canonical = chapter.canonicalData || legacyChapterToCanonical(chapter, { categoryId: 'book' });
    const page = canonical.pages[0];
    const block = page.blocks.find((item) => item.props.field === 'chapterText');
    const semanticPatch = { pageId: page.id, blocks: [{ id: block.id, style: { spaceAfterPt: 12, alignment: 'right', keepWithNext: true } }] };
    const patch = buildChapterPagePatch(chapter, 0, { semanticPatch });
    const payload = buildCanonicalChapterSavePayload(chapter, patch, { categoryId: 'book' });
    const saved = await request(app).put(`/api/projects/${projectId}/chapters/${chapterId}`).set(auth).send({ ...payload, expectedVersion: chapter.version });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.chapter.contentHtml).toContain('margin-bottom:12pt');
    expect(saved.body.chapter.contentHtml).toContain('text-align:right');
    expect(saved.body.chapter.canonicalData.pages[0].blocks.find((item) => item.id === block.id).style).toMatchObject({ spaceAfterPt: 12, alignment: 'right', keepWithNext: true });

    const reopened = await request(app).get(`/api/projects/${projectId}`).set(auth);
    const reopenedChapter = reopened.body.chapters.find((item) => item.id === chapterId);
    expect(reopenedChapter.canonicalData.pages[0].blocks.find((item) => item.id === block.id).style).toMatchObject({ spaceAfterPt: 12, alignment: 'right', keepWithNext: true });
    const directValue = '<p>Direct <strong>API</strong> text with <a href="https://example.com/direct">a link</a>.</p>';
    const savedCanonicalBlock = saved.body.chapter.canonicalData.pages[0].blocks.find((item) => item.id === block.id);
    const directSaved = await request(app).put(`/api/projects/${projectId}/chapters/${chapterId}`).set(auth).send({
      expectedVersion: saved.body.version,
      // Style operations are complete snapshots; an empty object resets inheritance.
      semanticPatch: { pageId: page.id, blocks: [{ id: block.id, props: { value: directValue }, style: { ...savedCanonicalBlock.style, spaceAfterPt: 18 } }] }
    });
    expect(directSaved.status, JSON.stringify(directSaved.body)).toBe(200);
    const directBlock = directSaved.body.chapter.canonicalData.pages[0].blocks.find((item) => item.id === block.id);
    expect(directBlock.props.value).toBe(directValue);
    expect(directBlock.props.sourceHtml).toBe(directValue);
    expect(directBlock.style).toMatchObject({ spaceAfterPt: 18, alignment: 'right', keepWithNext: true });
    expect(directBlock.children).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: 'API', marks: ['bold'] }),
      expect.objectContaining({ text: 'a link', marks: [{ type: 'link', href: 'https://example.com/direct' }] })
    ]));
    expect(directSaved.body.chapter.contentHtml).toContain('Direct <strong>API</strong> text');
    expect(directSaved.body.chapter.contentHtml).toContain('margin-bottom:18pt');

    const invalid = await request(app).put(`/api/projects/${projectId}/chapters/${chapterId}`).set(auth).send({
      expectedVersion: directSaved.body.version,
      semanticPatch: { pageId: page.id, blocks: [{ id: 'missing-block', props: { value: 'Must not save' } }] }
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe('INVALID_SEMANTIC_PATCH');
    const afterInvalid = await request(app).get(`/api/projects/${projectId}`).set(auth);
    const afterInvalidChapter = afterInvalid.body.chapters.find((item) => item.id === chapterId);
    expect(afterInvalidChapter.version).toBe(directSaved.body.version);
    expect(afterInvalidChapter.canonicalData.pages[0].blocks.find((item) => item.id === block.id).props.value).toBe(directValue);

    await finalizeBookForExport(app, registration.body.token, projectId);
    const epub = await request(app).get(`/api/publishing/${projectId}/export/epub`).set(auth).buffer(true).parse((response, callback) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => callback(null, Buffer.concat(chunks)));
    });
    expect(epub.status).toBe(200);
    const zip = await JSZip.loadAsync(epub.body);
    const xhtml = await zip.file('OEBPS/chapter-1.xhtml').async('string');
    expect(xhtml).toContain('margin-bottom:18pt');
    expect(xhtml).toContain('text-align:right');
    expect(xhtml).toContain('data-keep-with-next="true"');
  }, 30000);

  it('saves and reopens a named text look through the chapter API', async () => {
    const { createApp } = require('../server/index');
    const app = createApp();
    const registration = await request(app).post('/api/auth/register').send({
      email: 'text-look-api@example.com', password: 'StrongPassword123!', name: 'Text Look Author'
    });
    const auth = { Authorization: `Bearer ${registration.body.token}` };
    const created = await request(app).post('/api/projects').set(auth).send({
      title: 'Text look API fixture', templateId: 'blank-manuscript', publicationType: 'book', bookType: 'book',
      customChapters: [{
        stageKey: 'chapter-1', title: 'API text look chapter', sectionType: 'chapter', layoutId: 'longform-chapter',
        contentHtml: '<p>Readable words</p>',
        structuredData: { pages: [{ id: 'page-text-look', contentHtml: '<p>Readable words</p>', structuredData: { chapterText: '<p>Readable words</p>', pageStructure: 0 } }] }
      }]
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const projectId = created.body.project.id;
    const chapterId = created.body.chapters[0].id;
    const detail = await request(app).get(`/api/projects/${projectId}`).set(auth);
    const chapter = detail.body.chapters.find((item) => item.id === chapterId);
    const canonical = chapter.canonicalData || legacyChapterToCanonical(chapter, { categoryId: 'book' });
    const page = canonical.pages[0];
    const block = page.blocks.find((item) => item.props.field === 'chapterText');
    const semanticPatch = { pageId: page.id, blocks: [{ id: block.id, style: { textLook: 'heading' } }] };
    const patch = buildChapterPagePatch(chapter, 0, { semanticPatch });
    const payload = buildCanonicalChapterSavePayload(chapter, patch, { categoryId: 'book' });
    const saved = await request(app).put(`/api/projects/${projectId}/chapters/${chapterId}`).set(auth).send({ ...payload, expectedVersion: chapter.version });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.chapter.contentHtml).toContain('<h2');
    expect(saved.body.chapter.contentHtml).toContain('data-text-look="heading"');
    expect(saved.body.chapter.contentHtml).toContain('font-size:24pt');
    expect(saved.body.chapter.canonicalData.pages[0].blocks.find((item) => item.id === block.id).style).toMatchObject({ textLook: 'heading' });

    const reopened = await request(app).get(`/api/projects/${projectId}`).set(auth);
    const reopenedChapter = reopened.body.chapters.find((item) => item.id === chapterId);
    expect(reopenedChapter.canonicalData.pages[0].blocks.find((item) => item.id === block.id).style).toMatchObject({ textLook: 'heading' });

    await finalizeBookForExport(app, registration.body.token, projectId);
    const epub = await request(app).get(`/api/publishing/${projectId}/export/epub`).set(auth).buffer(true).parse((response, callback) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => callback(null, Buffer.concat(chunks)));
    });
    expect(epub.status, epub.body?.toString?.()).toBe(200);
    const zip = await JSZip.loadAsync(epub.body);
    const xhtml = await zip.file('OEBPS/chapter-1.xhtml').async('string');
    expect(xhtml).toContain('<h2');
    expect(xhtml).toContain('data-text-look="heading"');
    expect(xhtml).toContain('font-family:Arial');
    expect(xhtml).toContain('font-size:24pt');
  }, 30000);

  it('persists a photo figure with crop, source/rendition assets, alt, caption, and rights', async () => {
    const { createApp } = require('../server/index');
    const app = createApp();
    const registration = await request(app).post('/api/auth/register').send({
      email: 'phase3-figure@example.com', password: 'StrongPassword123!', name: 'Figure Author'
    });
    const auth = { Authorization: `Bearer ${registration.body.token}` };
    const created = await request(app).post('/api/projects').set(auth).send({
      title: 'Semantic figure API fixture', templateId: 'blank-manuscript', publicationType: 'photobook', bookType: 'photobook',
      customChapters: [{
        stageKey: 'chapter-1', title: 'API photo spread', sectionType: 'photo_spread', layoutId: 'photo-gallery-grid',
        contentHtml: '<p>Gallery note</p>',
        structuredData: { pages: [{ id: 'page-api-figure', contentHtml: '<p>Gallery note</p>', structuredData: {
          curatorialNote: '<p>Gallery note</p>', pageStructure: 0,
          captions: [{ imageUrl: VALID_PNG, title: 'Original caption', altText: 'Original alt' }]
        } }] }
      }]
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const projectId = created.body.project.id;
    const chapterId = created.body.chapters[0].id;
    const imageBuffer = Buffer.from(VALID_PNG.split(',')[1], 'base64');
    const originalUpload = await request(app).post(`/api/projects/${projectId}/assets`).set(auth)
      .attach('file', imageBuffer, 'original.png')
      .field('altText', 'Original asset alt')
      .field('creatorAttribution', 'A. Photographer')
      .field('licenseType', 'cc_by')
      .field('licenseUrl', 'https://example.com/license');
    const renditionUpload = await request(app).post(`/api/projects/${projectId}/assets`).set(auth)
      .attach('file', imageBuffer, 'rendition.png')
      .field('altText', 'Accessible alternative')
      .field('creatorAttribution', 'A. Photographer')
      .field('licenseType', 'cc_by')
      .field('licenseUrl', 'https://example.com/license');
    expect(originalUpload.status).toBe(201);
    expect(renditionUpload.status).toBe(201);
    const originalAsset = originalUpload.body.asset;
    const renditionAsset = renditionUpload.body.asset;

    const detail = await request(app).get(`/api/projects/${projectId}`).set(auth);
    const chapter = detail.body.chapters.find((item) => item.id === chapterId);
    const canonical = chapter.canonicalData || legacyChapterToCanonical(chapter, { categoryId: 'photobook' });
    const page = canonical.pages[0];
    const block = page.blocks.find((item) => item.props.field === 'captions');
    const updated = updateFigureBlock(block, 0, {
      assetId: renditionAsset.id,
      sourceAssetId: originalAsset.id,
      sourceSrc: '',
      src: renditionAsset.dataUrl,
      alt: 'Accessible alternative',
      caption: 'Accessible caption',
      location: 'Benoni',
      crop: { zoom: 1.25, offsetX: 0.05, offsetY: -0.02, rotation: 0, focalX: 0.4, focalY: 0.6, width: 800, height: 600 },
      rights: {
        creator: 'A. Photographer', license: 'CC BY 4.0', licenseUrl: 'https://example.com/license',
        sourceUrl: 'https://example.com/photo', note: 'Permission recorded'
      }
    });
    const semanticPatch = { pageId: page.id, blocks: [{ id: block.id, props: updated.props }] };
    const patch = buildChapterPagePatch(chapter, 0, {
      structuredData: { captions: updated.props.value }, semanticPatch
    });
    const payload = buildCanonicalChapterSavePayload(chapter, patch, { categoryId: 'photobook' });
    const saved = await request(app).put(`/api/projects/${projectId}/chapters/${chapterId}`).set(auth)
      .send({ ...payload, expectedVersion: chapter.version });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.chapter.structuredData.captions[0]).toMatchObject({
      assetId: renditionAsset.id, sourceAssetId: originalAsset.id,
      title: 'Accessible caption', altText: 'Accessible alternative',
      crop: expect.objectContaining({ zoom: 1.25, focalX: 0.4 }),
      rights: expect.objectContaining({ creator: 'A. Photographer', licenseUrl: 'https://example.com/license' })
    });

    const reopened = await request(app).get(`/api/projects/${projectId}`).set(auth);
    const reopenedChapter = reopened.body.chapters.find((item) => item.id === chapterId);
    const reopenedBlock = reopenedChapter.canonicalData.pages[0].blocks.find((item) => item.props.field === 'captions');
    expect(reopenedBlock.props.value[0]).toMatchObject({
      assetId: renditionAsset.id, sourceAssetId: originalAsset.id,
      caption: 'Accessible caption', alt: 'Accessible alternative',
      crop: expect.objectContaining({ zoom: 1.25, focalY: 0.6 }),
      rights: expect.objectContaining({ license: 'CC BY 4.0', sourceUrl: 'https://example.com/photo' })
    });
    expect(reopenedBlock.assetRefs).toEqual([originalAsset.id, renditionAsset.id].sort());

    await finalizeBookForExport(app, registration.body.token, projectId);
    const epub = await request(app).get(`/api/publishing/${projectId}/export/epub`).set(auth).buffer(true).parse((response, callback) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => callback(null, Buffer.concat(chunks)));
    });
    expect(epub.status, epub.body?.toString?.()).toBe(200);
    const zip = await JSZip.loadAsync(epub.body);
    const xhtml = await zip.file('OEBPS/chapter-1.xhtml').async('string');
    expect(xhtml).toContain('alt="Accessible alternative"');
    expect(xhtml).toContain('Accessible caption');
    expect(xhtml).toContain('A. Photographer');
    expect(xhtml).toContain('https://example.com/license');
    expect(xhtml).toContain(`data-asset-id="${renditionAsset.id}"`);
  }, 30000);
});

afterAll(() => {
  for (const suffix of ['', '-wal', '-shm']) {
    try { if (fs.existsSync(`${testDbPath}${suffix}`)) fs.unlinkSync(`${testDbPath}${suffix}`); } catch { /* ignore */ }
  }
});
