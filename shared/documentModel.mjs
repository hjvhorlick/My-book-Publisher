import { normalizeRichHtml, richHtmlToPlainText } from './richText.mjs';
import { deriveLegacyContentHtml } from './legacyContent.mjs';
import { fingerprint, stableId, stableStringify } from './modelIdentity.mjs';
import { htmlToInlineNodes, inlineNodesToHtml, textValueForInline } from './inlineModel.mjs';
import {
  canonicalPageHasSemanticBlocks,
  canonicalPageToSemanticHtml
} from './semanticFormatting.mjs';
import {
  BLOCK_SCHEMA_VERSION,
  categoryForSection,
  getCategoryBlockDescriptors,
  validateBlock
} from './blockRegistry.mjs';

export const CANONICAL_SCHEMA_VERSION = 2;
export const CANONICAL_CHAPTER_KIND = 'folio-quill.canonical-chapter';
export const CANONICAL_COLUMN = 'canonical_data_json';

export { fingerprint, stableId, stableStringify, htmlToInlineNodes, inlineNodesToHtml };

const BLOCKED_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);

export function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function cloneJson(value) {
  if (Array.isArray(value)) return value.map(cloneJson);
  if (isObject(value)) {
    const result = {};
    for (const [key, child] of Object.entries(value)) {
      if (!BLOCKED_KEYS.has(key)) result[key] = cloneJson(child);
    }
    return result;
  }
  return value;
}

export function deepEqual(left, right) {
  return stableStringify(left) === stableStringify(right);
}

function legacyFingerprint(value) {
  const source = cloneJson(value || {});
  delete source.canonicalData;
  delete source.canonical_data_json;
  return fingerprint(source);
}

function canonicalSemanticFingerprint(value) {
  const semantic = cloneJson(value || {});
  delete semantic.compatibility;
  return fingerprint(semantic);
}

const FORMAT_ONLY_PROPS = new Set([
  'semanticFormatVersion', 'assetId', 'src', 'alt', 'caption', 'crop', 'focal', 'rights'
]);

function canonicalLegacyContentFingerprint(value, { includeStyle = false } = {}) {
  const semantic = cloneJson(value || {});
  delete semantic.compatibility;
  for (const page of semantic.pages || []) {
    const hasBlockPayload = (page.blocks || []).some((block) => (
      block.compatibility?.present !== false
      || block.props?.value !== undefined
      || block.props?.text !== undefined
      || block.props?.items !== undefined
      || (block.children || []).some((node) => String(node?.text || '').trim())
    ));
    if (hasBlockPayload) {
      // Block values are authoritative. Derived HTML contains block styles and
      // semantic attributes, so hashing it as content would report a style-only
      // edit as a wording change. HTML-only pages retain their raw fallback.
      delete page.contentHtml;
      delete page.compatibility?.contentHtml;
      if (page.compatibility?.legacyPage) delete page.compatibility.legacyPage.contentHtml;
    }
    delete page.compatibility?.dataHash;
    delete page.compatibility?.dirty;
    for (const block of page.blocks || []) {
      if (!includeStyle) delete block.style;
      for (const key of FORMAT_ONLY_PROPS) delete block.props?.[key];
      delete block.compatibility?.appliedValue;
    }
  }
  return fingerprint(semantic);
}

export function mergeLegacyData(current, patch) {
  if (patch === undefined) return cloneJson(current);
  if (!isObject(current) || !isObject(patch)) return cloneJson(patch);
  const result = cloneJson(current);
  for (const [key, value] of Object.entries(patch)) {
    if (BLOCKED_KEYS.has(key)) continue;
    result[key] = isObject(result[key]) && isObject(value)
      ? mergeLegacyData(result[key], value)
      : cloneJson(value);
  }
  return result;
}

