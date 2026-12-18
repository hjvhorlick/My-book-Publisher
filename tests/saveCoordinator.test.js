import { describe, expect, it, vi } from 'vitest';
import { ChapterSaveCoordinator } from '../src/utils/saveCoordinator.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function chapter(version = 1) {
  return { id: 'chapter-1', version, title: 'Original', structuredData: { pages: [] } };
}

describe('ChapterSaveCoordinator', () => {
  it('builds each patch from the latest chapter and serializes all pages of a chapter', async () => {
    const first = deferred();
    const calls = [];
    const chapters = new Map([['chapter-1', chapter()]]);
    const coordinator = new ChapterSaveCoordinator({
      getChapter: (id) => chapters.get(id),
      saveChapter: vi.fn(async (id, patch) => {
        calls.push({ id, patch, sourcePages: chapters.get(id).structuredData.pages.length });
        if (calls.length === 1) await first.promise;
        const next = { ...chapters.get(id), ...patch, version: chapters.get(id).version + 1 };
        chapters.set(id, next);
        return next;
      }),
      buildPatch: (source, pageIndex, updates) => ({
        structuredData: {
          ...source.structuredData,
          pages: source.structuredData.pages.map((page, index) => index === pageIndex ? updates : page)
        }
      }),
      onChapterSaved: (saved) => chapters.set(saved.id, saved)
    });

    const one = coordinator.enqueue('chapter-1', {
      pageIndex: 0,
      patch: (source) => ({ structuredData: { pages: [...source.structuredData.pages, { id: 'one' }] } })
    });
    const two = coordinator.enqueue('chapter-1', {
      pageIndex: 1,
      patch: (source) => ({ structuredData: { pages: [...source.structuredData.pages, { id: 'two' }] } })
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(1);
    first.resolve();
    await Promise.all([one, two]);

    expect(calls.map((call) => call.sourcePages)).toEqual([0, 1]);
    expect(calls[1].patch.structuredData.pages.map((page) => page.id)).toEqual(['one', 'two']);
    expect(coordinator.getState('chapter-1')).toMatchObject({ status: 'saved', pending: 0, latestSavedVersion: 3 });
  });

  it('does not block saves for unrelated chapters', async () => {
    const blocker = deferred();
    const calls = [];
    const coordinator = new ChapterSaveCoordinator({
      getChapter: (id) => ({ ...chapter(), id }),
      saveChapter: async (id) => {
        calls.push(id);
        if (id === 'chapter-1') await blocker.promise;
        return { ...chapter(), id, version: 2 };
      }
    });
    const first = coordinator.enqueue('chapter-1');
    const second = coordinator.enqueue('chapter-2');
    await second;
    expect(calls).toEqual(['chapter-1', 'chapter-2']);
    blocker.resolve();
    await first;
  });

  it('rejects a stale response instead of replacing a newer saved chapter', async () => {
    const first = deferred();
    const second = deferred();
    const responses = [first, second];
    let request = 0;
    const received = [];
    const coordinator = new ChapterSaveCoordinator({
      getChapter: () => chapter(),
      saveChapter: vi.fn(() => responses[request++].promise),
      onChapterSaved: (saved) => received.push(saved)
    });

    const one = coordinator.enqueue('chapter-1');
    const two = coordinator.enqueue('chapter-1');
    await Promise.resolve();
    await Promise.resolve();
    first.resolve({ ...chapter(3), id: 'chapter-1' });
    await one;
    await Promise.resolve();
    await Promise.resolve();
    expect(request).toBe(2);
    second.resolve({ ...chapter(2), id: 'chapter-1' });
    await expect(two).rejects.toMatchObject({ code: 'STALE_SAVE_RESPONSE' });
    expect(received.map((saved) => saved.version)).toEqual([3]);
  });

  it('does not clear a newer draft when an earlier save finishes', async () => {
    const first = deferred();
    const clearDraft = vi.fn();
    const saveDraft = vi.fn();
    const coordinator = new ChapterSaveCoordinator({
      getChapter: () => chapter(),
      saveChapter: () => first.promise,
      saveDraft,
      clearDraft
    });
    const one = coordinator.enqueue('chapter-1', { draft: 'first' });
    const two = coordinator.enqueue('chapter-1', { draft: 'second' });
    await Promise.resolve();
    await Promise.resolve();
    first.resolve(chapter(2));
    await one;
    expect(clearDraft).not.toHaveBeenCalled();
    expect(saveDraft).toHaveBeenLastCalledWith('chapter-1', expect.objectContaining({ draft: 'second' }));
    // The second request shares the resolved test response and is also complete.
    await two;
    expect(clearDraft).toHaveBeenCalledTimes(1);
  });

  it('keeps a failed draft and makes flush fail until it is acknowledged', async () => {
    const error = Object.assign(new Error('offline'), { code: 'NETWORK' });
    const clearDraft = vi.fn();
    const coordinator = new ChapterSaveCoordinator({
      getChapter: () => chapter(),
      saveChapter: async () => { throw error; },
      clearDraft
    });
    await expect(coordinator.enqueue('chapter-1', { draft: 'unsaved words' })).rejects.toBe(error);
    expect(clearDraft).not.toHaveBeenCalled();
    await expect(coordinator.flush('chapter-1')).rejects.toBe(error);
    expect(coordinator.getState('chapter-1')).toMatchObject({ status: 'error', pending: 0 });
    coordinator.acknowledge('chapter-1');
    await expect(coordinator.flush('chapter-1')).resolves.toBeUndefined();
  });

  it('prepares the transport patch without replacing the legacy recovery patch', async () => {
    const request = deferred();
    const saveChapter = vi.fn(() => request.promise);
    const saveDraft = vi.fn();
    const coordinator = new ChapterSaveCoordinator({
      getChapter: () => chapter(),
      saveChapter,
      saveDraft,
      preparePatch: (source, patch) => ({ ...patch, canonicalData: { id: source.id }, expectedVersion: source.version })
    });
    const pending = coordinator.enqueue('chapter-1', { patch: { title: 'Legacy patch' } });
    await Promise.resolve();
    await Promise.resolve();
    expect(saveChapter).toHaveBeenCalledWith('chapter-1', expect.objectContaining({
      title: 'Legacy patch',
      canonicalData: { id: 'chapter-1' },
      expectedVersion: 1
    }));
    expect(saveDraft).toHaveBeenLastCalledWith('chapter-1', expect.objectContaining({
      patch: { title: 'Legacy patch' }
    }));
    request.resolve(chapter(2));
    await pending;
  });

  it('retains a draft marked while an older request is in flight', async () => {
    const request = deferred();
    const clearDraft = vi.fn(() => true);
    const coordinator = new ChapterSaveCoordinator({
      getChapter: () => chapter(),
      saveChapter: () => request.promise,
      clearDraft
    });
    const pending = coordinator.enqueue('chapter-1', { draft: 'older' });
    await Promise.resolve();
    await Promise.resolve();
    coordinator.markDirty('chapter-1', { draft: 'newer typing' });
    request.resolve(chapter(2));
    await pending;
    expect(clearDraft).not.toHaveBeenCalled();
    expect(coordinator.getState('chapter-1')).toMatchObject({ status: 'dirty', pending: 0 });
  });

  it('rejects an empty save response and preserves the recovery draft', async () => {
    const clearDraft = vi.fn();
    const coordinator = new ChapterSaveCoordinator({
      getChapter: () => chapter(),
      saveChapter: async () => null,
      clearDraft
    });
    await expect(coordinator.enqueue('chapter-1', { draft: 'unsaved words' }))
      .rejects.toMatchObject({ code: 'EMPTY_SAVE_RESPONSE' });
    expect(clearDraft).not.toHaveBeenCalled();
    expect(coordinator.getState('chapter-1')).toMatchObject({ status: 'error', pending: 0 });
  });

  it('flush waits for work queued while an earlier request is in flight', async () => {
    const first = deferred();
    let calls = 0;
    const coordinator = new ChapterSaveCoordinator({
      getChapter: () => chapter(),
      saveChapter: async () => {
        calls += 1;
        if (calls === 1) await first.promise;
        return chapter(calls + 1);
      }
    });
    const one = coordinator.enqueue('chapter-1');
    const flushing = coordinator.flush('chapter-1');
    await Promise.resolve();
    const two = coordinator.enqueue('chapter-1');
    first.resolve(chapter(2));
    await Promise.all([one, two, flushing]);
    expect(calls).toBe(2);
  });
});
