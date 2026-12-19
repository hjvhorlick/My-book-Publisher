const fs = require('node:fs');
const zlib = require('node:zlib');
const path = require('node:path');
const {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  AlignmentType,
  PageBreak,
  Header,
  Footer,
  PageNumber,
  ImageRun,
  Bookmark,
  InternalHyperlink,
  ExternalHyperlink,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  ShadingType,
  DropCapType,
  FrameWrap,
  HorizontalPositionAlign,
  VerticalPositionAlign,
  FrameAnchorType
} = require('docx');
const PDFDocument = require('pdfkit');
const JSZip = require('jszip');
const { sanitizeRichHtmlServer, sanitizeSemanticHtml } = require('./db');
const {
  blockStyleFromCss,
  getTextLookBlockStyle,
  getTextLookPreset,
  isStandalonePublicationHref,
  sanitizeLinkHref
} = require('../shared/semanticSchema.mjs');
const { collectCanonicalPageImages, canonicalPageHasSemanticFigures } = require('../shared/semanticFormatting.mjs');

const TRIM_DIMENSIONS_INCHES = {
  '5x8': { width: 5, height: 8, label: '5" × 8" (127 × 203 mm)' },
  '5.25x8': { width: 5.25, height: 8, label: '5.25" × 8" (133 × 203 mm)' },
  '5.5x8.5': { width: 5.5, height: 8.5, label: '5.5" × 8.5" Digest (140 × 216 mm)' },
  '6x9': { width: 6, height: 9, label: '6" × 9" US Trade (152 × 229 mm)' },
  '7x10': { width: 7, height: 10, label: '7" × 10" Reference / Technical (178 × 254 mm)' },
  '7.5x9.5': { width: 7.5, height: 9.5, label: '7.5" × 9.5" Culinary Crown (191 × 241 mm)' },
  '8.5x8.5': { width: 8.5, height: 8.5, label: '8.5" × 8.5" Storybook Square (216 × 216 mm)' },
  '10x8': { width: 10, height: 8, label: '10" × 8" Landscape Monograph (254 × 203 mm)' },
  '8.5x11': { width: 8.5, height: 11, label: '8.5" × 11" Magazine / Workbook Folio (216 × 279 mm)' }
};

const PDF_FONT_FAMILIES = Object.freeze({
  Times: { normal: 'Times-Roman', bold: 'Times-Bold', italic: 'Times-Italic', boldItalic: 'Times-BoldItalic' },
  Helvetica: { normal: 'Helvetica', bold: 'Helvetica-Bold', italic: 'Helvetica-Oblique', boldItalic: 'Helvetica-BoldOblique' },
  Courier: { normal: 'Courier', bold: 'Courier-Bold', italic: 'Courier-Oblique', boldItalic: 'Courier-BoldOblique' }
});

function decodeHtmlEntities(str = '') {
  return String(str)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–');
}

function escapeNamedEntitiesForXhtml(value = '') {
  const entities = {
    nbsp: '&#160;', copy: '&#169;', reg: '&#174;', mdash: '&#8212;', ndash: '&#8211;',
    lsquo: '&#8216;', rsquo: '&#8217;', ldquo: '&#8220;', rdquo: '&#8221;',
    hellip: '&#8230;', bull: '&#8226;', deg: '&#176;', middot: '&#183;'
  };
  return String(value || '').replace(/&([a-zA-Z][a-zA-Z0-9]+);/g, (whole, name) => {
    if (['amp', 'lt', 'gt', 'quot', 'apos'].includes(name.toLowerCase())) return whole;
    return entities[name.toLowerCase()] || `&amp;${name};`;
  });
}

function enrichSinglePageHtmlForExport(ch) {
  let sd = ch.structuredData || {};
  if (!ch.structuredData && ch.structured_data_json) {
    try { sd = JSON.parse(ch.structured_data_json || '{}'); } catch { sd = {}; }
  }
  const sectionType = ch.sectionType || ch.section_type || 'chapter';
  const baseHtml = ch.contentHtml ?? ch.content_html ?? '';
  const hasSemanticField = (...fields) => fields.some((field) => (
    String(baseHtml).includes(`data-block-field="${field}"`) || String(baseHtml).includes(`data-block-field='${field}'`)
  ));
  const hasSemanticFigures = canonicalPageHasSemanticFigures(ch.canonicalPage || ch.canonicalData?.pages?.[0]);

  if (!sd || Object.keys(sd).length === 0) return baseHtml;

  const extra = [];
  if (sectionType === 'recipe') {
    if (sd.headnote && !hasSemanticField('headnote') && !baseHtml.includes(sd.headnote)) {
      extra.push(`<p><em>${sd.headnote}</em></p>`);
    }
    const meta = [
      sd.course && `Course: ${sd.course}`,
      sd.prepTime && `Prep: ${sd.prepTime}`,
      sd.cookTime && `Cook: ${sd.cookTime}`,
      sd.servings && `Yield: ${sd.servings}`,
      sd.difficulty && `Difficulty: ${sd.difficulty}`
    ].filter(Boolean);
    if (meta.length > 0 && !baseHtml.includes('Prep:')) {
      extra.push(`<p><strong>${meta.join(' • ')}</strong></p>`);
    }
    if (Array.isArray(sd.ingredients) && sd.ingredients.length > 0 && !hasSemanticField('ingredientsHtml', 'ingredients') && !baseHtml.includes('Ingredients')) {
      extra.push(`<h2>Ingredients</h2>`);
      sd.ingredients.forEach(ing => {
        extra.push(`<li><strong>${[ing.quantity, ing.unit].filter(Boolean).join(' ')}</strong> ${ing.item || ''}</li>`);
      });
    }
    if (Array.isArray(sd.steps) && sd.steps.length > 0 && !hasSemanticField('stepsHtml', 'steps') && !baseHtml.includes('Preparation')) {
      extra.push(`<h2>Preparation Steps</h2>`);
      sd.steps.forEach((step, idx) => {
        extra.push(`<p><strong>Step ${idx + 1}:</strong> ${step}</p>`);
      });
    }
    if (sd.chefNotes && !hasSemanticField('chefNotes') && !baseHtml.includes(sd.chefNotes)) {
      extra.push(`<blockquote>Chef’s Note: ${sd.chefNotes}</blockquote>`);
    }
    return extra.length > 0 ? `${extra.join('\n')}\n${baseHtml}` : baseHtml;
  }

  if (sectionType === 'magazine_article') {
    if (sd.kicker && !hasSemanticField('kicker') && !baseHtml.includes(sd.kicker)) extra.push(`<p><strong>${sd.kicker}</strong></p>`);
    if (sd.byline && !hasSemanticField('byline') && !baseHtml.includes(sd.byline)) extra.push(`<p><em>${sd.byline}</em></p>`);
    if (sd.pullQuote && !hasSemanticField('pullQuote') && !baseHtml.includes(sd.pullQuote)) extra.push(`<blockquote>${sd.pullQuote}</blockquote>`);
    if (Array.isArray(sd.sidebarItems) && sd.sidebarItems.length > 0 && !hasSemanticField('sidebarContent', 'sidebarItems')) {
      extra.push(`<h3>${sd.sidebarTitle || 'Sidebar Dossier'}</h3>`);
      sd.sidebarItems.forEach(item => extra.push(`<li>${item}</li>`));
    }
    return `${extra.join('\n')}\n${baseHtml}`;
  }

  if (sectionType === 'informational_unit') {
    if ((sd.calloutTitle || sd.calloutBody) && !hasSemanticField('calloutTitle', 'calloutBody') && !(sd.calloutBody && baseHtml.includes(sd.calloutBody))) {
      extra.push(`<blockquote><strong>${sd.calloutType || 'Callout'}: ${sd.calloutTitle || ''}</strong> — ${sd.calloutBody || ''}</blockquote>`);
    }
    if (sd.dataTable && Array.isArray(sd.dataTable.rows) && !hasSemanticField('dataTable', 'referenceTable')) {
      extra.push(`<h3>${sd.dataTable.caption || 'Reference Data Table'}</h3>`);
      if (Array.isArray(sd.dataTable.headers)) {
        extra.push(`<p><strong>${sd.dataTable.headers.join(' | ')}</strong></p>`);
      }
      sd.dataTable.rows.forEach(row => {
        if (Array.isArray(row)) extra.push(`<li>${row.join(' — ')}</li>`);
      });
    }
    if (Array.isArray(sd.keyTerms) && sd.keyTerms.length > 0 && !hasSemanticField('keyTerms')) {
      extra.push(`<h3>Key Terms</h3>`);
      sd.keyTerms.forEach(kt => extra.push(`<li><strong>${kt.term}:</strong> ${kt.definition}</li>`));
    }
    return `${baseHtml}\n${extra.join('\n')}`;
  }

  if (sectionType === 'storybook_spread') {
    // sd.illustrationPrompt is an author/illustrator production note. It is
    // deliberately excluded from every published format.
    if (sd.storyText && !hasSemanticField('storyText', 'narrative') && !baseHtml.includes(sd.storyText)) {
      extra.push(`<p>${sd.storyText}</p>`);
    }
    return `${extra.join('\n')}\n${baseHtml}`;
  }

  if (sectionType === 'photo_spread') {
    if (sd.curatorialNote && !hasSemanticField('curatorialNote') && !baseHtml.includes(sd.curatorialNote)) extra.push(`<p><em>${sd.curatorialNote}</em></p>`);
    if (Array.isArray(sd.photos) && !hasSemanticFigures) {
      sd.photos.forEach(p => {
        extra.push(`<p><strong>${p.title || 'Plate'}</strong> (${p.location || ''} ${p.cameraSpec ? `• ${p.cameraSpec}` : ''}) — ${p.caption || ''}</p>`);
      });
    }
    return `${extra.join('\n')}\n${baseHtml}`;
  }

  if (sectionType === 'workbook_exercise') {
    if (sd.frameworkSummary) extra.push(`<p>${sd.frameworkSummary}</p>`);
    if (Array.isArray(sd.checklistItems) && sd.checklistItems.length > 0) {
      extra.push(`<h3>Action Checklist</h3>`);
      sd.checklistItems.forEach(item => extra.push(`<li>[ ] ${item}</li>`));
    }
    if (Array.isArray(sd.reflectionPrompts) && sd.reflectionPrompts.length > 0) {
      extra.push(`<h3>Reflection Prompts</h3>`);
      sd.reflectionPrompts.forEach((rp, i) => {
        extra.push(`<p><strong>${i + 1}. ${rp.prompt}</strong></p>`);
        extra.push(`<p>____________________________________________________________________</p>`);
      });
    }
    return `${baseHtml}\n${extra.join('\n')}`;
  }

  return baseHtml;
}


function enrichChapterHtmlForExport(ch) {
  let structuredData = ch.structuredData || {};
  if (!ch.structuredData && ch.structured_data_json) {
    try { structuredData = JSON.parse(ch.structured_data_json || '{}'); } catch { structuredData = {}; }
  }

  const pages = Array.isArray(structuredData.pages) ? structuredData.pages : null;
  const chapterSubtitle = safeSubtitleMarkup(ch.subtitle || '');
  if (!pages || pages.length === 0) {
    return `${chapterSubtitle}${enrichSinglePageHtmlForExport({ ...ch, structuredData })}`;
  }

  const escapeHtml = (value) => String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return pages.map((page, index) => {
    const pageContent = {
      ...ch,
      title: index === 0 ? ch.title : page?.title || '',
      contentHtml: page?.contentHtml ?? (index === 0 ? ch.contentHtml ?? ch.content_html ?? '' : ''),
      canonicalPage: ch.canonicalData?.pages?.[index],
      structuredData: page?.structuredData && typeof page.structuredData === 'object'
        ? page.structuredData
        : {}
    };
    const pageHeading = index === 0
      ? ''
      : `<h2>${escapeHtml(page?.title || `Page ${index + 1}`)}</h2>`;
    const pageSubtitle = index === 0
      ? chapterSubtitle
      : safeSubtitleMarkup(page?.subtitle || '', 'page-subtitle');
    return `${pageHeading}${pageSubtitle}${enrichSinglePageHtmlForExport(pageContent)}`;
  }).join('\n');
}

