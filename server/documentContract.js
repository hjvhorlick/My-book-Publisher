const crypto = require('node:crypto');
const {
  model: canonicalModel,
  canonicalForChapter,
  chapterFromRow
} = require('./canonicalDocument');

const DOCUMENT_SCHEMA_VERSION = 1;
const CHAPTER_DESIGN_SNAPSHOT_KIND = 'folio-quill.chapter-design';
const SUPPORTED_BLOCK_TYPES = new Set([
  'heading', 'paragraph', 'list', 'quote', 'figure', 'table', 'callout',
  'sceneBreak', 'footnoteReference', 'footnoteDefinition', 'diagram'
]);
const BLOCKED_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseObject(value, fallback = {}) {
  if (isPlainObject(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return fallback;
  try {
    const parsed = JSON.parse(value);
    return isPlainObject(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function parseObjectDetailed(value, fallback = {}) {
  if (isPlainObject(value)) return { value, error: null };
  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
    return { value: fallback, error: null };
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (isPlainObject(parsed)) return { value: parsed, error: null };
      return { value: fallback, error: 'Stored JSON must contain an object.' };
    } catch {
      return { value: fallback, error: 'Stored JSON is malformed.' };
    }
  }
  return { value: fallback, error: 'Stored value must be an object or JSON object string.' };
}

function cloneJsonValue(value) {
  if (Array.isArray(value)) return value.map(cloneJsonValue);
  if (isPlainObject(value)) {
    const clone = {};
    for (const [key, child] of Object.entries(value)) {
      if (!BLOCKED_KEYS.has(key)) clone[key] = cloneJsonValue(child);
    }
    return clone;
  }
  return value;
}

/**
 * Merge legacy structured-data patches without discarding unknown keys.
 * Objects merge recursively; arrays and scalar values are explicit replacements.
 */
function mergeStructuredData(current, patch) {
  if (patch === undefined) return cloneJsonValue(current);
  if (!isPlainObject(current) || !isPlainObject(patch)) return cloneJsonValue(patch);
  const result = cloneJsonValue(current);
  for (const [key, value] of Object.entries(patch)) {
    if (BLOCKED_KEYS.has(key)) continue;
    result[key] = isPlainObject(result[key]) && isPlainObject(value)
      ? mergeStructuredData(result[key], value)
      : cloneJsonValue(value);
  }
  return result;
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (isPlainObject(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

function hashChapterDesign(chapter) {
  return crypto.createHash('sha256').update(stableStringify(chapter)).digest('hex');
}

function validateDocumentContract(document) {
  const errors = [];
  const warnings = [];
  const error = (path, message) => errors.push({ path, message });
  const warn = (path, message) => warnings.push({ path, message });

  if (!isPlainObject(document)) {
    return { valid: false, errors: [{ path: '$', message: 'Document must be an object.' }], warnings };
  }
  if (document.schemaVersion !== DOCUMENT_SCHEMA_VERSION) {
    error('$.schemaVersion', `Expected schemaVersion ${DOCUMENT_SCHEMA_VERSION}.`);
  }
  if (!isPlainObject(document.project) || !String(document.project.id || '').trim()) {
    error('$.project.id', 'A stable project ID is required.');
  }
  if (!Array.isArray(document.chapters)) error('$.chapters', 'Chapters must be an array.');
  if (!Array.isArray(document.assets)) error('$.assets', 'Assets must be an array.');
  if (document.notesAndReferences !== undefined && !Array.isArray(document.notesAndReferences)) {
    error('$.notesAndReferences', 'Notes and references must be an array.');
  }
  if (errors.length > 0) return { valid: false, errors, warnings };

  const assetIds = new Set();
  document.assets.forEach((asset, assetIndex) => {
    const path = `$.assets[${assetIndex}]`;
    if (!isPlainObject(asset) || !String(asset.id || '').trim()) {
      error(`${path}.id`, 'Every asset requires a stable ID.');
      return;
    }
    if (assetIds.has(asset.id)) error(`${path}.id`, `Duplicate asset ID: ${asset.id}.`);
    assetIds.add(asset.id);
    if (asset.renditions !== undefined && !Array.isArray(asset.renditions)) {
      error(`${path}.renditions`, 'Asset renditions must be an array.');
    }
  });

  const chapterIds = new Set();
  const pageIds = new Set();
  const blockIds = new Set();
  const inlineIds = new Set();

  document.chapters.forEach((chapter, chapterIndex) => {
    const chapterPath = `$.chapters[${chapterIndex}]`;
    if (!isPlainObject(chapter) || !String(chapter.id || '').trim()) {
      error(`${chapterPath}.id`, 'Every chapter requires a stable ID.');
      return;
    }
    if (chapterIds.has(chapter.id)) error(`${chapterPath}.id`, `Duplicate chapter ID: ${chapter.id}.`);
    chapterIds.add(chapter.id);
    if (!Array.isArray(chapter.pages)) {
      error(`${chapterPath}.pages`, 'Chapter pages must be an array.');
      return;
    }

    chapter.pages.forEach((page, pageIndex) => {
      const pagePath = `${chapterPath}.pages[${pageIndex}]`;
      if (!isPlainObject(page) || !String(page.id || '').trim()) {
        error(`${pagePath}.id`, 'Every page requires a stable ID.');
        return;
      }
      if (pageIds.has(page.id)) error(`${pagePath}.id`, `Duplicate page ID: ${page.id}.`);
      pageIds.add(page.id);
      if (!String(page.layoutId || '').trim()) error(`${pagePath}.layoutId`, 'A page layout ID is required.');
      if (page.pageStyle !== undefined && !isPlainObject(page.pageStyle)) {
        error(`${pagePath}.pageStyle`, 'Page style must be an object.');
      }
      if (!Array.isArray(page.blocks)) {
        error(`${pagePath}.blocks`, 'Page blocks must be an array.');
        return;
      }

      page.blocks.forEach((block, blockIndex) => {
        const blockPath = `${pagePath}.blocks[${blockIndex}]`;
        if (!isPlainObject(block) || !String(block.id || '').trim()) {
          error(`${blockPath}.id`, 'Every block requires a stable ID.');
          return;
        }
        if (blockIds.has(block.id)) error(`${blockPath}.id`, `Duplicate block ID: ${block.id}.`);
        blockIds.add(block.id);
        if (!String(block.type || '').trim()) {
          error(`${blockPath}.type`, 'A block type is required.');
        } else if (!SUPPORTED_BLOCK_TYPES.has(block.type)) {
          warn(`${blockPath}.type`, `Block type ${block.type} is preserved but not supported by schema v${DOCUMENT_SCHEMA_VERSION}.`);
        }
        if (block.props !== undefined && !isPlainObject(block.props)) error(`${blockPath}.props`, 'Block props must be an object.');
        if (block.style !== undefined && !isPlainObject(block.style)) error(`${blockPath}.style`, 'Block style must be an object.');
        if (block.assetRefs !== undefined && !Array.isArray(block.assetRefs)) {
          error(`${blockPath}.assetRefs`, 'Block asset references must be an array.');
        } else {
          for (const assetRef of block.assetRefs || []) {
            if (!assetIds.has(assetRef)) error(`${blockPath}.assetRefs`, `Unknown asset reference: ${assetRef}.`);
          }
        }
        if (block.children !== undefined && !Array.isArray(block.children)) {
          error(`${blockPath}.children`, 'Block children must be an array.');
          return;
        }
        for (const [inlineIndex, inline] of (block.children || []).entries()) {
          const inlinePath = `${blockPath}.children[${inlineIndex}]`;
          if (!isPlainObject(inline) || !String(inline.id || '').trim()) {
            error(`${inlinePath}.id`, 'Every inline node requires a stable ID.');
            continue;
          }
          if (inlineIds.has(inline.id)) error(`${inlinePath}.id`, `Duplicate inline ID: ${inline.id}.`);
          inlineIds.add(inline.id);
          if (!String(inline.type || '').trim()) error(`${inlinePath}.type`, 'An inline node type is required.');
          if (inline.type === 'text' && typeof inline.text !== 'string') error(`${inlinePath}.text`, 'Text nodes require string text.');
          if (inline.marks !== undefined && !Array.isArray(inline.marks)) error(`${inlinePath}.marks`, 'Inline marks must be an array.');
        }
      });
    });
  });

  return { valid: errors.length === 0, errors, warnings };
}

function snapshotObject(value, field, chapter, legacyJsonErrors) {
  const parsed = parseObjectDetailed(value, {});
  if (!parsed.error) return parsed.value;
  let raw = '';
  try {
    raw = typeof value === 'string' ? value : JSON.stringify(value);
  } catch {
    raw = String(value || '');
  }
  const rawField = `${field}Raw`;
  chapter[rawField] = raw;
  legacyJsonErrors.push({ field, message: parsed.error });
  return {};
}

function createChapterDesignSnapshot(row, { assetRefs = [] } = {}) {
  if (!isPlainObject(row) || !String(row.id || '').trim() || !String(row.project_id || '').trim()) {
    throw new Error('A persisted chapter row is required to create a design snapshot.');
  }
  const legacyJsonErrors = [];
  const chapter = {
    id: row.id,
    projectId: row.project_id,
    stageKey: row.stage_key || '',
    title: row.title || '',
    subtitle: row.subtitle || '',
    sectionType: row.section_type || 'chapter',
    layoutId: row.layout_id || 'longform-chapter',
    structuredData: {},
    orderIndex: Number(row.order_index || 0),
    contentHtml: row.content_html ?? row.contentHtml ?? '',
    synopsis: row.synopsis || '',
    wordCount: Number(row.word_count ?? row.wordCount ?? 0),
    targetWords: Number(row.target_words ?? row.targetWords ?? 2500),
    status: row.status || 'drafting',
    isOptional: Boolean(row.is_optional ?? row.isOptional),
    guidance: {},
    style: {},
    version: Number(row.version || 1),
    createdAt: row.created_at || row.createdAt || null,
    updatedAt: row.updated_at || row.updatedAt || null
  };
  chapter.structuredData = snapshotObject(
    row.structured_data_json ?? row.structuredData,
    'structuredData',
    chapter,
    legacyJsonErrors
  );
  chapter.guidance = snapshotObject(
    row.guidance_json ?? row.guidance,
    'guidance',
    chapter,
    legacyJsonErrors
  );
  chapter.style = snapshotObject(
    row.style_json ?? row.style,
    'style',
    chapter,
    legacyJsonErrors
  );
  if (row.canonical_data_json) {
    chapter.canonicalData = snapshotObject(
      row.canonical_data_json,
      'canonicalData',
      chapter,
      legacyJsonErrors
    );
  } else if (legacyJsonErrors.length === 0) {
    // Older rows receive a canonical projection in their next complete
    // snapshot without rewriting the legacy row during a read/version operation.
    try {
      chapter.canonicalData = canonicalForChapter(chapterFromRow({
        ...row,
        structuredData: chapter.structuredData,
        guidance: chapter.guidance,
        contentHtml: chapter.contentHtml,
        projectId: chapter.projectId,
        sectionType: chapter.sectionType,
        layoutId: chapter.layoutId
      }));
    } catch (error) {
      chapter.canonicalDataRaw = String(row.canonical_data_json || '');
      legacyJsonErrors.push({ field: 'canonicalData', message: error.message });
    }
  }
  if (legacyJsonErrors.length > 0) chapter.legacyJsonErrors = legacyJsonErrors;
  return {
    schemaVersion: DOCUMENT_SCHEMA_VERSION,
    kind: CHAPTER_DESIGN_SNAPSHOT_KIND,
    chapter,
    assetRefs: [...new Set(assetRefs.map(String).filter(Boolean))].sort(),
    contentHash: hashChapterDesign(chapter)
  };
}

function validateChapterDesignSnapshot(snapshot) {
  const errors = [];
  if (!isPlainObject(snapshot)) return { valid: false, errors: ['Snapshot must be an object.'] };
  if (snapshot.schemaVersion !== DOCUMENT_SCHEMA_VERSION) errors.push('Unsupported snapshot schema version.');
  if (snapshot.kind !== CHAPTER_DESIGN_SNAPSHOT_KIND) errors.push('Unsupported snapshot kind.');
  if (!isPlainObject(snapshot.chapter)) errors.push('Snapshot chapter must be an object.');
  if (!Array.isArray(snapshot.assetRefs)) errors.push('Snapshot assetRefs must be an array.');
  if (errors.length > 0) return { valid: false, errors };

  const { chapter } = snapshot;
  if (!String(chapter.id || '').trim() || !String(chapter.projectId || '').trim()) errors.push('Snapshot chapter identity is incomplete.');
  if (!isPlainObject(chapter.structuredData)) errors.push('Snapshot structuredData must be an object.');
  if (!isPlainObject(chapter.guidance)) errors.push('Snapshot guidance must be an object.');
  if (!isPlainObject(chapter.style)) errors.push('Snapshot style must be an object.');
  if (chapter.legacyJsonErrors !== undefined) {
    if (!Array.isArray(chapter.legacyJsonErrors)) {
      errors.push('Snapshot legacyJsonErrors must be an array.');
    } else if (chapter.legacyJsonErrors.length > 0) {
      errors.push('Snapshot preserves malformed legacy JSON and is not a complete restore point.');
    }
  }
  if (chapter.canonicalData !== undefined) {
    const canonicalValidation = canonicalModel.validateCanonicalChapter(chapter.canonicalData);
    if (!canonicalValidation.valid) {
      errors.push(`Snapshot canonical data is invalid: ${canonicalValidation.errors.join(' ')}`);
    }
    if (String(chapter.canonicalData?.id || '') !== String(chapter.id || '')) {
      errors.push('Snapshot canonical chapter identity does not match its legacy chapter.');
    }
  }
  for (const rawField of ['structuredDataRaw', 'guidanceRaw', 'styleRaw', 'canonicalDataRaw']) {
    if (chapter[rawField] !== undefined && typeof chapter[rawField] !== 'string') {
      errors.push(`Snapshot ${rawField} must preserve the legacy payload as a string.`);
    }
  }
  if (chapter.structuredData?.pages !== undefined && !Array.isArray(chapter.structuredData.pages)) {
    errors.push('Snapshot structuredData.pages must be an array.');
  }
  const pageIds = new Set();
  for (const page of chapter.structuredData?.pages || []) {
    if (!page || !String(page.id || '').trim()) errors.push('Every snapshotted page requires an ID.');
    else if (pageIds.has(page.id)) errors.push(`Duplicate snapshotted page ID: ${page.id}.`);
    else pageIds.add(page.id);
  }
  const expectedHash = hashChapterDesign(chapter);
  if (snapshot.contentHash !== expectedHash) errors.push('Snapshot content hash does not match its chapter design.');
  return { valid: errors.length === 0, errors };
}

function applyChapterDesignSnapshot(snapshot, currentRow) {
  const validation = validateChapterDesignSnapshot(snapshot);
  if (!validation.valid) {
    const error = new Error(`Invalid chapter design snapshot: ${validation.errors.join(' ')}`);
    error.code = 'INVALID_DESIGN_SNAPSHOT';
    throw error;
  }
  if (!isPlainObject(currentRow) || currentRow.id !== snapshot.chapter.id || currentRow.project_id !== snapshot.chapter.projectId) {
    const error = new Error('Snapshot identity does not match the chapter being restored.');
    error.code = 'SNAPSHOT_IDENTITY_MISMATCH';
    throw error;
  }

  const { chapter } = snapshot;
  const restored = {
    ...currentRow,
    stage_key: chapter.stageKey || '',
    title: chapter.title || '',
    subtitle: chapter.subtitle || '',
    section_type: chapter.sectionType || 'chapter',
    layout_id: chapter.layoutId || 'longform-chapter',
    structured_data_json: JSON.stringify(chapter.structuredData || {}),
    canonical_data_json: chapter.canonicalData ? JSON.stringify(chapter.canonicalData) : null,
    content_html: chapter.contentHtml || '',
    synopsis: chapter.synopsis || '',
    word_count: Number(chapter.wordCount || 0),
    target_words: Number(chapter.targetWords || 2500),
    status: chapter.status || 'drafting',
    is_optional: chapter.isOptional ? 1 : 0,
    guidance_json: JSON.stringify(chapter.guidance || {}),
    // Identity, order, creation time, and the new revision remain current.
    id: currentRow.id,
    project_id: currentRow.project_id,
    order_index: currentRow.order_index,
    created_at: currentRow.created_at,
    version: currentRow.version,
    updated_at: currentRow.updated_at
  };
  if (Object.prototype.hasOwnProperty.call(currentRow, 'style_json') || Object.keys(chapter.style || {}).length > 0) {
    restored.style_json = JSON.stringify(chapter.style || {});
  }
  return restored;
}

module.exports = {
  DOCUMENT_SCHEMA_VERSION,
  CHAPTER_DESIGN_SNAPSHOT_KIND,
  SUPPORTED_BLOCK_TYPES,
  isPlainObject,
  parseObject,
  parseObjectDetailed,
  mergeStructuredData,
  stableStringify,
  validateDocumentContract,
  createChapterDesignSnapshot,
  validateChapterDesignSnapshot,
  applyChapterDesignSnapshot
};
