// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ExportCompletionPanel from '../src/components/ExportCompletionPanel';
import { getExportCompletionState } from '../src/utils/exportCompletion';
import { downloadExportFile } from '../src/api/client';

vi.mock('../src/api/client', () => ({ downloadExportFile: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const chapters = [
  { id: 'ch-1', title: 'First chapter', status: 'drafting' },
  { id: 'ch-2', title: 'Second chapter', status: 'drafting' }
];

function renderPanel(overrides = {}) {
  const props = {
    project: { id: 'project-1', title: 'Fixture book', status: 'in_progress' },
    chapters,
    currentChapter: chapters[0],
    onUpdateProject: vi.fn().mockResolvedValue({}),
    onUpdateChapter: vi.fn().mockResolvedValue({}),
    notify: vi.fn(),
    ...overrides
  };
  render(<ExportCompletionPanel {...props} />);
  return props;
}

describe('export completion controls', () => {
  it('keeps final chapter and book actions locked while drafting but allows backup', async () => {
    downloadExportFile.mockResolvedValue({});
    const props = renderPanel();
    expect(screen.getByRole('button', { name: 'Complete chapter to export' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Mark book complete' }).disabled).toBe(true);
    const backup = screen.getByRole('button', { name: /JSON backup/ });
    expect(backup.disabled).toBe(false);
    fireEvent.click(backup);
    await waitFor(() => expect(downloadExportFile).toHaveBeenCalledWith('project-1', 'json', 'Fixture book-backup.json'));
    expect(props.notify).toHaveBeenCalledWith(expect.stringContaining('not a final publication'));
  });

  it('downloads only the selected completed chapter with the chosen format', async () => {
    downloadExportFile.mockResolvedValue({});
    const completed = { ...chapters[0], status: 'completed' };
    const props = renderPanel({ chapters: [completed, chapters[1]], currentChapter: completed });
    const download = screen.getByRole('button', { name: 'Download chapter EPUB' });
    expect(download.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Chapter export format'), { target: { value: 'pdf' } });
    fireEvent.click(screen.getByRole('button', { name: 'Download chapter PDF' }));
    await waitFor(() => expect(downloadExportFile).toHaveBeenCalledWith(
      'project-1', 'pdf', 'First chapter.pdf', { chapterId: 'ch-1' }
    ));
    expect(screen.getByRole('button', { name: 'Mark book complete' }).disabled).toBe(true);
    expect(props.onUpdateProject).not.toHaveBeenCalled();
  });

  it('marks a ready book complete and can reopen a completed book', async () => {
    const ready = chapters.map((chapter) => ({ ...chapter, status: 'completed' }));
    const props = renderPanel({ chapters: ready, currentChapter: ready[0] });
    const complete = screen.getByRole('button', { name: 'Mark book complete' });
    expect(complete.disabled).toBe(false);
    fireEvent.click(complete);
    await waitFor(() => expect(props.onUpdateProject).toHaveBeenCalledWith({ status: 'completed' }));

    cleanup();
    const completedProps = renderPanel({
      project: { id: 'project-1', title: 'Fixture book', status: 'completed' },
      chapters: ready,
      currentChapter: ready[0]
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reopen book for writing' }));
    await waitFor(() => expect(completedProps.onUpdateProject).toHaveBeenCalledWith({ status: 'in_progress' }));
  });

  it('finalizes the selected chapter through the existing chapter save handler', async () => {
    const props = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Mark chapter complete' }));
    await waitFor(() => expect(props.onUpdateChapter).toHaveBeenCalledWith('ch-1', { status: 'completed' }));
  });

  it('allows skipped chapters in a ready book but never an all-skipped book', () => {
    const state = getExportCompletionState(
      { status: 'completed' },
      [{ id: 'ch-1', status: 'completed' }, { id: 'ch-2', status: 'skipped' }]
    );
    expect(state.bookCompleted).toBe(true);
    expect(state.unfinishedChapters).toHaveLength(0);
    expect(getExportCompletionState(
      { status: 'completed' },
      [{ id: 'ch-1', status: 'skipped' }]
    ).bookCompleted).toBe(false);
  });
});
