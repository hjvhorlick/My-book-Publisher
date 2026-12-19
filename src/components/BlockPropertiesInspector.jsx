import React from 'react';
import { RotateCcw } from 'lucide-react';

const DEFAULTS = Object.freeze({
  heading: { level: 2 },
  list: { ordered: false },
  quote: { attribution: '' },
  callout: { title: '', tone: 'note' }
});

export function getBlockPropertyDraft(block) {
  const defaults = DEFAULTS[block?.type] || {};
  return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => [
    key,
    block?.props?.[key] === undefined ? fallback : block.props[key]
  ]));
}

export function hasBlockPropertyControls(block) {
  return Boolean(DEFAULTS[block?.type]);
}

const labelClass = 'text-[11px] font-bold text-stone-700 dark:text-stone-200';
const inputClass = 'mt-1 min-h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm font-normal text-stone-900 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-100';

/** Native keyboard-operable controls for registry props outside text/styles. */
export default function BlockPropertiesInspector({ block, value, onChange, idPrefix = 'block-props' }) {
  const draft = value || getBlockPropertyDraft(block);
  if (!hasBlockPropertyControls(block)) return null;
  const update = (key, nextValue) => onChange?.({ ...draft, [key]: nextValue });
  const inputId = (key) => `${idPrefix}-${key}`;

  return (
    <fieldset className="rounded-2xl border border-stone-300 bg-stone-50 p-3 dark:border-stone-600 dark:bg-stone-900/60">
      <legend className="px-1 text-xs font-extrabold uppercase tracking-wide text-stone-700 dark:text-stone-200">Block properties</legend>
      <p className="mb-3 text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
        These semantic properties are saved with the text and style patch. Unknown future props are retained.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {block.type === 'heading' && (
          <label htmlFor={inputId('level')} className={labelClass}>
            Heading level
            <select id={inputId('level')} value={Number(draft.level) || 2} onChange={(event) => update('level', Number(event.target.value))} className={inputClass}>
              {[1, 2, 3, 4].map((level) => <option key={level} value={level}>Heading {level}</option>)}
            </select>
          </label>
        )}
        {block.type === 'list' && (
          <label htmlFor={inputId('ordered')} className={`${labelClass} flex min-h-10 items-center gap-2 sm:col-span-2`}>
            <input id={inputId('ordered')} type="checkbox" checked={Boolean(draft.ordered)} onChange={(event) => update('ordered', event.target.checked)} className="h-5 w-5 rounded border-stone-400" />
            Numbered list
            <span className="font-normal text-stone-500">(DOCX/PDF use visible decimal prefixes)</span>
          </label>
        )}
        {block.type === 'quote' && (
          <label htmlFor={inputId('attribution')} className={`${labelClass} sm:col-span-2`}>
            Quote attribution
            <input id={inputId('attribution')} type="text" value={draft.attribution || ''} onChange={(event) => update('attribution', event.target.value)} className={inputClass} placeholder="Author, speaker, or source (optional)" />
          </label>
        )}
        {block.type === 'callout' && (
          <>
            <label htmlFor={inputId('title')} className={labelClass}>
              Callout heading
              <input id={inputId('title')} type="text" value={draft.title || ''} onChange={(event) => update('title', event.target.value)} className={inputClass} />
            </label>
            <label htmlFor={inputId('tone')} className={labelClass}>
              Callout tone
              <select id={inputId('tone')} value={draft.tone || 'note'} onChange={(event) => update('tone', event.target.value)} className={inputClass}>
                <option value="note">Note</option>
                <option value="tip">Tip</option>
                <option value="warning">Warning</option>
              </select>
            </label>
          </>
        )}
      </div>
      <button type="button" onClick={() => onChange?.({ ...DEFAULTS[block.type] })} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg border border-stone-300 bg-white px-3 text-xs font-bold text-stone-700 hover:border-amber-700 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-200">
        <RotateCcw className="h-4 w-4" /> Reset block properties
      </button>
    </fieldset>
  );
}
