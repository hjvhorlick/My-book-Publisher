import { describe, expect, it } from 'vitest';
import { legacyDocumentFixture } from './fixtures/legacyDocumentFixtures.js';
import {
  appendChapterPage,
  buildCanonicalChapterSavePayload,
  buildChapterPagePatch,
  buildChapterPagesPatch,
  deleteChapterPage
} from '../src/utils/chapterPages.js';
import { mergeLegacyChapterPatch } from '../shared/documentModel.mjs';

const { deriveFromCanonical } = require('../server/canonicalDocument');

function asApiChapter(chapter) {
  return {
    ...chapter,
    projectId: chapter.project_id,
    sectionType: chapter.section_type,
    layoutId: chapter.layout_id,
    contentHtml: chapter.content_html,
    guidance: chapter.guidance_json || {},
    version: 1
  };
}

describe('Phase 2 browser/server save adapter conformance', () => {
  it('derives the same legacy chapter from the exact payload created by the browser helper', () => {
    for (const fixture of legacyDocumentFixture.chapters) {
      const chapter = asApiChapter(fixture);
      const pageIndex = chapter.structuredData.pages?.length > 1 ? 1 : 0;
      const updates = {
        title: pageIndex === 0 ? `${chapter.title} edited` : 'Later page edited',
        subtitle: 'Adapter subtitle',
        contentHtml: '<p>Browser adapter words.</p>',
        structuredData: {
          ...(pageIndex === 0 ? { chapterText: '<p>Browser adapter words.</p>' } : { marginNote: '<p>Browser adapter words.</p>' }),
          pageStructure: 4,
          futureAdapterField: { keep: true }
        }
      };
      const legacyPatch = buildChapterPagePatch(chapter, pageIndex, updates);
      const payload = buildCanonicalChapterSavePayload(chapter, legacyPatch);
      const derived = deriveFromCanonical(payload.canonicalData, chapter);
      const expected = mergeLegacyChapterPatch(chapter, legacyPatch);
      expect(derived.title, fixture.id).toBe(expected.title);
      expect(derived.contentHtml, fixture.id).toBe(expected.contentHtml);
      expect(derived.structuredData, fixture.id).toEqual(expected.structuredData);
      expect(derived.structuredData.pages[pageIndex].title).toBe(pageIndex === 0 ? '' : 'Later page edited');
      expect(payload.canonicalData.pages[pageIndex].id).toBe(chapter.structuredData.pages?.[pageIndex]?.id || `${chapter.id}-page-1`);
    }
  });

  it('keeps append and delete operations atomic with their canonical projection', () => {
    const chapter = asApiChapter(legacyDocumentFixture.chapters.find((item) => item.id === 'ch-fixture-book'));
    const appended = appendChapterPage(chapter, 1);
    const appendPatch = buildChapterPagesPatch(chapter, appended);
    const appendPayload = buildCanonicalChapterSavePayload(chapter, appendPatch);
    const afterAppend = deriveFromCanonical(appendPayload.canonicalData, chapter);
    expect(afterAppend.structuredData.pages).toHaveLength(3);
    expect(afterAppend.structuredData.pages[2].id).toBe(appended[2].id);

    const deleted = deleteChapterPage(afterAppend, 1);
    const deletePatch = buildChapterPagesPatch(afterAppend, deleted.pages);
    const deletePayload = buildCanonicalChapterSavePayload(afterAppend, deletePatch);
    const afterDelete = deriveFromCanonical(deletePayload.canonicalData, afterAppend);
    expect(afterDelete.structuredData.pages.map((page) => page.id)).toEqual(deleted.pages.map((page) => page.id));
    expect(afterDelete.title).toBe(afterAppend.title);
  });
});