function parseCssColor(value = '') {
  const color = String(value).trim();
  if (/^#[0-9a-f]{3,8}$/i.test(color)) return color.toUpperCase();
  const rgb = color.match(/^rgba?\((\d{1,3})[,\s]+(\d{1,3})[,\s]+(\d{1,3})/i);
  if (!rgb) return '';
  return `#${rgb.slice(1, 4).map((channel) => Math.max(0, Math.min(255, Number(channel))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

const INLINE_STYLE_KEYS = ['bold', 'italic', 'underline', 'strike', 'superscript', 'subscript', 'color', 'highlight', 'link'];
const emptyInlineStyle = () => ({
  bold: false, italic: false, underline: false, strike: false,
  superscript: false, subscript: false, color: '', highlight: '', link: ''
});
const inlineRun = (text, style) => ({
  text,
  ...Object.fromEntries(INLINE_STYLE_KEYS.map((key) => [key, style[key]]))
});
const sameInlineStyle = (run, style) => INLINE_STYLE_KEYS.every((key) => run[key] === style[key]);

function parseInlineRuns(html = '') {
  const runs = [];
  const stack = [{ tag: '', ...emptyInlineStyle() }];
  const tokens = /<\/?([a-z0-9]+)\b([^>]*)>|([^<]+)|</gi;
  let match;

  while ((match = tokens.exec(String(html || ''))) !== null) {
    if (match[3] !== undefined) {
      const text = decodeHtmlEntities(match[3]);
      if (!text) continue;
      const style = stack[stack.length - 1];
      const previous = runs[runs.length - 1];
      if (previous && sameInlineStyle(previous, style)) previous.text += text;
      else runs.push(inlineRun(text, style));
      continue;
    }

    if (!match[1]) continue;
    const tag = match[1].toLowerCase();
    const isClosing = /^<\//.test(match[0]);
    if (tag === 'br') {
      if (!isClosing) runs.push(inlineRun('\n', stack[stack.length - 1]));
      continue;
    }
    if (isClosing) {
      for (let index = stack.length - 1; index > 0; index -= 1) {
        if (stack[index].tag === tag) {
          stack.length = index;
          break;
        }
      }
      continue;
    }

    const parent = stack[stack.length - 1];
    const attributes = String(match[2] || '');
    const inlineStyle = attributes.match(/\bstyle\s*=\s*(["'])(.*?)\1/i)?.[2] || '';
    const fontWeight = inlineStyle.match(/(?:^|;)\s*font-weight\s*:\s*([^;]+)/i)?.[1] || '';
    const fontStyle = inlineStyle.match(/(?:^|;)\s*font-style\s*:\s*([^;]+)/i)?.[1] || '';
    const decoration = inlineStyle.match(/(?:^|;)\s*text-decoration\s*:\s*([^;]+)/i)?.[1] || '';
    const colorValue = inlineStyle.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i)?.[1] || '';
    const backgroundValue = inlineStyle.match(/(?:^|;)\s*background-color\s*:\s*([^;]+)/i)?.[1] || '';
    const href = decodeHtmlEntities(attributes.match(/\bhref\s*=\s*(["'])(.*?)\1/i)?.[2] || '');
    stack.push({
      tag,
      bold: parent.bold || ['strong', 'b'].includes(tag) || /^(bold|[6-9]00)$/i.test(fontWeight.trim()),
      italic: parent.italic || ['em', 'i'].includes(tag) || /^italic$/i.test(fontStyle.trim()),
      underline: parent.underline || tag === 'u' || /underline/i.test(decoration),
      strike: parent.strike || ['s', 'strike', 'del'].includes(tag) || /line-through/i.test(decoration),
      superscript: parent.superscript || tag === 'sup',
      subscript: parent.subscript || tag === 'sub',
      color: parseCssColor(colorValue) || parent.color,
      highlight: parent.highlight || (tag === 'mark' ? '#FFF3B0' : parseCssColor(backgroundValue)),
      link: parent.link || (tag === 'a' ? sanitizeLinkHref(href) : '')
    });
    if (/\/\s*>$/.test(match[0])) stack.pop();
  }

  return runs.filter((run) => run.text);
}

function parseTextAlignment(attributes = '') {
  const style = String(attributes).match(/\bstyle\s*=\s*(["'])(.*?)\1/i)?.[2] || '';
  const alignment = style.match(/(?:^|;)\s*text-align\s*:\s*(left|center|right|justify)\b/i)?.[1];
  return alignment ? alignment.toLowerCase() : '';
}

function parseBlockStyle(attributes = '') {
  const source = String(attributes || '');
  const css = source.match(/\bstyle\s*=\s*(["'])(.*?)\1/i)?.[2] || '';
  const style = blockStyleFromCss(css);
  const alignment = parseTextAlignment(source);
  if (alignment && !style.alignment) style.alignment = alignment;
  if (/(?:^|\s)class\s*=\s*(["'])[^"']*\bsemantic-drop-cap\b/i.test(source)) style.dropCap = true;
  if (/(?:^|\s)class\s*=\s*(["'])[^"']*\bsemantic-text-art\b/i.test(source)) style.textArt = true;
  if (/\bdata-keep-with-next\s*=\s*(["'])true\1/i.test(source)) style.keepWithNext = true;
  const textLook = source.match(/\bdata-text-look\s*=\s*(["'])(.*?)\1/i)?.[2] || '';
  if (getTextLookPreset(textLook)) style.textLook = textLook;
  return style;
}

function parseLegacyHtmlBlocks(html = '') {
  const blocks = [];
  const cleaned = String(html || '').trim();
  if (!cleaned) return blocks;

  const appendTextBlock = (tag, attributes, inner, overrides = {}) => {
    const runs = parseInlineRuns(inner);
    const plainText = runs.map((run) => run.text).join('').replace(/\s+/g, ' ').trim();
    if (!plainText) return;
    blocks.push({
      type: tag,
      text: plainText,
      runs: runs.length > 0 ? runs : [{ text: plainText, ...emptyInlineStyle() }],
      align: parseTextAlignment(attributes),
      style: parseBlockStyle(attributes),
      ...overrides
    });
  };

  // List containers carry the ordered flag and block style. Previously the
  // exporter consumed only their <li> children, turning numbered lists into
  // bullets and discarding container-level semantic formatting.
  const blockRegex = /<(h1|h2|h3|h4|p|div|blockquote|ol|ul|li|figure)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let match;
  let foundAny = false;

  while ((match = blockRegex.exec(cleaned)) !== null) {
    foundAny = true;
    const tag = match[1].toLowerCase();
    const attributes = match[2] || '';
    const inner = match[3];

    if (tag === 'figure') {
      const captionMatch = inner.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/i);
      const captionText = captionMatch ? decodeHtmlEntities(captionMatch[1].replace(/<[^>]+>/g, '').trim()) : '';
      blocks.push({ type: 'figure', text: captionText || '[Illustration]' });
      continue;
    }

    if (tag === 'ol' || tag === 'ul') {
      const listStyle = parseBlockStyle(attributes);
      const listAlignment = parseTextAlignment(attributes);
      let listIndex = 0;
      for (const item of inner.matchAll(/<li\b([^>]*)>([\s\S]*?)<\/li>/gi)) {
        const itemAttributes = item[1] || '';
        const itemStyle = { ...listStyle, ...parseBlockStyle(itemAttributes) };
        appendTextBlock('li', itemAttributes, item[2], {
          ordered: tag === 'ol',
          listIndex,
          align: parseTextAlignment(itemAttributes) || listAlignment,
          style: itemStyle
        });
        listIndex += 1;
      }
      continue;
    }

    appendTextBlock(tag, attributes, inner, tag === 'li' ? { ordered: false, listIndex: 0 } : {});
  }

  if (!foundAny) {
    const runs = parseInlineRuns(cleaned);
    const plainText = runs.map((run) => run.text).join('').replace(/\s+/g, ' ').trim();
    if (plainText) {
      blocks.push({
        type: 'p',
        text: plainText,
        runs: runs.length > 0 ? runs : [{ text: plainText, ...emptyInlineStyle() }],
        align: '',
        style: {}
      });
    }
  }

  return blocks;
}

function plainHtmlText(value = '') {
  return decodeHtmlEntities(String(value || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function parseSemanticTable(attributes, inner, summaries) {
  const caption = plainHtmlText(inner.match(/<caption\b[^>]*>([\s\S]*?)<\/caption>/i)?.[1] || '');
  const thead = inner.match(/<thead\b[^>]*>([\s\S]*?)<\/thead>/i)?.[1] || '';
  const headers = [...thead.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map((match) => plainHtmlText(match[1]));
  const body = inner.replace(/<thead\b[^>]*>[\s\S]*?<\/thead>/gi, '');
  const rows = [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((rowMatch) => (
    [...rowMatch[1].matchAll(/<t([dh])\b[^>]*>([\s\S]*?)<\/t\1>/gi)].map((cellMatch) => ({
      text: plainHtmlText(cellMatch[2]),
      header: cellMatch[1].toLowerCase() === 'h'
    }))
  ));
  const describedBy = String(attributes || '').match(/\baria-describedby\s*=\s*(["'])(.*?)\1/i)?.[2] || '';
  const summary = summaries.get(describedBy.split(/\s+/)[0]) || '';
  const style = parseBlockStyle(attributes);
  const text = [
    caption,
    headers.join(' | '),
    ...rows.map((row) => row.map((cell) => cell.text).join(' | ')),
    summary
  ].filter(Boolean).join('\n');
  return {
    type: 'table', caption, headers, rows, summary, text, style,
    align: style.alignment || parseTextAlignment(attributes)
  };
}

/** Split top-level semantic tables from the legacy block stream without
 * flattening their captions, header cells, or readable body text. */
function parseHtmlBlocks(html = '') {
  const source = String(html || '');
  const summaries = new Map();
  const withoutSummaries = source.replace(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi, (whole, attributes, inner) => {
    if (!/\bclass\s*=\s*(["'])[^"']*\btable-summary\b/i.test(String(attributes))) return whole;
    const id = String(attributes).match(/\bid\s*=\s*(["'])(.*?)\1/i)?.[2] || '';
    if (id) summaries.set(id, plainHtmlText(inner));
    return '';
  });
  const blocks = [];
  const tableRegex = /<table\b([^>]*)>([\s\S]*?)<\/table>/gi;
  let cursor = 0;
  let match;
  while ((match = tableRegex.exec(withoutSummaries)) !== null) {
    blocks.push(...parseLegacyHtmlBlocks(withoutSummaries.slice(cursor, match.index)));
    blocks.push(parseSemanticTable(match[1], match[2], summaries));
    cursor = match.index + match[0].length;
  }
  blocks.push(...parseLegacyHtmlBlocks(withoutSummaries.slice(cursor)));
  return blocks;
}

function safeSubtitleMarkup(value, className = 'chapter-subtitle') {
  const safeHtml = sanitizeRichHtmlServer(String(value || ''));
  return safeHtml.trim()
    ? `<div class="${className}" style="text-align:center">${safeHtml}</div>`
    : '';
}

function subtitlePlainText(value) {
  const safeHtml = sanitizeRichHtmlServer(String(value || ''));
  return parseHtmlBlocks(safeHtml).map((block) => block.text).filter(Boolean).join(' ').trim();
}

function collectOrderedSections({ project, chapters = [], metadata = {}, exportScope = 'book' }) {
  const activeChapters = chapters.filter(c => c.status !== 'skipped');
  if (exportScope === 'chapter') {
    return {
      frontSections: [],
      bodyChapters: activeChapters.length > 0 ? activeChapters : chapters,
      backSections: []
    };
  }
  const fm = metadata?.frontMatter || {};
  const bm = metadata?.backMatter || {};

  const frontSections = [];

  // Full-page Introduction (the author's words of expression / dedication page).
  // Stored on the project row and always leads the front sections so DOCX/PDF/EPUB
  // open with it before Dedication/Epigraph/etc.
  let intro = {};
  try { intro = typeof project?.introduction_json === 'object' && project?.introduction_json
    ? project.introduction_json
    : JSON.parse(project?.introduction_json || '{}'); } catch { intro = {}; }
  const introContentHtml = sanitizeRichHtmlServer(String(intro.contentHtml || ''));
  if (introContentHtml.trim()) {
    frontSections.push({
      title: String(intro.title || '').trim() || 'Introduction',
      contentHtml: introContentHtml,
      kind: 'front'
    });
  }

  if (fm.dedication?.enabled && fm.dedication?.content?.trim()) {
    frontSections.push({ title: 'Dedication', contentHtml: `<p>${fm.dedication.content}</p>`, kind: 'front' });
  }
  if (fm.epigraph?.enabled && fm.epigraph?.content?.trim()) {
    frontSections.push({ title: 'Epigraph', contentHtml: `<blockquote>${fm.epigraph.content}</blockquote>`, kind: 'front' });
  }
  if (fm.foreword?.enabled && fm.foreword?.content?.trim()) {
    frontSections.push({ title: 'Foreword', contentHtml: `<p>${fm.foreword.content.replace(/\n+/g, '</p><p>')}</p>`, kind: 'front' });
  }
  if (fm.preface?.enabled && fm.preface?.content?.trim()) {
    frontSections.push({ title: 'Preface', contentHtml: `<p>${fm.preface.content.replace(/\n+/g, '</p><p>')}</p>`, kind: 'front' });
  }
  if (fm.acknowledgements?.enabled && fm.acknowledgements?.content?.trim()) {
    frontSections.push({ title: 'Acknowledgements', contentHtml: `<p>${fm.acknowledgements.content.replace(/\n+/g, '</p><p>')}</p>`, kind: 'front' });
  }

  const backSections = [];
  if (bm.afterword?.enabled && bm.afterword?.content?.trim()) {
    backSections.push({ title: 'Afterword', contentHtml: `<p>${bm.afterword.content.replace(/\n+/g, '</p><p>')}</p>`, kind: 'back' });
  }
  if (bm.appendices?.enabled && bm.appendices?.content?.trim()) {
    backSections.push({ title: 'Appendices', contentHtml: `<p>${bm.appendices.content.replace(/\n+/g, '</p><p>')}</p>`, kind: 'back' });
  }
  if (bm.bibliography?.enabled && bm.bibliography?.content?.trim()) {
    backSections.push({ title: 'Bibliography & References', contentHtml: `<p>${bm.bibliography.content.replace(/\n+/g, '</p><p>')}</p>`, kind: 'back' });
  }
  if (bm.further_reading?.enabled && bm.further_reading?.content?.trim()) {
    backSections.push({ title: 'Further Reading', contentHtml: `<p>${bm.further_reading.content.replace(/\n+/g, '</p><p>')}</p>`, kind: 'back' });
  }
  if (bm.author_bio?.enabled && bm.author_bio?.content?.trim()) {
    backSections.push({ title: 'About the Creator', contentHtml: `<p>${bm.author_bio.content.replace(/\n+/g, '</p><p>')}</p>`, kind: 'back' });
  }

  return {
    frontSections,
    bodyChapters: activeChapters.length > 0 ? activeChapters : chapters,
    backSections
  };
}


/* ------------------------------------------------------------------ */
/* Page images for published exports                                   */
/* The published book contains the author's words, page numbers,       */
/* images, and Index links — nothing from the editing process. These   */
/* helpers collect the photos placed in template frames and resolve    */
/* them (uploaded assets, built-in sample art) for embedding.          */
/* ------------------------------------------------------------------ */

function stripHtmlToText(value = '') {
  return decodeHtmlEntities(String(value || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function imageCaptionText(image, { altFallback = false } = {}) {
  const caption = stripHtmlToText(image?.caption || '');
  const alternative = altFallback ? stripHtmlToText(image?.alt || '') : '';
  const location = stripHtmlToText(image?.location || '');
  const base = [caption, location].filter(Boolean).join(' — ');
  const altFallbackText = alternative && alternative !== caption ? `Alternative text: ${alternative}` : '';
  const rights = image?.rights || {};
  const attribution = [rights.creator, rights.license, rights.licenseUrl, rights.sourceUrl, rights.note]
    .map((value) => stripHtmlToText(value || ''))
    .filter(Boolean)
    .join(' · ');
  return [base, altFallbackText, attribution ? `Rights: ${attribution}` : ''].filter(Boolean).join(' — ');
}

function parsedStructuredData(ch) {
  if (ch?.structuredData && typeof ch.structuredData === 'object') return ch.structuredData;
  try { return JSON.parse(ch?.structured_data_json || '{}'); } catch { return {}; }
}

/** Every photo the author placed in a template frame for this chapter. */
function collectChapterImages(ch) {
  const structuredData = parsedStructuredData(ch);
  const pages = Array.isArray(structuredData.pages) && structuredData.pages.length > 0
    ? structuredData.pages.map((page) => page?.structuredData || {})
    : [structuredData];
  const canonicalPages = ch?.canonicalData?.pages || [];
  const seen = new Set();
  const images = [];
  const append = (image) => {
    const src = String(image?.src || '').trim();
    if (!src) return;
    // The same pixels may intentionally appear more than once with different
    // alt text, captions, crops, or rights. Only exact compatibility duplicates
    // are collapsed; src alone is not a figure identity.
    const identity = JSON.stringify([
      image?.pageIndex, image?.blockId || '', src, image?.assetId || '',
      image?.caption || '', image?.alt || '', image?.location || '',
      image?.crop || null, image?.rights || null
    ]);
    if (seen.has(identity)) return;
    seen.add(identity);
    images.push({ ...image, src });
  };
  pages.forEach((pageData, pageIndex) => {
    const canonicalPage = canonicalPages[pageIndex];
    const hasSemanticFigures = (canonicalPage?.blocks || []).some((block) => block.type === 'figure' && block.props?.semanticFormatVersion);
    if (hasSemanticFigures) {
      collectCanonicalPageImages(canonicalPage, ch.exportAssets || [], pageIndex).forEach(append);
      return;
    }
    const slots = [];
    if (pageData.heroImageUrl) slots.push({ imageUrl: pageData.heroImageUrl });
    if (Array.isArray(pageData.captions)) slots.push(...pageData.captions);
    slots.forEach((slot) => append({
      src: String(slot?.imageUrl || '').trim(),
      caption: stripHtmlToText(slot.title || slot.caption || ''),
      alt: stripHtmlToText(slot.altText || slot.title || slot.description || ''),
      location: stripHtmlToText(slot.location || ''),
      crop: slot.crop || null,
      rights: slot.rights || null,
      assetId: slot.assetId || '',
      pageIndex
    }));
  });
  return images;
}

/** Minimal header parser for PNG/JPEG/GIF/WebP pixel dimensions. */
function getImageDimensions(buffer) {
  try {
    if (!Buffer.isBuffer(buffer) || buffer.length < 24) return null;
    if (buffer.subarray(1, 4).toString() === 'PNG') {
      return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
    }
    if (buffer.subarray(0, 3).toString() === 'GIF') {
      return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
    }
    if (buffer[0] === 0xFF && buffer[1] === 0xD8) {
      let offset = 2;
      while (offset + 9 < buffer.length) {
        if (buffer[offset] !== 0xFF) { offset += 1; continue; }
        const marker = buffer[offset + 1];
        if (marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
          return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
        }
        offset += 2 + buffer.readUInt16BE(offset + 2);
      }
      return null;
    }
    if (buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP') {
      const kind = buffer.subarray(12, 16).toString();
      if (kind === 'VP8X') {
        return {
          width: 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16)),
          height: 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16))
        };
      }
      if (kind === 'VP8L') {
        const b0 = buffer[21], b1 = buffer[22], b2 = buffer[23], b3 = buffer[24];
        return {
          width: 1 + (((b1 & 0x3F) << 8) | b0),
          height: 1 + (((b3 & 0x0F) << 10) | (b2 << 2) | ((b1 & 0xC0) >> 6))
        };
      }
      if (kind === 'VP8 ') {
        return {
          width: buffer.readUInt16LE(26) & 0x3FFF,
          height: buffer.readUInt16LE(28) & 0x3FFF
        };
      }
    }
  } catch { /* fall through */ }
  return null;
}

const MIME_EXTENSION = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp' };
const EPUB_EMBEDDABLE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif']);
const EXTENSION_MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };

async function resolveImageBuffer(src) {
  const source = String(src || '').trim();
  if (!source) return null;
  try {
    if (source.startsWith('data:')) {
      const match = source.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s);
      if (!match) return null;
      const buffer = Buffer.from(match[2], 'base64');
      return { buffer, mimeType: match[1].toLowerCase(), extension: MIME_EXTENSION[match[1].toLowerCase()] || 'jpg', ...getImageDimensions(buffer) };
    }
    if (source.startsWith('/')) {
      const publicRoot = path.join(__dirname, '..', 'public');
      const filePath = path.normalize(path.join(publicRoot, source));
      if (!filePath.startsWith(publicRoot) || !fs.existsSync(filePath)) return null;
      const buffer = await fs.promises.readFile(filePath);
      const extension = path.extname(filePath).slice(1).toLowerCase() || 'jpg';
      return { buffer, mimeType: EXTENSION_MIME[extension] || 'image/jpeg', extension, ...getImageDimensions(buffer) };
    }
    if (/^https?:\/\//i.test(source)) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const response = await fetch(source, { signal: controller.signal });
        if (!response.ok) return null;
        const mimeType = (response.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
        if (!mimeType.startsWith('image/')) return null;
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.length === 0 || buffer.length > 12 * 1024 * 1024) return null;
        return { buffer, mimeType, extension: MIME_EXTENSION[mimeType] || 'jpg', ...getImageDimensions(buffer) };
      } finally {
        clearTimeout(timer);
      }
    }
  } catch { /* unresolvable images are skipped, never block the book */ }
  return null;
}

/** pdfkit decodes PNGs through zlib; verify IDAT integrity up front so a
 *  damaged PNG is skipped instead of failing the whole published book. */
function isPngReadable(buffer) {
  try {
    if (!Buffer.isBuffer(buffer) || buffer.subarray(1, 4).toString() !== 'PNG') return false;
    const idatChunks = [];
    let offset = 8;
    while (offset + 8 <= buffer.length) {
      const length = buffer.readUInt32BE(offset);
      const type = buffer.subarray(offset + 4, offset + 8).toString();
      if (type === 'IDAT') idatChunks.push(buffer.subarray(offset + 8, offset + 8 + length));
      offset += 12 + length;
      if (type === 'IEND') break;
    }
    if (idatChunks.length === 0) return false;
    zlib.inflateSync(Buffer.concat(idatChunks));
    return true;
  } catch {
    return false;
  }
}

/** Resolve a chapter's placed photos to embeddable buffers (order preserved). */
async function prepareChapterImages(ch) {
  const placed = collectChapterImages(ch);
  return Promise.all(placed.map(async (image) => {
    const data = await resolveImageBuffer(image.src);
    if (!data) {
      return { ...image, buffer: null, resolutionError: 'The image source could not be resolved.' };
    }
    if (data.mimeType === 'image/png' && !isPngReadable(data.buffer)) {
      return { ...image, ...data, buffer: null, resolutionError: 'The PNG image data is not readable.' };
    }
    return { ...image, ...data, resolutionError: '' };
  }));
}

function fitImageSize(image, maxWidth, maxHeight) {
  const width = Number(image?.width) || 1200;
  const height = Number(image?.height) || 900;
  const scale = Math.min(1, maxWidth / width, maxHeight ? maxHeight / height : 1);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

// 1. Generate Real DOCX Buffer
async function generateDocxExport({ project, chapters = [], formatting = {}, metadata = {}, exportScope = 'book' }) {
  const trim = TRIM_DIMENSIONS_INCHES[formatting.trimSize || '5.5x8.5'] || TRIM_DIMENSIONS_INCHES['5.5x8.5'];
  const fontSizeHalfPt = Math.round((Number(formatting.fontSizePt) || 11.5) * 2);
  const chapterOnly = exportScope === 'chapter';
  let coverConfig = {};
  try {
    coverConfig = typeof project.coverConfig === 'object' && project.coverConfig
      ? project.coverConfig
      : JSON.parse(project.cover_config_json || '{}');
  } catch { coverConfig = {}; }
  const coverTitle = String(coverConfig.wordArt?.text || '').trim() || project.title || 'Untitled Publication';
  const coverSubtitle = String(coverConfig.coverBlurb || '').trim() || project.subtitle || '';
  const coverAuthor = String(coverConfig.coverAuthorName || '').trim() || project.author_name || 'Author';
  const coverTitleColor = coverConfig.wordArt?.fillMode === 'solid'
    ? String(coverConfig.wordArt?.fillColor || '').replace(/^#/, '').slice(0, 6).toUpperCase() || undefined
    : undefined;
  const { frontSections, bodyChapters, backSections } = collectOrderedSections({ project, chapters, metadata, exportScope });
  const chapterImageMap = new Map();
  await Promise.all(bodyChapters.map(async (ch) => {
    chapterImageMap.set(ch, await prepareChapterImages(ch));
  }));

  const children = [];

  if (!chapterOnly) {
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 2400, after: 240 },
      children: [new TextRun({ text: coverTitle, bold: true, size: 48, color: coverTitleColor })]
    })
  );

  if (coverSubtitle) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 1200 },
        children: [new TextRun({ text: coverSubtitle, italics: true, size: 28 })]
      })
    );
  }

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 1200, after: 400 },
      children: [new TextRun({ text: `By ${coverAuthor}`, size: 26 })]
    })
  );

  if (metadata?.publisherName) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 1600 },
        children: [new TextRun({ text: metadata.publisherName, size: 22 })]
      })
    );
  }

  children.push(new Paragraph({ children: [new PageBreak()] }));
  const copyrightYear = metadata?.copyrightYear || new Date().getFullYear();
  const copyrightHolder = metadata?.copyrightHolder || project.author_name || 'The Creator';
  children.push(
    new Paragraph({
      spacing: { before: 2000, after: 200 },
      children: [new TextRun({ text: `Copyright © ${copyrightYear} by ${copyrightHolder}`, size: 20 })]
    }),
    new Paragraph({
      spacing: { after: 200 },
      children: [new TextRun({ text: metadata?.rightsStatement || 'All rights reserved.', size: 18 })]
    })
  );
  if (metadata?.isbnPrint) {
    children.push(new Paragraph({ children: [new TextRun({ text: `Print ISBN: ${metadata.isbnPrint}`, size: 18 })] }));
  }
  if (metadata?.isbnEbook) {
    children.push(new Paragraph({ children: [new TextRun({ text: `eBook ISBN: ${metadata.isbnEbook}`, size: 18 })] }));
  }
  }

  if (!chapterOnly && formatting.includeToc !== false) {
    children.push(
      new Paragraph({ children: [new PageBreak()] }),
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        alignment: AlignmentType.CENTER,
        spacing: { before: 400, after: 400 },
        children: [new TextRun({ text: 'Contents', bold: true, size: 32 })]
      })
    );
    const tocEntry = (label, anchor, italics = false) => new Paragraph({
      spacing: { after: 120 },
      children: [
        new InternalHyperlink({
          anchor,
          children: [new TextRun({ text: label, italics, size: 22, style: 'Hyperlink' })]
        })
      ]
    });
    frontSections.forEach((s, idx) => children.push(tocEntry(s.title, `front-${idx + 1}`, true)));
    bodyChapters.forEach((ch, idx) => children.push(tocEntry(`${idx + 1}. ${ch.title}`, `chapter-${idx + 1}`)));
    backSections.forEach((s, idx) => children.push(tocEntry(s.title, `back-${idx + 1}`, true)));
  }

  const docxAlignment = (alignment) => ({
    left: AlignmentType.LEFT,
    center: AlignmentType.CENTER,
    right: AlignmentType.RIGHT,
    justify: AlignmentType.JUSTIFIED
  })[alignment] || undefined;
  const docxColor = (value) => {
    const raw = String(value || '').replace(/^#/, '');
    if (/^[0-9a-f]{3,4}$/i.test(raw)) return raw.slice(0, 3).split('').map((character) => character + character).join('').toUpperCase();
    return raw.slice(0, 6).toUpperCase() || undefined;
  };
  const docxTextRuns = (block, defaults = {}) => (block.runs || [{ text: block.text, ...emptyInlineStyle() }]).map((run) => {
    const external = isStandalonePublicationHref(run.link);
    const look = getTextLookPreset(block.style?.textLook);
    const textRun = new TextRun({
      text: run.text,
      font: look?.docxFont || defaults.font,
      bold: Boolean(defaults.bold || look?.fontWeight === 'bold' || run.bold),
      italics: Boolean(defaults.italic || look?.fontStyle === 'italic' || run.italic),
      underline: run.underline ? { type: 'single' } : undefined,
      strike: Boolean(run.strike),
      subScript: Boolean(run.subscript),
      superScript: Boolean(run.superscript),
      color: docxColor(run.color),
      shading: run.highlight ? { type: ShadingType.CLEAR, fill: docxColor(run.highlight) } : undefined,
      style: external ? 'Hyperlink' : undefined,
      size: look ? Math.round(look.fontSizePt * 2) : (defaults.size || fontSizeHalfPt)
    });
    // Fragment/internal cross-references are outside this phase. Their original
    // text remains readable rather than becoming a broken external relationship.
    return external ? new ExternalHyperlink({ link: run.link, children: [textRun] }) : textRun;
  });
  const docxParagraphOptions = (block, defaults = {}) => {
    const style = block.style || {};
    const resolved = { ...getTextLookBlockStyle(style.textLook), ...style };
    const spacing = {
      before: resolved.spaceBeforePt !== undefined ? Math.round(resolved.spaceBeforePt * 20) : defaults.before,
      after: resolved.spaceAfterPt !== undefined ? Math.round(resolved.spaceAfterPt * 20) : defaults.after,
      line: resolved.lineSpacing !== undefined ? Math.round(resolved.lineSpacing * 240) : defaults.line
    };
    const firstLineIndent = resolved.firstLineIndentPt !== undefined ? Math.round(resolved.firstLineIndentPt * 20) : defaults.firstLine;
    const indent = {
      left: resolved.indentPt !== undefined ? Math.round(resolved.indentPt * 20) : defaults.left,
      right: defaults.right,
      firstLine: firstLineIndent >= 0 ? firstLineIndent : undefined,
      hanging: firstLineIndent < 0 ? Math.abs(firstLineIndent) : defaults.hanging
    };
    return {
      alignment: docxAlignment(resolved.alignment || block.align),
      spacing: Object.fromEntries(Object.entries(spacing).filter(([, value]) => value !== undefined)),
      indent: Object.fromEntries(Object.entries(indent).filter(([, value]) => value !== undefined)),
      keepNext: resolved.keepWithNext === undefined ? undefined : Boolean(resolved.keepWithNext),
      ...(resolved.dropCap === true ? {
        frame: {
          type: 'alignment',
          alignment: { x: HorizontalPositionAlign.LEFT, y: VerticalPositionAlign.TOP },
          width: 1440,
          height: 1440,
          anchor: { horizontal: FrameAnchorType.TEXT, vertical: FrameAnchorType.TEXT },
          dropCap: DropCapType.DROP,
          lines: 3,
          wrap: FrameWrap.AROUND
        }
      } : {})
    };
  };

  const contentWidthPx = Math.max(240, Math.round((trim.width - ((formatting.marginInnerMm || 22) + (formatting.marginOuterMm || 16)) / 25.4) * 96));
  const DOCX_IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/bmp': 'bmp' };

  const appendSectionBlocks = (title, subtitle, htmlContent, { anchor = null, images = [] } = {}) => {
    if (children.length > 0) children.push(new Paragraph({ children: [new PageBreak()] }));
    const headingRun = new TextRun({ text: title, bold: true, size: 34 });
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        alignment: formatting.chapterOpeningStyle === 'modern_left' ? AlignmentType.LEFT : AlignmentType.CENTER,
        spacing: { before: 600, after: subtitle ? 120 : 360 },
        children: anchor ? [new Bookmark({ id: anchor, children: [headingRun] })] : [headingRun]
      })
    );
    if (subtitle) {
      children.push(
        new Paragraph({
          alignment: formatting.chapterOpeningStyle === 'modern_left' ? AlignmentType.LEFT : AlignmentType.CENTER,
          spacing: { after: 360 },
          children: [new TextRun({ text: subtitle, italics: true, size: 24 })]
        })
      );
    }

    images.forEach((image) => {
      const docxType = DOCX_IMAGE_TYPES[image.mimeType];
      const canEmbed = Boolean(docxType && image.buffer && !image.resolutionError);
      const caption = imageCaptionText(image, { altFallback: !canEmbed });
      if (canEmbed) {
        const size = fitImageSize(image, contentWidthPx, Math.round(trim.height * 96 * 0.5));
        children.push(new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 160, after: caption ? 60 : 200 },
          children: [new ImageRun({ type: docxType, data: image.buffer, transformation: size, altText: { title: image.caption || title, description: image.alt || image.caption || '', name: image.caption || 'Book photo' } })]
        }));
      }
      const fallback = canEmbed
        ? caption
        : `Image not embedded (${image.resolutionError || `${image.mimeType || 'unknown format'} is not supported by this DOCX path`})${caption ? ` — ${caption}` : ''}`;
      if (fallback) {
        children.push(new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 220 },
          children: [new TextRun({ text: fallback, italics: true, size: 18 })]
        }));
      }
    });

    const blocks = parseHtmlBlocks(htmlContent);
    if (blocks.length === 0) {
      children.push(new Paragraph({ children: [new TextRun({ text: '' })] }));
      return;
    }

    blocks.forEach(b => {
      if (b.type === 'table') {
        if (b.caption) {
          children.push(new Paragraph({
            ...docxParagraphOptions(b, { before: 160, after: 80 }),
            children: [new TextRun({ text: b.caption, bold: true, size: fontSizeHalfPt })]
          }));
        }
        const columnCount = Math.max(b.headers.length, ...b.rows.map((row) => row.length), 0);
        if (columnCount > 0) {
          const contentWidthTwips = Math.max(1440, Math.round((trim.width - ((formatting.marginInnerMm || 22) + (formatting.marginOuterMm || 16)) / 25.4) * 1440));
          const columnWidths = Array.from({ length: columnCount }, () => Math.floor(contentWidthTwips / columnCount));
          const cell = (text, header = false, columnHeader = false) => new TableCell({
            width: { size: 100 / columnCount, type: WidthType.PERCENTAGE },
            shading: header || columnHeader ? { type: ShadingType.CLEAR, fill: 'E7E5E4' } : undefined,
            children: [new Paragraph({
              spacing: { after: 60 },
              children: [new TextRun({ text: String(text || ''), bold: header || columnHeader, size: fontSizeHalfPt })]
            })]
          });
          const tableRows = [];
          if (b.headers.length) {
            tableRows.push(new TableRow({
              tableHeader: true,
              children: Array.from({ length: columnCount }, (_, index) => cell(b.headers[index] || '', true, true))
            }));
          }
          b.rows.forEach((row) => tableRows.push(new TableRow({
            children: Array.from({ length: columnCount }, (_, index) => cell(row[index]?.text || '', Boolean(row[index]?.header), false))
          })));
          const border = { style: BorderStyle.SINGLE, size: 1, color: 'B7B7B7' };
          children.push(new Table({
            rows: tableRows,
            width: { size: 100, type: WidthType.PERCENTAGE },
            columnWidths,
            alignment: docxAlignment(b.align),
            borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border }
          }));
        } else if (b.text) {
          children.push(new Paragraph({ children: [new TextRun({ text: b.text })] }));
        }
        if (b.summary) {
          children.push(new Paragraph({
            ...docxParagraphOptions(b, { before: 60, after: 160 }),
            children: [new TextRun({ text: `Summary: ${b.summary}`, italics: true, size: Math.max(18, fontSizeHalfPt - 2) })]
          }));
        }
      } else if (b.type === 'h1' || b.type === 'h2') {
        children.push(new Paragraph({
          heading: HeadingLevel.HEADING_2,
          ...docxParagraphOptions(b, { before: 280, after: 140 }),
          children: docxTextRuns(b, { bold: true, size: 28 })
        }));
      } else if (b.type === 'h3' || b.type === 'h4') {
        children.push(new Paragraph({
          heading: HeadingLevel.HEADING_3,
          ...docxParagraphOptions(b, { before: 220, after: 100 }),
          children: docxTextRuns(b, { bold: true, size: 24 })
        }));
      } else if (b.type === 'blockquote') {
        children.push(new Paragraph({
          ...docxParagraphOptions(b, { before: 180, after: 180, left: 720, right: 720 }),
          children: docxTextRuns(b, { italic: true })
        }));
      } else if (b.type === 'li') {
        children.push(new Paragraph({
          ...docxParagraphOptions(b, { after: 100 }),
          ...(!b.ordered ? { bullet: { level: 0 } } : {}),
          children: [
            ...(b.ordered ? [new TextRun({ text: `${Number(b.listIndex) + 1}. `, size: fontSizeHalfPt })] : []),
            ...docxTextRuns(b)
          ]
        }));
      } else {
        children.push(new Paragraph({
          ...docxParagraphOptions(b, {
            after: 160,
            line: Math.round((Number(formatting.lineSpacing) || 1.45) * 240),
            firstLine: Math.round((Number(formatting.paragraphIndentEm) || 1.2) * 240)
          }),
          children: docxTextRuns(b)
        }));
      }
    });
  };

  frontSections.forEach((s, idx) => appendSectionBlocks(s.title, '', s.contentHtml, { anchor: `front-${idx + 1}` }));
  bodyChapters.forEach((ch, idx) => appendSectionBlocks(ch.title, '', enrichChapterHtmlForExport(ch), { anchor: `chapter-${idx + 1}`, images: chapterImageMap.get(ch) || [] }));
  backSections.forEach((s, idx) => appendSectionBlocks(s.title, '', s.contentHtml, { anchor: `back-${idx + 1}` }));

  const doc = new Document({
    creator: project.author_name || 'Folio & Quill Studio',
    title: project.title,
    description: project.description || '',
    sections: [
      {
        properties: {
          page: {
            size: {
              width: Math.round(trim.width * 1440),
              height: Math.round(trim.height * 1440)
            },
            margin: {
              top: Math.round(((formatting.marginTopMm || 19) / 25.4) * 1440),
              bottom: Math.round(((formatting.marginBottomMm || 19) / 25.4) * 1440),
              left: Math.round(((formatting.marginInnerMm || 22) / 25.4) * 1440),
              right: Math.round(((formatting.marginOuterMm || 16) / 25.4) * 1440)
            }
          }
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ text: `${project.title} — ${project.author_name || ''}`, size: 16, italics: true })]
              })
            ]
          })
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ children: [PageNumber.CURRENT], size: 18 })]
              })
            ]
          })
        },
        children
      }
    ]
  });

  return Packer.toBuffer(doc);
}

// 2. Generate Real Typeset PDF Buffer
async function generatePdfExport({ project, chapters = [], formatting = {}, metadata = {}, exportScope = 'book' }) {
  return new Promise(async (resolve, reject) => {
    try {
      const trim = TRIM_DIMENSIONS_INCHES[formatting.trimSize || '5.5x8.5'] || TRIM_DIMENSIONS_INCHES['5.5x8.5'];
      const pageWidthPt = Math.round(trim.width * 72);
      const pageHeightPt = Math.round(trim.height * 72);

      const mmToPt = (mm) => Math.round((Number(mm) / 25.4) * 72);
      const margins = {
        top: mmToPt(formatting.marginTopMm || 19),
        bottom: mmToPt(formatting.marginBottomMm || 19),
        left: mmToPt(formatting.marginInnerMm || 22),
        right: mmToPt(formatting.marginOuterMm || 16)
      };

      const fontSize = Number(formatting.fontSizePt) || 11.5;
      const lineGap = Math.max(2, Math.round((Number(formatting.lineSpacing || 1.45) - 1) * fontSize));
      const chapterOnly = exportScope === 'chapter';
      const { frontSections, bodyChapters, backSections } = collectOrderedSections({ project, chapters, metadata, exportScope });
      const chapterImageMap = new Map();
      await Promise.all(bodyChapters.map(async (ch) => {
        chapterImageMap.set(ch, await prepareChapterImages(ch));
      }));

      const doc = new PDFDocument({
        size: [pageWidthPt, pageHeightPt],
        margins,
        bufferPages: true,
        info: {
          Title: project.title || 'Untitled Publication',
          Author: project.author_name || 'Author',
          Subject: project.subtitle || project.description || '',
          Keywords: (metadata?.keywords || []).join(', ')
        }
      });

      const chunks = [];
      doc.on('data', chunk => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      let coverConfig = {};
      try {
        coverConfig = typeof project.coverConfig === 'object'
          ? project.coverConfig
          : JSON.parse(project.cover_config_json || '{}');
      } catch {
        coverConfig = {};
      }
      const tplPageBg = coverConfig.pageBg || '#FFFFFF';
      const tplPageText = coverConfig.pageText || '#1E293B';
      const tplBorderColor = coverConfig.borderColor || '#4F46E5';
      const tplAccent = coverConfig.accentColor || '#4F46E5';
      const pdfCoverTitle = String(coverConfig.wordArt?.text || '').trim() || project.title || 'Untitled Publication';
      const pdfCoverSubtitle = String(coverConfig.coverBlurb || '').trim() || project.subtitle || '';
      const pdfCoverAuthor = String(coverConfig.coverAuthorName || '').trim() || project.author_name || 'Author';
      const pdfCoverColor = coverConfig.wordArt?.fillMode === 'solid' && /^#[0-9a-f]{6}$/i.test(coverConfig.wordArt?.fillColor || '')
        ? coverConfig.wordArt.fillColor
        : tplPageText;

      const renderPdfTextBlock = (block, defaults = {}, prefix = '') => {
        const style = block.style || {};
        const look = getTextLookPreset(style.textLook);
        const resolved = { ...getTextLookBlockStyle(style.textLook), ...style };
        const blockFontSize = look?.fontSizePt || defaults.fontSize || fontSize;
        if (resolved.spaceBeforePt) {
          if (doc.y + resolved.spaceBeforePt > pageHeightPt - margins.bottom) doc.addPage();
          else doc.y += resolved.spaceBeforePt;
        }
        doc.x = margins.left + (Number(resolved.indentPt) || 0);
        const sourceRuns = block.runs?.length ? block.runs : [{ text: block.text || '', ...emptyInlineStyle() }];
        const runs = prefix ? [{ text: prefix, ...emptyInlineStyle() }, ...sourceRuns] : sourceRuns;
        runs.forEach((run, index) => {
          const bold = Boolean(defaults.bold || look?.fontWeight === 'bold' || run.bold);
          const italic = Boolean(defaults.italic || look?.fontStyle === 'italic' || run.italic);
          const fontKey = bold && italic ? 'boldItalic' : bold ? 'bold' : italic ? 'italic' : 'normal';
          const fontName = PDF_FONT_FAMILIES[look?.pdfFamily || 'Times']?.[fontKey] || PDF_FONT_FAMILIES.Times[fontKey];
          doc.font(fontName).fontSize(blockFontSize).fillColor(run.color || tplPageText);
          const external = isStandalonePublicationHref(run.link);
          const options = {
            lineGap: resolved.lineSpacing !== undefined ? Math.max(0, (resolved.lineSpacing - 1) * blockFontSize) : lineGap,
            continued: index < runs.length - 1,
            underline: Boolean(run.underline || external),
            strike: Boolean(run.strike),
            link: external ? run.link : undefined
          };
          if (index === 0) {
            options.align = resolved.alignment || block.align || defaults.align || 'left';
            const indentation = resolved.firstLineIndentPt !== undefined ? resolved.firstLineIndentPt : defaults.indent;
            if (indentation) options.indent = indentation;
          }
          // PDFKit has no verified rise/highlight text option in this version.
          // Script and highlight therefore retain the original readable run.
          doc.text(run.text, options);
        });
        doc.x = margins.left;
        if (resolved.spaceAfterPt) doc.y += resolved.spaceAfterPt;
        doc.fillColor(tplPageText);
      };

      const decorateCurrentPdfPage = () => {
        doc.save();
        if (tplPageBg && tplPageBg.toUpperCase() !== '#FFFFFF') {
          doc.rect(0, 0, pageWidthPt, pageHeightPt).fill(tplPageBg);
        }
        doc.lineWidth(2.5).strokeColor(tplBorderColor).rect(18, 18, pageWidthPt - 36, pageHeightPt - 36).stroke();
        if (coverConfig.borderStyle === 'double-gold') {
          doc.lineWidth(1).strokeColor(tplBorderColor).rect(23, 23, pageWidthPt - 46, pageHeightPt - 46).stroke();
        }
        doc.restore();
        doc.fillColor(tplPageText);
      };

      decorateCurrentPdfPage();
      doc.on('pageAdded', decorateCurrentPdfPage);

      if (!chapterOnly) {
      doc.moveDown(4);
      doc.font('Times-Bold').fontSize(24).fillColor(pdfCoverColor).text(pdfCoverTitle, { align: 'center' });
      doc.fillColor(tplPageText);
      if (pdfCoverSubtitle) {
        doc.moveDown(0.5);
        doc.font('Times-Italic').fontSize(14).text(pdfCoverSubtitle, { align: 'center' });
      }
      doc.moveDown(4);
      doc.font('Times-Roman').fontSize(13).text(pdfCoverAuthor, { align: 'center' });
      if (metadata?.publisherName) {
        doc.moveDown(6);
        doc.font('Times-Roman').fontSize(10).text(metadata.publisherName, { align: 'center' });
      }

      doc.addPage();
      doc.moveDown(10);
      const copyrightYear = metadata?.copyrightYear || new Date().getFullYear();
      const copyrightHolder = metadata?.copyrightHolder || project.author_name || 'The Creator';
      doc.font('Times-Roman').fontSize(9.5).text(`Copyright © ${copyrightYear} by ${copyrightHolder}`, { lineGap: 3 });
      doc.moveDown(0.5);
      doc.text(metadata?.rightsStatement || 'All rights reserved.', { lineGap: 3 });
      if (metadata?.isbnPrint) {
        doc.moveDown(0.5);
        doc.text(`Print ISBN: ${metadata.isbnPrint}`);
      }
      if (metadata?.isbnEbook) {
        doc.text(`eBook ISBN: ${metadata.isbnEbook}`);
      }

      if (formatting.includeToc !== false) {
        doc.addPage();
        if (typeof doc.addNamedDestination === 'function') {
          doc.addNamedDestination('book-index');
        }
        doc.moveDown(1);
        doc.font('Times-Bold').fontSize(18).fillColor(tplAccent).text('Index & Contents', { align: 'center' });
        doc.fillColor(tplPageText);
        doc.moveDown(0.4);
        doc.font('Times-Italic').fontSize(10.5).text('Choose a chapter to find its opening page', { align: 'center' });
        doc.moveDown(1.5);
        doc.font('Times-Roman').fontSize(11.5);
        frontSections.forEach(s => {
          doc.font('Times-Italic').text(s.title, { lineGap: 4 });
        });
        bodyChapters.forEach((ch, idx) => {
          doc.font('Times-Bold').fillColor(tplAccent).text(`Chapter ${idx + 1}:  ${ch.title}`, {
            lineGap: 7,
            goTo: `chapter-dest-${idx + 1}`,
            underline: true
          });
        });
        doc.fillColor(tplPageText);
        backSections.forEach(s => {
          doc.font('Times-Italic').text(s.title, { lineGap: 4 });
        });
      }
      }

      const renderSectionImages = (images = []) => {
        const contentWidth = pageWidthPt - margins.left - margins.right;
        const maxHeight = Math.round(pageHeightPt * 0.45);
        images.forEach((image) => {
          const caption = imageCaptionText(image, { altFallback: true });
          const renderFallback = (reason) => {
            const text = `Image not embedded (${reason})${caption ? ` — ${caption}` : ''}`;
            if (doc.y + 36 > pageHeightPt - margins.bottom) doc.addPage();
            doc.x = margins.left;
            doc.font('Times-Italic').fontSize(9).fillColor(tplPageText).text(text, { align: 'left' });
            doc.moveDown(0.6);
          };
          // PDFKit embeds JPEG and PNG here. Other formats and resolution
          // failures retain the author's readable alternative and rights text.
          if (!image.buffer || image.resolutionError || !['image/jpeg', 'image/png'].includes(image.mimeType)) {
            renderFallback(image.resolutionError || `${image.mimeType || 'unknown format'} is not supported by this PDF path`);
            return;
          }
          const size = fitImageSize(image, contentWidth, maxHeight);
          if (doc.y + size.height > pageHeightPt - margins.bottom) doc.addPage();
          const x = margins.left + (contentWidth - size.width) / 2;
          try {
            doc.image(image.buffer, x, doc.y, { width: size.width, height: size.height });
          } catch {
            renderFallback('the image data could not be decoded');
            return;
          }
          doc.y += size.height + 4;
          doc.x = margins.left;
          if (caption) {
            doc.font('Times-Italic').fontSize(9).text(caption, { align: 'center' });
          }
          doc.moveDown(0.6);
        });
      };

      let renderedSectionCount = 0;
      const renderSection = (title, subtitle, htmlContent, destName = null, images = []) => {
        if (renderedSectionCount > 0 || !chapterOnly) doc.addPage();
        renderedSectionCount += 1;
        if (destName && typeof doc.addNamedDestination === 'function') {
          doc.addNamedDestination(destName);
        }
        if (!chapterOnly && formatting.includeToc !== false) {
          doc.font('Times-Bold').fontSize(9.5).fillColor(tplAccent).text('↑ Back to Chapter Index', {
            align: 'right',
            goTo: 'book-index',
            underline: true
          });
          doc.fillColor(tplPageText);
        }
        doc.moveDown(1);
        const headerAlign = formatting.chapterOpeningStyle === 'modern_left' ? 'left' : 'center';
        doc.font('Times-Bold').fontSize(17).fillColor(tplAccent).text(title, { align: headerAlign });
        doc.fillColor(tplPageText);
        if (subtitle) {
          doc.moveDown(0.3);
          doc.font('Times-Italic').fontSize(12).text(subtitle, { align: headerAlign });
        }
        doc.moveDown(1.2);
        renderSectionImages(images);

        const blocks = parseHtmlBlocks(htmlContent);
        blocks.forEach((block) => {
          if (block.type === 'table') {
            const tableLineStyle = { ...block.style, spaceBeforePt: 0, spaceAfterPt: 0, dropCap: false, keepWithNext: undefined };
            if (block.caption) {
              renderPdfTextBlock({ ...block, text: block.caption, runs: [{ text: block.caption, ...emptyInlineStyle() }], style: tableLineStyle }, { bold: true, fontSize, align: 'center' });
              doc.moveDown(0.25);
            }
            if (block.headers.length) {
              const text = block.headers.join('  |  ');
              renderPdfTextBlock({ ...block, text, runs: [{ text, ...emptyInlineStyle() }], style: tableLineStyle }, { bold: true, fontSize: Math.max(8, fontSize - 1), align: block.align || 'left' });
              doc.moveDown(0.18);
            }
            block.rows.forEach((row) => {
              const runs = row.flatMap((cell, index) => [
                { text: cell.text, ...emptyInlineStyle(), bold: Boolean(cell.header) },
                ...(index < row.length - 1 ? [{ text: '  |  ', ...emptyInlineStyle() }] : [])
              ]);
              renderPdfTextBlock({ ...block, text: row.map((cell) => cell.text).join('  |  '), runs, style: tableLineStyle }, { fontSize: Math.max(8, fontSize - 1), align: block.align || 'left' });
              doc.moveDown(0.16);
            });
            if (block.summary) {
              renderPdfTextBlock({ ...block, text: `Summary: ${block.summary}`, runs: [{ text: `Summary: ${block.summary}`, ...emptyInlineStyle() }], style: tableLineStyle }, { italic: true, fontSize: Math.max(8, fontSize - 1), align: 'left' });
            }
            doc.moveDown(0.35);
          } else if (block.type === 'h1' || block.type === 'h2') {
            doc.moveDown(0.7);
            renderPdfTextBlock(block, { bold: true, fontSize: 13.5, align: 'left' });
            doc.moveDown(0.25);
          } else if (block.type === 'h3' || block.type === 'h4') {
            doc.moveDown(0.5);
            renderPdfTextBlock(block, { bold: true, italic: true, fontSize: 12, align: 'left' });
            doc.moveDown(0.2);
          } else if (block.type === 'blockquote') {
            doc.moveDown(0.4);
            renderPdfTextBlock(block, { italic: true, indent: 18, align: 'left' });
            doc.moveDown(0.4);
          } else if (block.type === 'li') {
            const prefix = block.ordered ? `${Number(block.listIndex) + 1}.  ` : '•  ';
            renderPdfTextBlock(block, { indent: 14, align: 'left' }, prefix);
            doc.moveDown(0.2);
          } else {
            renderPdfTextBlock(block, {
              indent: Math.round((Number(formatting.paragraphIndentEm) || 1.2) * fontSize),
              align: 'justify'
            });
            doc.moveDown(0.35);
          }
        });
      };

      frontSections.forEach(s => renderSection(s.title, '', s.contentHtml));
      bodyChapters.forEach((ch, idx) => renderSection(ch.title, '', enrichChapterHtmlForExport(ch), `chapter-dest-${idx + 1}`, chapterImageMap.get(ch) || []));
      backSections.forEach(s => renderSection(s.title, '', s.contentHtml));

      const range = doc.bufferedPageRange();
      const firstNumberedPage = chapterOnly ? 0 : 2;
      for (let i = range.start; i < range.start + range.count; i++) {
        if (i < firstNumberedPage) continue;
        doc.switchToPage(i);
        if (formatting.pageNumberingStyle !== 'none') {
          doc.font('Times-Roman').fontSize(9).text(
            String(chapterOnly ? i + 1 : i - 1),
            margins.left,
            pageHeightPt - margins.bottom + 12,
            { width: pageWidthPt - margins.left - margins.right, align: 'center', lineBreak: false }
          );
        }
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

// 3. Generate Valid Reflowable EPUB 3 Archive Buffer
async function generateEpubExport({ project, chapters = [], formatting = {}, metadata = {}, assets = [], exportScope = 'book' }) {
  const zip = new JSZip();

  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });

  zip.folder('META-INF').file(
    'container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`
  );

  const oebps = zip.folder('OEBPS');
  const chapterOnly = exportScope === 'chapter';
  const { frontSections, bodyChapters, backSections } = collectOrderedSections({ project, chapters, metadata, exportScope });

  const escapeXml = (str = '') =>
    String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const sanitizeXhtmlBody = (html = '') => {
    const hasSemanticMarkup = /<table\b|data-block-id\s*=|semantic-drop-cap|semantic-text-art|<(?:a|sup|sub|mark|s|strike|del)\b|background-color\s*:|line-through\s*:/i.test(String(html || ''));
    if (hasSemanticMarkup) {
      return escapeNamedEntitiesForXhtml(sanitizeSemanticHtml(html, { linkPolicy: 'publication' })) || '<p>&#160;</p>';
    }
    const blocks = parseHtmlBlocks(html);
    if (blocks.length === 0) return '<p>&#160;</p>';
    const renderRuns = (block) => (block.runs || [{ text: block.text }]).map((run) => {
      let text = escapeXml(run.text || '');
      if (run.underline) text = `<u>${text}</u>`;
      if (run.italic) text = `<em>${text}</em>`;
      if (run.bold) text = `<strong>${text}</strong>`;
      if (run.color) text = `<span style="color:${escapeXml(run.color)}">${text}</span>`;
      return text;
    }).join('');
    const alignmentAttribute = (block) => (
      ['left', 'center', 'right', 'justify'].includes(block.align)
        ? ` style="text-align:${block.align}"`
        : ''
    );
    return blocks
      .map((block) => {
        const content = renderRuns(block);
        const align = alignmentAttribute(block);
        if (block.type === 'h1' || block.type === 'h2') return `<h2${align}>${content}</h2>`;
        if (block.type === 'h3' || block.type === 'h4') return `<h3${align}>${content}</h3>`;
        if (block.type === 'blockquote') return `<blockquote${align}><p>${content}</p></blockquote>`;
        if (block.type === 'li') {
          const prefix = block.ordered ? `${Number(block.listIndex) + 1}. ` : '• ';
          return `<p class="${block.ordered ? 'numbered-item' : 'bullet-item'}"${align}>${prefix}${content}</p>`;
        }
        return `<p${align}>${content}</p>`;
      })
      .join('\n');
  };

  let coverConfig = {};
  try {
    coverConfig = typeof project.coverConfig === 'object'
      ? project.coverConfig
      : JSON.parse(project.cover_config_json || '{}');
  } catch {
    coverConfig = {};
  }

  // Embed the designed cover image (data URL or bundled sample artwork) so the
  // EPUB carries a real cover-image manifest entry and opening cover page.
  const embedCoverAsset = (source, nameStem) => {
    const value = String(source || '');
    if (!value) return null;
    try {
      const dataMatch = value.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
      if (dataMatch) {
        const mime = dataMatch[1];
        const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime === 'image/gif' ? 'gif' : 'jpg';
        const href = `images/${nameStem}.${ext}`;
        oebps.file(href, Buffer.from(dataMatch[2], 'base64'));
        return { href, mime };
      }
      if (value.startsWith('/sample-artwork/')) {
        const fs = require('node:fs');
        const path = require('node:path');
        const publicPath = path.join(__dirname, '..', 'public', value.replace(/^\/+/, ''));
        if (!fs.existsSync(publicPath)) return null;
        const rawExt = path.extname(publicPath).slice(1).toLowerCase() || 'jpg';
        const ext = ['png', 'webp', 'gif', 'jpg', 'jpeg'].includes(rawExt) ? rawExt : 'jpg';
        const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
        const href = `images/${nameStem}.${ext === 'jpeg' ? 'jpg' : ext}`;
        oebps.file(href, fs.readFileSync(publicPath));
        return { href, mime };
      }
    } catch {
      return null;
    }
    return null;
  };

  const embeddedCover = chapterOnly ? null : embedCoverAsset(coverConfig.coverImage, 'cover');
  const embeddedAuthorPhoto = !chapterOnly && coverConfig.showAuthorPhoto
    ? embedCoverAsset(coverConfig.authorPhotoUrl, 'cover-author')
    : null;

  const epubPageBg = coverConfig.pageBg || '#FFFFFF';
  const epubPageText = coverConfig.pageText || '#1a1a1a';
  const epubBorderColor = coverConfig.borderColor || '#4F46E5';
  const epubAccentColor = coverConfig.accentColor || '#4F46E5';
  const epubBorderRule = coverConfig.borderStyle === 'double-gold'
    ? `4px double ${epubBorderColor}`
    : `3px solid ${epubBorderColor}`;
  const epubRadius = coverConfig.borderStyle === 'rounded-frame' ? '20px' : '10px';

  const css = `body {
  font-family: "${coverConfig.fontFamily || formatting.bodyFont || 'Georgia'}", Georgia, serif;
  line-height: ${formatting.lineSpacing || 1.5};
  margin: 3%;
  background-color: ${epubPageBg};
  color: ${epubPageText};
}
.template-page-frame {
  background-color: ${epubPageBg};
  color: ${epubPageText};
  border: ${epubBorderRule};
  border-radius: ${epubRadius};
  padding: 1.5em;
}
.template-heading-banner {
  background-color: ${epubAccentColor};
  color: #FFFFFF;
  padding: 0.6em 1em;
  border-radius: 8px;
  text-align: center;
  margin-bottom: 1.2em;
}
h1, h2, h3 {
  font-family: "${coverConfig.fontFamily || formatting.headingFont || 'Georgia'}", Georgia, serif;
  line-height: 1.25;
  margin-top: 0.8em;
  margin-bottom: 0.5em;
}
h1 {
  text-align: center;
  font-size: 1.55em;
}
.subtitle {
  text-align: center;
  font-style: italic;
  opacity: 0.85;
  margin-bottom: 1.5em;
}
.chapter-subtitle, .page-subtitle {
  text-align: center;
  font-style: italic;
  opacity: 0.9;
  margin-bottom: 1em;
}
.chapter-subtitle p, .page-subtitle p {
  text-align: center;
  text-indent: 0;
}
p {
  margin-top: 0;
  margin-bottom: ${formatting.paragraphSpacingPt || 6}pt;
  text-indent: ${formatting.paragraphIndentEm || 1.2}em;
  text-align: justify;
}
blockquote {
  margin: 1.2em 1em;
  padding: 0.8em 1em;
  border-left: 4px solid ${epubAccentColor};
  font-style: italic;
}
a {
  color: ${epubAccentColor};
  font-weight: bold;
}
.title-page {
  text-align: center;
  margin-top: 12%;
}
.title-page p {
  text-indent: 0;
  text-align: center;
}
/* Designed cover page (word art = outline letters, no background box) */
.cover-page {
  position: relative;
  margin: 0;
  padding: 0;
  text-align: center;
}
.cover-page .cover-bg {
  width: 100%;
  height: auto;
  display: block;
}
.cover-page .cover-dim {
  position: absolute;
  top: 0; left: 0; right: 0; bottom: 0;
  background: rgba(0,0,0,${coverConfig.coverOverlay != null ? Number(coverConfig.coverOverlay) : 0.3});
}
.cover-page .cover-body {
  position: absolute;
  top: 0; left: 0; right: 0; bottom: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  padding: 8%;
  box-sizing: border-box;
}
.cover-page .cover-word-art {
  font-size: 2.6em;
  line-height: 1.08;
  margin: 0.3em 0;
  text-transform: uppercase;
  color: ${epubAccentColor};
  text-shadow: 0 2px 8px rgba(0,0,0,0.55);
}
@supports (-webkit-text-stroke: 1px #000) {
  .cover-page .cover-word-art.outline-only {
    color: transparent;
    -webkit-text-stroke: ${coverConfig.wordArt?.strokeWidth ?? 1.5}px ${coverConfig.wordArt?.strokeColor || '#FDE08D'};
  }
}
.cover-page .cover-blurb {
  font-style: italic;
  font-size: 1em;
  margin: 0.4em auto;
  max-width: 80%;
  text-indent: 0;
  text-align: center;
  text-shadow: 0 1px 6px rgba(0,0,0,0.6);
}
.cover-page .cover-author {
  font-size: 0.95em;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  margin: 0.5em 0;
  text-indent: 0;
  text-align: center;
  text-shadow: 0 1px 6px rgba(0,0,0,0.6);
}
.cover-page .cover-author-photo {
  width: 22%;
  height: auto;
  border-radius: 50%;
  border: 2px solid ${epubAccentColor};
}
.cover-page.no-image {
  background-color: ${coverConfig.pageBg || '#111827'};
  color: ${coverConfig.pageText || '#FFFFFF'};
  padding: 12% 8%;
  min-height: 60vh;
  box-sizing: border-box;
}
.cover-page.no-image .cover-body {
  position: static;
  min-height: 55vh;
}
figure.page-photo {
  margin: 1em 0;
  text-align: center;
  text-indent: 0;
}
figure.page-photo img {
  max-width: 100%;
  height: auto;
}
figure.page-photo figcaption {
  font-size: 0.85em;
  font-style: italic;
  text-align: center;
  text-indent: 0;
  margin-top: 0.4em;
}
table {
  width: 100%;
  border-collapse: collapse;
  margin: 1em 0;
  font-size: 0.9em;
}
caption {
  caption-side: top;
  text-align: left;
  font-weight: bold;
  margin-bottom: 0.4em;
}
th, td {
  border: 1px solid #B7B7B7;
  padding: 0.35em;
  text-align: left;
  vertical-align: top;
}
th { font-weight: bold; background-color: #E7E5E4; }
.table-summary { font-size: 0.85em; font-style: italic; }
.semantic-drop-cap::first-letter,
.semantic-drop-cap > p:first-child::first-letter {
  float: left;
  font-size: 3.2em;
  line-height: 0.82;
  padding-right: 0.12em;
  font-weight: bold;
}
.semantic-text-art {
  font-weight: bold;
  text-transform: uppercase;
  color: #92400E;
}
@supports (-webkit-text-stroke: 1px #000) {
  .semantic-text-art {
    color: transparent;
    -webkit-text-stroke: 1px #92400E;
  }
}
.callout-tone-tip { border-left: 0.25em solid #47716A; padding-left: 0.8em; }
.callout-tone-warning { border-left: 0.25em solid #A15C32; padding-left: 0.8em; }
.quote-attribution { font-style: italic; }
.image-fallback figcaption { font-style: italic; }
a { text-decoration: underline; }
mark { background-color: #FFF3B0; color: inherit; }
`;
  oebps.file('styles.css', css);

  const manifestItems = [
    `<item id="css" href="styles.css" media-type="text/css"/>`,
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`
  ];
  const spineItems = [];
  const navLinks = [];

  const assetHrefByDataUrl = new Map();
  assets.forEach((asset, idx) => {
    const match = (asset.data_url || '').match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (match && EPUB_EMBEDDABLE_IMAGE_TYPES.has(match[1].toLowerCase())) {
      const mime = match[1].toLowerCase();
      const base64Data = match[2];
      const filename = String(asset.filename || asset.originalName || `asset-${idx + 1}.jpg`);
      const safeFile = `images/asset-${idx + 1}-${filename.replace(/[^a-zA-Z0-9._-]/g, '')}`;
      oebps.file(safeFile, Buffer.from(base64Data, 'base64'));
      manifestItems.push(`<item id="img-${idx + 1}" href="${safeFile}" media-type="${mime}"/>`);
      assetHrefByDataUrl.set(asset.data_url, safeFile);
    }
  });

  const copyrightYear = metadata?.copyrightYear || new Date().getFullYear();
  const copyrightHolder = metadata?.copyrightHolder || project.author_name || 'The Creator';
  const titleXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(metadata?.language || 'en')}">
<head>
  <title>${escapeXml(project.title)}</title>
  <link rel="stylesheet" type="text/css" href="styles.css"/>
</head>
<body>
  <div class="title-page">
    <h1>${escapeXml(project.title)}</h1>
    ${project.subtitle ? `<p class="subtitle">${escapeXml(project.subtitle)}</p>` : ''}
    <p>By ${escapeXml(project.author_name || 'Author')}</p>
    ${metadata?.publisherName ? `<p>${escapeXml(metadata.publisherName)}</p>` : ''}
    <hr/>
    <p>Copyright &#169; ${escapeXml(copyrightYear)} by ${escapeXml(copyrightHolder)}</p>
    <p>${escapeXml(metadata?.rightsStatement || 'All rights reserved.')}</p>
  </div>
</body>
</html>`;
  if (!chapterOnly) {
    oebps.file('title.xhtml', titleXhtml);
    manifestItems.push(`<item id="title-page" href="title.xhtml" media-type="application/xhtml+xml"/>`);
    spineItems.push(`<itemref idref="title-page"/>`);
    navLinks.push({ id: 'title-page', href: 'title.xhtml', title: 'Title Page' });
  }

  // Designed front cover as the very first page of the book, using the embedded
  // cover image (if any) plus word-art title, author wording, name and photo.
  const coverWordArtText = String(coverConfig.wordArt?.text || '').trim() || project.title;
  const coverBlurb = String(coverConfig.coverBlurb || '').trim();
  const coverAuthorName = String(coverConfig.coverAuthorName || project.author_name || '').trim();
  const wordArtOutlineClass = coverConfig.wordArt?.fillMode === 'solid' ? '' : ' outline-only';
  const coverBodyInner = `
      <div class="cover-body">
        <div aria-hidden="true"></div>
        <h1 class="cover-word-art${wordArtOutlineClass}">${escapeXml(coverWordArtText)}</h1>
        <div>
          ${coverBlurb ? `<p class="cover-blurb">${escapeXml(coverBlurb)}</p>` : ''}
          ${coverAuthorName ? `<p class="cover-author">${escapeXml(coverAuthorName)}</p>` : ''}
          ${embeddedAuthorPhoto ? `<img class="cover-author-photo" src="${escapeXml(embeddedAuthorPhoto.href)}" alt="${escapeXml(coverAuthorName || 'Author photo')}"/>` : ''}
        </div>
      </div>`;
  const coverXhtml = embeddedCover
    ? `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(metadata?.language || 'en')}">\n<head>\n  <title>Cover</title>\n  <link rel="stylesheet" type="text/css" href="styles.css"/>\n</head>\n<body>\n  <section class="cover-page">\n    <img class="cover-bg" src="${escapeXml(embeddedCover.href)}" alt="Cover of ${escapeXml(project.title)}"/>\n    <div class="cover-dim" aria-hidden="true"></div>${coverBodyInner}\n  </section>\n</body>\n</html>`
    : `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(metadata?.language || 'en')}">\n<head>\n  <title>Cover</title>\n  <link rel="stylesheet" type="text/css" href="styles.css"/>\n</head>\n<body>\n  <section class="cover-page no-image">${coverBodyInner}\n  </section>\n</body>\n</html>`;
  if (!chapterOnly) {
  oebps.file('cover.xhtml', coverXhtml);
  manifestItems.push(`<item id="cover-page" href="cover.xhtml" media-type="application/xhtml+xml"/>`);
  spineItems.unshift(`<itemref idref="cover-page"/>`);
  navLinks.unshift({ id: 'cover-page', href: 'cover.xhtml', title: 'Front Cover' });
  if (embeddedCover) {
    manifestItems.push(`<item id="cover-image" href="${embeddedCover.href}" media-type="${embeddedCover.mime}" properties="cover-image"/>`);
  }
  if (embeddedAuthorPhoto) {
    manifestItems.push(`<item id="cover-author-photo" href="${embeddedAuthorPhoto.href}" media-type="${embeddedAuthorPhoto.mime}"/>`);
  }
  }

  const allOrdered = [
    ...frontSections.map((s, i) => ({ kind: 'front', file: `front-${i + 1}.xhtml`, id: `front-${i + 1}`, anchor: `start-front-${i + 1}`, title: s.title, subtitle: '', html: s.contentHtml, images: [] })),
    ...bodyChapters.map((c, i) => ({ kind: 'chapter', chapterNumber: i + 1, chapterRef: c, file: `chapter-${i + 1}.xhtml`, id: `chapter-${i + 1}`, anchor: `start-chapter-${i + 1}`, title: c.title, subtitle: subtitlePlainText(c.subtitle), subtitleInBody: true, html: enrichChapterHtmlForExport(c), images: [] })),
    ...backSections.map((s, i) => ({ kind: 'back', file: `back-${i + 1}.xhtml`, id: `back-${i + 1}`, anchor: `start-back-${i + 1}`, title: s.title, subtitle: '', html: s.contentHtml, images: [] }))
  ];
  await Promise.all(allOrdered
    .filter((sec) => sec.kind === 'chapter')
    .map(async (sec) => { sec.images = await prepareChapterImages(sec.chapterRef); }));

  // Clickable Chapter Index (Table of Contents) inserted right after the Title Page
  const indexPageXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(metadata?.language || 'en')}">
<head>
  <title>Index &amp; Table of Contents</title>
  <link rel="stylesheet" type="text/css" href="styles.css"/>
</head>
<body>
  <section id="book-index" class="template-page-frame">
    <div class="template-heading-banner">
      <h1>Index &amp; Contents</h1>
    </div>
    <p class="subtitle">Select a chapter to jump to its opening page</p>
    <ol>
      ${allOrdered.map((sec) => `<li><a href="${sec.file}#${sec.anchor}">${sec.kind === 'chapter' ? `Chapter ${sec.chapterNumber}: ` : ''}${escapeXml(sec.title)}</a>${sec.subtitle ? ` — <em>${escapeXml(sec.subtitle)}</em>` : ''}</li>`).join('\n      ')}
    </ol>
  </section>
</body>
</html>`;
  if (!chapterOnly) {
    oebps.file('index-toc.xhtml', indexPageXhtml);
    manifestItems.push(`<item id="index-toc" href="index-toc.xhtml" media-type="application/xhtml+xml"/>`);
    spineItems.push(`<itemref idref="index-toc"/>`);
    navLinks.push({ id: 'index-toc', href: 'index-toc.xhtml', title: 'Index & Contents' });
  }

  let pagePhotoCounter = 0;
  allOrdered.forEach(sec => {
    const figuresHtml = (sec.images || []).map((image) => {
      const assetAttribute = image.assetId ? ` data-asset-id="${escapeXml(image.assetId)}"` : '';
      const canEmbed = Boolean(
        image.buffer && !image.resolutionError && EPUB_EMBEDDABLE_IMAGE_TYPES.has(String(image.mimeType || '').toLowerCase())
      );
      const caption = imageCaptionText(image, { altFallback: !canEmbed });
      if (!canEmbed) {
        const reason = image.resolutionError || `${image.mimeType || 'unknown format'} is not supported by this EPUB path`;
        const fallback = `Image not embedded (${reason})${caption ? ` — ${caption}` : ''}`;
        return `<figure class="page-photo image-fallback"${assetAttribute}><figcaption>${escapeXml(fallback)}</figcaption></figure>`;
      }
      let href = assetHrefByDataUrl.get(image.src);
      if (!href) {
        pagePhotoCounter += 1;
        href = `images/page-photo-${pagePhotoCounter}.${image.extension || 'jpg'}`;
        oebps.file(href, image.buffer);
        manifestItems.push(`<item id="page-photo-${pagePhotoCounter}" href="${href}" media-type="${image.mimeType || 'image/jpeg'}"/>`);
      }
      return `<figure class="page-photo"${assetAttribute}><img src="${href}" alt="${escapeXml(image.alt || image.caption || sec.title)}"/>${caption ? `<figcaption>${escapeXml(caption)}</figcaption>` : ''}</figure>`;
    }).join('\n    ');
    const xhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(metadata?.language || 'en')}">
<head>
  <title>${escapeXml(sec.title)}</title>
  <link rel="stylesheet" type="text/css" href="styles.css"/>
</head>
<body>
  <section id="${sec.anchor}" class="template-page-frame">
    <div class="template-heading-banner">
      <h1>${escapeXml(sec.title)}</h1>
    </div>
    ${sec.subtitle && !sec.subtitleInBody ? `<p class="subtitle">${escapeXml(sec.subtitle)}</p>` : ''}
    ${figuresHtml}
    ${sanitizeXhtmlBody(sec.html)}
    ${chapterOnly ? '' : '<p style="margin-top:2em; text-align:center; text-indent:0;"><a href="index-toc.xhtml#book-index">&#8593; Back to Index</a></p>'}
  </section>
</body>
</html>`;
    oebps.file(sec.file, xhtml);
    manifestItems.push(`<item id="${sec.id}" href="${sec.file}" media-type="application/xhtml+xml"/>`);
    spineItems.push(`<itemref idref="${sec.id}"/>`);
    navLinks.push({ id: sec.id, href: `${sec.file}#${sec.anchor}`, title: sec.title });
  });

  const navXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(metadata?.language || 'en')}">
