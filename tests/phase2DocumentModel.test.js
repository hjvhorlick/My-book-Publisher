import { describe, expect, it } from 'vitest';
import { legacyDocumentFixture } from './fixtures/legacyDocumentFixtures.js';
import {
  CANONICAL_SCHEMA_VERSION,
  canonicalBlocksToHtml,
  canonicalChapterToDocument,
  canonicalChapterToLegacy,
  canonicalChapterToLegacyPatch,
  htmlToInlineNodes,
  inlineNodesToHtml,
  legacyChapterToCanonical,
  normalizeLegacyPages,
  stableId,
  updateCanonicalBlock,
  validateCanonicalChapter
} from '../shared/documentModel.mjs';
import {
  BLOCK_REGISTRY,
  getCategoryBlockDescriptors,
  validateBlock
} from '../shared/blockRegistry.mjs';

const requireContract = require('../server/documentContract');

function asApiChapter(chapter) {
  return {
    ...chapter,
    projectId: chapter.project_id,
    sectionType: chapter.section_type,
    layoutId: chapter.layout_id,
    contentHtml: chapter.content_html,
    guidance: chapter.guidance_json || {}
  };
}

describe('Phase 2 canonical document and compatibility adapters', () => {
  it('round-trips every legacy category with stable identities and unknown fields', () => {
    for (const fixture of legacyDocumentFixture.chapters) {
      const chapter = asApiChapter(fixture);
      const canonical = legacyChapterToCanonical(chapter);
      expect(canonical.schemaVersion).toBe(CANONICAL_SCHEMA_VERSION);
      expect(validateCanonicalChapter(canonical).valid, fixture.id).toBe(true);
      expect(canonical.pages.length).toBe(normalizeLegacyPages(chapter).length);
      expect(canonical.pages.every((page) => page.blocks.length > 0), fixture.id).toBe(true);

      const again = legacyChapterToCanonical(chapter);
      expect(again.pages.map((page) => page.id)).toEqual(canonical.pages.map((page) => page.id));
      expect(again.pages.map((page) => page.blocks.map((block) => block.id))).toEqual(canonical.pages.map((page) => page.blocks.map((block) => block.id)));

      const restored = canonicalChapterToLegacy(canonical, chapter);
      expect(restored.title).toBe(chapter.title);
      expect(restored.contentHtml).toBe(chapter.contentHtml);
      expect(restored.structuredData).toEqual(chapter.structuredData);
      expect(restored.layoutId).toBe(chapter.layoutId);
      expect(restored.guidance).toEqual(chapter.guidance);
    }
  });

  it('preserves existing IDs, assigns deterministic IDs to legacy pages/blocks/inlines, and retains future fields', () => {
    const chapter = asApiChapter(legacyDocumentFixture.chapters.find((item) => item.id === 'ch-fixture-cookbook'));
    chapter.structuredData.futureField = { nested: ['keep'] };
    chapter.futureRootField = { keep: true };
    const canonical = legacyChapterToCanonical(chapter);
    const page = canonical.pages[0];
    expect(page.id).toBe(`${chapter.id}-page-1`);
    expect(page.blocks.every((block) => block.id.startsWith('block-'))).toBe(true);
    expect(page.blocks.every((block) => block.children.every((inline) => inline.id.startsWith('inline-')))).toBe(true);
    expect(stableId('block', chapter.id, page.id, 'headnote')).toBe(page.blocks.find((block) => block.props.field === 'headnote').id);

    const restored = canonicalChapterToLegacy(canonical, chapter);
    expect(restored.structuredData.futureField).toEqual({ nested: ['keep'] });
    expect(restored.futureRootField).toEqual({ keep: true });
  });

  it('derives legacy structured fields and HTML after a canonical block edit', () => {
    const chapter = asApiChapter(legacyDocumentFixture.chapters.find((item) => item.id === 'ch-fixture-book'));
    const canonical = legacyChapterToCanonical(chapter);
    const page = canonical.pages[0];
    const block = page.blocks.find((item) => item.props.field === 'chapterText');
    const edited = updateCanonicalBlock(canonical, page.id, block.id, {
      value: '<p>Canonical <strong>replacement</strong> words.</p>'
    });
    const restored = canonicalChapterToLegacy(edited, chapter);
    expect(restored.structuredData.pages[0].structuredData.chapterText).toBe('<p>Canonical <strong>replacement</strong> words.</p>');
    expect(restored.contentHtml).toContain('Canonical');
    expect(restored.contentHtml).toContain('<strong>replacement</strong>');
    expect(restored.structuredData.pages[1].contentHtml).toBe(chapter.structuredData.pages[1].contentHtml);
    expect(canonicalChapterToLegacyPatch(edited, chapter).structuredData).toBeTruthy();
  });

  it('keeps multi-page content and unknown fields when each category edits a semantic block', () => {
    const fields = {
      'ch-fixture-photo': 'curatorialNote',
      'ch-fixture-cookbook': 'headnote',
      'ch-fixture-magazine': 'articleBody',
      'ch-fixture-storybook': 'storyText',
      'ch-fixture-informational': 'overview',
      'ch-fixture-book': 'chapterText'
    };
    for (const fixture of legacyDocumentFixture.chapters) {
      const chapter = asApiChapter(fixture);
      const canonical = legacyChapterToCanonical(chapter);
      const page = canonical.pages[0];
      const block = page.blocks.find((item) => item.props.field === fields[fixture.id]);
      expect(block, fixture.id).toBeTruthy();
      const edited = updateCanonicalBlock(canonical, page.id, block.id, {
        value: `<p>Edited ${fixture.id} semantic words.</p>`
      });
      const restored = canonicalChapterToLegacy(edited, chapter);
      expect(JSON.stringify(restored), fixture.id).toContain(`Edited ${fixture.id} semantic words.`);
      expect(restored.structuredData.pages).toHaveLength(canonical.pages.length);
      if (chapter.structuredData.pages?.[1]) {
        expect(restored.structuredData.pages[1]?.contentHtml).toBe(chapter.structuredData.pages[1].contentHtml || '');
      }
      expect(restored.guidance).toEqual(chapter.guidance);
      if (chapter.structuredData.futureField) {
        expect(restored.structuredData.futureField).toEqual(chapter.structuredData.futureField);
      }
    }
  });

  it('does not trust a stale dirty flag or compatibility value over an edited canonical block', () => {
    const chapter = asApiChapter(legacyDocumentFixture.chapters.find((item) => item.id === 'ch-fixture-book'));
    const canonical = legacyChapterToCanonical(chapter);
    const page = canonical.pages[0];
    const block = page.blocks.find((item) => item.props.field === 'chapterText');
    const originalAppliedValue = block.compatibility.appliedValue;
    block.props.value = '<p>Direct canonical edit must win.</p>';
    // Deliberately leave compatibility.dirty false, appliedValue, and both
    // hashes untouched: a client need not maintain adapter bookkeeping.
    expect(canonical.compatibility.dirty).toBe(false);
    expect(block.compatibility.appliedValue).toEqual(originalAppliedValue);

    const restored = canonicalChapterToLegacy(canonical, chapter);
    expect(restored.structuredData.pages[0].structuredData.chapterText)
      .toBe('<p>Direct canonical edit must win.</p>');
    expect(restored.contentHtml).toContain('Direct canonical edit must win.');
  });

  it('represents inline marks with stable nodes and a readable HTML fallback', () => {
    const nodes = htmlToInlineNodes('<p>Hello <strong>bold</strong> and <em>italic</em>.</p>', 'block-inline');
    expect(nodes.map((node) => node.type)).toContain('text');
    expect(nodes.some((node) => node.marks.includes('bold'))).toBe(true);
    expect(nodes.some((node) => node.marks.includes('italic'))).toBe(true);
    expect(inlineNodesToHtml(nodes)).toContain('<strong>bold</strong>');
    expect(inlineNodesToHtml(nodes)).toContain('<em>italic</em>');
    expect(htmlToInlineNodes('<p>Hello <strong>bold</strong></p>', 'block-inline').map((node) => node.id))
      .toEqual(htmlToInlineNodes('<p>Hello <strong>bold</strong></p>', 'block-inline').map((node) => node.id));
  });

  it('validates registry descriptors and preserves unknown block types with warnings', () => {
    expect(Object.keys(BLOCK_REGISTRY)).toEqual(expect.arrayContaining(['paragraph', 'heading', 'list', 'quote', 'figure', 'table', 'callout', 'diagram']));
    expect(getCategoryBlockDescriptors('cookbook').some((item) => item.field === 'ingredientsHtml')).toBe(true);
    const unknown = { id: 'future-block', type: 'futureBlock', props: { future: true }, children: [] };
    const result = validateBlock(unknown);
    expect(result.errors).toHaveLength(0);
    expect(result.warnings.join(' ')).toContain('preserves unknown');
    const canonical = legacyChapterToCanonical(asApiChapter(legacyDocumentFixture.chapters[0]));
    canonical.pages[0].blocks.push(unknown);
    expect(validateCanonicalChapter(canonical).valid).toBe(true);
    expect(validateCanonicalChapter(canonical).warnings.join(' ')).toContain('futureBlock');
  });

  it('accepts pure canonical pages with a legacy base and preserves future adapter fields', () => {
    const chapter = asApiChapter(legacyDocumentFixture.chapters.find((item) => item.id === 'ch-fixture-book'));
    const canonical = legacyChapterToCanonical(chapter);
    canonical.futureCanonicalField = { keep: true };
    canonical.pages[0].futurePageField = 'keep';
    canonical.pages[0].blocks[0].futureBlockField = { keep: true };
    const reprojected = legacyChapterToCanonical(chapter, { previousCanonical: canonical });
    expect(reprojected.futureCanonicalField).toEqual({ keep: true });
    expect(reprojected.pages[0].futurePageField).toBe('keep');
    expect(reprojected.pages[0].blocks[0].futureBlockField).toEqual({ keep: true });

    const pure = JSON.parse(JSON.stringify(canonical));
    delete pure.compatibility;
    pure.pages.forEach((page) => {
      delete page.compatibility;
      page.blocks.forEach((block) => { delete block.compatibility; });
    });
    const restored = canonicalChapterToLegacy(pure, chapter);
    expect(restored.structuredData.pages).toHaveLength(chapter.structuredData.pages.length);
    expect(restored.structuredData.pages[1].contentHtml).toBe(chapter.structuredData.pages[1].contentHtml);
    expect(restored.guidance).toEqual(chapter.guidance);
  });

  it('provides a schema-v1 document view for the existing server validator', () => {
    const chapter = asApiChapter(legacyDocumentFixture.chapters.find((item) => item.id === 'ch-fixture-book'));
    const canonical = legacyChapterToCanonical(chapter);
    const document = canonicalChapterToDocument(canonical, {
      project: { id: chapter.projectId },
      assets: legacyDocumentFixture.assets.map((asset) => ({ id: asset.id })),
      notesAndReferences: []
    });
    expect(requireContract.validateDocumentContract(document).valid).toBe(true);
    expect(canonicalBlocksToHtml(canonical.pages[0])).toContain('First manuscript page');
  });
});
