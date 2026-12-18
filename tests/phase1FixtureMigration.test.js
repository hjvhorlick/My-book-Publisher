import { describe, expect, it } from 'vitest';
import { runPhase1FixtureCheck } from '../scripts/phase1-fixture-check.mjs';

describe('Phase 1 six-category legacy fixture migration', () => {
  it('preserves logical content, identities, layouts, images, notes, and unknown fields with matching hashes', () => {
    const report = runPhase1FixtureCheck();
    expect(report.status).toBe('passed');
    expect(report.categories.map((entry) => entry.sectionType).sort()).toEqual([
      'chapter',
      'informational_unit',
      'magazine_article',
      'photo_spread',
      'recipe',
      'storybook_spread'
    ]);
    expect(Object.values(report.checks).every(Boolean)).toBe(true);
    expect(report.migration.contentPreserved).toBe(true);
    expect(report.migration.before.contentHash).toBe(report.migration.after.contentHash);
    expect(report.migration.before.tables.chapters.count).toBe(6);
    expect(report.migration.after.tables.chapters.count).toBe(6);
    expect(report.migration.before.tables.notes.count).toBe(1);
    expect(report.migration.before.tables.custom_templates.count).toBe(1);
    expect(report.migration.before.tables.assets.count).toBe(6);
  });
});
