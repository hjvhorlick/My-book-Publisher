const crypto = require('node:crypto');
const { stableStringify } = require('./documentContract');

const CONTENT_TABLES = [
  'projects',
  'chapters',
  'chapter_versions',
  'assets',
  'notes',
  'custom_templates',
  'formatting_settings',
  'publishing_metadata'
];

function ensureReceiptTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      description TEXT NOT NULL,
      report_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}

/**
 * Fingerprint logical content, not SQLite storage bytes. Additive columns can
 * be excluded so adding a default does not look like a manuscript change.
 * Only counts and SHA-256 digests leave this function; rows are streamed.
 */
function captureContentFingerprint(db, excludeColumns = {}) {
  const tables = {};
  const existingTables = new Set(
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name)
  );

  for (const table of CONTENT_TABLES) {
    if (!existingTables.has(table)) continue;
    const excluded = new Set(excludeColumns[table] || []);
    const hash = crypto.createHash('sha256');
    let count = 0;
    const rows = db.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).iterate();
    for (const sourceRow of rows) {
      const row = { ...sourceRow };
      for (const column of excluded) delete row[column];
      hash.update(stableStringify(row));
      hash.update('\n');
      count += 1;
    }
    tables[table] = { count, contentHash: hash.digest('hex') };
  }

  const contentHash = crypto.createHash('sha256')
    .update(stableStringify(tables))
    .digest('hex');
  return { tables, contentHash };
}

function readReport(row) {
  if (!row) return null;
  try {
    return JSON.parse(row.report_json || 'null');
  } catch {
    return null;
  }
}

function saveReport(db, report) {
  db.prepare(`
    INSERT INTO schema_migrations (id, status, description, report_json, created_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO NOTHING
  `).run(
    report.id,
    report.status,
    report.description,
    JSON.stringify(report),
    report.createdAt
  );
  return readReport(db.prepare('SELECT * FROM schema_migrations WHERE id = ?').get(report.id)) || report;
}

/**
 * Apply one additive column migration and persist a local before/after receipt.
 * Repeating initialization is idempotent and never rewrites manuscript rows.
 */
function ensureAdditiveColumn(db, {
  id,
  description,
  table,
  column,
  definition,
  excludeColumns = {}
}) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(table) || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(column)) {
    throw new Error('Migration table and column names must be simple SQL identifiers.');
  }
  ensureReceiptTable(db);
  const existingReport = readReport(db.prepare('SELECT * FROM schema_migrations WHERE id = ?').get(id));
  if (existingReport) return existingReport;

  const columns = db.prepare(`PRAGMA table_info("${table}")`).all().map((entry) => entry.name);
  if (columns.length === 0) throw new Error(`Cannot migrate missing table: ${table}.`);
  const alreadyCurrent = columns.includes(column);
  const createdAt = new Date().toISOString();
  let before = null;
  let after = null;

  db.exec('BEGIN IMMEDIATE;');
  try {
    if (alreadyCurrent) {
      after = captureContentFingerprint(db, excludeColumns);
    } else {
      before = captureContentFingerprint(db, excludeColumns);
      db.exec(`ALTER TABLE "${table}" ADD COLUMN "${column}" ${definition};`);
      after = captureContentFingerprint(db, excludeColumns);
    }
    const contentPreserved = before
      ? before.contentHash === after.contentHash
        && Object.keys(before.tables).every((tableName) => (
          before.tables[tableName].count === after.tables[tableName]?.count
          && before.tables[tableName].contentHash === after.tables[tableName]?.contentHash
        ))
      : null;
    const report = {
      schemaVersion: 1,
      kind: 'folio-quill.additive-migration-receipt',
      id,
      description,
      table,
      column,
      status: alreadyCurrent ? 'current' : 'applied',
      createdAt,
      before,
      after,
      contentPreserved,
      message: alreadyCurrent
        ? 'The additive column was already present; no migration was claimed.'
        : contentPreserved
          ? 'The additive column was applied and logical content counts/hashes matched.'
          : 'The additive column was applied, but content verification needs attention.'
    };
    saveReport(db, report);
    db.exec('COMMIT;');
    return readReport(db.prepare('SELECT * FROM schema_migrations WHERE id = ?').get(id)) || report;
  } catch (error) {
    try { db.exec('ROLLBACK;'); } catch { /* preserve the original error */ }
    throw error;
  }
}

/** Public/API-safe metadata: no cross-user counts, hashes, or content rows. */
function listMigrationReports(db) {
  ensureReceiptTable(db);
  return db.prepare('SELECT * FROM schema_migrations ORDER BY created_at ASC').all().map((row) => {
    const report = readReport(row) || {};
    return {
      id: row.id,
      description: row.description,
      status: row.status,
      createdAt: row.created_at,
      contentPreserved: typeof report.contentPreserved === 'boolean' ? report.contentPreserved : null,
      message: report.message || 'Migration status recorded.'
    };
  });
}

module.exports = {
  captureContentFingerprint,
  ensureAdditiveColumn,
  listMigrationReports
};
