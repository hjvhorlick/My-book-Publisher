const { model, chapterFromRow } = require('./canonicalDocument');

/**
 * Adapt a persisted row to the legacy shape consumed by DOCX/PDF/EPUB.
 * Canonical data is authoritative when it is present; the original canonical
 * JSON is retained for versioned JSON backup and subsequent saves.
 */
function chapterForLegacyExport(row, assets = []) {
  if (!row?.canonical_data_json && !row?.canonicalData) return row;
  const chapter = chapterFromRow(row);
  const canonical = chapter.canonicalData;
  if (!canonical) return row;
  const validation = model.validateCanonicalChapter(canonical);
  if (!validation.valid) {
    const error = new Error(`Cannot export invalid canonical chapter: ${validation.errors.join(' ')}`);
    error.code = 'INVALID_CANONICAL_JSON';
    throw error;
  }
  const derived = model.canonicalChapterToLegacy(canonical, chapter);
  return {
    ...row,
    title: derived.title ?? row.title,
    subtitle: derived.subtitle ?? row.subtitle,
    section_type: derived.sectionType || derived.section_type || row.section_type,
    layout_id: derived.layoutId || derived.layout_id || row.layout_id,
    structured_data_json: JSON.stringify(derived.structuredData || {}),
    content_html: derived.contentHtml ?? derived.content_html ?? row.content_html,
    synopsis: derived.synopsis ?? row.synopsis,
    status: derived.status || row.status,
    guidance_json: JSON.stringify(derived.guidance || {}),
    // Keep the stored canonical payload, not a second serialization of the
    // temporary API-shaped derivation.
    canonical_data_json: row.canonical_data_json || JSON.stringify(canonical),
    // Read-only export context; never persisted back over the chapter row.
    canonicalData: canonical,
    exportAssets: assets
  };
}

module.exports = { chapterForLegacyExport };
