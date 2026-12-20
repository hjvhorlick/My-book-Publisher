import React, { useState } from 'react';
import { BookOpenCheck, CheckCircle2, ChevronDown } from 'lucide-react';
import {
  getWrittenStylePreset,
  getWrittenStylesForCategory
} from '../data/writtenStyleCatalog';

const PANEL_STYLE = {
  background: 'rgba(6, 17, 40, 0.82)',
  border: '1.5px solid rgba(229, 184, 75, 0.55)',
  boxShadow: '0 12px 30px rgba(0, 0, 0, 0.5)'
};

const CATEGORY_LABELS = {
  photobook: 'Photo Book',
  cookbook: 'Cookbook',
  magazine: 'Magazine',
  storybook: 'Storybook',
  informational: 'Informational Guide',
  book: 'Book'
};

function SamplePageCard({ preset, palette, selected, saving, onSelect }) {
  const accent = palette.accent || '#8F6534';
  const border = palette.border || '#B68745';
  const pageBg = palette.pageBg || '#FCF8F1';
  const pageText = palette.pageText || '#263142';
  const resolvedSideColor = preset.sideBorderColor === 'accent'
    ? accent
    : preset.sideBorderColor === 'muted'
      ? `${border}88`
      : border;

  const headingRuleStyle = preset.headingRule === 'underline'
    ? { borderBottom: `1.5px solid ${accent}`, paddingBottom: '3px' }
    : preset.headingRule === 'double-rule'
      ? { borderBottom: `3px double ${border}`, paddingBottom: '3px' }
      : preset.headingRule === 'accent-bar'
        ? { borderLeft: `3.5px solid ${accent}`, paddingLeft: '7px' }
        : {};

  const bodyBorderStyle = preset.sideBorderStyle && preset.sideBorderStyle !== 'none'
    ? {
        borderLeft: `${preset.sideBorderWidth} ${preset.sideBorderStyle} ${resolvedSideColor}`,
        paddingLeft: '9px'
      }
    : {};

  const quoteStyle = preset.quoteStyle === 'top-bottom-rule'
    ? {
        borderTop: `1px solid ${accent}`,
        borderBottom: `1px solid ${accent}`,
        padding: '4px 3px',
        textAlign: preset.textAlign === 'center' ? 'center' : 'left'
      }
    : preset.quoteStyle === 'centered'
      ? {
          textAlign: 'center',
          padding: '3px 6px'
        }
      : preset.quoteStyle === 'tinted-box'
        ? {
            backgroundColor: `${accent}16`,
            borderLeft: `${preset.quoteBorderWidth} solid ${accent}`,
            borderRadius: '4px',
            padding: '5px 7px'
          }
        : {
            borderLeft: `${preset.quoteBorderWidth} solid ${accent}`,
            padding: '2px 0 2px 7px'
          };

  const firstPara = preset.sampleParagraph || '';
  const showDropCap = Boolean(preset.dropCap && firstPara.length > 1);

  return (
    <button
      type="button"
      data-testid={`written-style-card-${preset.id}`}
      aria-label={`Apply ${preset.name} written style to whole book`}
      aria-pressed={selected}
      disabled={saving}
      onClick={() => onSelect(preset)}
      className="group flex flex-col h-full text-left rounded-2xl p-2 transition-all disabled:opacity-60 hover:brightness-105 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#FDE08D]"
      style={{
        backgroundColor: selected ? 'rgba(229, 184, 75, 0.2)' : 'rgba(6, 17, 40, 0.92)',
        border: selected ? '2px solid #FDE08D' : '1.5px solid rgba(229, 184, 75, 0.36)',
        boxShadow: selected ? '0 0 0 1px rgba(253, 224, 141, 0.4), 0 10px 24px rgba(0,0,0,0.45)' : '0 6px 16px rgba(0,0,0,0.35)'
      }}
    >
      {/* Live miniature printed page preview */}
      <div
        className="w-full flex-1 rounded-xl p-3.5 shadow-inner overflow-hidden"
        style={{
          backgroundColor: pageBg,
          color: pageText,
          border: `1px solid ${border}66`
        }}
      >
        <div style={{ textAlign: preset.textAlign === 'center' ? 'center' : 'left' }}>
          <div
            className="text-[12px] sm:text-[13px] leading-snug"
            style={{
              fontFamily: preset.headingFont,
              fontWeight: preset.headingWeight,
              textTransform: preset.headingTransform,
              letterSpacing: preset.headingTracking,
              fontStyle: preset.headingStyle,
              color: accent,
              ...headingRuleStyle
            }}
          >
            {preset.sampleHeading}
          </div>
          <div
            className="mt-1 text-[8.5px] font-semibold opacity-75"
            style={{
              fontFamily: preset.headingFont,
              textTransform: preset.subheadingTransform,
              letterSpacing: preset.subheadingTracking
            }}
          >
            {preset.sampleSubheading}
          </div>
        </div>

        <div
          className="mt-2.5 text-[9.5px]"
          style={{
            fontFamily: preset.bodyFont,
            lineHeight: preset.lineHeight,
            textAlign: preset.textAlign,
            ...bodyBorderStyle
          }}
        >
          <p style={{ marginBottom: preset.paragraphGap, textIndent: showDropCap ? '0' : preset.firstLineIndent }}>
            {showDropCap ? (
              <>
                <span
                  aria-hidden="true"
                  className="float-left font-bold leading-[0.82] pr-1 pt-0.5"
                  style={{ fontFamily: preset.headingFont, fontSize: '2.35em', color: accent }}
                >
                  {firstPara.charAt(0)}
                </span>
                {firstPara.slice(1)}
              </>
            ) : (
              firstPara
            )}
          </p>
          <p style={{ textIndent: preset.firstLineIndent }}>
            {preset.sampleSecondParagraph}
          </p>
        </div>

        <div
          className="mt-2.5 text-[8.5px] italic opacity-90"
          style={{
            fontFamily: preset.headingFont,
            ...quoteStyle
          }}
        >
          {preset.sampleQuote}
        </div>
      </div>

      {/* Card label & active badge */}
      <div className="mt-2 px-1 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-extrabold leading-tight truncate" style={{ color: '#FDE08D' }}>
            {preset.name}
          </div>
          <div className="text-[10.5px] leading-snug mt-0.5 line-clamp-2" style={{ color: '#F3D78B', opacity: 0.88 }}>
            {preset.tagline}
          </div>
        </div>
        {selected ? (
          <CheckCircle2 aria-hidden="true" className="w-4 h-4 shrink-0 text-[#FDE08D] mt-0.5" />
        ) : (
          <span
            aria-hidden="true"
            className="shrink-0 mt-0.5 text-[9.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md opacity-70 group-hover:opacity-100"
            style={{ color: '#FDE08D', border: '1px solid rgba(229, 184, 75, 0.45)' }}
          >
            Use
          </span>
        )}
      </div>
    </button>
  );
}

