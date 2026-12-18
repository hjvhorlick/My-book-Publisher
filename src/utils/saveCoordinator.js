
/**
 * Serialize every mutation for one chapter while allowing unrelated chapters to
 * save independently. Payloads are built only when an operation reaches the
 * front of the queue, so later pages include earlier successful page saves.
 */
export class ChapterSaveCoordinator {
  constructor({
    saveChapter,
    getChapter,
    buildPatch,
    onChapterSaved = () => {},
    onStateChange = () => {},
    saveDraft = () => {},
    clearDraft = () => {},
    preparePatch = null
  }) {
    if (typeof saveChapter !== 'function') throw new Error('saveChapter is required.');
    if (typeof getChapter !== 'function') throw new Error('getChapter is required.');
    this.saveChapter = saveChapter;
    this.getChapter = getChapter;
    this.buildPatch = buildPatch;
    this.onChapterSaved = onChapterSaved;
    this.onStateChange = onStateChange;
    this.saveDraft = saveDraft;
    this.clearDraft = clearDraft;
    this.preparePatch = preparePatch;
    this.records = new Map();
    this.listeners = new Set();
  }

  record(chapterId) {
    if (!this.records.has(chapterId)) {
      this.records.set(chapterId, {
        tail: Promise.resolve(),
        pending: 0,
        revision: 0,
        draftVersion: 0,
        clearedDraftVersion: 0,
        latestSavedVersion: 0,
        status: 'idle',
        error: null
      });
    }
    return this.records.get(chapterId);
  }

  emit(chapterId) {
    const state = this.getState(chapterId);
    this.onStateChange(state);
    for (const listener of this.listeners) listener(state);
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getState(chapterId) {
    const record = this.record(chapterId);
    return {
      chapterId,
      status: record.status,
      pending: record.pending,
      revision: record.revision,
      draftVersion: record.draftVersion,
      latestSavedVersion: record.latestSavedVersion,
      error: record.error
    };
  }

  markDirty(chapterId, { pageIndex = 0, updates = {}, patch = null, draft = null } = {}) {
    if (!chapterId) return;
    const record = this.record(chapterId);
    record.draftVersion += 1;
    if (record.pending === 0) record.status = 'dirty';
    this.emit(chapterId);
    try {
      this.saveDraft(chapterId, {
        pageIndex,
        updates,
        patch,
        draft,
        revision: record.revision,
        draftVersion: record.draftVersion
      });
    } catch {
      // The in-memory editor remains the fallback when storage is unavailable.
    }
  }

  enqueue(chapterId, { pageIndex = 0, updates = {}, patch = null, draft = null } = {}) {
    if (!chapterId) return Promise.reject(new Error('A chapter ID is required for saving.'));
    const record = this.record(chapterId);
    record.revision += 1;
    record.pending += 1;
    record.error = null;
    record.status = 'queued';
    const revision = record.revision;
    this.emit(chapterId);

    // Preserve the author's intent immediately, even if the browser closes while
    // this operation is still waiting behind another page save.
    try {
      this.saveDraft(chapterId, {
        pageIndex, updates, patch, draft, revision, draftVersion: record.draftVersion
      });
    } catch {
      // Server saving continues; the in-memory editor draft remains available.
    }

    const operation = record.tail.catch(() => {}).then(async () => {
      record.status = 'saving';
      this.emit(chapterId);
      try {
        const sourceChapter = this.getChapter(chapterId);
        if (!sourceChapter) throw new Error('The chapter is no longer available. Reload the book before saving.');
        const chapterPatch = typeof patch === 'function'
          ? patch(sourceChapter)
          : patch || (this.buildPatch
            ? this.buildPatch(sourceChapter, pageIndex, updates)
            : updates);
        const requestPatch = this.preparePatch
          ? this.preparePatch(sourceChapter, chapterPatch, { pageIndex, updates, draft, revision })
          : chapterPatch;
        const operationDraftVersion = record.draftVersion;

        // Do not let an older queued operation overwrite the newest backup.
        if (revision === record.revision) {
          try {
            this.saveDraft(chapterId, {
              pageIndex,
              updates,
              patch: chapterPatch,
              draft,
              revision,
              draftVersion: operationDraftVersion
            });
          } catch {
            // See the immediate-backup note above.
          }
        }

        const savedChapter = await this.saveChapter(chapterId, requestPatch);
        if (!savedChapter) {
          const error = new Error('The chapter save returned no saved chapter. Your draft is preserved.');
          error.code = 'EMPTY_SAVE_RESPONSE';
          throw error;
        }
        {
          const savedVersion = Number(savedChapter.version || 0);
          if (savedVersion < record.latestSavedVersion) {
            const error = new Error('A stale save response was ignored. Your newer draft is preserved.');
            error.code = 'STALE_SAVE_RESPONSE';
            throw error;
          }
          record.latestSavedVersion = Math.max(record.latestSavedVersion, savedVersion);
          this.onChapterSaved(savedChapter);
        }
        if (revision === record.revision) record.error = null;
        // Neither a newer queued operation nor newer typing may be cleared by
        // this response. The editor also checks the backup before removing it.
        if (revision === record.revision && operationDraftVersion === record.draftVersion) {
          try {
            const cleared = this.clearDraft(chapterId, {
              revision,
              draftVersion: operationDraftVersion,
              patch: chapterPatch
            });
            if (cleared !== false) record.clearedDraftVersion = operationDraftVersion;
          } catch { /* retain the backup */ }
        }
        return savedChapter;
      } catch (error) {
        record.error = error;
        throw error;
      } finally {
        record.pending -= 1;
        record.status = record.error
          ? 'error'
          : record.pending > 0
            ? 'queued'
            : record.draftVersion > record.clearedDraftVersion ? 'dirty' : 'saved';
        this.emit(chapterId);
      }
    });

    record.tail = operation;
    return operation;
  }

  async flush(chapterId) {
    const record = this.record(chapterId);
    while (record.pending > 0) {
      await record.tail.catch(() => {});
    }
    if (record.error) throw record.error;
  }

  async flushAll() {
    const ids = [...this.records.keys()];
    let pending = true;
    while (pending) {
      pending = false;
      for (const id of ids) {
        const record = this.records.get(id);
        if (record.pending > 0) {
          pending = true;
          await record.tail.catch(() => {});
        }
      }
    }
    for (const id of ids) {
      const record = this.records.get(id);
      if (record.error) throw record.error;
    }
  }

  acknowledge(chapterId) {
    const record = this.record(chapterId);
    record.error = null;
    record.status = record.pending > 0 ? 'queued' : 'idle';
    this.emit(chapterId);
  }
}
