import { getBlockDefinition } from './blockRegistry.mjs';
import { normalizeRichHtml, richHtmlToInlineFragment, richHtmlToPlainText } from './richText.mjs';
import { htmlToInlineNodes, textValueForInline } from './inlineModel.mjs';
import {
  BLOCK_STYLE_FIELDS,
  SEMANTIC_FORMAT_VERSION,
  blockStyleToCss,
  cloneSemanticJson,
  getTextLookPreset,
  getTextLookTag,
  hasApprovedBlockStyle,
  isStandalonePublicationHref,
  normalizeBlockStyle,
  normalizeFigure,
  normalizeTable,
  sanitizeLinkHref,
  validateBlockStyle,
  validateFigure,
  validateTable
} from './semanticSchema.mjs';

const cloneJson = cloneSemanticJson;
const stableStringify = (value) => JSON.stringify(value);
const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const blockField = (block) => block?.props?.field || block?.compatibility?.field || '';

function mergeProps(current, patch) {
  if (!isObject(current) || !isObject(patch)) return cloneSemanticJson(patch);
  const result = cloneSemanticJson(current);
  for (const [key, value] of Object.entries(patch)) {
    result[key] = isObject(result[key]) && isObject(value) ? mergeProps(result[key], value) : cloneSemanticJson(value);
  }
  return result;
}

function collectAssetRefs(value, refs = new Set()) {
  if (Array.isArray(value)) value.forEach((item) => collectAssetRefs(item, refs));
  else if (isObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (['assetId', 'asset_id', 'sourceAssetId', 'dataAssetId'].includes(key) && typeof child === 'string') refs.add(child);
      else collectAssetRefs(child, refs);
    }
  }
  return refs;
}

function semanticError(message) {
  const error = new Error(message);
  error.code = 'INVALID_SEMANTIC_PATCH';
  return error;
}

function markSemantic(block) {
  block.props = { ...(block.props || {}), semanticFormatVersion: SEMANTIC_FORMAT_VERSION };
  return block;
}

export function updateBlockStyle(block, style) {
  const next = cloneJson(block);
  next.style = normalizeBlockStyle(style);
  return markSemantic(next);
}

export function getTableFromBlock(block) {
  const value = block?.props?.value;
  if (isObject(value)) return normalizeTable(value);
  const { caption, headers, rows, summary } = block?.props || {};
  return normalizeTable({ caption, headers, rows, summary });
}

export function updateTableBlock(block, value) {
  const next = cloneJson(block);
  const table = normalizeTable(value);
  next.props = {
    ...(next.props || {}),
    value: table,
    caption: table.caption,
    headers: table.headers,
    rows: table.rows,
    summary: table.summary
  };
  return markSemantic(next);
}

function canonicalFigureItemShape(item) {
  if (!isObject(item)) return undefined;
  return hasOwn(item, 'sourceAssetId') && hasOwn(item, 'src') && hasOwn(item, 'rights');
}

function neutralCollectionFigureProps(props) {
  // Registry defaults remain present for schema stability, but collection
  // metadata lives on each item and must never leak into its siblings.
  return {
    ...(props || {}),
    assetId: '', sourceAssetId: '', sourceSrc: '', src: '', alt: '', caption: '',
    location: '', crop: null,
    rights: { creator: '', license: '', licenseUrl: '', sourceUrl: '', note: '' }
  };
}

export function getFiguresFromBlock(block) {
  const props = block?.props || {};
  const value = props.value;
  if (Array.isArray(value)) {
    return value.map((item) => normalizeFigure(
      { ...props, ...(isObject(item) ? item : { src: item }) },
      { canonicalShape: canonicalFigureItemShape(item) }
    ));
  }
  if (isObject(value)) {
    return [normalizeFigure({ ...props, ...value }, { canonicalShape: canonicalFigureItemShape(value) })];
  }
  return [normalizeFigure({ ...props, src: typeof value === 'string' ? value : props.src || '' })];
}

