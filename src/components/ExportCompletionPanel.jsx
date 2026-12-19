import React, { useState } from 'react';
import { CheckCircle2, Download, FileJson, LockKeyhole } from 'lucide-react';
import { downloadExportFile } from '../api/client';
import { getExportCompletionState } from '../utils/exportCompletion';

const FORMAT_LABELS = { epub: 'EPUB', pdf: 'PDF', docx: 'DOCX' };

/** Finalization controls belong here, on Export—not in the writing studio. */
export default function ExportCompletionPanel({
  project,
  chapters = [],
  currentChapter = null,
  onUpdateProject,
  onUpdateChapter,
  notify = () => {}
}) {
  const [chapterFormat, setChapterFormat] = useState('epub');
  const [busy, setBusy] = useState('');
  const state = getExportCompletionState(project, chapters);
  const chapterCompleted = currentChapter?.status === 'completed';
  const chapterBusy = busy === `chapter-${chapterFormat}`;

  const run = async (key, action) => {
    setBusy(key);
    try { await action(); } finally { setBusy(''); }
  };

  const downloadChapter = () => run(`chapter-${chapterFormat}`, async () => {
    if (!currentChapter || !chapterCompleted) {
      notify('Mark the selected chapter as completed before exporting it.', 'error');
      return;
    }
    try {
      await downloadExportFile(
        project.id,
        chapterFormat,
        `${currentChapter.title || 'chapter'}.${chapterFormat}`,
        { chapterId: currentChapter.id }
      );
      notify(`Downloaded ${FORMAT_LABELS[chapterFormat]} for “${currentChapter.title}”.`);
    } catch (error) {
      notify(error.message || 'Chapter export failed.', 'error');
    }
  });

  const toggleChapter = () => run('chapter-status', async () => {
    if (!currentChapter || !onUpdateChapter) return;
    const nextStatus = chapterCompleted ? 'drafting' : 'completed';
    try {
      await onUpdateChapter(currentChapter.id, { status: nextStatus });
      notify(nextStatus === 'completed' ? `Chapter “${currentChapter.title}” marked complete.` : `Chapter “${currentChapter.title}” reopened for writing.`);
    } catch (error) {
      notify(error.message || 'Could not update chapter completion.', 'error');
    }
  });

  const toggleBook = () => run('book', async () => {
    if (!onUpdateProject) return;
    const nextStatus = state.projectCompleted ? 'in_progress' : 'completed';
    if (nextStatus === 'completed' && !state.chaptersReady) {
      notify('Complete every non-skipped chapter before marking the book complete.', 'error');
      return;
    }
    try {
      await onUpdateProject({ status: nextStatus });
      notify(nextStatus === 'completed' ? 'Book marked complete. Full-book exports are unlocked.' : 'Book reopened for writing. Full-book exports are locked.');
    } catch (error) {
      notify(error.message || 'Could not update book completion.', 'error');
    }
  });

  const downloadBackup = () => run('backup', async () => {
    try {
      await downloadExportFile(project.id, 'json', `${project.title || 'book'}-backup.json`);
      notify('Downloaded a JSON project backup. This is not a final publication file.');
    } catch (error) {
      notify(error.message || 'Backup failed.', 'error');
    }
  });

  return (
    <section
      aria-label="Export completion"
      className="rounded-3xl p-5 sm:p-6 space-y-4"
      style={{ backgroundColor: 'rgba(6, 17, 40, 0.92)', border: '1.5px solid rgba(229, 184, 75, 0.58)', color: '#FDE08D' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            {state.bookCompleted ? <CheckCircle2 className="w-5 h-5 text-emerald-300" /> : <LockKeyhole className="w-5 h-5 text-[#F5C451]" />}
            Completion before final export
          </h2>
          <p className="mt-1 text-xs sm:text-sm italic text-[#F3D78B]">
            Preview anytime. Chapter files unlock when that chapter is complete; full-book files unlock when the book is complete.
          </p>
        </div>
        <button
          type="button"
          onClick={downloadBackup}
          disabled={Boolean(busy)}
          className="min-h-10 px-3 py-2 rounded-xl text-xs font-bold touch-manipulation disabled:opacity-50"
          style={{ backgroundColor: 'rgba(229, 184, 75, 0.14)', border: '1px solid rgba(229, 184, 75, 0.55)', color: '#FDE08D' }}
        >
          <FileJson className="inline w-4 h-4 mr-1.5" /> JSON backup
        </button>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-2xl p-3" style={{ backgroundColor: 'rgba(255,255,255,0.06)' }}>
          <div className="text-xs font-bold">{currentChapter ? currentChapter.title : 'Select a chapter above'}</div>
          <div className="mt-1 text-[11px] text-[#F3D78B]">
            Status: <strong>{currentChapter?.status || 'none'}</strong>
          </div>
          <button
            type="button"
            onClick={toggleChapter}
            disabled={!currentChapter || !onUpdateChapter || Boolean(busy)}
            className="mt-2 min-h-9 w-full px-3 py-1.5 rounded-lg text-[11px] font-bold touch-manipulation disabled:opacity-50"
            style={{ backgroundColor: 'rgba(229, 184, 75, 0.14)', color: '#FDE08D', border: '1px solid rgba(229, 184, 75, 0.45)' }}
          >
            {busy === 'chapter-status' ? 'Saving chapter…' : chapterCompleted ? 'Reopen chapter for writing' : 'Mark chapter complete'}
          </button>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="text-[11px] font-bold">
              Chapter format
              <select
                aria-label="Chapter export format"
                value={chapterFormat}
                onChange={(event) => setChapterFormat(event.target.value)}
                className="mt-1 min-h-10 block rounded-lg px-2 text-sm"
                style={{ backgroundColor: '#061128', color: '#FDE08D', border: '1px solid rgba(229, 184, 75, 0.6)' }}
              >
                {Object.entries(FORMAT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <button
              type="button"
              onClick={downloadChapter}
              disabled={!currentChapter || !chapterCompleted || Boolean(busy)}
              className="min-h-10 flex-1 px-3 py-2 rounded-xl text-xs font-bold touch-manipulation disabled:opacity-50"
              style={{ backgroundColor: '#E5B84B', color: '#061128' }}
            >
              <Download className="inline w-4 h-4 mr-1.5" />
              {chapterBusy ? 'Creating chapter file…' : chapterCompleted ? `Download chapter ${FORMAT_LABELS[chapterFormat]}` : 'Complete chapter to export'}
            </button>
          </div>
        </div>

        <div className="rounded-2xl p-3" style={{ backgroundColor: 'rgba(255,255,255,0.06)' }}>
          <div className="text-xs font-bold">Full book · {state.projectCompleted ? 'marked complete' : 'still in progress'}</div>
          <p className="mt-1 text-[11px] leading-relaxed text-[#F3D78B]">
            {state.bookCompleted
              ? 'All required chapters and the book are complete. Full-book downloads are unlocked.'
              : state.chaptersReady
                ? 'All non-skipped chapters are complete. Mark the book complete to unlock full-book downloads.'
                : `${state.unfinishedChapters.length} non-skipped chapter${state.unfinishedChapters.length === 1 ? '' : 's'} still need completion. Skipped chapters are omitted.`}
          </p>
          <button
            type="button"
            onClick={toggleBook}
            disabled={Boolean(busy) || (!state.projectCompleted && !state.chaptersReady) || !onUpdateProject}
            className="mt-3 min-h-10 w-full px-3 py-2 rounded-xl text-xs font-bold touch-manipulation disabled:opacity-50"
            style={{ backgroundColor: state.projectCompleted ? 'rgba(229, 184, 75, 0.16)' : '#E5B84B', color: state.projectCompleted ? '#FDE08D' : '#061128', border: '1px solid rgba(229, 184, 75, 0.6)' }}
          >
            {busy === 'book' ? 'Saving…' : state.projectCompleted ? 'Reopen book for writing' : 'Mark book complete'}
          </button>
        </div>
      </div>
      <p className="text-[11px] italic text-[#F3D78B]">JSON backup remains available while drafting so work can be saved; it is not a final publication export.</p>
    </section>
  );
}
