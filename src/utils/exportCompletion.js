export function getExportCompletionState(project, chapters = []) {
  const exportableChapters = chapters.filter((chapter) => chapter.status !== 'skipped');
  const unfinishedChapters = exportableChapters.filter((chapter) => chapter.status !== 'completed');
  const chaptersReady = exportableChapters.length > 0 && unfinishedChapters.length === 0;
  const projectCompleted = project?.status === 'completed';
  return {
    exportableChapters,
    unfinishedChapters,
    chaptersReady,
    projectCompleted,
    bookCompleted: projectCompleted && chaptersReady
  };
}
