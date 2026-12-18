import { describe, expect, it } from 'vitest';
import {
  legacyDocumentFixture,
  fixtureChapterAsDbRow,
  fixtureProjectAsDbRow
} from './fixtures/legacyDocumentFixtures.js';

const {
  collectChapterContent,
  collectAssetUsage
} = require('../server/documentTraversal');

const chapter = (id) => fixtureChapterAsDbRow(
  legacyDocumentFixture.chapters.find((entry) => entry.id === id)
);

describe('Phase 1 shared document traversal', () => {
  it('reads nested page fields once without counting mirrors or production metadata', () => {
    const result = collectChapterContent(chapter('ch-fixture-photo'));

    expect(result.wordCount).toBe(10);
    expect(result.text.match(/Photo root words/g)).toHaveLength(1);
    expect(result.text).toContain('Nested gallery note.');
    expect(result.text).toContain('Nested caption');
    expect(result.text).toContain('Fixture gallery');
    expect(result.text).not.toContain('SECRET_PRODUCTION_NOTE');
    expect(result.text).not.toContain('Structure 1');
    expect(result.entries.some((entry) => entry.pageId === 'page-photo-1' && entry.path.includes('curatorialNote'))).toBe(true);
  });

  it('includes legacy root-only and unknown structured fields', () => {
    const result = collectChapterContent(chapter('ch-fixture-cookbook'));

    expect(result.text).toContain('Recipe root text.');
    expect(result.text).toContain('Recipe headnote words.');
    expect(result.text).toContain('Fresh basil');
    expect(result.text).toContain('Mix gently.');
    expect(result.text).toContain('Keep this unknown value');
  });

  it('does not double-count derived article HTML and its source field', () => {
    const result = collectChapterContent(chapter('ch-fixture-magazine'));

    expect(result.text.match(/Mirrored article text/g)).toHaveLength(1);
    expect(result.text).toContain('Unmirrored quotation words.');
    expect(result.wordCount).toBe(6);
  });

  it('traverses later pages even when their derived contentHtml is empty', () => {
    const story = collectChapterContent(chapter('ch-fixture-storybook'));
    const book = collectChapterContent(chapter('ch-fixture-book'));

    expect(story.text).toContain('Second page nested story words.');
    expect(story.entries.some((entry) => entry.pageId === 'page-story-2')).toBe(true);
    expect(book.text.match(/First manuscript page/g)).toHaveLength(1);
    expect(book.text).toContain('Later manuscript page survives.');
    expect(book.text).toContain('Later margin note.');
  });

  it('finds asset references in root HTML, nested pages, cover, and introduction', () => {
    const usage = collectAssetUsage({
      project: fixtureProjectAsDbRow(),
      chapters: legacyDocumentFixture.chapters.map(fixtureChapterAsDbRow),
      assets: legacyDocumentFixture.assets
    });

    for (const id of ['asset-nested', 'asset-root', 'asset-cover', 'asset-cover-author', 'asset-introduction']) {
      expect(usage.assets[id].isUnused, id).toBe(false);
    }
    expect(usage.assets['asset-unused'].isUnused).toBe(true);
    expect(usage.assets['asset-nested'].usageLocations.some((location) => location.pageId === 'page-photo-1')).toBe(true);
    expect(usage.assets['asset-root'].usageLocations.some((location) => location.type === 'chapter-root')).toBe(true);
    expect(usage.assets['asset-cover'].usageLocations.some((location) => location.type === 'cover')).toBe(true);
    expect(usage.assets['asset-cover-author'].usageLocations.some((location) => location.type === 'cover')).toBe(true);
    expect(usage.assets['asset-introduction'].usageLocations.some((location) => location.type === 'introduction')).toBe(true);
  });

  it('fails closed when legacy structured JSON is malformed', () => {
    const usage = collectAssetUsage({
      project: { id: 'p', cover_config_json: '{}', introduction_json: '{}' },
      chapters: [{
        id: 'c',
        title: 'Malformed legacy chapter',
        content_html: '',
        structured_data_json: '{"pages":[{"assetId":"asset-nested"}'
      }],
      assets: [{ id: 'asset-nested', filename: 'nested.png', data_url: 'data:image/png;base64,QQ==' }]
    });
    expect(usage.assets['asset-nested'].isUnused).toBe(false);
    expect(usage.assets['asset-nested'].usageLocations[0].type).toBe('chapter-structured');
  });

  it('uses reference boundaries instead of substring-only asset matching', () => {
    const usage = collectAssetUsage({
      project: { id: 'p', cover_config_json: '{}', introduction_json: '{}' },
      chapters: [{ id: 'c', title: 'Boundary', content_html: '<p>asset-nested-2</p>', structured_data_json: '{}' }],
      assets: [
        { id: 'asset-nested', filename: 'asset-nested.png', data_url: 'data:image/png;base64,QQ==' },
        { id: 'asset-nested-2', filename: 'asset-nested-2.png', data_url: 'data:image/png;base64,Qg==' }
      ]
    });

    expect(usage.assets['asset-nested'].isUnused).toBe(true);
    expect(usage.assets['asset-nested-2'].isUnused).toBe(false);
  });
});
