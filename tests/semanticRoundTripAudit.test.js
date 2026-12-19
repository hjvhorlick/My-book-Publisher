import { describe, expect, it } from 'vitest';
import {
  canonicalChapterToLegacy,
  legacyChapterToCanonical,
  synchronizeCanonicalCompatibility
} from '../shared/documentModel.mjs';
import {
  applyCanonicalSemanticPatch,
  updateFigureBlock,
  updateTableBlock
} from '../shared/semanticFormatting.mjs';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGM4UaGBFTEMLQkAUtVaAV8W4QQAAAAASUVORK5CYII=';

function reopenSaved(edited, legacy, categoryId) {
  const derived = canonicalChapterToLegacy(edited, legacy);
  const saved = synchronizeCanonicalCompatibility(edited, derived);
  const reopened = legacyChapterToCanonical(derived, { previousCanonical: saved, categoryId });
  const synchronized = synchronizeCanonicalCompatibility(reopened, derived);
  return { derived, saved, reopened, synchronized };
}

function textLegacy() {
  const html = '<p>Original <strong>bold</strong> text</p><p>Sibling paragraph</p>';
  return {
    id: 'chapter-text-audit', projectId: 'project-audit', title: 'Text audit', subtitle: '',
    sectionType: 'chapter', layoutId: 'longform-chapter', status: 'drafting', guidance: {},
    contentHtml: html,
    structuredData: { pages: [{ id: 'page-text-audit', contentHtml: html, structuredData: { chapterText: html, pageStructure: 0 } }] }
  };
}

