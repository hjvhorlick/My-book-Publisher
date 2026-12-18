import { describe, expect, it } from 'vitest';
import { fixtureChapterAsDbRow, legacyDocumentFixture } from './fixtures/legacyDocumentFixtures.js';

const {
  DOCUMENT_SCHEMA_VERSION,
  mergeStructuredData,
  validateDocumentContract,
  createChapterDesignSnapshot,
  validateChapterDesignSnapshot,
  applyChapterDesignSnapshot
} = require('../server/documentContract');

function validDocument() {
  return {
    schemaVersion: DOCUMENT_SCHEMA_VERSION,
    project: { id: 'project-1', metadata: {}, cover: {}, globalStyles: {} },
    chapters: [{
      id: 'chapter-1',
      title: 'Chapter',
      pages: [{
        id: 'page-1',
        layoutId: 'longform-chapter',
        pageStyle: {},
        blocks: [{
          id: 'block-1',
          type: 'paragraph',
          role: 'body',
          props: {},
          style: {},
          assetRefs: ['asset-1'],
          children: [{ id: 'inline-1', type: 'text', text: 'Hello', marks: [] }]
        }]
      }]
    }],
    assets: [{ id: 'asset-1', original: 'data:image/png;base64,QQ==', renditions: [], alt: 'Alt', caption: '', rights: {} }],
    notesAndReferences: []
  };
}

describe('Phase 1 document contract', () => {
  it('accepts a versioned semantic document and rejects broken identities/references', () => {
    const valid = validDocument();
    expect(validateDocumentContract(valid).valid).toBe(true);

    const duplicate = validDocument();
    duplicate.chapters[0].pages.push({
      id: 'page-2',
      layoutId: 'longform-chapter',
      pageStyle: {},
      blocks: [{ id: 'block-1', type: 'paragraph', props: {}, style: {}, assetRefs: [], children: [] }]
    });
    expect(validateDocumentContract(duplicate).valid).toBe(false);

    const missingAsset = validDocument();
    missingAsset.chapters[0].pages[0].blocks[0].assetRefs = ['asset-missing'];
    expect(validateDocumentContract(missingAsset).valid).toBe(false);
    expect(validateDocumentContract({ ...validDocument(), schemaVersion: 999 }).valid).toBe(false);
  });

  it('deep-merges object patches, replaces arrays deliberately, and preserves unknown keys', () => {
    const current = {
      pages: [{ id: 'page-1', structuredData: { chapterText: 'Keep' } }],
      nested: { keep: 'yes', replace: 'old' },
      list: [1, 2],
      futureField: { unknown: true }
    };
    const merged = mergeStructuredData(current, { nested: { replace: 'new' }, list: [3] });

    expect(merged).toEqual({
      pages: current.pages,
      nested: { keep: 'yes', replace: 'new' },
      list: [3],
      futureField: { unknown: true }
    });
    expect(merged).not.toBe(current);
    expect(merged.nested).not.toBe(current.nested);
    expect(current.nested.replace).toBe('old');
  });

  it('retains malformed legacy JSON raw in an explicitly incomplete snapshot', () => {
    const original = fixtureChapterAsDbRow(legacyDocumentFixture.chapters.find((entry) => entry.id === 'ch-fixture-book'));
    const malformedStructured = '{"pages":[{"id":"page-1"';
    const malformedGuidance = '{"purpose":';
    const snapshot = createChapterDesignSnapshot({
      ...original,
      structured_data_json: malformedStructured,
      guidance_json: malformedGuidance
    });

    expect(snapshot.chapter.structuredDataRaw).toBe(malformedStructured);
    expect(snapshot.chapter.guidanceRaw).toBe(malformedGuidance);
    expect(snapshot.chapter.legacyJsonErrors).toHaveLength(2);
    expect(validateChapterDesignSnapshot(snapshot).valid).toBe(false);
    expect(() => applyChapterDesignSnapshot(snapshot, original)).toThrow(/Invalid chapter design snapshot/);
  });

  it('round-trips a complete chapter design and detects snapshot tampering', () => {
    const original = fixtureChapterAsDbRow(legacyDocumentFixture.chapters.find((entry) => entry.id === 'ch-fixture-book'));
    const snapshot = createChapterDesignSnapshot(original, { assetRefs: ['asset-nested'] });

    expect(snapshot.schemaVersion).toBe(DOCUMENT_SCHEMA_VERSION);
    expect(snapshot.kind).toBe('folio-quill.chapter-design');
    expect(snapshot.chapter.structuredData.pages).toHaveLength(2);
    expect(snapshot.chapter.layoutId).toBe('longform-chapter');
    expect(snapshot.chapter.guidance.purpose).toBe('Keep every page.');
    expect(snapshot.assetRefs).toEqual(['asset-nested']);
    expect(validateChapterDesignSnapshot(snapshot).valid).toBe(true);

    const current = {
      ...original,
      title: 'Changed title',
      content_html: '<p>Changed body</p>',
      layout_id: 'changed-layout',
      structured_data_json: JSON.stringify({ pages: [] }),
      guidance_json: '{}',
      version: 9
    };
    const restored = applyChapterDesignSnapshot(snapshot, current);
    expect(restored.title).toBe(original.title);
    expect(restored.content_html).toBe(original.content_html);
    expect(restored.layout_id).toBe(original.layout_id);
    expect(JSON.parse(restored.structured_data_json)).toEqual(JSON.parse(original.structured_data_json));
    expect(JSON.parse(restored.guidance_json)).toEqual(JSON.parse(original.guidance_json));
    expect(restored.id).toBe(current.id);
    expect(restored.project_id).toBe(current.project_id);
    expect(restored.version).toBe(current.version);

    const tampered = JSON.parse(JSON.stringify(snapshot));
    tampered.chapter.title = 'Tampered';
    expect(validateChapterDesignSnapshot(tampered).valid).toBe(false);
  });
});
