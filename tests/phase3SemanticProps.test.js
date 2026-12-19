import { describe, expect, it } from 'vitest';
import {
  canonicalBlocksToHtml,
  canonicalChapterToLegacy,
  legacyChapterToCanonical,
  synchronizeCanonicalCompatibility,
  validateCanonicalChapter
} from '../shared/documentModel.mjs';
import {
  applyCanonicalSemanticPatch,
  canonicalBlocksToSemanticHtml,
  getBlockFormatCapabilities
} from '../shared/semanticFormatting.mjs';
import { buildCanonicalChapterSavePayload, buildChapterPagePatch } from '../src/utils/chapterPages.js';
import { fixtureChapterAsDbRow, legacyDocumentFixture } from './fixtures/legacyDocumentFixtures.js';

const {
  createChapterDesignSnapshot,
  validateChapterDesignSnapshot,
  applyChapterDesignSnapshot
} = require('../server/documentContract');
const { deriveFromCanonical } = require('../server/canonicalDocument');
const { chapterForLegacyExport } = require('../server/exportAdapter');

function apiFixture(id) {
  const fixture = legacyDocumentFixture.chapters.find((chapter) => chapter.id === id);
  return {
    ...fixture,
    projectId: fixture.project_id,
    sectionType: fixture.section_type,
    layoutId: fixture.layout_id,
    contentHtml: fixture.content_html,
    guidance: fixture.guidance_json || {},
    structuredData: fixture.structuredData
  };
}

function blockFor(canonical, field) {
  return canonical.pages[0].blocks.find((block) => block.props.field === field);
}

