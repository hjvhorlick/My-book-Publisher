import React from 'react';
import { RotateCcw } from 'lucide-react';
import {
  normalizeBlockStyle,
  resetBlockStyle
} from '../../shared/semanticSchema.mjs';

const NUMBER_FIELDS = [
  ['spaceBeforePt', 'Space before', 'pt', 0, 96, 1],
  ['spaceAfterPt', 'Space after', 'pt', 0, 96, 1],
  ['lineSpacing', 'Line spacing', '×', 1, 3, 0.05],
  ['indentPt', 'Left indentation', 'pt', 0, 144, 1],
  ['firstLineIndentPt', 'First-line indentation', 'pt', -144, 144, 1]
];

export default function BlockStyleInspector({ value = {}, onChange, idPrefix = 'block-style' }) {
  const style = normalizeBlockStyle(value);
  const update = (key, nextValue) => {
    const next = { ...style };
    if (nextValue === '' || nextValue === 'inherit' || nextValue === null || nextValue === undefined) delete next[key];
    else next[key] = nextValue;
    onChange?.(normalizeBlockStyle(next));
  };
  const inputId = (key) => `${idPrefix}-${key}`;

  return (
    <fieldset className="rounded-2xl border border-stone-300 bg-stone-50 p-3 dark:border-stone-600 dark:bg-stone-900/60">
      <legend className="px-1 text-xs font-extrabold uppercase tracking-wide text-stone-700 dark:text-stone-200">Paragraph &amp; block formatting</legend>
      <p className="mb-3 text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
        Blank numeric fields and “Inherit” choices use the book/template default. Reset removes only these approved overrides; future unknown fields are retained.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {NUMBER_FIELDS.map(([key, label, unit, min, max, step]) => (
          <label key={key} htmlFor={inputId(key)} className="text-[11px] font-bold text-stone-700 dark:text-stone-200">
            {label} <span className="font-normal text-stone-500">({unit}; blank = inherit)</span>
            <input
              id={inputId(key)}
              type="number"
              min={min}
              max={max}
              step={step}
              value={style[key] ?? ''}
              placeholder="Inherit"
              onChange={(event) => update(key, event.target.value === '' ? '' : Number(event.target.value))}
              className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm font-normal text-stone-900 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-100"
            />
          </label>
        ))}
        <label htmlFor={`${idPrefix}-alignment`} className="text-[11px] font-bold text-stone-700 dark:text-stone-200">
          Alignment
          <select id={`${idPrefix}-alignment`} value={style.alignment || 'inherit'} onChange={(event) => update('alignment', event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm font-normal dark:border-stone-600 dark:bg-stone-800">
            <option value="inherit">Inherit from template</option>
            <option value="left">Left</option>
            <option value="center">Center</option>
            <option value="right">Right</option>
            <option value="justify">Justify</option>
          </select>
        </label>
        <label htmlFor={`${idPrefix}-keep`} className="text-[11px] font-bold text-stone-700 dark:text-stone-200">
          Keep with next block
          <select id={`${idPrefix}-keep`} value={style.keepWithNext === undefined ? 'inherit' : String(style.keepWithNext)} onChange={(event) => update('keepWithNext', event.target.value === 'inherit' ? 'inherit' : event.target.value === 'true')} className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm font-normal dark:border-stone-600 dark:bg-stone-800">
            <option value="inherit">Inherit from template</option>
            <option value="true">Keep with next</option>
            <option value="false">Allow a page break</option>
          </select>
        </label>
        <label htmlFor={`${idPrefix}-dropcap`} className="text-[11px] font-bold text-stone-700 dark:text-stone-200">
          Drop cap (real text, never an image)
          <select id={`${idPrefix}-dropcap`} value={style.dropCap === undefined ? 'inherit' : String(style.dropCap)} onChange={(event) => update('dropCap', event.target.value === 'inherit' ? 'inherit' : event.target.value === 'true')} className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm font-normal dark:border-stone-600 dark:bg-stone-800">
            <option value="inherit">Inherit from template</option>
            <option value="true">Enable semantic drop cap</option>
            <option value="false">Disable drop cap</option>
          </select>
        </label>
        <label htmlFor={`${idPrefix}-textart`} className="text-[11px] font-bold text-stone-700 dark:text-stone-200">
          Text art (selectable text, never a screenshot)
          <select id={`${idPrefix}-textart`} value={style.textArt === undefined ? 'inherit' : String(style.textArt)} onChange={(event) => update('textArt', event.target.value === 'inherit' ? 'inherit' : event.target.value === 'true')} className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm font-normal dark:border-stone-600 dark:bg-stone-800">
            <option value="inherit">Inherit from template</option>
            <option value="true">Enable semantic text art</option>
            <option value="false">Use normal text styling</option>
          </select>
        </label>
      </div>
      <button type="button" onClick={() => onChange?.(resetBlockStyle(style))} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg border border-stone-300 bg-white px-3 text-xs font-bold text-stone-700 hover:border-amber-700 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-200">
        <RotateCcw className="h-4 w-4" /> Reset formatting to inheritance
      </button>
    </fieldset>
  );
}
