import {
  legacyChapterToCanonical,
  legacyPageForEditor,
  mergeLegacyChapterPatch,
  normalizeLegacyPages
} from '../../shared/documentModel.mjs';
import { applyCanonicalSemanticPatch } from '../../shared/semanticFormatting.mjs';

export const MIN_CHAPTER_PAGE_COUNT = 1;

function pageStructuredData(value) {
  const data = value && typeof value === 'object' ? { ...value } : {};
  delete data.pages;
  return data;
}

/**
 * Read a chapter's page list, migrating the legacy single-page chapter fields into
 * page one in memory. The persisted record is upgraded the first time it is saved.
 */
export function getChapterPages(chapter) {
  return normalizeLegacyPages(chapter);
}

/** Compose the chapter-shaped object expected by the page editor for one page.
 * Older API rows may not have a canonical snapshot yet. Project the complete
 * chapter before selecting the page so later pages get the same inspectors as
 * page one, without rewriting the saved row or replacing explicit bad data. */
export function getChapterPageForEditor(chapter, pageIndex = 0, { categoryId = null } = {}) {
  const pageChapter = legacyPageForEditor(chapter, pageIndex);
  if (!pageChapter || pageChapter.canonicalData !== undefined) return pageChapter;
  return {
    ...pageChapter,
    canonicalData: legacyChapterToCanonical(chapter, { categoryId })
  };
}

/** Convert a page-editor save into the chapter-row update expected by the API. */
export function buildChapterPagePatch(chapter, pageIndex = 0, updates = {}) {
  if (!chapter) return {};
  const pages = getChapterPages(chapter);
  const safeIndex = Math.max(0, Math.min(Number(pageIndex) || 0, pages.length - 1));
  const currentPage = pages[safeIndex];
  const nextPage = { ...currentPage };

  if (updates.title !== undefined) {
    if (safeIndex === 0) {
      // Page one carries the chapter heading and therefore supplies the Index label.
      nextPage.title = '';
    } else {
      nextPage.title = String(updates.title);
    }
  }
  if (updates.subtitle !== undefined) {
    nextPage.subtitle = String(updates.subtitle || '');
  }
  if (updates.contentHtml !== undefined) {
    nextPage.contentHtml = String(updates.contentHtml || '');
  }
  if (updates.structuredData && typeof updates.structuredData === 'object') {
    nextPage.structuredData = {
      ...currentPage.structuredData,
      ...pageStructuredData(updates.structuredData)
    };
  }

  const nextPages = pages.map((page, index) => index === safeIndex ? nextPage : page);
  const rootData = pageStructuredData(chapter.structuredData);
  const nextRootData = {
    ...rootData,
    ...(safeIndex === 0 ? nextPage.structuredData : {}),
    pages: nextPages
  };
  const patch = { structuredData: nextRootData };

  if (safeIndex === 0) {
    if (updates.title !== undefined) patch.title = String(updates.title);
    if (updates.subtitle !== undefined) patch.subtitle = String(updates.subtitle || '');
    if (updates.contentHtml !== undefined) patch.contentHtml = String(updates.contentHtml || '');
  }

  if (updates.sectionType !== undefined) patch.sectionType = updates.sectionType;
  if (updates.layoutId !== undefined) patch.layoutId = updates.layoutId;
  if (updates.semanticPatch) patch.semanticPatch = updates.semanticPatch;
  return patch;
}

/**
 * Build the chapter-shaped snapshot used by the read-only page preview.
 * The editor's unsaved draft patch (title, subtitle, content and structured
 * data — including the currently chosen layout) is merged over the saved
 * page so the author sees the finished page exactly as it stands right now,
 * before anything is written to the book. With no draft patch the saved
 * page is returned unchanged.
 */
export function buildChapterPagePreview(pageChapter, draftPatch = null, { categoryId = null } = {}) {
  if (!pageChapter) return null;
  if (!draftPatch || typeof draftPatch !== 'object') return pageChapter;

  const preview = { ...pageChapter };
  if (draftPatch.title !== undefined) preview.title = draftPatch.title;
  if (draftPatch.subtitle !== undefined) preview.subtitle = draftPatch.subtitle;
  if (draftPatch.contentHtml !== undefined) preview.contentHtml = draftPatch.contentHtml;
  if (draftPatch.sectionType !== undefined) preview.sectionType = draftPatch.sectionType;
  if (draftPatch.layoutId !== undefined) preview.layoutId = draftPatch.layoutId;
  const structuredPatch = pageStructuredData(draftPatch.structuredData);
  const semanticPatch = draftPatch.semanticPatch || structuredPatch.semanticPatch || null;
  delete structuredPatch.semanticPatch;
  preview.structuredData = {
    ...pageStructuredData(pageChapter.structuredData),
    ...structuredPatch
  };

  // The read-only renderer uses canonical blocks for semantic presentation.
  // Apply the same operations as a save to a cloned snapshot, but never write
  // them to the saved chapter or send a request merely because Preview opened.
  if (semanticPatch) {
    const canonical = pageChapter.canonicalData
      || legacyChapterToCanonical(preview, { categoryId });
    if (canonical) preview.canonicalData = applyCanonicalSemanticPatch(canonical, semanticPatch);
  }
  return preview;
}

