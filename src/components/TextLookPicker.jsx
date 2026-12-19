import React from 'react';
import {
  TEXT_LOOKS,
  getTextLookPreset,
  normalizeBlockStyle
} from '../../shared/semanticSchema.mjs';

/** Compact, touch-friendly named looks with a real sample of the selection. */
export default function TextLookPicker({ value = {}, onChange, idPrefix = 'text-look' }) {
  const style = normalizeBlockStyle(value);
  const selected = getTextLookPreset(style.textLook);
  const selectId = `${idPrefix}-select`;
  const previewStyle = selected ? {
    fontFamily: selected.fontFamily,
    fontSize: `${selected.fontSizePt}pt`,
    fontWeight: selected.fontWeight,
    fontStyle: selected.fontStyle,
    lineHeight: 1.2
  } : {};

  const update = (nextLook) => {
    const next = { ...style };
    if (nextLook) next.textLook = nextLook;
    else delete next.textLook;
    onChange?.(normalizeBlockStyle(next));
  };

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-stone-300 bg-stone-50 p-3 dark:border-stone-600 dark:bg-stone-900/60 sm:flex-row sm:items-end">
      <label htmlFor={selectId} className="text-xs font-bold text-stone-700 dark:text-stone-200 sm:w-56 sm:shrink-0">
        Text look
        <select
          id={selectId}
          aria-label="Text look"
          value={selected?.id || ''}
          onChange={(event) => update(event.target.value)}
          className="mt-1 min-h-10 w-full touch-manipulation rounded-lg border border-stone-300 bg-white px-3 text-sm font-normal text-stone-900 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-100"
        >
          <option value="">Template default</option>
          {TEXT_LOOKS.map((look) => (
            <option key={look.id} value={look.id}>{look.label} · {look.fontSizePt}pt</option>
          ))}
        </select>
      </label>
      <div className="min-w-0 flex-1 overflow-hidden rounded-xl border border-stone-200 bg-white px-3 py-2 dark:border-stone-700 dark:bg-stone-950">
        <span className="block text-[10px] font-bold uppercase tracking-wide text-stone-500 dark:text-stone-400">Look preview</span>
        <div
          data-testid="text-look-sample"
          aria-live="polite"
          className="truncate pt-1 text-stone-900 dark:text-stone-100"
          style={previewStyle}
        >
          {selected?.sample || 'Template default look'}
        </div>
      </div>
    </div>
  );
}