export function updateFigureBlock(block, figureIndex, value) {
  const next = cloneJson(block);
  const figure = normalizeFigure(value);
  const captionWasEdited = isObject(value) && hasOwn(value, 'caption');
  const currentValue = next.props?.value;
  if (Array.isArray(currentValue)) {
    // Collection metadata belongs to each item. Copying one figure's alt,
    // caption, or rights onto block.props would leak them into every sibling.
    next.props.value = currentValue.map((item, index) => {
      if (index !== figureIndex) return item;
      const original = isObject(item) ? item : { imageUrl: String(item || '') };
      return {
        ...original,
        assetId: figure.assetId,
        sourceAssetId: figure.sourceAssetId,
        sourceSrc: figure.sourceSrc,
        src: figure.src,
        alt: figure.alt,
        altText: figure.alt,
        caption: figure.caption,
        title: captionWasEdited ? figure.caption : (original.title || figure.caption),
        imageUrl: figure.src,
        location: figure.location,
        crop: figure.crop,
        rights: figure.rights
      };
    });
    next.props = neutralCollectionFigureProps(next.props);
  } else if (isObject(currentValue)) {
    next.props.value = {
      ...currentValue,
      ...figure,
      imageUrl: hasOwn(currentValue, 'imageUrl') ? figure.src : currentValue.imageUrl,
      altText: figure.alt,
      title: captionWasEdited ? figure.caption : (currentValue.title || figure.caption)
    };
    next.props = { ...next.props, ...figure };
  } else {
    next.props.value = figure.src;
    next.props = { ...next.props, ...figure };
  }
  return markSemantic(next);
}

export function applyCanonicalSemanticPatch(canonical, patch) {
  if (!isObject(canonical) || !isObject(patch) || !String(patch.pageId || '')) {
    throw semanticError('A canonical page ID is required for semantic edits.');
  }
  const next = cloneJson(canonical);
  const page = (next.pages || []).find((item) => item.id === patch.pageId);
  if (!page) throw semanticError('The edited canonical page no longer exists. Reload before saving.');
  const operations = Array.isArray(patch.blocks) ? patch.blocks : [];
  for (const operation of operations) {
    const block = (page.blocks || []).find((item) => item.id === operation?.id);
    if (!block) throw semanticError('An edited canonical block no longer exists. Reload before saving.');
    if (hasOwn(operation, 'style')) {
      const validation = validateBlockStyle(operation.style, `$.blocks.${block.id}.style`);
      if (!validation.valid) throw semanticError(validation.errors.join(' '));
      block.style = normalizeBlockStyle(operation.style);
    }
    if (hasOwn(operation, 'props')) {
      block.props = mergeProps(block.props || {}, operation.props || {});
      const changesInlineContent = ['value', 'text', 'items'].some((key) => hasOwn(operation.props || {}, key));
      if (changesInlineContent) {
        // Match legacyChapterToCanonical/makeBlock for every value type. Even
        // structured table/figure values have canonical children, so leaving
        // them stale would change the semantic fingerprint again on reopen.
        const inlineValue = block.props.value ?? block.props.text ?? block.props.items ?? '';
        block.children = htmlToInlineNodes(textValueForInline(inlineValue), block.id);
        if (typeof inlineValue === 'string') block.props.sourceHtml = inlineValue;
        else delete block.props.sourceHtml;
      }
    }
    if (block.type === 'figure' && Array.isArray(block.props?.value)) {
      block.props = neutralCollectionFigureProps(block.props);
    }
    markSemantic(block);
    if (block.type === 'table') {
      const validation = validateTable(getTableFromBlock(block), `$.blocks.${block.id}.props`);
      if (!validation.valid) throw semanticError(validation.errors.join(' '));
    }
    if (block.type === 'figure') {
      const value = block.props?.value;
      const rawFigures = Array.isArray(value) ? value : [value];
      rawFigures.forEach((item, index) => {
        // Validate before normalizeFigure/normalizeCrop can clamp or discard a
        // bad value. Otherwise invalid client input would be silently stripped.
        const raw = isObject(item)
          ? { ...block.props, ...item }
          : { ...block.props, src: typeof item === 'string' ? item : (block.props?.src || '') };
        const validation = validateFigure(raw, `$.blocks.${block.id}.props.value[${index}]`, {
          canonicalShape: canonicalFigureItemShape(item)
        });
        if (!validation.valid) throw semanticError(validation.errors.join(' '));
      });
    }
    const refs = new Set(block.type === 'figure' ? [] : (block.assetRefs || []));
    collectAssetRefs(block.props?.value, refs);
    if (block.props?.assetId) refs.add(block.props.assetId);
    if (block.props?.sourceAssetId) refs.add(block.props.sourceAssetId);
    block.assetRefs = [...refs].sort();
    page.compatibility = { ...(page.compatibility || {}), dirty: true, dataHash: null };
  }
  if (operations.length > 0) next.compatibility = { ...(next.compatibility || {}), dirty: true };
  // Hashes are intentionally stale after an edit. The server derives legacy
  // content, then its canonical projection stamps fresh fingerprints atomically.
  return next;
}