/** Append a blank page while preserving the current chapter and its first-page title. */
export function appendChapterPage(chapter, sourcePageIndex = 0) {
  const pages = getChapterPages(chapter);
  if (!chapter || pages.length === 0) return pages;
  const safeIndex = Math.max(0, Math.min(Number(sourcePageIndex) || 0, pages.length - 1));
  const source = pages[safeIndex];
  const sourceStructure = Number(source.structuredData?.pageStructure);
  const pageId = `page-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return [
    ...pages,
    {
      id: pageId,
      title: '',
      subtitle: '',
      contentHtml: '',
      structuredData: {
        ...(Number.isInteger(sourceStructure) && sourceStructure >= 0
          ? { pageStructure: sourceStructure % 5 }
          : { pageStructure: 0 }),
        isFlipped: false,
        mosaicVariant: 0
      }
    }
  ];
}

/** Delete a page without ever allowing a chapter/Index entry to have zero pages. */
export function deleteChapterPage(chapter, pageIndex = 0) {
  const pages = getChapterPages(chapter);
  if (pages.length <= MIN_CHAPTER_PAGE_COUNT) {
    return { pages, deleted: false, activePageIndex: 0 };
  }

  const safeIndex = Math.max(0, Math.min(Number(pageIndex) || 0, pages.length - 1));
  const nextPages = pages.filter((_, index) => index !== safeIndex);
  return {
    pages: nextPages,
    deleted: true,
    activePageIndex: Math.min(safeIndex, nextPages.length - 1)
  };
}

/** Root structured-data patch used by page creation and deletion controls. */
export function buildChapterPagesPatch(chapter, pages) {
  if (!chapter) return {};
  const existingPages = getChapterPages(chapter);
  const nextPages = pages.length > 0 ? pages : existingPages;
  const rootData = pageStructuredData(chapter.structuredData);
  const firstPageData = pageStructuredData(nextPages[0]?.structuredData);
  const firstPageChanged = nextPages[0]?.id !== existingPages[0]?.id;

  return {
    structuredData: {
      ...(firstPageChanged ? firstPageData : { ...rootData, ...firstPageData }),
      pages: nextPages
    },
    ...(firstPageChanged ? { contentHtml: nextPages[0]?.contentHtml || '' } : {})
  };
}

/** Add the canonical projection to the same atomic chapter save as legacy data. */
export function buildCanonicalChapterSavePayload(chapter, patch, { categoryId = null } = {}) {
  if (!chapter || !patch) return patch || {};
  const semanticPatch = patch.semanticPatch || patch.structuredData?.semanticPatch || chapter.semanticPatch || null;
  const cleanPatch = { ...patch };
  if (cleanPatch.structuredData?.semanticPatch) {
    cleanPatch.structuredData = { ...cleanPatch.structuredData };
    delete cleanPatch.structuredData.semanticPatch;
  }
  delete cleanPatch.semanticPatch;
  const nextLegacyChapter = mergeLegacyChapterPatch(chapter, cleanPatch);
  let canonicalData = legacyChapterToCanonical(nextLegacyChapter, {
    previousCanonical: chapter.canonicalData || null,
    categoryId
  });
  if (semanticPatch) {
    const pageId = semanticPatch.pageId || patch.pageId || chapter.activePageId || canonicalData.pages?.[0]?.id;
    canonicalData = applyCanonicalSemanticPatch(canonicalData, { ...semanticPatch, pageId });
  }
  return { ...cleanPatch, canonicalData, ...(semanticPatch ? { semanticPatch: { ...semanticPatch, pageId: semanticPatch.pageId || canonicalData.pages?.[0]?.id } } : {}) };
}

export function getCanonicalChapter(chapter, { categoryId = null } = {}) {
  return legacyChapterToCanonical(chapter, {
    previousCanonical: chapter?.canonicalData || null,
    categoryId
  });
}
