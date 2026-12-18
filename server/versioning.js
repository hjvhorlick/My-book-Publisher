const crypto = require('node:crypto');
const { db } = require('./db');
const {
  createChapterDesignSnapshot,
  validateChapterDesignSnapshot,
  parseObject
} = require('./documentContract');
const { collectAssetUsage, collectChapterContent } = require('./documentTraversal');
const { canonicalForChapter, chapterFromRow, serializeCanonical } = require('./canonicalDocument');

function chapterAssetRefs(chapterRow) {
  const assets = db.prepare('SELECT * FROM assets WHERE project_id = ?').all(chapterRow.project_id);
  const usage = collectAssetUsage({
    // Project cover/introduction references are global, not chapter-owned refs.
    project: { id: chapterRow.project_id },
    chapters: [chapterRow],
    assets
  });
  return Object.entries(usage.assets)
    .filter(([, entry]) => !entry.isUnused)
    .map(([id]) => id)
    .sort();
}

function insertChapterVersion({
  chapterRow,
  versionNumber = Number(chapterRow.version || 1),
  label = 'Saved checkpoint',
  createdAt = new Date().toISOString(),
  id = `ver-${crypto.randomUUID()}`
}) {
  if (!chapterRow) throw new Error('A chapter row is required for versioning.');
  const design = createChapterDesignSnapshot(chapterRow, { assetRefs: chapterAssetRefs(chapterRow) });
  db.prepare(`
    INSERT INTO chapter_versions (
      id, chapter_id, project_id, title, content_html, word_count,
      version_number, label, created_at, design_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    chapterRow.id,
    chapterRow.project_id,
    chapterRow.title || '',
    chapterRow.content_html || '',
    Number(chapterRow.word_count || 0),
    Number(versionNumber || 1),
    String(label || 'Saved checkpoint'),
    createdAt,
    JSON.stringify(design)
  );
  return { id, design };
}

function createInitialChapterVersion(chapterId, { label = 'Page created', createdAt = new Date().toISOString() } = {}) {
  const persisted = db.prepare('SELECT * FROM chapters WHERE id = ?').get(chapterId);
  if (!persisted) throw new Error('Cannot snapshot a chapter that was not persisted.');
  if (!persisted.canonical_data_json) {
    const canonicalJson = serializeCanonical(canonicalForChapter(chapterFromRow(persisted)));
    db.prepare('UPDATE chapters SET canonical_data_json = ? WHERE id = ?').run(canonicalJson, chapterId);
    persisted.canonical_data_json = canonicalJson;
  }
  const wordCount = collectChapterContent(persisted).wordCount;
  if (wordCount !== Number(persisted.word_count || 0)) {
    db.prepare('UPDATE chapters SET word_count = ? WHERE id = ?').run(wordCount, chapterId);
    persisted.word_count = wordCount;
  }
  return insertChapterVersion({
    chapterRow: persisted,
    versionNumber: Number(persisted.version || 1),
    label,
    createdAt
  });
}

function formatChapterVersion(row, { includeDesign = false } = {}) {
  const design = parseObject(row.design_json, null);
  const validation = design ? validateChapterDesignSnapshot(design) : { valid: false, errors: ['Legacy HTML-only snapshot.'] };
  return {
    id: row.id,
    chapterId: row.chapter_id,
    title: row.title,
    contentHtml: row.content_html,
    wordCount: row.word_count,
    versionNumber: row.version_number,
    label: row.label,
    createdAt: row.created_at,
    hasCompleteDesign: Boolean(validation.valid),
    restoreMode: validation.valid ? 'complete' : 'legacy-partial',
    ...(includeDesign && validation.valid ? { design } : {}),
    ...(!validation.valid && row.design_json && row.design_json !== '{}' ? { designError: validation.errors.join(' ') } : {})
  };
}

function withTransaction(callback) {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = callback();
    db.exec('COMMIT;');
    return result;
  } catch (error) {
    try { db.exec('ROLLBACK;'); } catch { /* preserve the original error */ }
    throw error;
  }
}

module.exports = {
  chapterAssetRefs,
  insertChapterVersion,
  createInitialChapterVersion,
  formatChapterVersion,
  withTransaction
};