describe('Phase 3 semantic patch and fingerprint round-trip audits', () => {
  it('refreshes text children, preserves siblings, and distinguishes content from render fingerprints', () => {
    const legacy = textLegacy();
    const canonical = legacyChapterToCanonical(legacy, { categoryId: 'book' });
    const baseline = synchronizeCanonicalCompatibility(canonical, legacy);
    const page = canonical.pages[0];
    const block = page.blocks.find((item) => item.props.field === 'chapterText');
    const siblingBefore = JSON.stringify(page.blocks.find((item) => item.id !== block.id));
    const value = '<p>Revised <em>italic</em> and <a href="https://example.com">linked</a> text</p>';
    const edited = applyCanonicalSemanticPatch(canonical, {
      pageId: page.id,
      blocks: [{ id: block.id, props: { value }, style: { spaceAfterPt: 14, alignment: 'right' } }]
    });
    const editedBlock = edited.pages[0].blocks.find((item) => item.id === block.id);
    expect(editedBlock.children).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: 'italic', marks: ['italic'] }),
      expect.objectContaining({ text: 'linked', marks: [{ type: 'link', href: 'https://example.com' }] })
    ]));
    expect(editedBlock.props.sourceHtml).toBe(value);
    expect(JSON.stringify(edited.pages[0].blocks.find((item) => item.id !== block.id))).toBe(siblingBefore);

    const { saved, synchronized } = reopenSaved(edited, legacy, 'book');
    expect(synchronized.compatibility.canonicalHash).toBe(saved.compatibility.canonicalHash);
    expect(synchronized.compatibility.legacyHash).toBe(saved.compatibility.legacyHash);
    expect(saved.compatibility.legacyContentHash).not.toBe(baseline.compatibility.legacyContentHash);
    expect(saved.compatibility.legacyRenderHash).not.toBe(baseline.compatibility.legacyRenderHash);

    const styleOnly = applyCanonicalSemanticPatch(canonical, {
      pageId: page.id, blocks: [{ id: block.id, style: { spaceAfterPt: 14, alignment: 'right' } }]
    });
    const styleSaved = reopenSaved(styleOnly, legacy, 'book').saved;
    expect(styleSaved.compatibility.legacyContentHash).toBe(baseline.compatibility.legacyContentHash);
    expect(styleSaved.compatibility.legacyRenderHash).not.toBe(baseline.compatibility.legacyRenderHash);
  });

  it('round-trips table headers, rows, caption, summary, and style without a reopen hash change', () => {
    const legacy = {
      id: 'chapter-table-audit', projectId: 'project-audit', title: 'Table audit', subtitle: '',
      sectionType: 'informational_unit', layoutId: 'info-reference-unit', status: 'drafting', guidance: {},
      contentHtml: '<p>Guide overview</p>',
      structuredData: { pages: [{ id: 'page-table-audit', contentHtml: '<p>Guide overview</p>', structuredData: {
        overview: '<p>Guide overview</p>', pageStructure: 0,
        dataTable: { caption: 'Old', headers: ['Old'], rows: [['Old cell']], summary: '' }
      } }] }
    };
    const canonical = legacyChapterToCanonical(legacy, { categoryId: 'informational' });
    const page = canonical.pages[0];
    const block = page.blocks.find((item) => item.props.field === 'dataTable');
    const table = {
      caption: 'Accessible comparison', headers: ['Plan', 'Benefit'],
      rows: [['Basic', 'Readable'], ['Plus', 'Native headers']], summary: 'Compare both plans.'
    };
    const updated = updateTableBlock(block, table);
    const edited = applyCanonicalSemanticPatch(canonical, {
      pageId: page.id,
      blocks: [{ id: block.id, props: updated.props, style: { spaceAfterPt: 9, keepWithNext: true } }]
    });
    const { derived, saved, reopened, synchronized } = reopenSaved(edited, legacy, 'informational');
    expect(derived.structuredData.pages[0].structuredData.dataTable).toEqual(table);
    const reopenedBlock = reopened.pages[0].blocks.find((item) => item.id === block.id);
    expect(reopenedBlock.props.value).toEqual(table);
    expect(reopenedBlock.style).toMatchObject({ spaceAfterPt: 9, keepWithNext: true });
    expect(reopenedBlock.props.semanticFormatVersion).toBe(1);
    expect(synchronized.compatibility.canonicalHash).toBe(saved.compatibility.canonicalHash);
    expect(synchronized.compatibility.legacyHash).toBe(saved.compatibility.legacyHash);
  });

  it('round-trips nested figure metadata and asset refs without changing its sibling or reopen hash', () => {
    const legacy = {
      id: 'chapter-figure-audit', projectId: 'project-audit', title: 'Figure audit', subtitle: '',
      sectionType: 'photo_spread', layoutId: 'photo-gallery-grid', status: 'drafting', guidance: {},
      contentHtml: '<p>Gallery note</p>',
      structuredData: { pages: [{ id: 'page-figure-audit', contentHtml: '<p>Gallery note</p>', structuredData: {
        curatorialNote: '<p>Gallery note</p>', pageStructure: 0,
        captions: [
          { src: '/old.png', imageUrl: PNG, title: 'First', altText: 'First alt' },
          { imageUrl: PNG, title: 'Second', altText: 'Second alt', rights: { creator: 'Second creator' } }
        ]
      } }] }
    };
    const canonical = legacyChapterToCanonical(legacy, { categoryId: 'photobook' });
    const baseline = synchronizeCanonicalCompatibility(canonical, legacy);
    const page = canonical.pages[0];
    const block = page.blocks.find((item) => item.props.field === 'captions');
    const siblingBefore = JSON.stringify(block.props.value[1]);
    const updated = updateFigureBlock(block, 0, {
      assetId: 'rendition-1', sourceAssetId: 'original-1', sourceSrc: '', src: PNG,
      alt: 'First accessible alt', caption: 'First revised caption', location: 'Benoni',
      crop: { zoom: 1.5, focalX: 0.4, focalY: 0.6 },
      rights: { creator: 'First creator', license: 'CC BY 4.0', licenseUrl: 'https://example.com/license', sourceUrl: '', note: 'Permission recorded' }
    });
    const edited = applyCanonicalSemanticPatch(canonical, { pageId: page.id, blocks: [{ id: block.id, props: updated.props }] });
    const editedBlock = edited.pages[0].blocks.find((item) => item.id === block.id);
    expect(JSON.stringify(editedBlock.props.value[1])).toBe(siblingBefore);
    expect(editedBlock.assetRefs).toEqual(['original-1', 'rendition-1']);

    const { derived, saved, reopened, synchronized } = reopenSaved(edited, legacy, 'photobook');
    const savedBlock = saved.pages[0].blocks.find((item) => item.id === block.id);
    const reopenedBlock = reopened.pages[0].blocks.find((item) => item.id === block.id);
    expect(saved.compatibility.canonicalHash).not.toBe(baseline.compatibility.canonicalHash);
    expect(reopenedBlock.props.value[0]).toMatchObject({
      assetId: 'rendition-1', sourceAssetId: 'original-1', src: PNG, imageUrl: PNG, alt: 'First accessible alt',
      caption: 'First revised caption', crop: expect.objectContaining({ zoom: 1.5, focalX: 0.4 }),
      rights: expect.objectContaining({ creator: 'First creator', note: 'Permission recorded' })
    });
    expect(JSON.stringify(reopenedBlock.props.value[1])).toBe(siblingBefore);
    expect(reopenedBlock.assetRefs).toEqual(['original-1', 'rendition-1']);
    expect(derived.structuredData.pages[0].structuredData.captions[0]).toMatchObject({
      assetId: 'rendition-1', sourceAssetId: 'original-1', altText: 'First accessible alt', title: 'First revised caption'
    });
    expect(synchronized.compatibility.canonicalHash).toBe(saved.compatibility.canonicalHash);
    expect(synchronized.compatibility.legacyHash).toBe(saved.compatibility.legacyHash);
    expect(savedBlock.props.value[0].alt).toBe('First accessible alt');
  });
});