describe('Phase 3 semantic property integration', () => {
  it('converts legacy paragraph, list, newline, and array sources without empty ordered lists', () => {
    const sources = [
      '<p>One <strong>bold</strong></p><p>Two</p>',
      '<ul><li>One</li><li>Two <em>italic</em></li></ul>',
      'One\nTwo',
      ['One', 'Two']
    ];
    for (const value of sources) {
      const html = canonicalBlocksToSemanticHtml([{
        id: 'ordered-list', type: 'list', props: { value, ordered: true, semanticFormatVersion: 1 }, style: {}, children: []
      }]);
      expect(html).toContain('<ol');
      expect(html).toContain('<li>One');
      expect(html).toContain('Two');
      expect(html).not.toContain('<ol></ol>');
    }
    expect(canonicalBlocksToSemanticHtml([{
      id: 'empty-list', type: 'list', props: { value: '', ordered: true, semanticFormatVersion: 1 }, style: {}, children: []
    }])).toBe('');
  });

  it('merges inspector props and styles atomically while retaining unknown canonical props', () => {
    const chapter = apiFixture('ch-fixture-book');
    const canonical = legacyChapterToCanonical(chapter, { categoryId: 'book' });
    const quote = blockFor(canonical, 'epigraph');
    quote.props.futureProp = { retained: true };
    chapter.canonicalData = canonical;
    const semanticPatch = {
      pageId: canonical.pages[0].id,
      blocks: [{ id: quote.id, props: { attribution: 'A. Author' }, style: { spaceAfterPt: 12, alignment: 'right' } }]
    };
    const patch = buildChapterPagePatch(chapter, 0, { semanticPatch });
    const payload = buildCanonicalChapterSavePayload(chapter, patch, { categoryId: 'book' });
    const savedQuote = blockFor(payload.canonicalData, 'epigraph');
    expect(savedQuote.props).toMatchObject({ attribution: 'A. Author', futureProp: { retained: true } });
    expect(savedQuote.style).toMatchObject({ spaceAfterPt: 12, alignment: 'right' });
    expect(validateCanonicalChapter(payload.canonicalData).valid).toBe(true);
    const derived = deriveFromCanonical(payload.canonicalData, chapter);
    expect(derived.contentHtml).toContain('A. Author');
    expect(derived.contentHtml).toContain('margin-bottom:12pt');
  });

  it('retains informational diagramNodes and emits only an honest readable fallback', () => {
    const chapter = apiFixture('ch-fixture-informational');
    const canonical = legacyChapterToCanonical(chapter, { categoryId: 'informational' });
    const diagram = blockFor(canonical, 'diagramNodes');
    expect(diagram.props.value).toEqual(chapter.structuredData.diagramNodes);
    expect(validateCanonicalChapter(canonical).valid).toBe(true);
    const nodeFallback = canonicalBlocksToSemanticHtml([diagram]);
    expect(nodeFallback).toContain('Nested diagram label');
    expect(nodeFallback).toContain('Diagram detail words');
    expect(nodeFallback).not.toContain('<svg');

    const edited = applyCanonicalSemanticPatch(canonical, {
      pageId: canonical.pages[0].id,
      blocks: [{ id: diagram.id, props: { textAlternative: 'Input becomes a verified output.' } }]
    });
    const derived = canonicalChapterToLegacy(edited, chapter);
    expect(derived.structuredData.diagramNodes).toEqual(chapter.structuredData.diagramNodes);
    expect(derived.contentHtml).toContain('Input becomes a verified output.');
    expect(derived.contentHtml).toContain('data-block-type="diagram"');
    expect(canonicalBlocksToHtml(edited.pages[0])).toContain('Input becomes a verified output.');
    const saved = synchronizeCanonicalCompatibility(edited, derived);
    const reopened = legacyChapterToCanonical(derived, { previousCanonical: saved, categoryId: 'informational' });
    expect(blockFor(reopened, 'diagramNodes').props.textAlternative).toBe('Input becomes a verified output.');
    expect(blockFor(reopened, 'diagramNodes').props.value).toEqual(chapter.structuredData.diagramNodes);
    expect(getBlockFormatCapabilities(blockFor(reopened, 'diagramNodes')).find((item) => item.format === 'screen').message)
      .toMatch(/no active template screen renderer/);

    const originalRow = fixtureChapterAsDbRow(legacyDocumentFixture.chapters.find((item) => item.id === chapter.id));
    const row = {
      ...originalRow,
      structured_data_json: JSON.stringify(derived.structuredData),
      content_html: derived.contentHtml,
      canonical_data_json: JSON.stringify(saved)
    };
    const snapshot = createChapterDesignSnapshot(row);
    expect(validateChapterDesignSnapshot(snapshot).valid, validateChapterDesignSnapshot(snapshot).errors.join(' ')).toBe(true);
  });

  it('rejects invalid known props and raw figure/table shapes at canonical validation', () => {
    const cases = [
      ['ch-fixture-informational', 'calloutTitle', { level: 5 }, /level/],
      ['ch-fixture-informational', 'learningObjectives', { ordered: 'yes' }, /ordered/],
      ['ch-fixture-book', 'epigraph', { attribution: { name: 'Invalid' } }, /attribution/],
      ['ch-fixture-informational', 'calloutBody', { tone: 'urgent' }, /tone/],
      ['ch-fixture-informational', 'diagramNodes', { nodes: {} }, /nodes/],
      ['ch-fixture-informational', 'dataTable', { value: { headers: ['H'], rows: {} } }, /rows/],
      ['ch-fixture-photo', 'captions', { value: { src: '/image.png', alt: 'Alt', crop: { zoom: 4 } } }, /zoom/]
    ];
    for (const [fixtureId, field, props, message] of cases) {
      const chapter = apiFixture(fixtureId);
      const canonical = legacyChapterToCanonical(chapter);
      const block = blockFor(canonical, field);
      Object.assign(block.props, props, { semanticFormatVersion: 1 });
      const result = validateCanonicalChapter(canonical);
      expect(result.valid, `${field}: ${result.errors.join(' ')}`).toBe(false);
      expect(result.errors.join(' ')).toMatch(message);
    }
  });

  it('trace invalid canonical data through route derivation, snapshots, restore, and export', () => {
    const chapter = apiFixture('ch-fixture-informational');
    const canonical = legacyChapterToCanonical(chapter, { categoryId: 'informational' });
    blockFor(canonical, 'calloutTitle').props.level = 9;
    expect(validateCanonicalChapter(canonical).valid).toBe(false);
    expect(() => deriveFromCanonical(canonical, chapter)).toThrow(/failed validation/);

    const originalRow = fixtureChapterAsDbRow(legacyDocumentFixture.chapters.find((item) => item.id === chapter.id));
    const invalidRow = { ...originalRow, canonical_data_json: JSON.stringify(canonical) };
    const snapshot = createChapterDesignSnapshot(invalidRow);
    expect(validateChapterDesignSnapshot(snapshot).valid).toBe(false);
    expect(() => applyChapterDesignSnapshot(snapshot, originalRow)).toThrow(/Invalid chapter design snapshot/);
    expect(() => chapterForLegacyExport(invalidRow, [])).toThrow(/Cannot export invalid canonical chapter/);
  });
});
