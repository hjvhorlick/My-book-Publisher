import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Eye,
  Plus,
  Trash2,
  KeyRound,
  Sparkles
} from 'lucide-react';
import {
  BOOK_CATEGORIES,
  TEMPLATES_BY_CATEGORY
} from '../data/visualTemplatesCatalog';
import ExactTemplatePageRenderer from '../components/ExactTemplatePageRenderer';
import BookAppearanceControls from '../components/BookAppearanceControls';
import WrittenStylePicker from '../components/WrittenStylePicker';
import IntroductionPageEditor from '../components/IntroductionPageEditor';
import CoverEditor from '../components/CoverEditor';
import PagePreviewModal from '../components/PagePreviewModal';
import {
  appendChapterPage,
  buildChapterPagePatch,
  buildChapterPagePreview,
  buildChapterPagesPatch,
  buildCanonicalChapterSavePayload,
  deleteChapterPage,
  getChapterPageForEditor,
  getChapterPages
} from '../utils/chapterPages';
import { ChapterSaveCoordinator } from '../utils/saveCoordinator';
import { getBlockFormatCapabilities } from '../../shared/semanticFormatting.mjs';
import {
  clearLocalDraftBackup,
  getLocalDraftBackup,
  saveLocalDraftBackup
} from '../api/client';

const CLASSICAL_SERIF =
  '"Playfair Display", "Cinzel", "Cormorant Garamond", "Newsreader", "Lora", Georgia, "Times New Roman", serif';

const BLOCK_STYLE = {
  background:
    'linear-gradient(155deg, #0D234C 0%, #081838 58%, #050F26 100%)',
  border: '2px solid rgba(229, 184, 75, 0.68)',
  boxShadow:
    '0 24px 60px rgba(0, 0, 0, 0.85), 0 8px 26px rgba(229, 184, 75, 0.16), inset 0 1px 0 rgba(253, 224, 141, 0.3)'
};

const GOLD_BTN_STYLE = {
  background:
    'linear-gradient(180deg, #FCE38A 0%, #E5B84B 52%, #C49122 100%)',
  color: '#061128',
  border: '2px solid #FFF3B8',
  boxShadow:
    '0 12px 28px rgba(0, 0, 0, 0.75), 0 3px 14px rgba(245, 196, 81, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.65)',
  fontFamily: CLASSICAL_SERIF
};

const NAVY_BTN_STYLE = {
  backgroundColor: 'rgba(6, 17, 40, 0.85)',
  color: '#FDE08D',
  border: '1.5px solid rgba(229, 184, 75, 0.58)',
  boxShadow: '0 8px 22px rgba(0, 0, 0, 0.65)',
  fontFamily: CLASSICAL_SERIF
};