/**
 * Visual 6-card Written Style gallery placed at the beginning of the chapter
 * and book editing area. Authors pick one finished look and it updates every
 * chapter, page, preview, and the Introduction consistently.
 */
export default function WrittenStylePicker({
  project,
  categoryId = 'photobook',
  visualTemplate = {},
  onUpdateProject,
  onBeforeChange,
  notify = () => {},
  defaultOpen = true
}) {
  const presets = getWrittenStylesForCategory(categoryId);
  const cover = project?.coverConfig || {};
  const activePreset = getWrittenStylePreset(categoryId, cover.writtenStyleId);
  const [saving, setSaving] = useState(false);

  const palette = {
    pageBg: visualTemplate?.pageBg || cover.pageBg || '#FCF8F1',
    pageText: visualTemplate?.pageText || cover.pageText || '#263142',
    border: visualTemplate?.borderColor || cover.borderColor || '#B68745',
    accent: visualTemplate?.accentColor || cover.accentColor || '#8F6534'
  };

  const handleSelect = async (preset) => {
    if (!preset || !onUpdateProject || saving) return;
    setSaving(true);
    try {
      await onBeforeChange?.();
      await onUpdateProject({
        fontFamily: preset.visualFontId,
        coverConfig: {
          ...cover,
          fontFamily: preset.visualFontId,
          writtenStyleId: preset.id
        }
      });
      notify(`Applied “${preset.name}” across your whole book.`);
    } catch (error) {
      notify(error?.message || 'Could not apply this written style. Please try again.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const categoryLabel = CATEGORY_LABELS[categoryId] || 'Book';

  return (
    <details open={defaultOpen} className="rounded-2xl overflow-hidden" style={PANEL_STYLE}>
      <summary
        className="cursor-pointer list-none px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#FDE08D]"
        style={{ color: '#FDE08D' }}
      >
        <span className="flex items-center gap-2.5 font-bold text-sm">
          <BookOpenCheck className="w-4 h-4 text-[#F5C451]" />
          Book written style · 6 {categoryLabel} looks
        </span>
        <span className="flex items-center gap-2 text-xs" style={{ color: '#F3D78B' }}>
          {activePreset ? `Active: ${activePreset.name}` : 'Pick one look for the whole book'}
          <ChevronDown aria-hidden="true" className="w-4 h-4 text-[#F5C451]" />
        </span>
      </summary>

      <div className="px-4 pb-4 pt-3 space-y-3" style={{ borderTop: '1px solid rgba(229, 184, 75, 0.3)' }}>
        <p className="text-xs leading-relaxed" style={{ color: '#F3D78B' }}>
          Choose how your finished pages should look — heading, spacing, fonts, side border, and quote style are all set together and applied across every chapter and page in your book.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" role="group" aria-label={`Written style examples for ${categoryLabel}`}>
          {presets.map((preset) => (
            <SamplePageCard
              key={preset.id}
              preset={preset}
              palette={palette}
              selected={activePreset?.id === preset.id}
              saving={saving}
              onSelect={handleSelect}
            />
          ))}
        </div>

        {saving && (
          <p role="status" aria-live="polite" className="text-xs font-bold" style={{ color: '#FDE08D' }}>
            Updating your whole book style…
          </p>
        )}
      </div>
    </details>
  );
}