export function createSemanticPatch(originalCanonical, draftCanonical, pageId) {
  const originalPage = (originalCanonical?.pages || []).find((page) => page.id === pageId);
  const draftPage = (draftCanonical?.pages || []).find((page) => page.id === pageId);
  if (!originalPage || !draftPage) return { pageId, blocks: [] };
  const blocks = [];
  for (const draft of draftPage.blocks || []) {
    const original = (originalPage.blocks || []).find((block) => block.id === draft.id);
    if (!original) continue;
    const operation = { id: draft.id };
    if (stableStringify(original.style || {}) !== stableStringify(draft.style || {})) operation.style = cloneJson(draft.style || {});
    if (stableStringify(original.props || {}) !== stableStringify(draft.props || {})) operation.props = cloneJson(draft.props || {});
    if (operation.style || operation.props) blocks.push(operation);
  }
  return { pageId, blocks };
}

export function hasBlockContent(block) {
  if (!block) return false;
  if (hasApprovedBlockStyle(block.style) || block.props?.semanticFormatVersion) return true;
  if (block.compatibility?.present === false) return false;
  if (block.type === 'table') {
    const table = getTableFromBlock(block);
    return Boolean(table.caption || table.summary || table.headers.length || table.rows.length);
  }
  if (block.type === 'figure') return getFiguresFromBlock(block).some((figure) => figure.src || figure.caption);
  const value = block.props?.value ?? block.props?.text ?? block.props?.items;
  if (value !== undefined && value !== null && String(value).trim()) return true;
  return (block.children || []).some((node) => String(node?.text || '').trim());
}

export function canonicalPageHasSemanticBlocks(page) {
  return (page?.blocks || []).some((block) => block.props?.semanticFormatVersion || hasApprovedBlockStyle(block.style));
}

export function canonicalPageHasSemanticFigures(page) {
  return (page?.blocks || []).some((block) => block.type === 'figure' && block.props?.semanticFormatVersion);
}

export function collectCanonicalPageImages(page, assets = [], pageIndex = 0) {
  const images = [];
  const blocks = page?.blocks || [];
  const figureFields = new Set(blocks.filter((block) => block.type === 'figure' && getFiguresFromBlock(block).some((figure) => figure.src)).map(blockField));
  for (const block of blocks) {
    if (block.type !== 'figure') continue;
    const alias = block.compatibility?.aliasOf;
    if (alias && figureFields.has(alias)) continue;
    for (const figure of getFiguresFromBlock(block)) {
      const asset = assets.find((item) => String(item.id) === String(figure.assetId || ''));
      const src = figure.src || asset?.data_url || asset?.dataUrl || asset?.fileUrl || asset?.file_url || '';
      if (!src) continue;
      const caption = richHtmlToPlainText(figure.caption);
      images.push({
        src,
        assetId: figure.assetId,
        blockId: block.id,
        caption,
        alt: richHtmlToPlainText(figure.alt) || caption,
        location: figure.location,
        crop: figure.crop,
        rights: figure.rights,
        pageIndex
      });
    }
  }
  return images;
}

const FORMATS = ['screen', 'docx', 'pdf', 'epub', 'json'];

