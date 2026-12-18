const model = require('../shared/documentModel.mjs');

function parseObject(value, fallback = {}) {
  if (model.isObject(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return fallback;
  const parsed = JSON.parse(value);
  if (!model.isObject(parsed)) throw new Error('Expected a JSON object.');
  return parsed;
}

/** Convert either a DB row or an API chapter without discarding unknown keys. */
function chapterFromRow(row) {
  if (!row) return null;
  const chapter = { ...row };
  try {
    chapter.structuredData = parseObject(row.structuredData ?? row.structured_data_json, {});
  } catch (error) {
    const wrapped = new Error('Stored legacy structured JSON is malformed.');
    wrapped.code = 'INVALID_LEGACY_JSON';
    throw wrapped;
  }
  try {
    chapter.guidance = parseObject(row.guidance ?? row.guidance_json, {});
  } catch (error) {
    const wrapped = new Error('Stored legacy guidance JSON is malformed.');
    wrapped.code = 'INVALID_LEGACY_JSON';
    throw wrapped;
  }
  chapter.projectId = row.projectId || row.project_id || '';
  chapter.sectionType = row.sectionType || row.section_type || 'chapter';
  chapter.layoutId = row.layoutId || row.layout_id || 'longform-chapter';
  chapter.contentHtml = row.contentHtml ?? row.content_html ?? '';
  if (row.canonicalData !== undefined) chapter.canonicalData = row.canonicalData;
  else if (row.canonical_data_json) {
    try {
      chapter.canonicalData = parseObject(row.canonical_data_json, null);
    } catch (error) {
      const wrapped = new Error('Stored canonical JSON is malformed.');
      wrapped.code = 'INVALID_CANONICAL_JSON';
      throw wrapped;
    }
  }
  return chapter;
}

function canonicalFromRow(row) {
  const chapter = chapterFromRow(row);
  if (chapter?.canonicalData) {
    const validation = model.validateCanonicalChapter(chapter.canonicalData);
    if (!validation.valid) {
      const error = new Error(`Stored canonical chapter is invalid: ${validation.errors.join(' ')}`);
      error.code = 'INVALID_CANONICAL_JSON';
      error.details = validation.errors;
      throw error;
    }
    return chapter.canonicalData;
  }
  return model.legacyChapterToCanonical(chapter);
}

function canonicalError(code, message, details = undefined, status = 400) {
  const error = new Error(message);
  error.code = code;
  error.details = details;
  error.status = status;
  return error;
}

function validateCanonicalPayload(payload, currentChapter) {
  if (!model.isObject(payload)) {
    throw canonicalError('INVALID_CANONICAL_DOCUMENT', 'canonicalData must be a canonical chapter object.');
  }
  const validation = model.validateCanonicalChapter(payload);
  if (!validation.valid) {
    throw canonicalError(
      'INVALID_CANONICAL_DOCUMENT',
      'The canonical chapter failed validation and was not saved.',
      validation.errors
    );
  }
  if (String(payload.id || '') !== String(currentChapter?.id || '')) {
    throw canonicalError('CANONICAL_IDENTITY_MISMATCH', 'Canonical chapter identity does not match the route.', undefined, 409);
  }
  const currentProjectId = currentChapter?.projectId || currentChapter?.project_id || '';
  if (payload.projectId && String(payload.projectId) !== String(currentProjectId)) {
    throw canonicalError('CANONICAL_IDENTITY_MISMATCH', 'Canonical project identity does not match the route.', undefined, 409);
  }
  const snapshot = payload.compatibility?.legacyChapter;
  if (snapshot && String(snapshot.id || '') !== String(payload.id || '')) {
    throw canonicalError('CANONICAL_IDENTITY_MISMATCH', 'Canonical compatibility snapshot identity does not match the chapter.', undefined, 409);
  }
  return validation;
}

function deriveFromCanonical(payload, currentChapter) {
  validateCanonicalPayload(payload, currentChapter);
  const legacyChapter = model.canonicalChapterToLegacy(payload, currentChapter);
  if (!legacyChapter || String(legacyChapter.id || '') !== String(currentChapter?.id || '')) {
    throw canonicalError('CANONICAL_IDENTITY_MISMATCH', 'Canonical derivation changed chapter identity.', undefined, 409);
  }
  return legacyChapter;
}

function canonicalForChapter(chapter, previousCanonical = null) {
  return model.legacyChapterToCanonical(chapter, { previousCanonical });
}

function serializeCanonical(canonical) {
  const validation = model.validateCanonicalChapter(canonical);
  if (!validation.valid) {
    throw canonicalError('INVALID_CANONICAL_DOCUMENT', 'Refusing to persist an invalid canonical chapter.', validation.errors, 500);
  }
  return JSON.stringify(canonical);
}

function syncCanonicalRow(row, previousCanonical = undefined) {
  const chapter = chapterFromRow(row);
  const previous = previousCanonical === undefined ? (chapter.canonicalData || null) : previousCanonical;
  const canonical = canonicalForChapter(chapter, previous);
  return { ...row, canonical_data_json: serializeCanonical(canonical) };
}

function syncCanonicalRowInDb(db, row) {
  const synced = syncCanonicalRow(row);
  db.prepare('UPDATE chapters SET canonical_data_json = ? WHERE id = ?')
    .run(synced.canonical_data_json, row.id);
  return synced;
}

module.exports = {
  model,
  chapterFromRow,
  canonicalFromRow,
  validateCanonicalPayload,
  deriveFromCanonical,
  canonicalForChapter,
  serializeCanonical,
  syncCanonicalRow,
  syncCanonicalRowInDb
};
