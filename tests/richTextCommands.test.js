// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { executeRichTextCommand } from '../src/utils/richTextCommands';

function editorWithText() {
  const editor = document.createElement('div');
  editor.contentEditable = 'true';
  editor.innerHTML = '<p>Readable words</p>';
  document.body.appendChild(editor);
  const text = editor.querySelector('p').firstChild;
  const range = document.createRange();
  range.setStart(text, 0);
  range.setEnd(text, 8);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  return { editor, range };
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('deprecated rich-text command strangler', () => {
  it('wraps execCommand, restores selection, and emits an input change', () => {
    const { editor, range } = editorWithText();
    const execCommand = vi.fn(() => true);
    document.execCommand = execCommand;
    const input = vi.fn();
    editor.addEventListener('input', input);
    expect(executeRichTextCommand(editor, 'bold', null, range)).toBe(true);
    expect(execCommand).toHaveBeenCalledWith('bold', false, null);
    expect(window.getSelection().rangeCount).toBe(1);
    expect(input).toHaveBeenCalledOnce();
  });

  it('uses a Range insertion fallback when execCommand is unavailable', () => {
    const { editor, range } = editorWithText();
    document.execCommand = undefined;
    range.collapse(false);
    expect(executeRichTextCommand(editor, 'insertHTML', '<strong>Added</strong>', range)).toBe(true);
    expect(editor.querySelector('strong')?.textContent).toBe('Added');
    expect(window.getSelection().rangeCount).toBe(1);
  });

  it('rejects an unsafe link before calling the browser command', () => {
    const { editor, range } = editorWithText();
    const execCommand = vi.fn(() => true);
    document.execCommand = execCommand;
    expect(executeRichTextCommand(editor, 'createLink', 'javascript:alert(1)', range)).toBe(false);
    expect(execCommand).not.toHaveBeenCalledWith('createLink', expect.anything(), expect.anything());
  });
});