export function getBlockFormatCapabilities(block, inlineHtml = '') {
  const descriptor = getBlockDefinition(block?.type);
  const marks = new Set((block?.children || []).flatMap((node) => (node.marks || []).map((mark) => (
    typeof mark === 'string' ? mark : mark?.type
  ))));
  const html = String(inlineHtml || '');
  const htmlMarkTags = {
    bold: /<(?:strong|b)\b/i,
    italic: /<(?:em|i)\b/i,
    underline: /<u\b|text-decoration\s*:[^;\"']*underline/i,
    strike: /<(?:s|strike|del)\b|text-decoration\s*:[^;\"']*line-through/i,
    superscript: /<sup\b/i,
    subscript: /<sub\b/i,
    link: /<a\b/i,
    highlight: /<mark\b|background-color\s*:/i,
    color: /(?:^|;)\s*color\s*:/i
  };
  for (const [mark, pattern] of Object.entries(htmlMarkTags)) if (pattern.test(html)) marks.add(mark);
  const linkHrefs = (block?.children || []).flatMap((node) => (node.marks || [])
    .filter((mark) => (typeof mark === 'object' ? mark?.type : mark) === 'link')
    .map((mark) => String(mark?.href || '')));
  for (const match of html.matchAll(/<a\b[^>]*\bhref\s*=\s*(["'])(.*?)\1/gi)) linkHrefs.push(match[2]);
  const style = normalizeBlockStyle(block?.style, { preserveUnknown: false });
  const figures = block?.type === 'figure' ? getFiguresFromBlock(block) : [];
  return FORMATS.map((format) => {
    let supported = format === 'json' ? true : Boolean(descriptor?.capabilities?.[format]);
    const notes = [];
    if (!descriptor && format !== 'json') notes.push('Unknown block is preserved with a readable legacy fallback.');
    if (style.keepWithNext === true) {
      if (format === 'pdf') {
        supported = false;
        notes.push('Keep-with-next is not enforced in PDF; normal pagination is used.');
      }
      if (format === 'screen' || format === 'epub') notes.push('Keep-with-next depends on the renderer’s pagination support.');
    }
    if (style.dropCap === true) {
      if (format === 'pdf') {
        supported = false;
        notes.push('PDF uses normal readable text; drop-cap positioning is not applied.');
      } else if (format === 'docx') {
        notes.push('DOCX uses a native Word drop-cap frame around the original text.');
      } else if (format === 'screen' || format === 'epub') {
        notes.push('Drop cap uses CSS first-letter styling on the original text; visual support varies by renderer.');
      }
    }
    if (style.textArt === true) {
      if (['docx', 'pdf'].includes(format)) {
        supported = false;
        notes.push('Text-art styling is omitted in this format; the original selectable text is preserved without screenshots.');
      } else if (format === 'screen' || format === 'epub') {
        notes.push('Text art is CSS styling on real text; outline appearance varies by renderer and remains selectable.');
      }
    }
    if (block?.type === 'list' && block?.props?.ordered === true) {
      if (['docx', 'pdf'].includes(format)) {
        supported = false;
        notes.push(`${format.toUpperCase()} uses visible decimal prefixes instead of native numbered-list semantics; item order and wording are preserved.`);
      } else if (format === 'screen') {
        notes.push('Screen uses the active template list renderer; ordered-list semantics require keyboard and screen-reader review.');
      }
    }
    if (block?.type === 'callout' && block?.props?.tone && block.props.tone !== 'note') {
      if (['docx', 'pdf'].includes(format)) {
        supported = false;
        notes.push(`Callout tone “${block.props.tone}” is retained in canonical JSON; ${format.toUpperCase()} uses readable quotation styling without the tone color.`);
      } else if (format === 'screen') {
        notes.push('Screen applies the callout tone class; color, contrast, and template appearance require manual review.');
      }
    }
    const textLook = getTextLookPreset(block?.style?.textLook);
    if (textLook) {
      notes.push(`${textLook.label} look uses ${textLook.fontFamily} at ${textLook.fontSizePt}pt. ${format === 'docx' || format === 'pdf' ? 'Reader font substitution and final pagination require manual review.' : 'Final appearance remains renderer/template dependent.'}`);
    }
    if (block?.type === 'heading') {
      const level = Math.max(1, Math.min(4, Number(block?.props?.level) || 2));
      if (['docx', 'pdf'].includes(format) && ((format === 'docx' && [1, 4].includes(level)) || (format === 'pdf' && level !== 2))) {
        supported = false;
        notes.push(`${format.toUpperCase()} uses a reduced heading-level hierarchy; the heading text and readable emphasis are preserved.`);
      } else if (format === 'screen') {
        notes.push('Screen retains the active template’s heading semantics; the canonical level and actual heading outline require accessibility review.');
      }
    }
    if ((block?.type === 'productionNote' || block?.compatibility?.private) && format !== 'json') {
      supported = false;
      notes.push('Private production content is intentionally excluded from this format and retained only in canonical JSON.');
    }
    if (block?.type === 'diagram' && format === 'screen') {
      supported = false;
      notes.push('Diagram geometry and its text alternative have no active template screen renderer in this phase; canonical JSON and publication fallbacks are retained, but screen display requires template work and manual review.');
    } else if (block?.type === 'diagram' && format !== 'json') {
      const alternative = richHtmlToPlainText(stringifyValue(block?.props?.textAlternative || block?.props?.value || '')).trim();
      if (!alternative) {
        supported = false;
        notes.push(format === 'epub'
          ? 'Diagram geometry and node text are not rendered and no text alternative is set; add one before accessible EPUB export.'
          : 'Diagram geometry and node text are not rendered; without a text alternative, this format can emit only a generic illustration placeholder.');
      } else {
        notes.push('Diagram geometry is not rendered; the authored text alternative or readable node text is emitted as figure caption text.');
      }
    }
    const unresolvedPublicationLink = linkHrefs.some((href) => Boolean(sanitizeLinkHref(href)) && !isStandalonePublicationHref(href));
    const unsafePublicationLink = linkHrefs.some((href) => !sanitizeLinkHref(href));
    if (['docx', 'pdf', 'epub'].includes(format) && unresolvedPublicationLink) {
      supported = false;
      notes.push('Relative, query, fragment, and root-relative links remain readable text in this publication format; internal cross-references and unresolved destinations are outside the approved phase.');
    }
    if (['docx', 'pdf', 'epub'].includes(format) && unsafePublicationLink) {
      supported = false;
      notes.push('Unsafe link destinations are removed in this publication format; the original readable text is preserved.');
    }
    if (['superscript', 'subscript'].some((mark) => marks.has(mark)) && format === 'pdf') {
      supported = false;
      notes.push('Script formatting is omitted in PDF; all text remains readable.');
    }
    if (marks.has('highlight') && format === 'pdf') {
      supported = false;
      notes.push('Highlight is omitted in PDF; all text remains readable.');
    }
    if (block?.type === 'table' && format === 'pdf') notes.push('PDF uses readable visual rows and text; tagged-table semantics are not verified.');
    if (block?.type === 'table' && format === 'docx') notes.push('DOCX emits a real table with a repeating header row; the summary is printed as readable text.');
    if (block?.type === 'figure' && format !== 'json' && figures.some((figure) => figure.src && !richHtmlToPlainText(figure.alt).trim())) {
      supported = false;
      notes.push('This figure needs alternative text before saving for accessible export.');
    }
    if (block?.type === 'figure' && format === 'pdf') notes.push('PDF does not tag image alt text; alt/caption and rights are printed as adjacent readable text.');
    if (block?.type === 'figure' && format === 'docx') notes.push('DOCX embeds supported image alt text and prints caption/rights; unsupported sources use visible fallback text.');
    if (block?.type === 'figure' && format === 'epub') notes.push('EPUB emits figure, img alt, figcaption, and rights for embeddable images; other sources use visible fallback text.');
    if (block?.type === 'figure' && format === 'screen') notes.push('Screen uses the saved src and alt text; caption, rights, crop appearance, and contrast remain template-dependent and require visual review.');
    if (block?.type === 'figure' && ['docx', 'pdf', 'epub'].includes(format) && figures.some((figure) => figure.src)) {
      const supportedTypes = format === 'docx'
        ? ['image/jpeg', 'image/png', 'image/gif', 'image/bmp']
        : format === 'pdf'
          ? ['image/jpeg', 'image/png']
          : format === 'epub'
            ? ['image/jpeg', 'image/png', 'image/gif']
            : null;
      const unsupported = figures.filter((figure) => {
        const src = String(figure.src || '');
        const mime = src.match(/^data:([^;,]+)/i)?.[1]?.toLowerCase()
          || src.match(/\.([a-z0-9]+)(?:[?#]|$)/i)?.[1]?.toLowerCase();
        const normalizedMime = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp' }[mime] || mime;
        return supportedTypes && normalizedMime && !supportedTypes.includes(normalizedMime);
      });
      if (unsupported.length > 0) {
        supported = false;
        notes.push(`${format.toUpperCase()} does not embed the indicated image format in this export path; visible not-embedded, alternative-text, caption, and rights fallbacks are used.`);
      } else {
        notes.push('If an image source cannot be resolved, exports retain a visible not-embedded notice with available alternative text, caption, and rights.');
      }
    }
    if (block?.type === 'figure' && figures.some((figure) => figure.crop)) {
      notes.push('Crop metadata is preserved. Preview/export renderers use the figure’s saved src; the browser crop workflow stores a cropped rendition, while imported crop-only metadata does not re-render pixels.');
    }
    return {
      format,
      status: !supported ? 'fallback' : notes.length ? 'partial' : 'supported',
      message: !supported
        ? `${notes.join(' ') || 'Readable legacy fallback is used.'}`.trim()
        : notes.join(' ') || (format === 'json' ? 'Canonical properties and unknown fields are preserved.' : 'Supported by the automated renderer path.')
    };
  });
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stringifyValue(value) {
  if (Array.isArray(value)) return value.map(stringifyValue).filter(Boolean).join('\n');
  if (isObject(value)) return Object.values(value).map(stringifyValue).filter(Boolean).join(' ');
  return value === null || value === undefined ? '' : String(value);
}

function inlineFragment(value) {
  return richHtmlToInlineFragment(stringifyValue(value));
}

function semanticListItems(value) {
  if (Array.isArray(value)) return value;
  const sanitized = normalizeRichHtml(stringifyValue(value));
  const existingItems = [...sanitized.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((match) => match[1]);
  if (existingItems.length > 0) return existingItems;
  const blocks = [...sanitized.matchAll(/<(p|div|h[1-4]|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((match) => match[2]);
  const sourceItems = blocks.length > 0 ? blocks : [sanitized.replace(/<\/?(?:ul|ol)\b[^>]*>/gi, '')];
  // Legacy recipe/sidebar fields often store paragraphs or line breaks rather
  // than li elements. Split those readable boundaries without dropping marks.
  return sourceItems.flatMap((item) => String(item).split(/<br\s*\/?\s*>|\r?\n/i))
    .map((item) => item.trim())
    .filter((item) => richHtmlToPlainText(item).trim());
}

function semanticAttributes(block, includeMeta = true) {
  const style = normalizeBlockStyle(block.style);
  const css = blockStyleToCss(style);
  const tone = block.type === 'callout' && ['note', 'tip', 'warning'].includes(block.props?.tone)
    ? `callout-tone-${block.props.tone}`
    : '';
  const look = getTextLookPreset(style.textLook);
  const semanticClasses = [
    style.dropCap === true ? 'semantic-drop-cap' : '',
    style.textArt === true ? 'semantic-text-art' : '',
    look ? `text-look-${look.id}` : '',
    tone
  ].filter(Boolean).join(' ');
  const meta = includeMeta
    ? ` data-block-id="${escapeHtml(block.id)}" data-block-field="${escapeHtml(blockField(block))}"${look ? ` data-text-look="${look.id}"` : ''}${style.keepWithNext === true ? ' data-keep-with-next="true"' : ''}${semanticClasses ? ` class="${semanticClasses}"` : ''}`
    : '';
  return { meta, css };
}

function openingTag(tag, block, includeMeta) {
  const name = tag.match(/^<\s*([a-z0-9]+)/i)?.[1] || 'p';
  const existingStyle = tag.match(/\sstyle\s*=\s*(["'])(.*?)\1/i);
  const { meta, css } = semanticAttributes(block, includeMeta);
  const combined = [existingStyle?.[2] || '', css].filter(Boolean).join(';');
  const withoutStyle = tag.replace(/\sstyle\s*=\s*(["'])(.*?)\1/i, '');
  return withoutStyle.replace(/>$/, `${meta}${combined ? ` style="${escapeHtml(combined)}"` : ''}>`).replace(/^<\s*[a-z0-9]+/i, `<${name}`);
}

function renderTextBlock(block, defaultTag = 'p') {
  const value = block.props?.value ?? block.props?.text ?? block.props?.items ?? '';
  const look = getTextLookPreset(block.style?.textLook);
  if (look && look.id !== 'body') {
    const tag = getTextLookTag(look.id, defaultTag);
    const { meta, css } = semanticAttributes(block);
    return `<${tag}${meta}${css ? ` style="${escapeHtml(css)}"` : ''}>${inlineFragment(value)}</${tag}>`;
  }
  const sanitized = normalizeRichHtml(stringifyValue(value));
  if (!/<(p|div|h[1-4]|blockquote|ul|ol)\b/i.test(sanitized)) {
    const { meta, css } = semanticAttributes(block);
    return `<${defaultTag}${meta}${css ? ` style="${escapeHtml(css)}"` : ''}>${sanitized}</${defaultTag}>`;
  }
  let first = true;
  return sanitized.replace(/<(p|div|h[1-4]|blockquote|ul|ol)\b[^>]*>/gi, (tag) => {
    const result = openingTag(tag, block, first);
    first = false;
    return result;
  });
}

function renderTable(block) {
  const table = getTableFromBlock(block);
  const { meta, css } = semanticAttributes(block);
  const summaryId = table.summary ? `summary-${String(block.id).replace(/[^a-zA-Z0-9_-]/g, '-')}` : '';
  const headers = table.headers.length
    ? `<thead><tr>${table.headers.map((cell) => `<th scope="col">${escapeHtml(cell)}</th>`).join('')}</tr></thead>`
    : '';
  const rows = table.rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('');
  return `${table.summary ? `<p id="${escapeHtml(summaryId)}" class="table-summary">${escapeHtml(table.summary)}</p>` : ''}<table${meta}${summaryId ? ` aria-describedby="${escapeHtml(summaryId)}"` : ''}${css ? ` style="${escapeHtml(css)}"` : ''}>${table.caption ? `<caption>${escapeHtml(table.caption)}</caption>` : ''}${headers}<tbody>${rows}</tbody></table>`;
}

export function canonicalBlocksToSemanticHtml(blocks = []) {
  const contentFields = new Set(blocks.filter(hasBlockContent).map(blockField).filter(Boolean));
  return blocks.map((block) => {
    if (block.compatibility?.private || block.type === 'productionNote' || block.type === 'figure') return '';
    const alias = block.compatibility?.aliasOf;
    if (alias && contentFields.has(alias)) return '';
    if (!hasBlockContent(block)) return '';
    if (block.type === 'table') return renderTable(block);
    if (block.type === 'heading') {
      const lookTag = getTextLookTag(block.style?.textLook, '');
      const level = /^h[1-4]$/.test(lookTag)
        ? Number(lookTag.slice(1))
        : Math.max(1, Math.min(4, Number(block.props?.level) || 2));
      const { meta, css } = semanticAttributes(block);
      return `<h${level}${meta}${css ? ` style="${escapeHtml(css)}"` : ''}>${inlineFragment(block.props?.value ?? block.props?.text)}</h${level}>`;
    }
    if (block.type === 'quote') {
      const { meta, css } = semanticAttributes(block);
      const attribution = String(block.props?.attribution || '').trim();
      const attributionHtml = attribution
        ? `<br /><span class="quote-attribution">— ${escapeHtml(attribution)}</span>`
        : '';
      return `<blockquote${meta}${css ? ` style="${escapeHtml(css)}"` : ''}>${inlineFragment(block.props?.value ?? block.props?.text)}${attributionHtml}</blockquote>`;
    }
    if (block.type === 'callout') {
      const { meta, css } = semanticAttributes(block);
      const title = block.props?.title ? `<strong>${escapeHtml(block.props.title)}</strong><br />` : '';
      return `<blockquote${meta} data-block-type="callout"${css ? ` style="${escapeHtml(css)}"` : ''}>${title}${inlineFragment(block.props?.value ?? block.props?.text)}</blockquote>`;
    }
    if (block.type === 'list') {
      const value = block.props?.value ?? block.props?.items ?? [];
      const items = semanticListItems(value);
      if (items.length === 0) return '';
      const ordered = Boolean(block.props?.ordered);
      const tag = ordered ? 'ol' : 'ul';
      const { meta, css } = semanticAttributes(block);
      return `<${tag}${meta}${css ? ` style="${escapeHtml(css)}"` : ''}>${items.map((item) => `<li>${inlineFragment(item)}</li>`).join('')}</${tag}>`;
    }
    if (block.type === 'diagram') {
      const { meta, css } = semanticAttributes(block);
      return `<figure${meta} data-block-type="diagram"${css ? ` style="${escapeHtml(css)}"` : ''}><figcaption>${inlineFragment(block.props?.textAlternative || block.props?.value)}</figcaption></figure>`;
    }
    if (block.type === 'sceneBreak') {
      const { meta, css } = semanticAttributes(block);
      return `<p${meta} role="separator"${css ? ` style="${escapeHtml(css)}"` : ''}>${escapeHtml(block.props?.text || '* * *')}</p>`;
    }
    return renderTextBlock(block);
  }).filter(Boolean).join('\n');
}

export function canonicalPageToSemanticHtml(page) {
  return canonicalBlocksToSemanticHtml(page?.blocks || []);
}

export function semanticStyleKeys(style) {
  return BLOCK_STYLE_FIELDS.filter((key) => hasOwn(style || {}, key));
}