export default function WritingStudioView({
  project,
  chapters: chaptersProp,
  aiConfigured = false,
  onOpenAiSettings,
  assets = [],
  activeChapter,
  activePageIndex = 0,
  onActivePageIndexChange,
  onRegisterPageFlush,
  onSaveChapter,
  onAssetsChanged,
  onUpdateProject,
  notify = () => {}
}) {
  const [manualSaving, setManualSaving] = useState(false);
  const [saveStates, setSaveStates] = useState({});
  const [recoveryDraft, setRecoveryDraft] = useState(null);
  const [pagePreview, setPagePreview] = useState(null);
  const activePageSaveRef = useRef(null);
  const activePagePreviewRef = useRef(null);
  const pageContainerRef = useRef(null);
  const [pageBlockStatus, setPageBlockStatus] = useState({ total: 0, filled: 0, emptyLabels: [] });
  const coordinatorRef = useRef(null);
  const onSaveChapterRef = useRef(onSaveChapter);
  const activeChapterRef = useRef(activeChapter);
  const categoryIdRef = useRef('book');

  // Three studio sections: chapter pages, the full Introduction page, and the cover designer.
  const [studioSection, setStudioSection] = useState('pages'); // 'pages' | 'intro' | 'cover'
  const studioSectionRef = useRef('pages');
  const introFlushRef = useRef(null);
  const coverFlushRef = useRef(null);

  const pubType = project?.publicationType || project?.bookType || 'photobook';
  const activeCategory =
    BOOK_CATEGORIES.find((category) => category.id === pubType) || BOOK_CATEGORIES[0];
  const categoryTemplates =
    TEMPLATES_BY_CATEGORY[activeCategory.id] || TEMPLATES_BY_CATEGORY.photobook;
  const coverCfg = project?.coverConfig || {};
  const visualTpl =
    categoryTemplates.find((template) => template.id === coverCfg.visualTemplateId) ||
    categoryTemplates[0];
  const chapters = chaptersProp || project?.chapters || [];
  const chaptersRef = useRef(chapters);
  const previousChaptersPropRef = useRef(chapters);
  if (previousChaptersPropRef.current !== chapters) {
    previousChaptersPropRef.current = chapters;
    chaptersRef.current = chapters;
  }
  onSaveChapterRef.current = onSaveChapter;
  activeChapterRef.current = activeChapter;
  categoryIdRef.current = activeCategory.id;
  const activeIdx = chapters.findIndex((chapter) => chapter.id === activeChapter?.id);
  const activePages = getChapterPages(activeChapter);
  const safePageIndex = Math.max(0, Math.min(Number(activePageIndex) || 0, Math.max(0, activePages.length - 1)));
  const activePageChapter = useMemo(
    () => getChapterPageForEditor(activeChapter, safePageIndex, { categoryId: activeCategory.id }),
    [activeChapter, safePageIndex, activeCategory.id]
  );
  const activeSaveState = saveStates[activeChapter?.id];
  const saving = manualSaving || Boolean(activeSaveState?.pending);

  if (!coordinatorRef.current) {
    coordinatorRef.current = new ChapterSaveCoordinator({
      getChapter: (chapterId) => chaptersRef.current.find((chapter) => chapter.id === chapterId)
        || (activeChapterRef.current?.id === chapterId ? activeChapterRef.current : null),
      saveChapter: (chapterId, patch) => onSaveChapterRef.current
        ? onSaveChapterRef.current(chapterId, patch)
        : Promise.resolve(null),
      onChapterSaved: (savedChapter) => {
        chaptersRef.current = chaptersRef.current.map((chapter) => (
          chapter.id === savedChapter.id ? savedChapter : chapter
        ));
      },
      onStateChange: (state) => {
        setSaveStates((previous) => ({ ...previous, [state.chapterId]: state }));
      },
      saveDraft: (chapterId, payload) => saveLocalDraftBackup(chapterId, payload),
      clearDraft: (chapterId, context) => {
        const current = getLocalDraftBackup(chapterId);
        if (current && context) {
          if (Number(current.revision || 0) > Number(context.revision || 0)) return false;
          if (Number(current.draftVersion || 0) > Number(context.draftVersion || 0)) return false;
          if (current.patch && context.patch && typeof current.patch !== 'function'
            && JSON.stringify(current.patch) !== JSON.stringify(context.patch)) return false;
        }
        clearLocalDraftBackup(chapterId);
        return true;
      },
      preparePatch: (sourceChapter, patch) => ({
        ...buildCanonicalChapterSavePayload(sourceChapter, patch, { categoryId: categoryIdRef.current }),
        expectedVersion: patch.expectedVersion ?? sourceChapter.version
      })
    });
  }

  const enqueueChapterSave = useCallback((chapterId, {
    pageIndex = 0,
    updates = {},
    patch = null,
    draft = null
  } = {}) => coordinatorRef.current.enqueue(chapterId, {
    pageIndex,
    updates,
    patch: patch || ((sourceChapter) => buildChapterPagePatch(sourceChapter, pageIndex, updates)),
    draft: draft || updates
  }), []);

  const trackedSaveCurrentPage = useCallback(
    (chapterId, updates) => enqueueChapterSave(chapterId, {
      pageIndex: safePageIndex,
      updates,
      draft: updates
    }),
    [enqueueChapterSave, safePageIndex]
  );

  const markActivePageDirty = useCallback((chapterId, pageIndex, patch) => {
    coordinatorRef.current.markDirty(chapterId, {
      pageIndex,
      updates: patch,
      patch: null,
      draft: { kind: 'page-draft', pageIndex, updates: patch }
    });
  }, []);

  const registerActivePageSave = useCallback((savePage) => {
    activePageSaveRef.current = savePage;
  }, []);

  const registerActivePagePreview = useCallback((getPreviewPatch) => {
    activePagePreviewRef.current = getPreviewPatch;
  }, []);

  const flushActivePage = useCallback(async (
    chapterId = activeChapter?.id,
    pageIndex = safePageIndex
  ) => {
    if (!chapterId) return;
    let failure = null;
    if (chapterId === activeChapter?.id && pageIndex === safePageIndex && activePageSaveRef.current) {
      try {
        await activePageSaveRef.current();
      } catch (error) {
        failure = error;
      }
    }
    try {
      // Flush the whole chapter, not just the visible page: structural and
      // background-page operations share this same queue.
      await coordinatorRef.current.flush(chapterId);
    } catch (error) {
      if (!failure) failure = error;
    }
    if (failure) throw failure;
  }, [activeChapter?.id, safePageIndex]);

  // Flush whichever studio section is active before navigation leaves the view.
  const flushActiveSection = useCallback(async () => {
    if (studioSectionRef.current === 'intro') {
      await introFlushRef.current?.();
    } else if (studioSectionRef.current === 'cover') {
      await coverFlushRef.current?.();
    } else {
      await flushActivePage(activeChapter?.id, safePageIndex);
    }
    await coordinatorRef.current.flushAll();
  }, [flushActivePage, activeChapter?.id, safePageIndex]);

  useEffect(() => {
    if (!onRegisterPageFlush) return undefined;
    onRegisterPageFlush(() => flushActiveSection());
    return () => onRegisterPageFlush(null);
  }, [onRegisterPageFlush, flushActiveSection]);

  useEffect(() => {
    if (studioSection !== 'pages') return undefined;
    const node = pageContainerRef.current;
    if (!node) return undefined;
    const measure = () => {
      const blocks = Array.from(node.querySelectorAll('[data-page-text-block]'));
      if (blocks.length === 0) {
        setPageBlockStatus({ total: 0, filled: 0, emptyLabels: [] });
        return;
      }
      const emptyLabels = blocks
        .filter((el) => el.getAttribute('data-block-empty') === 'true')
        .map((el) => el.getAttribute('data-page-text-block') || 'Text block');
      const next = {
        total: blocks.length,
        filled: blocks.length - emptyLabels.length,
        emptyLabels
      };
      setPageBlockStatus((prev) =>
        prev.total === next.total
          && prev.filled === next.filled
          && prev.emptyLabels.join('|') === next.emptyLabels.join('|')
          ? prev
          : next
      );
    };
    measure();
    const observer = typeof MutationObserver !== 'undefined' ? new MutationObserver(measure) : null;
    observer?.observe(node, { subtree: true, attributes: true, childList: true, attributeFilter: ['data-block-empty'] });
    return () => observer?.disconnect();
  }, [studioSection, activeChapter?.id, safePageIndex, activePageChapter]);

  const handleSectionChange = async (nextSection) => {
    if (nextSection === studioSectionRef.current) return;
    try {
      // Persist pending edits of the outgoing section before switching.
      await flushActiveSection();
      studioSectionRef.current = nextSection;
      setStudioSection(nextSection);
    } catch (error) {
      notify(error.message || 'Could not save before switching. Please try again.', 'error');
    }
  };

  const handleManualSave = async () => {
    if (!activeChapter?.id) return;
    setManualSaving(true);
    try {
      await flushActivePage(activeChapter.id, safePageIndex);
      notify('Page saved!');
    } catch (error) {
      notify(error.message || 'Could not save this page. Please try again.', 'error');
    } finally {
      setManualSaving(false);
    }
  };

  // Snapshot the page exactly as it stands — unsaved words and the chosen
  // layout included — and show it as the clean finished page. Previewing
  // reads the editor's draft; it never writes to the book.
  const handlePreviewPage = () => {
    if (!activeChapter || !activePageChapter) return;
    const draftPatch = activePagePreviewRef.current?.() || null;
    const chapterIndex = activeIdx >= 0 ? activeIdx : 0;
    setPagePreview({
      chapter: buildChapterPagePreview(activePageChapter, draftPatch, { categoryId: activeCategory.id }),
      chapterIndex,
      pageIndex: safePageIndex,
      totalPages: activePages.length,
      label: `${activeChapter.title || `Chapter ${chapterIndex + 1}`} · Page ${safePageIndex + 1} of ${activePages.length}`
    });
  };

  // A preview belongs to one page; never leave a stale one open after moving.
  useEffect(() => {
    setPagePreview(null);
  }, [activeChapter?.id, safePageIndex]);

  const handleSelectExistingPage = async (nextPageIndex) => {
    const nextIndex = Number(nextPageIndex);
    if (!Number.isInteger(nextIndex) || nextIndex < 0 || nextIndex >= activePages.length || nextIndex === safePageIndex) return;
    try {
      await flushActivePage(activeChapter?.id, safePageIndex);
      onActivePageIndexChange?.(nextIndex);
    } catch (error) {
      notify(error.message || 'Could not save this page. Please try again.', 'error');
    }
  };

  const handlePreviousPage = async () => {
    if (safePageIndex <= 0) return;
    await handleSelectExistingPage(safePageIndex - 1);
  };

  const handleCreateNextPage = async () => {
    if (!activeChapter?.id) return;
    let createdPageIndex = safePageIndex + 1;
    try {
      await flushActivePage(activeChapter.id, safePageIndex);
      await enqueueChapterSave(activeChapter.id, {
        pageIndex: safePageIndex,
        draft: { kind: 'append-page', sourcePageIndex: safePageIndex },
        patch: (currentChapter) => {
          const nextPages = appendChapterPage(currentChapter, safePageIndex);
          createdPageIndex = nextPages.length - 1;
          return buildChapterPagesPatch(currentChapter, nextPages);
        }
      });
      onActivePageIndexChange?.(createdPageIndex);
    } catch (error) {
      notify(error.message || 'Could not create a new page. Please try again.', 'error');
    }
  };

  const handleDeleteCurrentPage = async () => {
    if (!activeChapter?.id) return;
    let deleted = false;
    let nextActiveIndex = safePageIndex;
    try {
      await flushActivePage(activeChapter.id, safePageIndex);
      await enqueueChapterSave(activeChapter.id, {
        pageIndex: safePageIndex,
        draft: { kind: 'delete-page', pageIndex: safePageIndex },
        patch: (currentChapter) => {
          const result = deleteChapterPage(currentChapter, safePageIndex);
          if (!result.deleted) throw new Error('Every chapter keeps at least one page, so the first page and Index entry were preserved.');
          deleted = true;
          nextActiveIndex = result.activePageIndex;
          return buildChapterPagesPatch(currentChapter, result.pages);
        }
      });
      if (deleted) {
        onActivePageIndexChange?.(nextActiveIndex);
        notify('Page deleted. The chapter and its Index entry remain.');
      }
    } catch (error) {
      notify(error.message || 'Could not delete this page. Please try again.', 'error');
    }
  };

  useEffect(() => {
    const chapterId = activeChapter?.id;
    if (!chapterId) {
      setRecoveryDraft(null);
      return;
    }
    const backup = getLocalDraftBackup(chapterId);
    const hasDraft = Boolean(backup && (backup.patch || backup.updates || backup.draft));
    const isNewer = Boolean(backup && (!activeChapter?.updatedAt
      || new Date(backup.backedUpAt || 0) > new Date(activeChapter.updatedAt)));
    setRecoveryDraft(hasDraft && isNewer ? backup : null);
  }, [activeChapter?.id, activeChapter?.updatedAt, activeSaveState?.status, activeSaveState?.draftVersion]);

  const handleRecoverDraft = async () => {
    if (!activeChapter?.id || !recoveryDraft) return;
    const backup = recoveryDraft;
    const pageIndex = Number.isInteger(Number(backup.pageIndex)) ? Number(backup.pageIndex) : safePageIndex;
    const isPageDraft = backup.draft?.kind === 'page-draft' || (!backup.patch && backup.updates);
    const patch = backup.patch && typeof backup.patch === 'object' ? backup.patch : null;
    if (!patch && !isPageDraft) {
      notify('This backup contains a structural change. Reload the chapter and review the page before retrying it.', 'error');
      return;
    }
    setManualSaving(true);
    try {
      await enqueueChapterSave(activeChapter.id, {
        pageIndex,
        updates: isPageDraft ? (backup.updates || backup.draft?.updates || {}) : {},
        patch,
        draft: backup.draft || backup.updates
      });
      await coordinatorRef.current.flush(activeChapter.id);
      setRecoveryDraft(null);
      notify('Recovered draft saved after a revision check.');
    } catch (error) {
      notify(error.message || 'The recovered draft could not be saved. It remains on this device.', 'error');
    } finally {
      setManualSaving(false);
    }
  };

  const handleDismissRecovery = () => {
    if (!activeChapter?.id || saving) return;
    clearLocalDraftBackup(activeChapter.id);
    coordinatorRef.current.acknowledge(activeChapter.id);
    setRecoveryDraft(null);
  };

  if (!project) return null;

  return (
    <div
      className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5"
      style={{ fontFamily: CLASSICAL_SERIF }}
    >
      <section className="rounded-3xl p-5 sm:p-6" style={BLOCK_STYLE}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="px-3 py-1 rounded-full text-[10px] sm:text-xs font-bold uppercase tracking-widest" style={GOLD_BTN_STYLE}>
            {activeCategory.shortName} · {visualTpl.name}
          </span>
          {activeChapter && (
            <span className="text-xs font-bold" style={{ color: '#F3D78B' }}>
              Chapter {activeIdx >= 0 ? activeIdx + 1 : 1} of {chapters.length}
            </span>
          )}
        </div>
        <h1 className="text-xl sm:text-2xl font-bold mt-3 tracking-wide" style={{ color: '#FDE08D', textShadow: '0 2px 10px rgba(0, 0, 0, 0.8)' }}>
          Write and design your pages
        </h1>
        <p className="text-xs sm:text-sm italic mt-1" style={{ color: '#F3D78B' }}>
          Choose one of five page layouts, then use the small Edit button on any text block or photo frame. Each editor knows exactly how much its space holds, so the finished page matches the design. Use Next Page to add a page to this chapter; the Index stays a chapter list.
        </p>
        <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-amber-200/30 bg-black/20 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-2.5">
            {aiConfigured ? <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#F5C451]" /> : <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[#F5C451]" />}
            <p className="text-[11px] leading-relaxed sm:text-xs" style={{ color: '#F3D78B' }}>
              {aiConfigured
                ? 'AI writing is ready. Open any block with its Edit button to draft or add custom refinement instructions. Review each suggestion, then Accept, Append, or Reject it; nothing is placed on the page until you choose Done.'
                : 'Connect Gemini to enable contextual AI inside each block’s editor. Paste and save your key in the header settings, test the connection, then open any text block with its Edit button.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAiSettings}
            className="min-h-10 shrink-0 rounded-xl px-3 py-2 text-[11px] font-extrabold"
            style={aiConfigured ? NAVY_BTN_STYLE : GOLD_BTN_STYLE}
          >
            {aiConfigured ? 'Manage AI providers' : 'Set up Gemini'}
          </button>
        </div>
      </section>

      {(activeSaveState?.error || recoveryDraft || saving) && (
        <section
          aria-live="polite"
          aria-label="Chapter save and recovery status"
          className="rounded-2xl border border-amber-300/60 bg-amber-950/40 p-4 space-y-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold" style={{ color: '#FDE08D' }}>
                {activeSaveState?.error
                  ? 'Save needs your attention — your draft is preserved.'
                  : saving
                    ? 'Saving this chapter…'
                    : 'An unsaved draft backup is available.'}
              </p>
              <p className="text-xs mt-1" style={{ color: '#F3D78B' }}>
                {activeSaveState?.error?.message ||
                  (saving
                    ? 'Page edits, layout changes, and structural changes are serialized for this chapter.'
                    : 'You can save the recovered draft after a revision check, or discard the local backup.')}
              </p>
            </div>
            {recoveryDraft && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleRecoverDraft}
                  disabled={saving}
                  className="min-h-10 px-3 py-2 rounded-xl text-xs font-bold disabled:opacity-50"
                  style={GOLD_BTN_STYLE}
                >
                  Save recovered draft
                </button>
                <button
                  type="button"
                  onClick={handleDismissRecovery}
                  disabled={saving}
                  className="min-h-10 px-3 py-2 rounded-xl text-xs font-bold disabled:opacity-50"
                  style={NAVY_BTN_STYLE}
                >
                  Discard local backup
                </button>
              </div>
            )}
          </div>
          {activeSaveState?.error && !recoveryDraft && (
            <button
              type="button"
              onClick={() => coordinatorRef.current.acknowledge(activeChapter?.id)}
              className="min-h-10 px-3 py-2 rounded-xl text-xs font-bold"
              style={NAVY_BTN_STYLE}
            >
              Dismiss save error
            </button>
          )}
        </section>
      )}

      <WrittenStylePicker
        project={project}
        categoryId={activeCategory.id}
        visualTemplate={visualTpl}
        onUpdateProject={onUpdateProject}
        onBeforeChange={() => flushActiveSection()}
        notify={notify}
      />

      <BookAppearanceControls
        project={project}
        categoryId={activeCategory.id}
        onUpdateProject={onUpdateProject}
        onBeforeChange={() => flushActiveSection()}
        notify={notify}
      />

      {/* Studio sections: chapter pages · Introduction page · book cover */}
      <div
        className="flex flex-wrap gap-2"
        role="tablist"
        aria-label="Book editing sections"
        style={{ fontFamily: CLASSICAL_SERIF }}
      >
        {[
          { key: 'pages', label: 'Chapter pages' },
          { key: 'intro', label: 'Introduction page' },
          { key: 'cover', label: 'Book cover' }
        ].map((tab) => {
          const selected = studioSection === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-label={tab.label}
              onClick={() => handleSectionChange(tab.key)}
              className="min-h-11 px-4 py-2 rounded-xl font-bold text-xs sm:text-sm transition-all hover:brightness-110"
              style={selected ? GOLD_BTN_STYLE : NAVY_BTN_STYLE}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {studioSection === 'intro' ? (
        <IntroductionPageEditor
          project={project}
          visualTemplate={visualTpl}
          fontFamily={coverCfg.fontFamily || visualTpl.fontFamily || ''}
          aiConfigured={aiConfigured}
          onOpenAiSettings={onOpenAiSettings}
          introduction={project?.introduction}
          onUpdateProject={onUpdateProject}
          onRegisterFlush={(fn) => { introFlushRef.current = fn; }}
          notify={notify}
        />
      ) : null}

      {studioSection === 'cover' ? (
        <CoverEditor
          project={project}
          visualTemplate={visualTpl}
          categoryId={activeCategory.id}
          trimSize={activeCategory.trimSize || '6x9'}
          assets={assets}
          onUpdateProject={onUpdateProject}
          onRegisterFlush={(fn) => { coverFlushRef.current = fn; }}
          onAssetsChanged={onAssetsChanged}
          onOpenAiSettings={onOpenAiSettings}
          notify={notify}
        />
      ) : null}

      {studioSection === 'pages' ? (
      <div className="grid grid-cols-1 gap-5 items-start">
        <div className="space-y-4">
          {activeChapter && activePageChapter ? (
            <>
              <div ref={pageContainerRef}>
                <ExactTemplatePageRenderer
                  key={`${activeChapter.id}:${safePageIndex}:${activePageChapter.structuredData?.pageStructure ?? 'legacy'}`}
                  project={project}
                  chapter={activePageChapter}
                  chapterIndex={activeIdx >= 0 ? activeIdx : 0}
                  totalChapters={chapters.length}
                  pageIndex={safePageIndex}
                  totalPages={activePages.length}
                  chapterSummaries={chapters.map((item) => ({ title: item.title, synopsis: item.synopsis, guidance: item.guidance }))}
                  assets={assets}
                  editable={true}
                  aiConfigured={aiConfigured}
                  onSaveChapter={trackedSaveCurrentPage}
                  onRegisterSave={registerActivePageSave}
                  onRegisterPreview={registerActivePagePreview}
                  onDraftChange={markActivePageDirty}
                  onAssetsChanged={onAssetsChanged}
                  onOpenAiSettings={onOpenAiSettings}
                />
              </div>

              <section className="rounded-2xl p-4 sm:p-5 space-y-4" style={BLOCK_STYLE}>
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold" style={{ color: '#FDE08D' }}>
                      {activeChapter.title || `Chapter ${activeIdx + 1}`} · Page {safePageIndex + 1} of {activePages.length}
                    </div>
                    <p className="text-xs italic mt-1" style={{ color: '#F3D78B' }}>
                      Next Page always creates a new page in this chapter. Delete Page removes the selected page; a chapter keeps at least one page.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2" aria-label="Current chapter page tools">
                    <button
                      type="button"
                      onClick={handlePreviousPage}
                      disabled={saving || safePageIndex === 0}
                      aria-label="Previous page in this chapter"
                      className="min-h-11 px-3 py-2 rounded-xl font-bold text-xs inline-flex items-center gap-2 disabled:opacity-40 transition-all hover:brightness-110"
                      style={NAVY_BTN_STYLE}
                    >
                      <ArrowLeft className="w-4 h-4 text-[#F5C451]" />
                      <span>Previous Page</span>
                    </button>

                    <label htmlFor="chapter-page-picker" className="sr-only">Select a page in this chapter</label>
                    <select
                      id="chapter-page-picker"
                      aria-label="Select a page in this chapter"
                      value={safePageIndex}
                      onChange={(event) => handleSelectExistingPage(event.target.value)}
                      className="min-h-11 max-w-40 px-3 py-2 rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#FDE08D]"
                      style={{ backgroundColor: '#061128', color: '#FDE08D', border: '1px solid rgba(229, 184, 75, 0.6)' }}
                    >
                      {activePages.map((page, index) => (
                        <option key={page.id || index} value={index}>
                          Page {index + 1}{index === 0 ? ' · Chapter title' : page.title ? ` · ${page.title}` : ''}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={handleCreateNextPage}
                      disabled={saving}
                      aria-label="Next Page: create a new page in this chapter"
                      className="min-h-11 px-3.5 py-2 rounded-xl font-bold text-xs sm:text-sm inline-flex items-center gap-2 disabled:opacity-50 transition-all hover:brightness-110"
                      style={GOLD_BTN_STYLE}
                    >
                      <span>Next Page</span>
                      <Plus className="w-4 h-4 text-[#061128]" />
                    </button>

                    <button
                      type="button"
                      onClick={handleDeleteCurrentPage}
                      disabled={saving || activePages.length <= 1}
                      aria-label="Delete the current page"
                      className="min-h-11 px-3.5 py-2 rounded-xl font-bold text-xs sm:text-sm inline-flex items-center gap-2 disabled:opacity-40 transition-all hover:brightness-110"
                      style={{ backgroundColor: 'rgba(72, 18, 30, 0.85)', color: '#FFE3E8', border: '1.5px solid rgba(248, 113, 133, 0.65)' }}
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Delete Page</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-3" style={{ borderTop: '1px solid rgba(229, 184, 75, 0.35)' }}>
                  <div className="space-y-1">
                    {pageBlockStatus.total > 0 && (
                      <div
                        className="text-[11px] font-bold"
                        style={{ color: pageBlockStatus.emptyLabels.length === 0 ? '#6EE7B7' : '#FCD34D' }}
                        aria-live="polite"
                      >
                        {pageBlockStatus.emptyLabels.length === 0
                          ? `Page ready · All ${pageBlockStatus.total} text blocks filled`
                          : `Fill every block before this page is done (${pageBlockStatus.filled}/${pageBlockStatus.total}): ${pageBlockStatus.emptyLabels.join(', ')}`}
                      </div>
                    )}
                    <span className="block text-[11px]" style={{ color: '#F3D78B' }}>
                      Page changes save as you work. The chapter title on page one supplies the Index entry.
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handlePreviewPage}
                      disabled={saving}
                      aria-label="Preview this page as readers will see it, before saving"
                      className="min-h-10 px-4 py-2 rounded-xl font-bold text-xs inline-flex items-center justify-center gap-2 disabled:opacity-60 transition-all hover:brightness-125"
                      style={NAVY_BTN_STYLE}
                    >
                      <Eye className="w-4 h-4 text-[#F5C451]" />
                      <span>Preview Page</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleManualSave}
                      disabled={saving}
                      aria-busy={saving}
                      className="min-h-10 px-4 py-2 rounded-xl font-bold text-xs inline-flex items-center justify-center gap-2 disabled:opacity-60 transition-all hover:brightness-110"
                      style={GOLD_BTN_STYLE}
                    >
                      <Check className="w-4 h-4 text-[#061128]" />
                      <span>{saving ? 'Saving…' : 'Save Page'}</span>
                    </button>
                  </div>
                </div>
                {(() => {
                  const canonicalPages = activeChapter?.canonicalData?.pages || [];
                  const chapterBlocks = canonicalPages.flatMap((page) => Array.isArray(page?.blocks) ? page.blocks : []);
                  if (chapterBlocks.length === 0) return null;
                  const notesByFormat = new Map();
                  for (const block of chapterBlocks) {
                    const caps = getBlockFormatCapabilities(block, block?.props?.html || block?.props?.value || '');
                    for (const item of caps) {
                      if (item.status === 'supported') continue;
                      const key = `${item.format}:${item.status}:${item.message}`;
                      if (!notesByFormat.has(key)) notesByFormat.set(key, item);
                    }
                  }
                  const warnings = [...notesByFormat.values()];
                  return (
                    <details className="rounded-xl border border-amber-300/30 bg-[#061128]/70 px-3 py-2 text-[11px]" style={{ color: '#F3D78B' }}>
                      <summary className="cursor-pointer font-bold" style={{ color: '#FDE08D' }}>
                        Chapter export compatibility · {warnings.length === 0 ? 'All ready for DOCX, PDF & EPUB' : `${warnings.length} review note${warnings.length === 1 ? '' : 's'}`}
                      </summary>
                      {warnings.length === 0 ? (
                        <p className="mt-2 leading-relaxed">All blocks in this chapter export cleanly to DOCX, PDF, and EPUB.</p>
                      ) : (
                        <ul className="mt-2 space-y-1.5">
                          {warnings.map((item, idx) => (
                            <li key={`${item.format}-${idx}`} className="leading-relaxed">
                              <strong className="uppercase text-amber-200">{item.format}</strong> ({item.status === 'fallback' ? 'Fallback' : 'Review'}): {item.message}
                            </li>
                          ))}
                        </ul>
                      )}
                    </details>
                  );
                })()}
              </section>
            </>
          ) : (
            <div className="rounded-3xl p-6 text-center" style={BLOCK_STYLE}>
              <p className="text-sm font-bold" style={{ color: '#FDE08D' }}>Choose a chapter from the Index to start writing.</p>
            </div>
          )}
        </div>
      </div>
      ) : null}

      <PagePreviewModal
        open={Boolean(pagePreview)}
        heading="Preview this page"
        subheading={pagePreview?.label || ''}
        saving={saving}
        onClose={() => setPagePreview(null)}
        onSave={handleManualSave}
      >
        {pagePreview && (
          <ExactTemplatePageRenderer
            project={project}
            chapter={pagePreview.chapter}
            chapterIndex={pagePreview.chapterIndex}
            totalChapters={chapters.length}
            pageIndex={pagePreview.pageIndex}
            totalPages={pagePreview.totalPages}
            chapterSummaries={chapters.map((item) => ({ title: item.title, synopsis: item.synopsis, guidance: item.guidance }))}
            assets={assets}
            editable={false}
          />
        )}
      </PagePreviewModal>
    </div>
  );

}
