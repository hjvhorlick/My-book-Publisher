import { beforeAll, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { decodedPdfText } from './helpers/pdfFixtureText.js';
import { CATEGORY_BLOCK_FIELDS } from '../shared/blockRegistry.mjs';
import {
  canonicalChapterToLegacy,
  legacyChapterToCanonical,
  synchronizeCanonicalCompatibility
} from '../shared/documentModel.mjs';
import {
  applyCanonicalSemanticPatch,
  getBlockFormatCapabilities
} from '../shared/semanticFormatting.mjs';

const { generateDocxExport, generatePdfExport, generateEpubExport } = require('../server/exportEngine');
const { chapterForLegacyExport } = require('../server/exportAdapter');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGM4UaGBFTEMLQkAUtVaAV8W4QQAAAAASUVORK5CYII=';
const CATEGORIES = Object.keys(CATEGORY_BLOCK_FIELDS);
const SECTION_TYPES = {
  photobook: 'photo_spread', cookbook: 'recipe', magazine: 'magazine_article',
  storybook: 'storybook_spread', informational: 'informational_unit', book: 'chapter'
};
const LAYOUTS = {
  photobook: 'photo-gallery-grid', cookbook: 'recipe-classic-card', magazine: 'magazine-two-column',
  storybook: 'storybook-illustrated-spread', informational: 'info-reference-unit', book: 'longform-chapter'
};
const COMPLETE_STYLE = Object.freeze({
  spaceBeforePt: 0,
  spaceAfterPt: 6,
  lineSpacing: 1.5,
  indentPt: 6,
  firstLineIndentPt: -4,
  alignment: 'justify',
  keepWithNext: false,
  dropCap: false,
  textArt: false,
  futureStyle: { retained: true }
});

function figureFor(field) {
  return {
    assetId: `asset-${field}`,
    sourceAssetId: `source-${field}`,
    sourceSrc: '/original.png',
    src: PNG,
    alt: `${field} alternative`,
    caption: `${field} caption`,
    location: `${field} location`,
    crop: {
      zoom: 1.25, offsetX: 0.02, offsetY: -0.02, rotation: 90,
      aspectRatio: 1.5, width: 640, height: 480, focalX: 0.4, focalY: 0.6,
      sourceRect: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
      adjustments: { brightness: 110, contrast: 95, saturation: 100 }
    },
    rights: {
      creator: `${field} creator`, license: 'CC BY 4.0',
      licenseUrl: 'https://example.com/license', sourceUrl: 'https://example.com/source',
      note: `${field} permission`
    }
  };
}

function propsFor(block, field) {
  const plain = `${field} authored`;
  switch (block.type) {
    case 'heading':
      return { value: `${field} heading`, text: `${field} heading`, level: 3 };
    case 'list': {
      const items = [`${field} one`, `${field} two`];
      return { value: items, items, ordered: true };
    }
    case 'quote':
      return { value: `<p>${field} quote</p>`, text: `${field} quote`, attribution: `${field} attributor` };
    case 'callout':
      return { value: `<p>${field} callout</p>`, text: `${field} callout`, title: `${field} title`, tone: 'warning' };
    case 'table': {
      const table = {
        caption: `${field} table caption`, headers: [`${field} header A`, `${field} header B`],
        rows: [[`${field} row A`, `${field} row B`]], summary: `${field} table summary`
      };
      return { value: table, ...table };
    }
    case 'figure': {
      const figure = figureFor(field);
      const value = block.compatibility?.valueType === 'array' ? [figure] : figure;
      return { value, ...figure };
    }
    case 'diagram': {
      const nodes = [{ step: '1', label: `${field} node`, detail: `${field} geometry` }];
      return { value: nodes, nodes, textAlternative: `${field} alternative` };
    }
    case 'productionNote':
      return { value: `PRIVATE ${field} production`, text: `PRIVATE ${field} production` };
    case 'paragraph':
    default:
      return { value: `<p>${plain} <strong>bold</strong></p>`, text: plain };
  }
}

function projection(canonical) {
  return (canonical?.pages || []).map((page) => ({
    id: page.id,
    blocks: (page.blocks || []).map((block) => ({
      id: block.id,
      type: block.type,
      props: block.props,
      style: block.style,
      assetRefs: block.assetRefs,
      children: block.children
    }))
  }));
}

const fixtureCache = new Map();
function buildCategoryFixture(categoryId) {
  if (fixtureCache.has(categoryId)) return fixtureCache.get(categoryId);
  const sectionType = SECTION_TYPES[categoryId];
  const legacy = {
    id: `chapter-matrix-${categoryId}`, projectId: 'project-matrix', title: `${categoryId} matrix`, subtitle: '',
    sectionType, layoutId: LAYOUTS[categoryId], status: 'drafting', guidance: {}, contentHtml: '',
    structuredData: {
      pages: [{ id: `page-matrix-${categoryId}`, contentHtml: '', structuredData: { pageStructure: 0 } }]
    }
  };
  const canonical = legacyChapterToCanonical(legacy, { categoryId });
  const page = canonical.pages[0];
  const operations = page.blocks.map((block) => ({
    id: block.id,
    props: propsFor(block, block.props.field),
    style: { ...COMPLETE_STYLE }
  }));
  const edited = applyCanonicalSemanticPatch(canonical, { pageId: page.id, blocks: operations });
  const derived = canonicalChapterToLegacy(edited, legacy);
  const saved = JSON.parse(JSON.stringify(synchronizeCanonicalCompatibility(edited, derived)));
  const persistedLegacy = JSON.parse(JSON.stringify(derived));
  const reopened = legacyChapterToCanonical(persistedLegacy, { previousCanonical: saved, categoryId });
  const synchronized = synchronizeCanonicalCompatibility(reopened, persistedLegacy);
  const row = chapterForLegacyExport({
    id: legacy.id,
    project_id: legacy.projectId,
    title: derived.title,
    subtitle: derived.subtitle || '',
    section_type: sectionType,
    layout_id: LAYOUTS[categoryId],
    status: derived.status || 'drafting',
    guidance_json: JSON.stringify(derived.guidance || {}),
    structured_data_json: JSON.stringify(derived.structuredData || {}),
    content_html: derived.contentHtml || '',
    canonical_data_json: JSON.stringify(saved)
  }, []);
  const result = { categoryId, legacy, canonical, edited, derived, saved, reopened, synchronized, row };
  fixtureCache.set(categoryId, result);
  return result;
}

function capability(block, format, inlineHtml = '') {
  return getBlockFormatCapabilities(block, inlineHtml).find((item) => item.format === format);
}

function expectedExportMarkers(descriptor) {
  const field = descriptor.field;
  switch (descriptor.type) {
    case 'heading': return [`${field} heading`];
    case 'list': return [`${field} one`, `${field} two`];
    case 'quote': return [`${field} quote`, `${field} attributor`];
    case 'callout': return [`${field} callout`, `${field} title`];
    case 'table': return [
      `${field} table caption`, `${field} header A`, `${field} header B`,
      `${field} row A`, `${field} row B`, `${field} table summary`
    ];
    case 'figure': return [`${field} alternative`, `${field} caption`, `${field} creator`, `${field} permission`];
    case 'diagram': return [`${field} alternative`];
    case 'productionNote': return [];
    case 'paragraph':
    default: return [`${field} authored`];
  }
}

describe('Phase 3 property-by-property canonical save/reopen matrix', () => {
  for (const categoryId of CATEGORIES) {
    it(`preserves every registered ${categoryId} field, complete style snapshot, and fingerprint`, () => {
      const fixture = buildCategoryFixture(categoryId);
      expect(projection(fixture.synchronized)).toEqual(projection(fixture.saved));
      expect(fixture.synchronized.compatibility.canonicalHash).toBe(fixture.saved.compatibility.canonicalHash);
      expect(fixture.synchronized.compatibility.legacyContentHash).toBe(fixture.saved.compatibility.legacyContentHash);
      expect(fixture.synchronized.compatibility.legacyRenderHash).toBe(fixture.saved.compatibility.legacyRenderHash);
      expect(fixture.synchronized.compatibility.legacyHash).toBe(fixture.saved.compatibility.legacyHash);

      for (const descriptor of CATEGORY_BLOCK_FIELDS[categoryId]) {
        const block = fixture.saved.pages[0].blocks.find((item) => item.props.field === descriptor.field);
        expect(block, `${categoryId}.${descriptor.field}`).toBeDefined();
        expect(block.style).toEqual(COMPLETE_STYLE);
        expect(block.props.semanticFormatVersion).toBe(1);
        const expected = propsFor(block, descriptor.field);
        if (block.type === 'figure') {
          const value = Array.isArray(block.props.value) ? block.props.value[0] : block.props.value;
          expect(value).toMatchObject(figureFor(descriptor.field));
        } else {
          expect(block.props).toMatchObject(expected);
        }
      }
    });
  }

  it('keeps explicit deletion and alias authority distinct from compatibility snapshots', () => {
    const legacy = {
      id: 'chapter-matrix-delete', projectId: 'project-matrix', title: 'Delete matrix', subtitle: '',
      sectionType: 'chapter', layoutId: 'longform-chapter', contentHtml: '<p>Canonical</p>',
      structuredData: { chapterText: '<p>Canonical</p>', manuscript: '<p>Alias</p>' }
    };
    const canonical = legacyChapterToCanonical(legacy, { categoryId: 'book' });
    const page = canonical.pages[0];
    const primary = page.blocks.find((block) => block.props.field === 'chapterText');
    const alias = page.blocks.find((block) => block.props.field === 'manuscript');
    const edited = applyCanonicalSemanticPatch(canonical, {
      pageId: page.id,
      blocks: [{ id: primary.id, props: { value: undefined } }]
    });
    const derived = canonicalChapterToLegacy(edited, legacy);
    expect(derived.structuredData.chapterText).toBeUndefined();
    expect(derived.structuredData.manuscript).toBe('<p>Alias</p>');
    const saved = synchronizeCanonicalCompatibility(edited, derived);
    const reopened = legacyChapterToCanonical(derived, { previousCanonical: saved, categoryId: 'book' });
    expect(reopened.pages[0].blocks.find((block) => block.id === primary.id).props.value).toBeUndefined();
    expect(reopened.pages[0].blocks.find((block) => block.id === alias.id).props.value).toBe('<p>Alias</p>');
  });
});

describe('Phase 3 capability warnings and tested fallback contracts', () => {
  it('warns for numbered-list semantics while preserving readable numbered text', () => {
    const block = { id: 'ordered', type: 'list', props: { ordered: true, value: ['One', 'Two'] }, children: [] };
    expect(capability(block, 'docx').status).toBe('fallback');
    expect(capability(block, 'docx').message).toMatch(/decimal prefixes/);
    expect(capability(block, 'pdf').status).toBe('fallback');
    expect(capability(block, 'epub').status).toBe('supported');
  });

  it('warns for unresolved publication links, reduced heading levels, tone, diagrams, and private notes', () => {
    const linked = {
      id: 'linked', type: 'paragraph', props: { value: 'Readable' }, children: [
        { id: 'root', type: 'text', text: 'Root', marks: [{ type: 'link', href: '/relative' }] },
        { id: 'fragment', type: 'text', text: 'Fragment', marks: [{ type: 'link', href: '#local' }] }
      ]
    };
    for (const format of ['docx', 'pdf', 'epub']) {
      expect(capability(linked, format).status).toBe('fallback');
      expect(capability(linked, format).message).toMatch(/readable text/);
    }
    const heading = { id: 'heading', type: 'heading', props: { level: 4, value: 'Heading' }, children: [] };
    expect(capability(heading, 'docx').status).toBe('fallback');
    expect(capability(heading, 'pdf').status).toBe('fallback');
    const callout = { id: 'callout', type: 'callout', props: { tone: 'warning', value: 'Callout' }, children: [] };
    expect(capability(callout, 'docx').status).toBe('fallback');
    expect(capability(callout, 'pdf').status).toBe('fallback');
    expect(capability(callout, 'epub').status).toBe('supported');
    const diagram = { id: 'diagram', type: 'diagram', props: { nodes: [{ label: 'Node' }], textAlternative: 'Alternative' }, children: [] };
    for (const format of ['docx', 'pdf', 'epub']) {
      expect(capability(diagram, format).status).toBe('fallback');
      expect(capability(diagram, format).message).toMatch(/text alternative/);
    }
    const privateNote = { id: 'private', type: 'productionNote', compatibility: { private: true }, props: { value: 'Secret' }, children: [] };
    expect(capability(privateNote, 'docx').message).toMatch(/intentionally excluded/);
    expect(capability(privateNote, 'json').status).toBe('supported');
  });

  it('does not misreport explicit false style values and describes crop-only imports honestly', () => {
    const block = {
      id: 'false-styles', type: 'paragraph', props: { value: 'Text' }, children: [],
      style: { keepWithNext: false, dropCap: false, textArt: false }
    };
    for (const format of ['screen', 'docx', 'pdf', 'epub']) {
      expect(capability(block, format).message).not.toMatch(/Keep-with-next|drop-cap positioning|Text-art styling/);
    }
    const figure = {
      id: 'figure', type: 'figure', props: {
        value: { src: PNG, sourceSrc: PNG, alt: 'Alt', caption: 'Caption', crop: { zoom: 1.5 }, rights: {} }
      }, children: []
    };
    expect(capability(figure, 'docx').message).toMatch(/imported crop-only metadata does not re-render pixels/);
  });
});

describe('Phase 3 all-category publication artifact matrix', () => {
  let docxBuffer;
  let pdfBuffer;
  let epubBuffer;
  let docxZip;
  let epubZip;

  beforeAll(async () => {
    const chapters = CATEGORIES.map((categoryId) => buildCategoryFixture(categoryId).row);
    const project = {
      id: 'project-matrix', title: 'Phase 3 property matrix', author_name: 'Matrix Author',
      coverConfig: { wordArt: { text: 'Matrix cover', fillMode: 'solid', fillColor: '#123456' } }
    };
    const formatting = { includeToc: false, fontSizePt: 11.5, lineSpacing: 1.45 };
    const metadata = { frontMatter: {}, backMatter: {}, language: 'en' };
    [docxBuffer, pdfBuffer, epubBuffer] = await Promise.all([
      generateDocxExport({ project, chapters, formatting, metadata }),
      generatePdfExport({ project, chapters, formatting, metadata }),
      generateEpubExport({ project, chapters, formatting, metadata, assets: [] })
    ]);
    [docxZip, epubZip] = await Promise.all([JSZip.loadAsync(docxBuffer), JSZip.loadAsync(epubBuffer)]);
  }, 60000);

  it('exports every authoritative non-alias property once in DOCX and retains style/fallback structures', async () => {
    const xml = await docxZip.file('word/document.xml').async('string');
    for (const categoryId of CATEGORIES) {
      for (const descriptor of CATEGORY_BLOCK_FIELDS[categoryId]) {
        const markers = expectedExportMarkers(descriptor);
        if (descriptor.aliasOf) {
          for (const marker of markers) expect(xml, `DOCX alias ${categoryId}.${descriptor.field}: ${marker}`).not.toContain(marker);
        } else {
          for (const marker of markers) expect(xml, `DOCX ${categoryId}.${descriptor.field}: ${marker}`).toContain(marker);
        }
      }
    }
    expect(xml).not.toContain('PRIVATE illustrationPrompt production');
    expect(xml).not.toContain('PRIVATE readAloudTip production');
    expect(xml).toContain('w:after="120"');
    expect(xml).toContain('w:line="360"');
    expect(xml).toContain('w:hanging="80"');
    expect(xml).toContain('w:left="120"');
    expect(xml).toMatch(/<w:t[^>]*>1\. <\/w:t>/);
    expect(xml).not.toContain('<w:keepNext/>');
    expect(xml).not.toContain('w:dropCap');
  });

  it('exports authoritative properties, native ordered lists, tone classes, and no private/alias duplicates in EPUB', async () => {
    const parts = await Promise.all(CATEGORIES.map((_, index) => epubZip.file(`OEBPS/chapter-${index + 1}.xhtml`).async('string')));
    parts.forEach((html, categoryIndex) => {
      const categoryId = CATEGORIES[categoryIndex];
      for (const descriptor of CATEGORY_BLOCK_FIELDS[categoryId]) {
        const markers = expectedExportMarkers(descriptor);
        if (descriptor.aliasOf) {
          for (const marker of markers) expect(html, `EPUB alias ${categoryId}.${descriptor.field}: ${marker}`).not.toContain(marker);
        } else {
          for (const marker of markers) expect(html, `EPUB ${categoryId}.${descriptor.field}: ${marker}`).toContain(marker);
        }
      }
      const descriptors = CATEGORY_BLOCK_FIELDS[categoryId];
      if (descriptors.some((descriptor) => descriptor.type === 'list')) expect(html).toContain('<ol');
      if (descriptors.some((descriptor) => descriptor.type === 'callout')) expect(html).toContain('callout-tone-warning');
      expect(html).not.toContain('PRIVATE ');
      expect(html).not.toContain('semantic-drop-cap');
      expect(html).not.toContain('semantic-text-art');
    });
  });

  it('retains authored text and readable figure/diagram fallbacks in decoded PDF content', () => {
    const text = decodedPdfText(pdfBuffer);
    for (const categoryId of CATEGORIES) {
      for (const descriptor of CATEGORY_BLOCK_FIELDS[categoryId]) {
        const markers = expectedExportMarkers(descriptor);
        if (descriptor.aliasOf) {
          for (const marker of markers) expect(text, `PDF alias ${categoryId}.${descriptor.field}: ${marker}`).not.toContain(marker);
        } else {
          for (const marker of markers) expect(text, `PDF ${categoryId}.${descriptor.field}: ${marker}`).toContain(marker);
        }
      }
    }
    expect(text).not.toContain('PRIVATE illustrationPrompt production');
    expect(text).not.toContain('PRIVATE readAloudTip production');
    expect(text).toContain('1. ');
    expect(text).toContain('2. ');
  });
});
