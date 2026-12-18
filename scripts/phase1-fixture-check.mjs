import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import {
  legacyDocumentFixture,
  fixtureChapterAsDbRow,
  fixtureProjectAsDbRow
} from '../tests/fixtures/legacyDocumentFixtures.js';

const require = createRequire(import.meta.url);
const {
  captureContentFingerprint,
  ensureAdditiveColumn
} = require('../server/migrationReport');
const { stableStringify } = require('../server/documentContract');

const TABLES = [
  'projects',
  'chapters',
  'chapter_versions',
  'assets',
  'notes',
  'custom_templates',
  'formatting_settings',
  'publishing_metadata'
];

function insertRows(db, table, rows, primaryKey = 'id') {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  if (!columns.length) return;
  for (const column of [table, ...columns, primaryKey]) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(column)) throw new Error(`Unsafe fixture identifier: ${column}`);
  }
  const definitions = columns.map((column) => (
    column === primaryKey ? `"${column}" TEXT PRIMARY KEY` : `"${column}" TEXT`
  ));
  db.exec(`CREATE TABLE "${table}" (${definitions.join(', ')});`);
  const insert = db.prepare(
    `INSERT INTO "${table}" (${columns.map((column) => `"${column}"`).join(', ')})
     VALUES (${columns.map(() => '?').join(', ')})`
  );
  for (const row of rows) {
    insert.run(...columns.map((column) => {
      const value = row[column];
      return value === undefined ? null : value;
    }));
  }
}

function logicalContentSnapshot(db) {
  const snapshot = {};
  for (const table of TABLES) {
    const rows = db.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all().map((row) => {
      const clone = { ...row };
      delete clone.design_json;
      return clone;
    });
    snapshot[table] = rows;
  }
  return snapshot;
}

export function runPhase1FixtureCheck() {
  const db = new DatabaseSync(':memory:');
  try {
    const chapters = legacyDocumentFixture.chapters.map(fixtureChapterAsDbRow);
    insertRows(db, 'projects', [fixtureProjectAsDbRow()]);
    insertRows(db, 'chapters', chapters);
    insertRows(db, 'assets', legacyDocumentFixture.assets);
    insertRows(db, 'notes', legacyDocumentFixture.notes);
    insertRows(db, 'custom_templates', legacyDocumentFixture.customTemplates);
    insertRows(db, 'formatting_settings', [legacyDocumentFixture.formatting], 'project_id');
    insertRows(db, 'publishing_metadata', [legacyDocumentFixture.metadata], 'project_id');
    insertRows(db, 'chapter_versions', chapters.map((chapter, index) => ({
      id: `ver-legacy-${index + 1}`,
      chapter_id: chapter.id,
      project_id: chapter.project_id,
      title: chapter.title,
      content_html: chapter.content_html,
      word_count: chapter.word_count,
      version_number: 1,
      label: 'Legacy HTML-only fixture',
      created_at: chapter.created_at
    })));

    const logicalBefore = logicalContentSnapshot(db);
    const before = captureContentFingerprint(db, { chapter_versions: ['design_json'] });
    const migration = ensureAdditiveColumn(db, {
      id: 'phase1-fixture-complete-design-v1',
      description: 'Fixture verification of additive complete-design storage.',
      table: 'chapter_versions',
      column: 'design_json',
      definition: "TEXT NOT NULL DEFAULT '{}'",
      excludeColumns: { chapter_versions: ['design_json'] }
    });
    const after = captureContentFingerprint(db, { chapter_versions: ['design_json'] });
    const logicalAfter = logicalContentSnapshot(db);

    const identitiesPreserved = ['projects', 'chapters', 'assets', 'notes', 'custom_templates'].every((table) => (
      stableStringify(logicalBefore[table].map((row) => row.id))
      === stableStringify(logicalAfter[table].map((row) => row.id))
    ));
    const layoutsPreserved = stableStringify(logicalBefore.chapters.map((row) => [row.id, row.layout_id]))
      === stableStringify(logicalAfter.chapters.map((row) => [row.id, row.layout_id]));
    const imagesPreserved = stableStringify(logicalBefore.assets.map((row) => [row.id, row.data_url]))
      === stableStringify(logicalAfter.assets.map((row) => [row.id, row.data_url]));
    const notesPreserved = logicalAfter.notes.length === 1
      && logicalAfter.notes[0].linked_chapter_id === 'ch-fixture-book'
      && logicalAfter.notes[0].metadata_json.includes('futureNoteField');
    const unknownFieldsPreserved = logicalAfter.chapters.some((row) => row.structured_data_json.includes('futureField'))
      && logicalAfter.custom_templates[0].stages_json.includes('futureStageField')
      && logicalAfter.publishing_metadata[0].front_matter_json.includes('futureField');
    const logicalContentPreserved = stableStringify(logicalBefore) === stableStringify(logicalAfter);
    const checks = {
      additiveMigrationApplied: migration.status === 'applied',
      beforeAfterHashesMatch: migration.contentPreserved === true && before.contentHash === after.contentHash,
      logicalContentPreserved,
      identitiesPreserved,
      layoutsPreserved,
      imagesPreserved,
      notesPreserved,
      unknownFieldsPreserved
    };

    return {
      schemaVersion: 1,
      kind: 'folio-quill.phase1-fixture-migration-report',
      status: Object.values(checks).every(Boolean) ? 'passed' : 'failed',
      categories: chapters.map((chapter) => ({ chapterId: chapter.id, sectionType: chapter.section_type })),
      checks,
      migration
    };
  } finally {
    db.close();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const report = runPhase1FixtureCheck();
  const outputDir = path.resolve('docs/phase-1');
  fs.mkdirSync(outputDir, { recursive: true });
  const outputPath = path.join(outputDir, 'fixture-migration-report.json');
  fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`${report.status.toUpperCase()}: ${outputPath}`);
  if (report.status !== 'passed') process.exitCode = 1;
}
