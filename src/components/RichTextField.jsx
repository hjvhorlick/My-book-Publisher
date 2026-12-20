import React, { useMemo, useState } from 'react';
import { Pencil } from 'lucide-react';
import BlockTextEditor from './BlockTextEditor';
import { getFitStatus, getTextSlotRule } from '../data/slotRules';
import {
  countRichTextWords,
  normalizeRichHtml,
  richHtmlToInlineFragment,
  richHtmlToPlainText
} from '../utils/richText';
import {
  blockStyleToReactStyle,
  getTextLookPreset,
  getTextLookTag
} from '../../shared/semanticSchema.mjs';

const FIT_DOT = {
  empty: '#94A3B8',
  short: '#F0B429',
  ideal: '#34D399',
  nearFull: '#F59E0B',
  over: '#FB7185'
};

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

/**
 * A template text block as it appears on the designed page.
 *
 * While editing the book it shows the author's formatted words exactly as
 * they will print, plus ONE small Edit button — the formatting toolbar and
 * AI tools live inside the editor dialog, not on the page. In read-only
 * mode (export preview / published pages) it renders only the book's
 * words: no buttons, no counters, no editor chrome of any kind.
 *
 * The block knows its slot rule (how many words its space holds), shows a
 * tiny fit counter next to Edit, and hands the rule to the editor so both
 * typing and AI generation fill — but never overflow — the space.
 */
