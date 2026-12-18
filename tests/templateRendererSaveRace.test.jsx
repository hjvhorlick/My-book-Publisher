// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TemplateStructurePageRenderer from '../src/components/TemplateStructurePageRenderer.jsx';

vi.mock('../src/components/RichTextField.jsx', async () => {
  const ReactModule = await import('react');
  return {
    default: ({ ariaLabel, value, onChange, onBlur, readOnly }) => (
      readOnly
        ? ReactModule.createElement('div', { 'aria-label': ariaLabel }, value)
        : ReactModule.createElement('input', {
          'aria-label': ariaLabel,
          value: value ?? '',
          onChange: (event) => onChange?.(event.target.value),
          onBlur
        })
    )
  };
});

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function editorProps(overrides = {}) {
  return {
    project: { id: 'project-1', publicationType: 'book', title: 'Race fixture' },
    chapter: {
      id: 'chapter-1',
      version: 1,
      title: 'Original title',
      subtitle: '',
      sectionType: 'chapter',
      layoutId: 'longform-chapter',
      updatedAt: '2026-01-01T00:00:00.000Z',
      structuredData: { pageStructure: 0, chapterText: '<p>Original words.</p>' }
    },
    categoryId: 'book',
    visualTemplate: {
      id: 'book-test',
      layoutId: 'longform-chapter',
      pageBg: '#ffffff',
      pageText: '#111111',
      accentColor: '#775522',
      borderColor: '#775522'
    },
    structureIndex: 0,
    pageIndex: 0,
    editable: true,
    ...overrides
  };
}

function finishTitle(value) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Chapter title', exact: true }), {
    target: { value }
  });
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('TemplateStructurePageRenderer save revisions', () => {
  it('keeps typing made during an older request dirty and saves the newer title', async () => {
    vi.useFakeTimers();
    const first = deferred();
    const second = deferred();
    const requests = [first, second];
    const onSaveChapter = vi.fn(() => requests[onSaveChapter.mock.calls.length - 1].promise);
    let registeredSave = null;
    const onDraftChange = vi.fn();
    render(<TemplateStructurePageRenderer
      {...editorProps({ onSaveChapter, onDraftChange, onRegisterSave: (save) => { registeredSave = save; } })}
    />);

    await act(async () => { finishTitle('First revision'); });
    let firstFlush;
    await act(async () => { firstFlush = registeredSave(); await Promise.resolve(); });
    expect(onSaveChapter).toHaveBeenCalledTimes(1);
    expect(onSaveChapter.mock.calls[0][1].title).toBe('First revision');

    await act(async () => { finishTitle('Newer typing'); });
    expect(onDraftChange).toHaveBeenLastCalledWith(
      'chapter-1',
      0,
      expect.objectContaining({ title: 'Newer typing' })
    );

    await act(async () => {
      first.resolve({ id: 'chapter-1', version: 2, title: 'First revision' });
      await firstFlush;
    });

    // If the old response incorrectly cleared dirty state, this flush is a no-op.
    let secondFlush;
    await act(async () => { secondFlush = registeredSave(); await Promise.resolve(); });
    expect(onSaveChapter).toHaveBeenCalledTimes(2);
    expect(onSaveChapter.mock.calls[1][1].title).toBe('Newer typing');

    await act(async () => {
      second.resolve({ id: 'chapter-1', version: 3, title: 'Newer typing' });
      await secondFlush;
    });
  });

  it('does not clear a draft when the save returns no saved chapter', async () => {
    vi.useFakeTimers();
    const onSaveChapter = vi.fn(async () => null);
    let registeredSave = null;
    render(<TemplateStructurePageRenderer
      {...editorProps({ onSaveChapter, onRegisterSave: (save) => { registeredSave = save; } })}
    />);

    await act(async () => { finishTitle('Preserve this draft'); });
    await act(async () => { await registeredSave(); });
    expect(onSaveChapter).toHaveBeenCalledTimes(1);

    await act(async () => { await registeredSave(); });
    expect(onSaveChapter).toHaveBeenCalledTimes(2);
    expect(onSaveChapter.mock.calls[1][1].title).toBe('Preserve this draft');
  });
});
