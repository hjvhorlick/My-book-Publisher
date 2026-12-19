import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Trash2, X } from 'lucide-react';
import {
  normalizeTable,
  validateTable
} from '../../shared/semanticSchema.mjs';
import BlockStyleInspector from './BlockStyleInspector';
import FormatCapabilityMatrix from './FormatCapabilityMatrix';
import useDialogFocus from '../utils/useDialogFocus';

const emptyTable = () => normalizeTable({ caption: '', headers: ['Column 1'], rows: [['']], summary: '' });

export default function TableInspector({ open = false, value, semanticBlock, onCancel, onSave }) {
  const [draft, setDraft] = useState(() => {
    const table = normalizeTable(value || {});
    return table.headers.length || table.rows.length ? table : emptyTable();
  });
  const [style, setStyle] = useState(() => ({ ...(semanticBlock?.style || {}) }));
  const [error, setError] = useState('');
  const dialogRef = useDialogFocus(open, onCancel);
  const pendingFocusRef = useRef(null);

  useEffect(() => {
    if (!open) {
      pendingFocusRef.current = null;
      return;
    }
    const table = normalizeTable(value || {});
    setDraft(table.headers.length || table.rows.length ? table : emptyTable());
    setStyle({ ...(semanticBlock?.style || {}) });
    setError('');
  }, [open]);

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!open || !pending) return;
    pendingFocusRef.current = null;
    const adjacent = dialogRef.current?.querySelector(`[data-remove-${pending.kind}="${pending.index}"]`);
    const fallback = dialogRef.current?.querySelector(`[data-add-${pending.kind}]`);
    (adjacent || fallback)?.focus();
  }, [draft, open]);

  if (!open) return null;

  const update = (patch) => setDraft((current) => normalizeTable({ ...current, ...patch }));
  const updateCell = (rowIndex, cellIndex, cellValue) => {
    const rows = draft.rows.map((row, index) => index === rowIndex
      ? row.map((cell, columnIndex) => columnIndex === cellIndex ? cellValue : cell)
      : [...row]);
    update({ rows });
  };
  const updateHeader = (cellIndex, cellValue) => update({
    headers: draft.headers.map((cell, index) => index === cellIndex ? cellValue : cell)
  });
  const columnCount = Math.max(draft.headers.length, ...(draft.rows.map((row) => row.length)), 1);
  const addColumn = () => {
    update({
      headers: [...draft.headers, `Column ${columnCount + 1}`],
      rows: draft.rows.map((row) => [...row, ''])
    });
  };
  const removeColumn = (columnIndex) => {
    const headers = draft.headers.filter((_, index) => index !== columnIndex);
    const rows = draft.rows.map((row) => row.filter((_, index) => index !== columnIndex));
    if (!headers.length && !rows.some((row) => row.length)) {
      setError('A table needs at least one column. Add a column before removing this one.');
      return;
    }
    const remainingColumns = Math.max(headers.length, ...rows.map((row) => row.length), 0);
    pendingFocusRef.current = { kind: 'column', index: Math.min(columnIndex, remainingColumns - 1) };
    update({ headers, rows });
  };
  const addRow = () => update({ rows: [...draft.rows, Array.from({ length: columnCount }, () => '')] });
  const removeRow = (rowIndex) => {
    const rows = draft.rows.filter((_, index) => index !== rowIndex);
    pendingFocusRef.current = { kind: 'row', index: Math.min(rowIndex, rows.length - 1) };
    update({ rows });
  };
  const save = () => {
    const validation = validateTable(draft);
    if (!validation.valid) {
      setError(validation.errors.join(' '));
      return;
    }
    onSave?.({ table: normalizeTable(draft), style });
  };

  const dialog = (
    <div className="fixed inset-0 z-[82] flex items-center justify-center p-3 sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel?.(); }}>
      <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm" />
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="table-inspector-title" tabIndex={-1} className="relative z-10 flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-stone-200 bg-[#F7F3EC] shadow-2xl outline-none dark:border-stone-700 dark:bg-[#171410]">
        <header className="flex items-start justify-between gap-3 border-b border-stone-200 px-5 py-4 dark:border-stone-700">
          <div>
            <h2 id="table-inspector-title" className="text-lg font-extrabold text-stone-900 dark:text-stone-50">Semantic table</h2>
            <p className="mt-1 text-[11px] text-stone-500 dark:text-stone-400">Captions, column headers, and the summary remain real readable content in every format.</p>
          </div>
          <button type="button" onClick={onCancel} aria-label="Close table inspector" className="rounded-xl p-2 text-stone-500 hover:bg-stone-200 dark:hover:bg-stone-800"><X className="h-5 w-5" /></button>
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {error && <p role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">{error}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-bold text-stone-700 dark:text-stone-200">Caption
              <input data-autofocus aria-label="Table caption" value={draft.caption} onChange={(event) => update({ caption: event.target.value })} className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm font-normal dark:border-stone-600 dark:bg-stone-800" />
            </label>
            <label className="text-xs font-bold text-stone-700 dark:text-stone-200">Accessible summary
              <input aria-label="Table summary" value={draft.summary} onChange={(event) => update({ summary: event.target.value })} className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm font-normal dark:border-stone-600 dark:bg-stone-800" />
            </label>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-stone-300 bg-white p-3 dark:border-stone-600 dark:bg-stone-900">
            <table className="w-full min-w-[36rem] border-collapse text-left text-xs">
              <caption className="pb-2 text-left font-bold text-stone-700 dark:text-stone-200">Header cells and body rows</caption>
              <thead><tr><th scope="col" className="p-2">Header</th>{draft.headers.map((header, columnIndex) => (
                <th scope="col" key={`header-${columnIndex}`} className="p-1 align-top">
                  <label className="sr-only" htmlFor={`table-header-${columnIndex}`}>Column {columnIndex + 1} header</label>
                  <input id={`table-header-${columnIndex}`} aria-label={`Column ${columnIndex + 1} header`} value={header} onChange={(event) => updateHeader(columnIndex, event.target.value)} className="min-h-10 w-full min-w-28 rounded-lg border border-stone-300 bg-white px-2 font-bold dark:border-stone-600 dark:bg-stone-800" />
                  <button type="button" data-remove-column={columnIndex} onClick={() => removeColumn(columnIndex)} aria-label={`Remove column ${columnIndex + 1}`} className="mt-1 inline-flex min-h-8 items-center gap-1 rounded px-2 text-rose-700 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /> Remove</button>
                </th>
              ))}</tr></thead>
              <tbody>{draft.rows.map((row, rowIndex) => (
                <tr key={`row-${rowIndex}`}>
                  <th scope="row" className="p-2 align-top"><button type="button" data-remove-row={rowIndex} onClick={() => removeRow(rowIndex)} aria-label={`Remove row ${rowIndex + 1}`} className="inline-flex min-h-9 items-center gap-1 rounded px-2 text-rose-700 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /> Row {rowIndex + 1}</button></th>
                  {Array.from({ length: columnCount }, (_, columnIndex) => (
                    <td key={`cell-${rowIndex}-${columnIndex}`} className="p-1"><label className="sr-only" htmlFor={`table-cell-${rowIndex}-${columnIndex}`}>Row {rowIndex + 1}, column {columnIndex + 1}</label><input id={`table-cell-${rowIndex}-${columnIndex}`} aria-label={`Row ${rowIndex + 1}, column ${columnIndex + 1}`} value={row[columnIndex] || ''} onChange={(event) => updateCell(rowIndex, columnIndex, event.target.value)} className="min-h-10 w-full min-w-28 rounded-lg border border-stone-300 bg-white px-2 dark:border-stone-600 dark:bg-stone-800" /></td>
                  ))}
                </tr>
              ))}</tbody>
            </table>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" data-add-row onClick={addRow} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 text-xs font-bold dark:border-stone-600 dark:bg-stone-800"><Plus className="h-4 w-4" /> Add row</button>
              <button type="button" data-add-column onClick={addColumn} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 text-xs font-bold dark:border-stone-600 dark:bg-stone-800"><Plus className="h-4 w-4" /> Add column</button>
            </div>
          </div>
          <BlockStyleInspector value={style} onChange={setStyle} idPrefix="table-style" />
          <FormatCapabilityMatrix block={{ ...(semanticBlock || { id: 'table-draft', type: 'table', props: {}, children: [] }), type: 'table', style, props: { ...(semanticBlock?.props || {}), value: draft } }} />
        </div>
        <footer className="flex justify-end gap-2 border-t border-stone-200 px-5 py-3 dark:border-stone-700">
          <button type="button" onClick={onCancel} className="min-h-10 rounded-xl px-4 text-xs font-bold text-stone-600 dark:text-stone-300">Cancel</button>
          <button type="button" onClick={save} className="min-h-10 rounded-xl bg-amber-800 px-5 text-sm font-extrabold text-white hover:bg-amber-700">Save table</button>
        </footer>
      </section>
    </div>
  );
  return typeof document === 'undefined' ? dialog : createPortal(dialog, document.body);
}
