import React from 'react';
import { getBlockFormatCapabilities } from '../../shared/semanticFormatting.mjs';

const STATUS_LABEL = {
  supported: 'Supported',
  partial: 'Review',
  fallback: 'Fallback'
};

export default function FormatCapabilityMatrix({ block, inlineHtml = '', title = 'Export compatibility' }) {
  if (!block) return null;
  const capabilities = getBlockFormatCapabilities(block, inlineHtml);
  const warnings = capabilities.filter((item) => item.status !== 'supported');
  return (
    <section className="rounded-2xl border border-stone-300 bg-white p-3 dark:border-stone-600 dark:bg-stone-900" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-extrabold uppercase tracking-wide text-stone-700 dark:text-stone-200">{title}</h3>
        <span className="text-[10px] text-stone-500 dark:text-stone-400">Review before saving</span>
      </div>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[32rem] border-collapse text-left text-[11px]">
          <caption className="sr-only">Format support and fallbacks for this block</caption>
          <thead>
            <tr className="border-b border-stone-200 dark:border-stone-700">
              <th scope="col" className="px-2 py-1.5 font-bold">Format</th>
              <th scope="col" className="px-2 py-1.5 font-bold">Status</th>
              <th scope="col" className="px-2 py-1.5 font-bold">Behavior</th>
            </tr>
          </thead>
          <tbody>
            {capabilities.map((item) => (
              <tr key={item.format} className="border-b border-stone-100 last:border-0 dark:border-stone-800">
                <th scope="row" className="px-2 py-2 font-bold uppercase">{item.format}</th>
                <td className={`px-2 py-2 font-bold ${item.status === 'fallback' ? 'text-rose-700 dark:text-rose-300' : item.status === 'partial' ? 'text-amber-800 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300'}`}>
                  {STATUS_LABEL[item.status]}
                </td>
                <td className="px-2 py-2 leading-relaxed text-stone-600 dark:text-stone-300">{item.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {warnings.length > 0 && (
        <div role="status" className="mt-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
          <strong>{warnings.length} export warning{warnings.length === 1 ? '' : 's'}:</strong> unsupported properties use the stated readable fallback; they are not silently discarded.
        </div>
      )}
    </section>
  );
}