export function mergeLegacyChapterPatch(chapter, patch = {}) {
  const result = { ...cloneJson(chapter || {}), ...cloneJson(patch) };
  if (hasOwn(patch, 'structuredData')) {
    result.structuredData = mergeLegacyData(chapter?.structuredData || {}, patch.structuredData);
  }
  if (hasOwn(patch, 'guidance')) {
    result.guidance = mergeLegacyData(chapter?.guidance || {}, patch.guidance);
  }
  return result;
}

function structuredValue(chapter) {
  const value = chapter?.structuredData ?? chapter?.structured_data_json ?? {};
  if (isObject(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return isObject(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function contentValue(chapter) {
  return chapter?.contentHtml ?? chapter?.content_html ?? '';
}

function withoutPages(value) {
  const result = { ...(isObject(value) ? cloneJson(value) : {}) };
  delete result.pages;
  return result;
}

function pageStructuredData(value) {
  return withoutPages(value);
}

/** The same legacy root/page normalization used by the current editor. */
export function normalizeLegacyPages(chapter) {
  if (!chapter) return [];
  const structured = structuredValue(chapter);
  const rootData = withoutPages(structured);
  const persistedPages = structured.pages;
  if (Array.isArray(persistedPages) && persistedPages.length > 0) {
    return persistedPages.map((sourcePage, index) => {
      const source = isObject(sourcePage) ? sourcePage : {};
      const {
        id,
        title,
        subtitle,
        contentHtml,
        structuredData,
        ...legacyPageFields
      } = source;
      return {
        id: id || `${chapter.id || 'chapter'}-page-${index + 1}`,
        title: title || '',
        subtitle: subtitle || '',
        contentHtml: contentHtml || (index === 0 ? contentValue(chapter) || '' : ''),
        structuredData: {
          ...legacyPageFields,
          ...pageStructuredData(structuredData)
        }
      };
    });
  }
  return [{
    id: `${chapter.id || 'chapter'}-page-1`,
    title: '',
    subtitle: '',
    contentHtml: contentValue(chapter) || '',
    structuredData: rootData
  }];
}

export function legacyPageForEditor(chapter, pageIndex = 0) {
  const pages = normalizeLegacyPages(chapter);
  if (!chapter || pages.length === 0) return null;
  const safeIndex = Math.max(0, Math.min(Number(pageIndex) || 0, pages.length - 1));
  const page = pages[safeIndex];
  const rootData = withoutPages(structuredValue(chapter));
  const pageData = safeIndex === 0
    ? { ...rootData, ...page.structuredData }
    : { ...page.structuredData };
  return {
    ...chapter,
    title: safeIndex === 0 ? chapter.title : page.title,
    subtitle: safeIndex === 0 ? (chapter.subtitle || page.subtitle) : page.subtitle,
    contentHtml: page.contentHtml || '',
    structuredData: pageData
  };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function collectAssetRefs(value, refs = new Set()) {
  if (typeof value === 'string') {
    for (const match of value.matchAll(/data-asset-id\s*=\s*["']([^"']+)["']/gi)) refs.add(match[1]);
    return refs;
  }
  if (Array.isArray(value)) {
    value.forEach((child) => collectAssetRefs(child, refs));
    return refs;
  }
  if (isObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (['assetId', 'asset_id', 'sourceAssetId', 'dataAssetId'].includes(key) && typeof child === 'string') refs.add(child);
      else collectAssetRefs(child, refs);
    }
  }
  return refs;
}

function previousBlock(previousCanonical, pageId, field, index) {
  const previousPage = previousCanonical?.pages?.find((page) => page.id === pageId)
    || previousCanonical?.pages?.[index];
  return previousPage?.blocks?.find((block) => block.props?.field === field || block.compatibility?.field === field);
}

function makeBlock({ chapter, page, pageIndex, descriptor, value, present, previousCanonical }) {
  const previous = previousBlock(previousCanonical, page.id, descriptor.field, pageIndex);
  const blockId = previous?.id || stableId('block', chapter.id, page.id, descriptor.field);
  const rawText = textValueForInline(value);
  const children = htmlToInlineNodes(rawText, blockId);
  const definition = descriptor;
  return {
    ...cloneJson(previous || {}),
    id: blockId,
    schemaVersion: BLOCK_SCHEMA_VERSION,
    type: descriptor.type,
    role: descriptor.role,
    parentId: page.id,
    props: {
      ...(definition?.defaultProps || {}),
      ...(cloneJson(previous?.props || {})),
      field: descriptor.field,
      value: cloneJson(value),
      // Raw source is retained for lossless compatibility and format fallback.
      ...(typeof value === 'string' ? { sourceHtml: value } : {})
    },
    style: cloneJson(previous?.style || {}),
    assetRefs: [...collectAssetRefs(value)].sort(),
    children,
    compatibility: {
      ...(cloneJson(previous?.compatibility || {})),
      field: descriptor.field,
      aliasOf: descriptor.aliasOf || null,
      present: Boolean(present),
      appliedValue: cloneJson(value),
      private: Boolean(descriptor.private),
      valueType: descriptor.valueType || null
    }
  };
}

function makeCanonicalPage({ chapter, page, pageIndex, rootData, categoryId, previousCanonical }) {
  const pageData = pageIndex === 0
    ? { ...rootData, ...page.structuredData }
    : { ...page.structuredData };
  const descriptors = getCategoryBlockDescriptors(categoryId);
  const blocks = descriptors.map((descriptor) => makeBlock({
    chapter: { ...chapter, sectionType: chapter.sectionType, categoryId },
    page,
    pageIndex,
    descriptor,
    value: pageData[descriptor.field],
    present: hasOwn(pageData, descriptor.field),
    previousCanonical
  }));
  // Preserve unknown/future blocks from an earlier canonical revision. They are
  // not dropped merely because this version of the registry does not know them.
  const knownFields = new Set(descriptors.map((descriptor) => descriptor.field));
  const previousPage = previousCanonical?.pages?.find((item) => item.id === page.id);
  for (const block of previousPage?.blocks || []) {
    const field = block.props?.field || block.compatibility?.field;
    if (field && !knownFields.has(field)) blocks.push(cloneJson(block));
  }
  return {
    ...cloneJson(previousPage || {}),
    id: page.id,
    title: page.title || '',
    subtitle: page.subtitle || '',
    layoutId: page.layoutId || chapter.layoutId || 'longform-chapter',
    pageStyle: cloneJson(page.pageStyle || previousPage?.pageStyle || {}),
    contentHtml: page.contentHtml || '',
    blocks,
    compatibility: {
      ...(cloneJson(previousPage?.compatibility || {})),
      contentHtml: page.contentHtml || '',
      structuredData: cloneJson(pageData),
      ownStructuredData: cloneJson(page.structuredData),
      sectionType: chapter.sectionType || 'chapter',
      layoutId: page.layoutId || chapter.layoutId || 'longform-chapter',
      dataHash: fingerprint({ categoryId, data: pageData }),
      dirty: false,
      legacyPage: cloneJson(page)
    }
  };
}

/**
 * Project any current/legacy chapter into the versioned semantic representation.
 * The compatibility snapshot is intentional during the strangler phase: it
 * preserves unknown keys and lets older routes round-trip without data loss.
 */
export function legacyChapterToCanonical(chapter, { previousCanonical = null, categoryId = null } = {}) {
  if (!chapter) return null;
  const source = cloneJson(chapter);
  delete source.canonicalData;
  delete source.canonical_data_json;
  const previous = previousCanonical || chapter.canonicalData || null;
  const resolvedCategory = categoryId || categoryForSection(chapter.sectionType || chapter.section_type, chapter.categoryId || 'book');
  const rootData = withoutPages(structuredValue(chapter));
  const pages = normalizeLegacyPages(chapter);
  const canonicalPages = pages.map((page, index) => makeCanonicalPage({
    chapter,
    page,
    pageIndex: index,
    rootData,
    categoryId: resolvedCategory,
    previousCanonical: previous
  }));
  const canonical = {
    ...cloneJson(previous || {}),
    schemaVersion: CANONICAL_SCHEMA_VERSION,
    kind: CANONICAL_CHAPTER_KIND,
    id: chapter.id,
    projectId: chapter.projectId || chapter.project_id || '',
    title: chapter.title || '',
    subtitle: chapter.subtitle || '',
    sectionType: chapter.sectionType || chapter.section_type || 'chapter',
    layoutId: chapter.layoutId || chapter.layout_id || 'longform-chapter',
    status: chapter.status || 'drafting',
    guidance: cloneJson(chapter.guidance || {}),
    style: cloneJson(chapter.style || {}),
    pages: canonicalPages,
    compatibility: {
      ...(cloneJson(previous?.compatibility || {})),
      contentHtml: chapter.contentHtml ?? chapter.content_html ?? '',
      structuredData: cloneJson(rootData),
      legacyChapter: source,
      legacyHash: legacyFingerprint(source),
      categoryId: resolvedCategory,
      dirty: false
    }
  };
  canonical.compatibility.canonicalHash = canonicalSemanticFingerprint(canonical);
  canonical.compatibility.legacyContentHash = canonicalLegacyContentFingerprint(canonical);
  canonical.compatibility.legacyRenderHash = canonicalLegacyContentFingerprint(canonical, { includeStyle: true });
  return canonical;
}

/** Refresh compatibility snapshots without reprojecting authoritative blocks. */
export function synchronizeCanonicalCompatibility(canonical, legacyChapter) {
  if (!canonical || !legacyChapter) return canonical;
  const next = cloneJson(canonical);
  const source = cloneJson(legacyChapter);
  delete source.canonicalData;
  delete source.canonical_data_json;
  const legacyPages = normalizeLegacyPages(legacyChapter);
  const rootData = withoutPages(structuredValue(legacyChapter));
  const categoryId = next.compatibility?.categoryId || categoryForSection(next.sectionType, 'book');
  next.pages = (next.pages || []).map((page, index) => {
    const legacyPage = legacyPages.find((item) => item.id === page.id) || legacyPages[index] || {};
    const ownData = pageStructuredData(legacyPage.structuredData);
    const pageData = index === 0 ? { ...rootData, ...ownData } : ownData;
    return {
      ...page,
      contentHtml: legacyPage.contentHtml || (index === 0 ? legacyChapter.contentHtml || legacyChapter.content_html || '' : ''),
      blocks: (page.blocks || []).map((block) => {
        const field = block.props?.field || block.compatibility?.field;
        if (!field) return block;
        const present = hasOwn(pageData, field);
        return {
          ...block,
          compatibility: {
            ...(block.compatibility || {}),
            present,
            // Reopen projects this snapshot from the same derived page data.
            // Refresh it here so semantic edits do not change hash on reopen.
            appliedValue: cloneJson(pageData[field])
          }
        };
      }),
      compatibility: {
        ...(page.compatibility || {}),
        contentHtml: legacyPage.contentHtml || (index === 0 ? legacyChapter.contentHtml || legacyChapter.content_html || '' : ''),
        structuredData: cloneJson(pageData),
        ownStructuredData: cloneJson(ownData),
        dataHash: fingerprint({ categoryId, data: pageData }),
        dirty: false,
        legacyPage: cloneJson(legacyPage)
      }
    };
  });
  next.compatibility = {
    ...(next.compatibility || {}),
    contentHtml: legacyChapter.contentHtml ?? legacyChapter.content_html ?? '',
    structuredData: cloneJson(rootData),
    legacyChapter: source,
    legacyHash: legacyFingerprint(source),
    categoryId,
    dirty: false
  };
  next.compatibility.canonicalHash = canonicalSemanticFingerprint(next);
  next.compatibility.legacyContentHash = canonicalLegacyContentFingerprint(next);
  next.compatibility.legacyRenderHash = canonicalLegacyContentFingerprint(next, { includeStyle: true });
  return next;
}

function canonicalPageData(page, fallbackData = {}) {
  const hasCompatibilityData = hasOwn(page.compatibility || {}, 'structuredData');
  const data = cloneJson(hasCompatibilityData ? page.compatibility.structuredData : fallbackData);
  for (const block of page.blocks || []) {
    const field = block.props?.field || block.compatibility?.field;
    if (!field) continue;
    const current = block.props?.value;
    const hasAppliedValue = hasOwn(block.compatibility || {}, 'appliedValue');
    const applied = block.compatibility?.appliedValue;
    // Canonical blocks are authoritative. Compatibility data supplies unknown
    // legacy fields, never a stale value for a field represented by a block.
    if (current === undefined) {
      if (hasAppliedValue && applied !== undefined) delete data[field];
      continue;
    }
    data[field] = cloneJson(current);
  }
  return data;
}

function canonicalPageContentHtml(page, categoryId, fallbackData = {}, fallbackHtml = '') {
  if (canonicalPageHasSemanticBlocks(page)) {
    const semanticHtml = canonicalPageToSemanticHtml(page);
    const legacyData = canonicalPageData(page, fallbackData);
    // Figures are rendered by the existing placed-image export pipeline so
    // their crop renditions and asset resolution remain intact.
    return semanticHtml || deriveLegacyContentHtml(categoryId, legacyData);
  }
  const data = canonicalPageData(page, fallbackData);
  const dataHash = fingerprint({ categoryId, data });
  if (page.compatibility?.dataHash && dataHash === page.compatibility.dataHash) {
    return page.compatibility?.contentHtml ?? page.contentHtml ?? '';
  }
  // A pure canonical import may not carry the adapter's hash metadata. Its
  // explicit page HTML is safer than regenerating a different legacy mirror.
  if (!page.compatibility?.dirty && !page.compatibility?.dataHash && page.contentHtml !== undefined) {
    return page.contentHtml;
  }
  if (!page.compatibility?.dataHash && !(page.blocks || []).length) return fallbackHtml;
  return deriveLegacyContentHtml(categoryId, data);
}

function canonicalPageToLegacy(page, categoryId, fallbackPage = {}) {
  const fallbackData = fallbackPage.structuredData || {};
  const data = canonicalPageData(page, fallbackData);
  const contentHtml = canonicalPageContentHtml(page, categoryId, fallbackData, fallbackPage.contentHtml || '');
  return {
    ...cloneJson(page.compatibility?.legacyPage || fallbackPage || {}),
    id: page.id,
    title: page.title ?? fallbackPage.title ?? '',
    subtitle: page.subtitle ?? fallbackPage.subtitle ?? '',
    contentHtml,
    structuredData: data,
    ...(page.pageStyle && Object.keys(page.pageStyle).length > 0 ? { pageStyle: cloneJson(page.pageStyle) } : {})
  };
}

/** Derive a complete legacy chapter from canonical blocks and compatibility data. */
export function canonicalChapterToLegacy(canonical, baseChapter = null) {
  if (!canonical) return null;
  const snapshot = canonical.compatibility?.legacyChapter || baseChapter || {};
  const base = cloneJson(baseChapter || snapshot);
  const categoryId = canonical.compatibility?.categoryId || categoryForSection(canonical.sectionType, 'book');
  const sourceForComparison = baseChapter || snapshot;
  // Reuse the byte-for-byte legacy shape when canonical content is unchanged,
  // or when only presentation/metadata changed and legacy content has a separate
  // fingerprint. Client-supplied dirty flags never authorize this fast path.
  const legacyUnchanged = canonical.compatibility?.legacyHash === legacyFingerprint(sourceForComparison);
  const canonicalUnchanged = canonical.compatibility?.canonicalHash
    && canonical.compatibility.canonicalHash === canonicalSemanticFingerprint(canonical);
  const legacyContentUnchanged = canonical.compatibility?.legacyContentHash
    && canonical.compatibility.legacyContentHash === canonicalLegacyContentFingerprint(canonical);
  const legacyRenderUnchanged = canonical.compatibility?.legacyRenderHash
    && canonical.compatibility.legacyRenderHash === canonicalLegacyContentFingerprint(canonical, { includeStyle: true });
  if (legacyUnchanged && (canonicalUnchanged || (legacyContentUnchanged && legacyRenderUnchanged))) {
    return cloneJson(sourceForComparison);
  }
  const sourcePages = normalizeLegacyPages(snapshot);
  const nextPages = (canonical.pages || []).map((page, index) => canonicalPageToLegacy(
    page,
    categoryId,
    sourcePages[index] || sourcePages[0] || {}
  ));
  if (nextPages.length === 0) nextPages.push(...sourcePages);
  const sourceRoot = withoutPages(structuredValue(snapshot));
  const nextRoot = cloneJson(sourceRoot);
  const sourceFirst = sourcePages[0];
  const nextFirst = nextPages[0];
  if (nextFirst) {
    const firstChanged = !sourceFirst || !deepEqual(
      { contentHtml: sourceFirst.contentHtml, structuredData: sourceFirst.structuredData },
      { contentHtml: nextFirst.contentHtml, structuredData: nextFirst.structuredData }
    );
    if (firstChanged) {
      // Object.assign alone revives an explicitly deleted root field from the
      // old snapshot. Compare against the previous merged first-page data so
      // canonical deletions propagate while unknown retained keys still merge.
      const previousFirstData = canonical.pages?.[0]?.compatibility?.structuredData
        || sourceFirst?.structuredData
        || {};
      for (const key of Object.keys(previousFirstData)) {
        if (!hasOwn(nextFirst.structuredData, key)) delete nextRoot[key];
      }
      Object.assign(nextRoot, cloneJson(nextFirst.structuredData));
    }
    nextRoot.pages = nextPages;
  }
  const result = {
    ...cloneJson(snapshot),
    id: canonical.id || snapshot.id,
    projectId: canonical.projectId || snapshot.projectId || snapshot.project_id,
    title: canonical.title ?? snapshot.title ?? '',
    subtitle: canonical.subtitle ?? snapshot.subtitle ?? '',
    sectionType: canonical.sectionType || snapshot.sectionType || snapshot.section_type,
    layoutId: canonical.layoutId || snapshot.layoutId || snapshot.layout_id,
    status: canonical.status || snapshot.status,
    guidance: cloneJson(canonical.guidance || snapshot.guidance || {}),
    style: cloneJson(canonical.style || snapshot.style || {}),
    structuredData: nextRoot,
    contentHtml: nextFirst && (!sourceFirst || nextFirst.contentHtml !== sourceFirst.contentHtml)
      ? nextFirst.contentHtml
      : snapshot.contentHtml ?? snapshot.content_html ?? canonical.compatibility?.contentHtml ?? ''
  };
  // Keep the caller's identity/revision metadata when a base row was supplied.
  if (baseChapter) {
    for (const key of ['version', 'createdAt', 'updatedAt', 'orderIndex', 'wordCount', 'targetWords', 'isOptional', 'synopsis']) {
      if (hasOwn(baseChapter, key)) result[key] = cloneJson(baseChapter[key]);
    }
  }
  return result;
}

export function canonicalChapterToLegacyPatch(canonical, baseChapter) {
  const next = canonicalChapterToLegacy(canonical, baseChapter);
  if (!next || !baseChapter) return next || {};
  const patch = {};
  for (const key of ['title', 'subtitle', 'sectionType', 'layoutId', 'contentHtml', 'synopsis', 'targetWords', 'status', 'isOptional', 'guidance', 'style']) {
    if (!deepEqual(next[key], baseChapter[key])) patch[key] = cloneJson(next[key]);
  }
  if (!deepEqual(next.structuredData, baseChapter.structuredData)) patch.structuredData = cloneJson(next.structuredData);
  return patch;
}

/** Update a semantic block through the adapter, never by mutating legacy HTML alone. */
export function updateCanonicalBlock(canonical, pageId, blockId, update) {
  if (!canonical) return canonical;
  const next = cloneJson(canonical);
  const page = next.pages?.find((item) => item.id === pageId) || next.pages?.[Number(pageId)];
  const block = page?.blocks?.find((item) => item.id === blockId);
  if (!page || !block) throw new Error('The requested canonical block no longer exists.');
  const patch = typeof update === 'function' ? update(cloneJson(block.props || {}), cloneJson(block)) : update;
  block.props = { ...(block.props || {}), ...(cloneJson(patch) || {}) };
  if (hasOwn(patch || {}, 'value')) {
    block.children = htmlToInlineNodes(textValueForInline(block.props.value), block.id);
    block.assetRefs = [...collectAssetRefs(block.props.value)].sort();
  }
  page.compatibility = { ...(page.compatibility || {}), dataHash: null, dirty: true };
  next.compatibility = { ...(next.compatibility || {}), dirty: true };
  return next;
}

export function updateCanonicalPage(canonical, pageId, update = {}) {
  const next = cloneJson(canonical);
  const page = next.pages?.find((item) => item.id === pageId) || next.pages?.[Number(pageId)];
  if (!page) throw new Error('The requested canonical page no longer exists.');
  for (const key of ['title', 'subtitle', 'layoutId', 'pageStyle']) {
    if (hasOwn(update, key)) page[key] = cloneJson(update[key]);
  }
  page.compatibility = { ...(page.compatibility || {}) };
  if (hasOwn(update, 'contentHtml')) {
    page.contentHtml = String(update.contentHtml || '');
    page.compatibility.contentHtml = page.contentHtml;
  }
  if (hasOwn(update, 'structuredData')) {
    page.compatibility.structuredData = mergeLegacyData(page.compatibility.structuredData || {}, update.structuredData);
    page.compatibility.dataHash = null;
    page.compatibility.dirty = true;
  }
  next.compatibility = { ...(next.compatibility || {}), dirty: true };
  return next;
}

export function validateCanonicalChapter(canonical) {
  const errors = [];
  const warnings = [];
  if (!isObject(canonical)) return { valid: false, errors: ['Canonical chapter must be an object.'], warnings };
  if (canonical.schemaVersion !== CANONICAL_SCHEMA_VERSION) errors.push(`Expected canonical schemaVersion ${CANONICAL_SCHEMA_VERSION}.`);
  if (canonical.kind !== CANONICAL_CHAPTER_KIND) errors.push('Unsupported canonical chapter kind.');
  if (!String(canonical.id || '').trim()) errors.push('Canonical chapter ID is required.');
  if (!Array.isArray(canonical.pages) || canonical.pages.length === 0) errors.push('Canonical chapter requires at least one page.');
  const pageIds = new Set();
  const blockIds = new Set();
  const inlineIds = new Set();
  for (const [pageIndex, page] of (canonical.pages || []).entries()) {
    const path = `$.pages[${pageIndex}]`;
    if (!isObject(page) || !String(page.id || '').trim()) {
      errors.push(`${path}.id is required.`);
      continue;
    }
    if (pageIds.has(page.id)) errors.push(`${path}.id duplicates ${page.id}.`);
    pageIds.add(page.id);
    if (!String(page.layoutId || '').trim()) errors.push(`${path}.layoutId is required.`);
    if (!Array.isArray(page.blocks)) {
      errors.push(`${path}.blocks must be an array.`);
      continue;
    }
    for (const [blockIndex, block] of page.blocks.entries()) {
      const blockPath = `${path}.blocks[${blockIndex}]`;
      const result = validateBlock(block, blockPath);
      errors.push(...result.errors);
      warnings.push(...result.warnings);
      if (block?.id) {
        if (blockIds.has(block.id)) errors.push(`${blockPath}.id duplicates ${block.id}.`);
        blockIds.add(block.id);
      }
      for (const inline of block?.children || []) {
        if (inline?.id) {
          if (inlineIds.has(inline.id)) errors.push(`${blockPath} has duplicate inline ID ${inline.id}.`);
          inlineIds.add(inline.id);
        }
      }
    }
  }
  return { valid: errors.length === 0, errors, warnings };
}

/** Semantic HTML fallback for exporters that do not yet have a native renderer. */
export function canonicalBlocksToHtml(page) {
  return (page?.blocks || []).map((block) => {
    const value = block.props?.value;
    const text = inlineNodesToHtml(block.children || []) || escapeHtml(textValueForInline(value));
    switch (block.type) {
      case 'heading': return `<h${Math.max(1, Math.min(4, Number(block.props?.level) || 2))}>${text}</h${Math.max(1, Math.min(4, Number(block.props?.level) || 2))}>`;
      case 'quote': return `<blockquote>${text}${block.props?.attribution ? `<br /><span class="quote-attribution">— ${escapeHtml(block.props.attribution)}</span>` : ''}</blockquote>`;
      case 'list': {
        const tag = block.props?.ordered ? 'ol' : 'ul';
        return `<${tag}>${String(text).split('\n').filter(Boolean).map((item) => `<li>${item}</li>`).join('')}</${tag}>`;
      }
      case 'callout': {
        const tone = ['note', 'tip', 'warning'].includes(block.props?.tone) ? ` class="callout-tone-${block.props.tone}"` : '';
        return `<aside${tone}>${block.props?.title ? `<strong>${escapeHtml(block.props.title)}</strong>` : ''}${text}</aside>`;
      }
      case 'figure': {
        const figureValue = isObject(value) ? value : {};
        const src = block.props?.src || block.props?.imageUrl || figureValue.imageUrl || figureValue.photoUrl || figureValue.dataUrl || figureValue.fileUrl || figureValue.url || (typeof value === 'string' ? value : '');
        const alt = block.props?.alt || figureValue.alt || figureValue.altText || figureValue.title || '';
        const caption = block.props?.caption || figureValue.caption || figureValue.title || '';
        return `<figure${block.assetRefs?.[0] ? ` data-asset-id="${escapeHtml(block.assetRefs[0])}"` : ''}>${src ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" />` : ''}${caption ? `<figcaption>${normalizeRichHtml(caption)}</figcaption>` : ''}</figure>`;
      }
      case 'table': {
        const headers = Array.isArray(value?.headers) ? value.headers : [];
        const rows = Array.isArray(value?.rows) ? value.rows : [];
        return `<table><caption>${escapeHtml(value?.caption || '')}</caption><thead><tr>${headers.map((cell) => `<th scope="col">${escapeHtml(cell)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${(Array.isArray(row) ? row : [row]).map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      }
      case 'diagram': return `<figure data-block-type="diagram"><figcaption>${escapeHtml(block.props?.textAlternative || richHtmlToPlainText(textValueForInline(value)))}</figcaption></figure>`;
      case 'productionNote': return '';
      case 'sceneBreak': return `<p role="separator">${escapeHtml(block.props?.text || '* * *')}</p>`;
      default: return `<p>${text}</p>`;
    }
  }).filter(Boolean).join('\n');
}

export function canonicalChapterToDocument(canonical, { project = {}, assets = [], notesAndReferences = [] } = {}) {
  return {
    schemaVersion: 1,
    project: { id: project.id || canonical?.projectId || '', metadata: {}, cover: {}, globalStyles: {} },
    chapters: [{
      id: canonical?.id,
      title: canonical?.title || '',
      pages: (canonical?.pages || []).map((page) => ({
        id: page.id,
        title: page.title || '',
        subtitle: page.subtitle || '',
        layoutId: page.layoutId,
        pageStyle: page.pageStyle || {},
        blocks: page.blocks || []
      }))
    }],
    assets: cloneJson(assets),
    notesAndReferences: cloneJson(notesAndReferences)
  };
}