export default function RichTextField({
  value = '',
  onChange,
  onBlur,
  placeholder = '',
  rows = 4,
  className = '',
  style = {},
  readOnly = false,
  plainText = false,
  aiConfigured = false,
  aiContext = {},
  ariaLabel = 'Page text editor',
  showWordCount = true,
  rule: ruleProp,
  onOpenAiSettings,
  emptyInPrint = true,
  semanticBlock = null,
  onSemanticChange
}) {
  const [editorOpen, setEditorOpen] = useState(false);

  const rule = useMemo(() => ruleProp || getTextSlotRule({
    categoryId: aiContext.categoryId || aiContext.publicationType,
    fieldKey: aiContext.fieldKey,
    rows,
    maxWords: aiContext.maxWords,
    fieldLabel: aiContext.fieldLabel
  }), [ruleProp, aiContext.categoryId, aiContext.publicationType, aiContext.fieldKey, aiContext.maxWords, aiContext.fieldLabel, rows]);

  const isPlain = plainText || rule.plainText;
  const plainValue = isPlain ? String(value || '') : richHtmlToPlainText(value || '');
  const wordCount = isPlain
    ? plainValue.split(/\s+/).filter(Boolean).length
    : countRichTextWords(value || '');
  const fit = getFitStatus(wordCount, rule);
  const isEmpty = !plainValue.trim();
  const fieldLabel = aiContext.fieldLabel || rule.label;
  const look = getTextLookPreset(semanticBlock?.style?.textLook);
  const SemanticTag = look ? getTextLookTag(look.id, 'div') : 'div';
  const semanticAttributes = look ? { 'data-text-look': look.id } : {};
  const resolvedStyle = { ...style, ...blockStyleToReactStyle(semanticBlock?.style) };
  const semanticClass = [
    semanticBlock?.style?.dropCap === true ? 'semantic-drop-cap' : '',
    semanticBlock?.style?.textArt === true ? 'semantic-text-art' : '',
    look ? `text-look-${look.id}` : '',
    semanticBlock?.type === 'callout' && ['note', 'tip', 'warning'].includes(semanticBlock?.props?.tone)
      ? `callout-tone-${semanticBlock.props.tone}`
      : ''
  ].filter(Boolean).join(' ');
  const attribution = semanticBlock?.type === 'quote' ? String(semanticBlock?.props?.attribution || '').trim() : '';
  const attributionNode = attribution
    ? <span className="quote-attribution mt-1 block">— {attribution}</span>
    : null;
  const calloutTitle = semanticBlock?.type === 'callout' ? String(semanticBlock?.props?.title || '').trim() : '';
  const richValueWithSemantics = `${calloutTitle ? `<strong class="callout-title block">${escapeHtml(calloutTitle)}</strong>` : ''}${normalizeRichHtml(value || '')}${attribution ? `<br /><span class="quote-attribution">— ${escapeHtml(attribution)}</span>` : ''}`;
  const richValueForTag = look ? richHtmlToInlineFragment(richValueWithSemantics) : richValueWithSemantics;
  const semanticPrefixNode = calloutTitle ? <strong className="callout-title block">{calloutTitle}</strong> : null;

  const contextLine = [
    aiContext.bookTitle || aiContext.project?.title,
    aiContext.chapterTitle ? `Chapter: ${aiContext.chapterTitle}` : '',
    Number.isFinite(Number(aiContext.pageIndex)) ? `Page ${Number(aiContext.pageIndex) + 1}` : ''
  ].filter(Boolean).join(' · ');

  const openEditor = () => { if (!readOnly) setEditorOpen(true); };
  const handleDone = (nextValue, semantic) => {
    setEditorOpen(false);
    onChange?.(nextValue);
    if (semantic) onSemanticChange?.(semantic);
    // Flush through the page's autosave path (fields previously saved on blur).
    queueMicrotask(() => onBlur?.());
  };

  // Published / preview mode: only the book itself — words, nothing else.
  if (readOnly) {
    if (isEmpty && emptyInPrint && !attribution && !calloutTitle) return null;
    if (isPlain) {
      return (
        <SemanticTag aria-label={ariaLabel} {...semanticAttributes} className={`rich-preview break-words ${className} ${semanticClass}`} style={resolvedStyle}>
          {semanticPrefixNode}{plainValue}{attributionNode}
        </SemanticTag>
      );
    }
    return (
      <SemanticTag
        aria-label={ariaLabel}
        {...semanticAttributes}
        className={`rich-preview break-words ${className} ${semanticClass}`}
        style={resolvedStyle}
        dangerouslySetInnerHTML={{ __html: richValueForTag }}
      />
    );
  }

  return (
    <div
      className="group/block relative min-w-0"
      data-page-text-block={fieldLabel}
      data-block-empty={isEmpty ? 'true' : 'false'}
    >
      <div
        role="button"
        tabIndex={0}
        aria-label={`${ariaLabel} — activate to edit ${fieldLabel}`}
        title={`Edit ${fieldLabel} (fits ${rule.idealMinWords}–${rule.maxWords} words)`}
        onClick={openEditor}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openEditor(); }
        }}
        className={`cursor-text rounded-md outline-none transition focus-visible:ring-2 focus-visible:ring-amber-600/70 hover:bg-black/[0.03] hover:shadow-[inset_0_0_0_1px_rgba(120,84,20,0.35)] ${semanticClass}`}
        >
        {isEmpty ? (
          <div
            className={`break-words italic opacity-55 ${className}`}
            style={{ minHeight: `${Math.max(2, Number(rows) || 4) * 1.5}em`, ...resolvedStyle }}
          >
            {semanticPrefixNode}{placeholder || `Tap Edit to write the ${fieldLabel.toLowerCase()}…`}{attributionNode}
          </div>
        ) : isPlain ? (
          <SemanticTag {...semanticAttributes} className={`rich-preview break-words ${className} ${semanticClass}`} style={{ minHeight: '1.5em', ...resolvedStyle }}>
            {semanticPrefixNode}{plainValue}{attributionNode}
          </SemanticTag>
        ) : (
          <SemanticTag
            {...semanticAttributes}
            className={`rich-preview break-words ${className} ${semanticClass}`}
            style={{ minHeight: `${Math.max(2, Number(rows) || 4) * 1.5}em`, ...resolvedStyle }}
            dangerouslySetInnerHTML={{ __html: richValueForTag }}
          />
        )}
      </div>

      <button
        type="button"
        onClick={openEditor}
        aria-label={`Edit ${fieldLabel}`}
        title={`Edit ${fieldLabel} — this space fits ${rule.idealMinWords}–${rule.maxWords} words`}
        className="absolute -top-2.5 right-0 z-10 inline-flex min-h-7 items-center gap-1 rounded-full bg-slate-900/85 py-1 pl-2 pr-2.5 text-[10px] font-bold text-amber-50 opacity-90 shadow-md backdrop-blur-[2px] transition hover:bg-slate-900 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 sm:opacity-70 sm:group-hover/block:opacity-100"
      >
        <Pencil className="h-3 w-3" />
        Edit
        {showWordCount && (
          <span className="inline-flex items-center gap-1 font-semibold text-slate-200">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: FIT_DOT[fit.status] || FIT_DOT.ideal }} />
            {wordCount}/{rule.maxWords}
          </span>
        )}
      </button>

      {editorOpen && (
        <BlockTextEditor
          open={editorOpen}
          value={isPlain ? plainValue : value}
          plainText={isPlain}
          rule={rule}
          fieldLabel={fieldLabel}
          contextLine={contextLine}
          placeholder={placeholder}
          aiConfigured={aiConfigured}
          aiContext={{ ...aiContext, maxWords: rule.maxWords, idealMinWords: rule.idealMinWords, fieldLabel }}
          onOpenAiSettings={onOpenAiSettings}
          onCancel={() => setEditorOpen(false)}
          onDone={handleDone}
          semanticBlock={semanticBlock}
        />
      )}
    </div>
  );
}
