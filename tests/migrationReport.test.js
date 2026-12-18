import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';

const {
  ensureAdditiveColumn,
  listMigrationReports
} = require('../server/migrationReport');

function legacyDatabase() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE chapters (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      title TEXT NOT NULL,
      structured_data_json TEXT NOT NULL DEFAULT '{}'
    );
    CREATE TABLE chapter_versions (
      id TEXT PRIMARY KEY,
      chapter_id TEXT NOT NULL,
      title TEXT NOT NULL,
      content_html TEXT NOT NULL DEFAULT ''
    );
  `);
  db.prepare('INSERT INTO chapters (id, project_id, title, structured_data_json) VALUES (?, ?, ?, ?)')
    .run('ch-legacy', 'proj-legacy', 'Legacy title', JSON.stringify({ pages: [{ id: 'page-legacy' }], futureField: { keep: true } }));
  db.prepare('INSERT INTO chapter_versions (id, chapter_id, title, content_html) VALUES (?, ?, ?, ?)')
    .run('ver-legacy', 'ch-legacy', 'Legacy title', '<p>Legacy words and layout.</p>');
  return db;
}

describe('Phase 1 additive migration receipts', () => {
  it('adds complete-design storage without changing legacy content and reports before/after fingerprints', () => {
    const db = legacyDatabase();
    const report = ensureAdditiveColumn(db, {
      id: 'phase1-test-design-column',
      description: 'Test complete chapter design storage.',
      table: 'chapter_versions',
      column: 'design_json',
      definition: "TEXT NOT NULL DEFAULT '{}'",
      excludeColumns: { chapter_versions: ['design_json'] }
    });

    expect(report.status).toBe('applied');
    expect(report.contentPreserved).toBe(true);
    expect(report.before.tables.chapters.count).toBe(1);
    expect(report.after.tables.chapters.count).toBe(1);
    expect(report.before.contentHash).toBe(report.after.contentHash);
    expect(db.prepare('PRAGMA table_info(chapter_versions)').all().some((column) => column.name === 'design_json')).toBe(true);
    expect(db.prepare('SELECT structured_data_json FROM chapters WHERE id = ?').get('ch-legacy').structured_data_json)
      .toContain('futureField');
    expect(db.prepare('SELECT content_html FROM chapter_versions WHERE id = ?').get('ver-legacy').content_html)
      .toBe('<p>Legacy words and layout.</p>');

    const repeated = ensureAdditiveColumn(db, {
      id: 'phase1-test-design-column',
      description: 'Test complete chapter design storage.',
      table: 'chapter_versions',
      column: 'design_json',
      definition: "TEXT NOT NULL DEFAULT '{}'"
    });
    expect(repeated.id).toBe(report.id);
    expect(listMigrationReports(db)).toHaveLength(1);
    expect(listMigrationReports(db)[0].before).toBeUndefined();
    db.close();
  });

  it('labels an already-current schema honestly instead of claiming a migration occurred', () => {
    const db = legacyDatabase();
    db.exec("ALTER TABLE chapter_versions ADD COLUMN design_json TEXT NOT NULL DEFAULT '{}';");
    const report = ensureAdditiveColumn(db, {
      id: 'phase1-test-current-column',
      description: 'Test current schema receipt.',
      table: 'chapter_versions',
      column: 'design_json',
      definition: "TEXT NOT NULL DEFAULT '{}'"
    });
    expect(report.status).toBe('current');
    expect(report.before).toBeNull();
    expect(report.contentPreserved).toBeNull();
    db.close();
  });
});