<head>
  <title>Table of Contents</title>
  <link rel="stylesheet" type="text/css" href="styles.css"/>
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>Table of Contents</h1>
    <ol>
      ${navLinks.map(l => `<li><a href="${l.href}">${escapeXml(l.title)}</a></li>`).join('\n      ')}
    </ol>
  </nav>
</body>
</html>`;
  oebps.file('nav.xhtml', navXhtml);

  const bookUid = metadata?.isbnEbook || `urn:uuid:${project.id}`;
  const ncx = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${escapeXml(bookUid)}"/>
  </head>
  <docTitle><text>${escapeXml(project.title)}</text></docTitle>
  <navMap>
    ${navLinks.map((l, idx) => `<navPoint id="navPoint-${idx + 1}" playOrder="${idx + 1}">
      <navLabel><text>${escapeXml(l.title)}</text></navLabel>
      <content src="${l.href}"/>
    </navPoint>`).join('\n    ')}
  </navMap>
</ncx>`;
  oebps.file('toc.ncx', ncx);

  const modifiedIso = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="bookid" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${escapeXml(bookUid)}</dc:identifier>
    <dc:title>${escapeXml(project.title)}${project.subtitle ? `: ${escapeXml(project.subtitle)}` : ''}</dc:title>
    <dc:creator>${escapeXml(project.author_name || 'Author')}</dc:creator>
    <dc:language>${escapeXml(metadata?.language || 'en')}</dc:language>
    <dc:description>${escapeXml(metadata?.longDescription || project.description || '')}</dc:description>
    <dc:publisher>${escapeXml(metadata?.publisherName || 'Independent')}</dc:publisher>
    <meta property="dcterms:modified">${modifiedIso}</meta>${embeddedCover ? '\n    <meta name="cover" content="cover-image"/>' : ''}
  </metadata>
  <manifest>
    ${manifestItems.join('\n    ')}
  </manifest>
  <spine toc="ncx">
    ${spineItems.join('\n    ')}
  </spine>
