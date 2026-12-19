const FINAL_PUBLICATION_FORMATS = new Set(['docx', 'pdf', 'epub']);
const SUPPORTED_EXPORT_FORMATS = new Set([...FINAL_PUBLICATION_FORMATS, 'json']);

function unfinishedChapterSummaries(chapters = []) {
  return chapters
    .filter((chapter) => chapter.status !== 'completed' && chapter.status !== 'skipped')
    .map((chapter) => ({
      id: chapter.id,
      title: chapter.title || 'Untitled chapter',
      status: chapter.status || 'drafting'
    }));
}

/**
 * Return an HTTP-ready error when a requested export is not finalized.
 * JSON without a chapterId is a project backup, not a publication export.
 */
function getExportCompletionError({ project, chapters = [], format, chapterId = '' }) {
  if (chapterId) {
    const chapter = chapters.find((item) => item.id === chapterId);
    if (!chapter) {
      return {
        status: 404,
        code: 'CHAPTER_NOT_FOUND',
        error: 'Chapter not found in this book. No export was created.'
      };
    }
    if (chapter.status !== 'completed') {
      return {
        status: 409,
        code: 'CHAPTER_NOT_COMPLETED',
        error: `Mark “${chapter.title || 'this chapter'}” as completed before exporting it. No export was created.`,
        chapter: { id: chapter.id, title: chapter.title, status: chapter.status || 'drafting' }
      };
    }
    return null;
  }

  // Backups remain available while writing so authors do not lose their work.
  if (format === 'json') return null;

  const unfinishedChapters = unfinishedChapterSummaries(chapters);
  const exportableChapters = chapters.filter((chapter) => chapter.status !== 'skipped');
  const projectCompleted = project?.status === 'completed';
  if (!projectCompleted || exportableChapters.length === 0 || unfinishedChapters.length > 0) {
    return {
      status: 409,
      code: 'BOOK_NOT_COMPLETED',
      error: exportableChapters.length === 0
        ? 'Add at least one non-skipped chapter before exporting the full book. No export was created.'
        : unfinishedChapters.length > 0
          ? 'Complete every non-skipped chapter and mark the book as completed before exporting the full book. No export was created.'
          : 'Mark the book as completed before exporting the full book. No export was created.',
      projectStatus: project?.status || 'in_progress',
      unfinishedChapters
    };
  }
  return null;
}

function selectExportChapters(chapters = [], chapterId = '') {
  return chapterId ? chapters.filter((chapter) => chapter.id === chapterId) : chapters;
}

module.exports = {
  FINAL_PUBLICATION_FORMATS,
  SUPPORTED_EXPORT_FORMATS,
  getExportCompletionError,
  selectExportChapters,
  unfinishedChapterSummaries
};
