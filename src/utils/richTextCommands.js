import { sanitizeLinkHref } from '../../shared/semanticSchema.mjs';

/** Save and restore a Range inside one editor without losing the author's place. */
export function saveEditorSelection(editor) {
  const selection = editor?.ownerDocument?.defaultView?.getSelection?.()
    || (typeof window !== 'undefined' ? window.getSelection?.() : null);
  if (!selection?.rangeCount || !editor?.contains(selection.anchorNode)) return null;
  return selection.getRangeAt(0).cloneRange();
}

export function restoreEditorSelection(editor, range) {
  if (!editor || !range) return;
  const documentRef = editor.ownerDocument;
  const selection = documentRef?.defaultView?.getSelection?.()
    || (typeof window !== 'undefined' ? window.getSelection?.() : null);
  if (!selection) return;
  selection.removeAllRanges();
  selection.addRange(range);
}

function insertHtmlWithRange(editor, html) {
  const documentRef = editor.ownerDocument;
  const range = saveEditorSelection(editor) || documentRef.createRange();
  if (!range.startContainer || !editor.contains(range.startContainer)) {
    range.selectNodeContents(editor);
    range.collapse(false);
  }
  range.deleteContents();
  const template = documentRef.createElement('template');
  template.innerHTML = html;
  const fragment = template.content.cloneNode(true);
  const lastNode = fragment.lastChild;
  range.insertNode(fragment);
  if (lastNode) {
    range.setStartAfter(lastNode);
    range.collapse(true);
    restoreEditorSelection(editor, range);
  }
}

/**
 * Incremental strangler around deprecated execCommand. Existing browsing
 * engines keep native typing undo/redo; selection is explicitly restored around
 * every command. insertHTML has a standards-based Range fallback for engines
 * that remove execCommand, and link hrefs are validated before execution.
 */
export function executeRichTextCommand(editor, command, argument = null, savedRange = null) {
  if (!editor) return false;
  const documentRef = editor.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!documentRef) return false;
  const range = savedRange || saveEditorSelection(editor);
  editor.focus();
  restoreEditorSelection(editor, range);

  if (command === 'createLink') {
    const href = sanitizeLinkHref(argument);
    if (!href) return false;
    argument = href;
  }
  if (['foreColor', 'hiliteColor'].includes(command) && typeof documentRef.execCommand === 'function') {
    documentRef.execCommand('styleWithCSS', false, true);
  }

  let result = false;
  if (typeof documentRef.execCommand === 'function') {
    result = documentRef.execCommand(command, false, argument);
  } else if (command === 'insertHTML') {
    insertHtmlWithRange(editor, String(argument || ''));
    result = true;
  } else if (command === 'insertText') {
    insertHtmlWithRange(editor, String(argument || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
    result = true;
  }
  restoreEditorSelection(editor, range);
  editor.dispatchEvent(new (editor.ownerDocument.defaultView?.Event || Event)('input', { bubbles: true }));
  return result;
}
