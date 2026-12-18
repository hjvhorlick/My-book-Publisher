import { describe, expect, it } from 'vitest';
import { buildAssetDeleteReport, buildAssetUsageSummary } from '../src/views/AssetsView.jsx';

describe('asset safety report formatting', () => {
  it('makes nested, cover, and introduction references visible before confirmation', () => {
    const asset = {
      id: 'asset-1',
      originalName: 'garden.png',
      isUnused: false,
      usageLocations: [
        { type: 'chapter-structured', chapterTitle: 'Garden plans', pageId: 'page-2', path: 'structuredData.captions' },
        { type: 'cover', path: 'coverConfig.coverImageUrl' },
        { type: 'introduction', path: 'introduction.assetRefs' }
      ]
    };
    const summary = buildAssetUsageSummary(asset);
    const report = buildAssetDeleteReport(asset);
    expect(summary).toContain('Garden plans');
    expect(summary).toContain('page-2');
    expect(summary).toContain('Cover design');
    expect(summary).toContain('Introduction');
    expect(report).toContain('local JSON backup');
    expect(report).toContain('Remaining manuscript references');
    expect(report).toContain('structuredData.captions');
  });

  it('does not claim an unused asset has manuscript references', () => {
    const asset = { originalName: 'unused.png', isUnused: true, usageLocations: [] };
    expect(buildAssetUsageSummary(asset)).toBe('Not yet referenced in the book');
    expect(buildAssetDeleteReport(asset)).toContain('No current book references were found.');
    expect(buildAssetDeleteReport(asset)).not.toContain('Remaining manuscript references');
  });
});
