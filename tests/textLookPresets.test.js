import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import {
  canonicalChapterToLegacy,
  legacyChapterToCanonical,
  synchronizeCanonicalCompatibility
} from '../shared/documentModel.mjs';
import { applyCanonicalSemanticPatch } from '../shared/semanticFormatting.mjs';
import {
  blockStyleToCss,
  blockStyleToReactStyle,
  TEXT_LOOKS,
  normalizeBlockStyle,
  resetBlockStyle,
  validateBlockStyle
} from '../shared/semanticSchema.mjs';
import { sanitizeSemanticHtml } from '../shared/richText.mjs';
import { decodedPdfText } from './helpers/pdfFixtureText.js';

const { chapterForLegacyExport } = require('../server/exportAdapter');
const {
  generateDocxExport,
  generatePdfExport,
  generateEpubExport
} = require('../server/exportEngine');

function chapterWithLook(textLook) {
  const legacy = {
    id: 'chapter-text-look', projectId: 'project-text-look', title: 'Text looks',
    sectionType: 'chapter', layoutId: 'longform-chapter', status: 'drafting', guidance: {},
    contentHtml: '<p>Readable words</p>',
    structuredData: {
      pages: [{ id: 'page-text-look', contentHtml: '<p>Readable words</p>', structuredData: {
        chapterText: '<p>Readable words</p>', pageStructure: 0
      } }]
    }
  };
  const canonical = legacyChapterToCanonical(legacy, { categoryId: 'book' });
  const page = canonical.pages[0];
  const block = page.blocks.find((item) => item.props.field === 'chapterText');
  const edited = applyCanonicalSemanticPatch(canonical, {
    pageId: page.id,
    blocks: [{ id: block.id, style: { textLook } }]
  });
  return { legacy, canonical: edited, blockId: block.id };
}