</package>`;
  oebps.file('content.opf', opf);

  return zip.generateAsync({ type: 'nodebuffer', mimeType: 'application/epub+zip' });
}

// 4. Platform-Specific Publishing Readiness & Print Cover Spine Calculator
function calculatePublishingSpecs({ project, chapters = [], formatting = {}, metadata = {}, assets = [] }) {
  const totalWords = chapters.reduce((acc, c) => acc + (c.word_count || 0), 0);
  const trim = TRIM_DIMENSIONS_INCHES[formatting.trimSize || '5.5x8.5'] || TRIM_DIMENSIONS_INCHES['5.5x8.5'];
  const wordsPerPage = formatting.trimSize === '6x9' ? 300 : formatting.trimSize === '7x10' || formatting.trimSize === '8.5x11' ? 380 : 250;
  const estimatedPageCount = Math.max(24, Math.ceil(totalWords / wordsPerPage) + Math.max(6, chapters.length * 2));

  const paperFactor = formatting.paperType === 'white' ? 0.002252 : 0.0025;
  const spineWidthInches = Number((estimatedPageCount * paperFactor).toFixed(3));
  const spineWidthMm = Number((spineWidthInches * 25.4).toFixed(2));
  const bleedInches = 0.125;
  const fullCoverWidthInches = Number((trim.width * 2 + spineWidthInches + bleedInches * 2).toFixed(3));
  const fullCoverHeightInches = Number((trim.height + bleedInches * 2).toFixed(3));

  const spineAllowsText = estimatedPageCount >= 79;
  const isVisualFormat = ['magazine', 'cookbook', 'storybook', 'photobook', 'workbook', 'informational'].includes(project.book_type);

  return {
    estimatedPageCount,
    totalWords,
    trimSize: formatting.trimSize || '5.5x8.5',
    trimLabel: trim.label,
    paperType: formatting.paperType || 'cream',
    spineWidthInches,
    spineWidthMm,
    bleedInches,
    fullCoverWidthInches,
    fullCoverHeightInches,
    spineAllowsText,
    formatBehaviorNotes: [
      {
        format: 'Print-Ready PDF',
        behavior: 'Fixed-Page Geometry — Preserves exact trim dimensions, running headers, margins, recipe cards, and page pagination.'
      },
      {
        format: 'EPUB 3 eBook',
        behavior: 'Reflowable Layout — Multi-column magazine spreads, recipe sidebars, and facing-page plates linearize into single-column responsive sections so readers can resize fonts on e-readers.'
      },
      {
        format: 'DOCX Manuscript',
        behavior: 'Editable Word Document — Exports structured headings, ingredient lists, data tables, and callouts as standard Word styles for copy-editing.'
      }
    ],
    warnings: [
      isVisualFormat
        ? `Visual Publication Notice: "${project.title}" uses visual/structured layouts (${project.book_type}). Print PDF preserves fixed trim size (${trim.label}), while EPUB 3 linearizes multi-column spreads into reflowable e-reader sections.`
        : null,
      estimatedPageCount < 79
        ? `At ~${estimatedPageCount} estimated pages, print-on-demand platforms (like Amazon KDP) do not allow text on the spine (79+ pages required).`
        : null,
      !metadata?.isbnPrint
        ? 'No Print ISBN entered yet. You can either provide your own agency ISBN or select a platform-assigned ISBN during upload.'
        : null
    ].filter(Boolean),
    platforms: {
      amazonKdp: {
        name: 'Amazon Kindle Direct Publishing (KDP)',
        ebookFormat: 'EPUB (Reflowable) or DOCX',
        printFormat: 'Print-Ready PDF (Interior) + Full-Wrap Cover PDF',
        requirements: [
          {
            label: 'Publication Title & Primary Creator Name configured',
            passed: Boolean(project.title && project.author_name)
          },
          {
            label: 'Publication contains drafted pages or structured sections',
            passed: chapters.length > 0 && (totalWords >= 50 || isVisualFormat)
          },
          {
            label: 'Up to 7 search keywords & BISAC categories prepared',
            passed: (metadata?.keywords || []).length > 0 && (metadata?.bisacCategories || []).length > 0
          },
          {
            label: 'Publication description / back-cover blurb drafted',
            passed: Boolean((metadata?.longDescription || project.description || '').trim())
          },
          {
            label: 'Inner gutter margin ≥ 15 mm for print binding',
            passed: Number(formatting.marginInnerMm || 22) >= 15
          }
        ]
      },
      koboWritingLife: {
        name: 'Kobo Writing Life & Apple Books',
        ebookFormat: 'EPUB 3 (Reflowable)',
        requirements: [
          {
            label: 'Valid EPUB 3 structure with Navigation TOC (nav.xhtml)',
            passed: chapters.length > 0
          },
          {
            label: 'Metadata (Title, Creator, Language, Description) complete',
            passed: Boolean(project.title && project.author_name && (metadata?.longDescription || project.description))
          },
          {
            label: 'Embedded assets include alt text for accessibility',
            passed: assets.every(a => Boolean(a.alt_text && a.alt_text.trim()))
          }
        ]
      }
    }
  };
}

module.exports = {
  collectChapterImages,
  getImageDimensions,
  isPngReadable,
  generateDocxExport,
  generatePdfExport,
  generateEpubExport,
  calculatePublishingSpecs,
  TRIM_DIMENSIONS_INCHES
};
