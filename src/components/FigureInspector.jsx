import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Crop, X } from 'lucide-react';
import {
  normalizeFigure,
  sanitizeLinkHref,
  validateFigure
} from '../../shared/semanticSchema.mjs';
import { figureFromAsset } from '../utils/figureMetadata';
import useDialogFocus from '../utils/useDialogFocus';
import FormatCapabilityMatrix from './FormatCapabilityMatrix';

const inputClass = 'mt-1 min-h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm font-normal text-stone-900 outline-none focus:border-amber-700 focus:ring-2 focus:ring-amber-200 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-100';
const labelClass = 'text-xs font-bold text-stone-700 dark:text-stone-200';

export default function FigureInspector({
  open = false,
  value,
  assets = [],
  semanticBlock = null,
  onCancel,
  onSave,
  onEditCrop
}) {
  const [draft, setDraft] = useState(() => normalizeFigure(value || {}));
  const [error, setError] = useState('');
  const dialogRef = useDialogFocus(open, onCancel);

  useEffect(() => {
    if (!open) return;
    setDraft(normalizeFigure(value || {}));
    setError('');
  }, [open, value]);

  if (!open) return null;

  const update = (patch) => setDraft((current) => normalizeFigure({ ...current, ...patch }));
  const updateRights = (key, nextValue) => setDraft((current) => normalizeFigure({
    ...current,
    rights: { ...current.rights, [key]: nextValue }
  }));
  const selectAsset = (assetId) => {
    if (!assetId) return;
    const asset = assets.find((item) => String(item.id) === String(assetId));
    if (asset) setDraft((current) => figureFromAsset(asset, current));
  };
  const save = () => {
    const validation = validateFigure(draft);
    if (!validation.valid) {
      setError(validation.errors.join(' '));
      return;
    }
    if (draft.src && !draft.alt.trim()) {
      setError('Describe this image in the alternative-text field before saving. The description is used by screen readers and accessible exports.');
      return;
    }
    for (const key of ['sourceUrl', 'licenseUrl']) {
      if (draft.rights[key] && !sanitizeLinkHref(draft.rights[key])) {
        setError(`Enter a safe HTTP, HTTPS, or root-relative ${key === 'sourceUrl' ? 'source' : 'license'} link.`);
        return;
      }
    }
    onSave?.(normalizeFigure(draft));
  };

  const capabilityBlock = {
    ...(semanticBlock || { id: 'figure-draft', children: [] }),
    type: 'figure',
    props: { ...(semanticBlock?.props || {}), ...draft, value: draft }
  };
  const crop = draft.crop;
  const dialog = (
    <div className="fixed inset-0 z-[82] flex items-center justify-center p-3 sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel?.(); }}>
      <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm" />
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="figure-inspector-title"
        aria-describedby="figure-inspector-description"
        tabIndex={-1}
        className="relative z-10 flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-stone-200 bg-[#F7F3EC] shadow-2xl outline-none dark:border-stone-700 dark:bg-[#171410]"
      >
        <header className="flex items-start justify-between gap-3 border-b border-stone-200 px-5 py-4 dark:border-stone-700">
          <div>
            <h2 id="figure-inspector-title" className="text-lg font-extrabold text-stone-900 dark:text-stone-50">Figure details and accessibility</h2>
            <p id="figure-inspector-description" className="mt-1 text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
              These details belong to this page placement. Changing them does not overwrite the reusable library asset.
            </p>
          </div>
          <button type="button" onClick={onCancel} aria-label="Close figure inspector" className="rounded-xl p-2 text-stone-500 hover:bg-stone-200 dark:hover:bg-stone-800"><X className="h-5 w-5" /></button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {error && <p role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">{error}</p>}

          <label className={labelClass}>Replace from asset library
            <select aria-label="Figure asset" value={draft.assetId || ''} onChange={(event) => selectAsset(event.target.value)} className={inputClass}>
              <option value="">Keep the current image / no linked asset</option>
              {assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.originalName || asset.filename || asset.caption || `Asset ${asset.id}`}</option>)}
            </select>
          </label>
          <p className="-mt-2 text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">Selecting a different asset resets its predecessor’s crop and rights, then imports the new asset’s description and attribution.</p>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className={labelClass}>Alternative text <span className="text-rose-700">*</span>
              <textarea data-autofocus aria-label="Figure alternative text" aria-required="true" rows={3} value={draft.alt} onChange={(event) => update({ alt: event.target.value })} placeholder="Describe the meaningful content, not “image of”…" className={`${inputClass} resize-y`} />
            </label>
            <div className="space-y-3">
              <label className={labelClass}>Caption
                <textarea aria-label="Figure caption" rows={2} value={draft.caption} onChange={(event) => update({ caption: event.target.value })} className={`${inputClass} resize-y`} />
              </label>
              <label className={labelClass}>Place or short note
                <input aria-label="Figure location" value={draft.location} onChange={(event) => update({ location: event.target.value })} className={inputClass} />
              </label>
            </div>
          </div>
          <p className="text-[11px] text-stone-500 dark:text-stone-400">For inline caption formatting, cancel and use the caption’s on-page Edit button. This inspector stores plain-text caption edits.</p>

          <section className="rounded-2xl border border-stone-300 bg-white p-3 dark:border-stone-600 dark:bg-stone-900" aria-labelledby="figure-crop-heading">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 id="figure-crop-heading" className="text-xs font-extrabold text-stone-800 dark:text-stone-100">Crop and focal point</h3>
                <p className="mt-1 text-[11px] text-stone-500 dark:text-stone-400" aria-live="polite">
                  {crop ? `Saved: ${Math.round((crop.zoom || 1) * 100)}% zoom${crop.rotation ? ` · ${crop.rotation}°` : ''}${Number.isFinite(crop.focalX) && Number.isFinite(crop.focalY) ? ` · focal ${Math.round(crop.focalX * 100)}%, ${Math.round(crop.focalY * 100)}%` : ''}. Exports use the saved image source; imported crop-only metadata is not re-rendered.` : 'No custom crop saved; the current image is used as-is.'}
                </p>
              </div>
              <button type="button" onClick={() => onEditCrop?.(normalizeFigure(draft))} disabled={!draft.src} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-slate-800 px-4 text-xs font-bold text-white hover:bg-slate-700 disabled:opacity-40 dark:bg-stone-700"><Crop className="h-4 w-4" /> Edit crop</button>
            </div>
          </section>

          <fieldset className="space-y-3 rounded-2xl border border-stone-300 p-3 dark:border-stone-600">
            <legend className="px-1 text-xs font-extrabold text-stone-800 dark:text-stone-100">Rights and attribution</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>Creator
                <input aria-label="Figure rights creator" value={draft.rights.creator} onChange={(event) => updateRights('creator', event.target.value)} className={inputClass} />
              </label>
              <label className={labelClass}>License
                <input aria-label="Figure rights license" value={draft.rights.license} onChange={(event) => updateRights('license', event.target.value)} placeholder="own_work, CC BY 4.0…" className={inputClass} />
              </label>
              <label className={labelClass}>Source link
                <input aria-label="Figure rights source URL" inputMode="url" value={draft.rights.sourceUrl} onChange={(event) => updateRights('sourceUrl', event.target.value)} className={inputClass} />
              </label>
              <label className={labelClass}>License link
                <input aria-label="Figure rights license URL" inputMode="url" value={draft.rights.licenseUrl} onChange={(event) => updateRights('licenseUrl', event.target.value)} className={inputClass} />
              </label>
            </div>
            <label className={labelClass}>Rights note
              <textarea aria-label="Figure rights note" rows={2} value={draft.rights.note} onChange={(event) => updateRights('note', event.target.value)} placeholder="Permission, stock-license review, or attribution instructions…" className={`${inputClass} resize-y`} />
            </label>
          </fieldset>

          <FormatCapabilityMatrix block={capabilityBlock} title="Figure export compatibility" />
        </div>
        <footer className="flex justify-end gap-2 border-t border-stone-200 px-5 py-3 dark:border-stone-700">
          <button type="button" onClick={onCancel} className="min-h-10 rounded-xl px-4 text-xs font-bold text-stone-600 dark:text-stone-300">Cancel</button>
          <button type="button" onClick={save} className="min-h-10 rounded-xl bg-amber-800 px-5 text-sm font-extrabold text-white hover:bg-amber-700">Save figure details</button>
        </footer>
      </section>
    </div>
  );
  return typeof document === 'undefined' ? dialog : createPortal(dialog, document.body);
}