describe('named text-look presets', () => {
  it('validates looks and renders their font, size, and explicit overrides', () => {
    expect(validateBlockStyle({ textLook: 'heading' }).valid).toBe(true);
    expect(validateBlockStyle({ textLook: 'neon' }).valid).toBe(false);
    expect(normalizeBlockStyle({ textLook: 'neon' })).toEqual({});
    expect(normalizeBlockStyle({ textLook: 'inherit' })).toEqual({});
    expect(resetBlockStyle({ textLook: 'verse', futureField: { retained: true } }))
      .toEqual({ futureField: { retained: true } });

    const headingCss = blockStyleToCss({ textLook: 'heading' });
    expect(headingCss).toContain('font-family:Arial');
    expect(headingCss).toContain('font-size:24pt');
    expect(headingCss).toContain('font-weight:bold');
    expect(blockStyleToReactStyle({ textLook: 'heading' })).toMatchObject({
      fontSize: '24pt', fontWeight: 'bold'
    });
    expect(blockStyleToReactStyle({ textLook: 'heading' }).fontFamily).toContain('Arial');

    const verse = blockStyleToReactStyle({ textLook: 'verse', alignment: 'left', lineSpacing: 1.2 });
    expect(verse).toMatchObject({
      fontSize: '14pt', fontStyle: 'italic', textAlign: 'left', lineHeight: '1.2'
    });
  });

  it.each(TEXT_LOOKS.map((look) => [look.id, look]))('renders the %s look with its own typography and tag', (id, look) => {
    const { legacy, canonical } = chapterWithLook(id);
    const html = canonicalChapterToLegacy(canonical, legacy).contentHtml;
    expect(html).toContain(`data-text-look="${id}"`);
    expect(html).toContain(`font-size:${look.fontSizePt}pt`);
    expect(html).toContain(`font-style:${look.fontStyle}`);
    const sanitized = sanitizeSemanticHtml(html);
    expect(sanitized).toContain(`font-weight:${look.fontWeight}`);
    expect(sanitized).toContain(`font-style:${look.fontStyle}`);
    const expectedTag = { body: 'p', heading: 'h2', subheading: 'h3', quote: 'blockquote', verse: 'p' }[id];
    expect(html).toContain(`<${expectedTag}`);
  });

  it('persists a look through canonical save/reopen and emits semantic HTML', () => {
    const { legacy, canonical, blockId } = chapterWithLook('heading');
    const derived = canonicalChapterToLegacy(canonical, legacy);
    expect(derived.contentHtml).toContain('<h2');
    expect(derived.contentHtml).toContain('data-text-look="heading"');
    expect(derived.contentHtml).toContain('font-size:24pt');

    const sanitized = sanitizeSemanticHtml(derived.contentHtml);
    expect(sanitized).toContain('data-text-look="heading"');
    expect(sanitized).toContain('font-size:24pt');
    expect(sanitized).toContain('font-family:Arial');

    const saved = synchronizeCanonicalCompatibility(canonical, derived);
    const reopened = legacyChapterToCanonical(derived, { previousCanonical: saved, categoryId: 'book' });
    const block = reopened.pages[0].blocks.find((item) => item.id === blockId);
    expect(block.style.textLook).toBe('heading');
    expect(canonicalChapterToLegacy(reopened, derived).contentHtml).toContain('<h2');
  });

  it.each([
    ['heading', { docxFont: 'Arial', docxSize: '48', pdfFont: '/Helvetica-Bold', tag: 'h2' }],
    ['verse', { docxFont: 'Times New Roman', docxSize: '28', pdfFont: '/Times-Italic', tag: 'p' }]
  ])('carries the %s look into DOCX, PDF, and EPUB export adapters', async (id, expected) => {
    const { legacy, canonical } = chapterWithLook(id);
    const look = TEXT_LOOKS.find((item) => item.id === id);
    const derived = canonicalChapterToLegacy(canonical, legacy);
    const saved = synchronizeCanonicalCompatibility(canonical, derived);
    const row = chapterForLegacyExport({
      id: legacy.id,
      project_id: legacy.projectId,
      title: legacy.title,
      section_type: legacy.sectionType,
      layout_id: legacy.layoutId,
      status: legacy.status,
      guidance_json: '{}',
      structured_data_json: JSON.stringify(derived.structuredData),
      content_html: derived.contentHtml,
      canonical_data_json: JSON.stringify(saved)
    }, []);
    const project = { id: legacy.projectId, title: 'Text look export', author_name: 'Test Author', coverConfig: {} };
    const formatting = { includeToc: false, fontSizePt: 11.5, lineSpacing: 1.45 };
    const metadata = { frontMatter: {}, backMatter: {}, language: 'en' };
    const [docx, pdf, epub] = await Promise.all([
      generateDocxExport({ project, chapters: [row], formatting, metadata }),
      generatePdfExport({ project, chapters: [row], formatting, metadata }),
      generateEpubExport({ project, chapters: [row], formatting, metadata })
    ]);

    const docxZip = await JSZip.loadAsync(docx);
    const documentXml = await docxZip.file('word/document.xml').async('string');
    const readableRun = (documentXml.match(/<w:r>[\s\S]*?<\/w:r>/g) || [])
      .find((run) => run.includes('Readable words')) || '';
    expect(readableRun).toContain(`w:ascii="${expected.docxFont}"`);
    expect(readableRun).toContain(`w:sz w:val="${expected.docxSize}"`);

    const pdfRaw = pdf.toString('latin1');
    expect(pdfRaw).toContain(expected.pdfFont);
    expect(decodedPdfText(pdf)).toContain('Readable words');

    const epubZip = await JSZip.loadAsync(epub);
    const xhtml = await epubZip.file('OEBPS/chapter-1.xhtml').async('string');
    expect(xhtml).toContain(`<${expected.tag}`);
    expect(xhtml).toContain(`data-text-look="${id}"`);
    expect(xhtml).toContain(`font-size:${look.fontSizePt}pt`);
    expect(xhtml).toContain(`font-style:${look.fontStyle}`);
    expect(xhtml).toContain(expected.docxFont);
  }, 30000);
});
