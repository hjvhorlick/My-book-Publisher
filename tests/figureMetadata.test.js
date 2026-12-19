import { describe, expect, it } from 'vitest';
import {
  applyCanonicalSemanticPatch,
  getFiguresFromBlock,
  updateFigureBlock
} from '../shared/semanticFormatting.mjs';
import { normalizeFigure, validateFigure } from '../shared/semanticSchema.mjs';
import {
  assetUploadMetadata,
  captionSlotToFigure,
  figureFromAsset,
  figureToCaptionSlot,
  mergeFigurePatch
} from '../src/utils/figureMetadata';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGM4UaGBFTEMLQkAUtVaAV8W4QQAAAAASUVORK5CYII=';

describe('Phase 3 figure metadata mapping', () => {
  it('maps legacy slots and prevents stale aliases from overwriting canonical values', () => {
    const legacy = captionSlotToFigure({ imageUrl: '/one.jpg', title: 'Legacy caption', altText: 'Legacy alt', future: { keep: true } });
    expect(legacy).toMatchObject({ src: '/one.jpg', caption: 'Legacy caption', alt: 'Legacy alt' });
    const canonical = {
      ...legacy,
      src: '/new.jpg', imageUrl: '/stale.jpg',
      caption: 'New caption', title: 'Stale title',
      alt: 'New alt', altText: 'Stale alt'
    };
    expect(captionSlotToFigure(canonical)).toMatchObject({ src: '/new.jpg', caption: 'New caption', alt: 'New alt' });
    expect(figureToCaptionSlot(canonical, { future: { keep: true } })).toMatchObject({
      src: '/new.jpg', imageUrl: '/new.jpg', caption: 'New caption', title: 'New caption',
      alt: 'New alt', altText: 'New alt', future: { keep: true }
    });
  });

  it('imports new asset accessibility and rights without carrying over the old crop or license', () => {
    const current = normalizeFigure({
      assetId: 'old-asset', sourceAssetId: 'old-asset', src: '/old.jpg',
      alt: 'Old alt', caption: 'Page caption', location: 'Benoni',
      crop: { zoom: 2, focalX: 0.2, focalY: 0.3 },
      rights: { creator: 'Old creator', license: 'old_license', sourceUrl: 'https://old.example' }
    });
    const next = figureFromAsset({
      id: 'new-asset', dataUrl: PNG, altText: 'New accessible description', caption: 'Asset caption',
      creatorAttribution: 'New creator', licenseType: 'cc_by', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      sourceUrl: 'https://example.com/new', placementNotes: 'Review stock terms'
    }, current);
    expect(next).toMatchObject({
      assetId: 'new-asset', sourceAssetId: 'new-asset', src: PNG,
      alt: 'New accessible description', caption: 'Page caption', location: 'Benoni', crop: null,
      rights: {
        creator: 'New creator', license: 'cc_by', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
        sourceUrl: 'https://example.com/new', note: 'Review stock terms'
      }
    });
    expect(assetUploadMetadata(next)).toMatchObject({
      altText: 'New accessible description', creatorAttribution: 'New creator', licenseType: 'cc_by',
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', sourceUrl: 'https://example.com/new'
    });
  });

  it('merges partial rights but allows an explicit rights reset for a new upload', () => {
    const current = normalizeFigure({ rights: { creator: 'Creator', license: 'CC BY 4.0', note: 'Keep' } });
    expect(mergeFigurePatch(current, { rights: { note: 'Updated' } }).rights).toMatchObject({
      creator: 'Creator', license: 'CC BY 4.0', note: 'Updated'
    });
    expect(mergeFigurePatch(current, { rights: null }).rights).toEqual({
      creator: '', license: '', licenseUrl: '', sourceUrl: '', note: ''
    });
  });

  it('updates one collection figure without leaking metadata into its siblings', () => {
    const sibling = { imageUrl: '/two.jpg', title: 'Two', altText: 'Second alt', rights: { creator: 'Second creator' } };
    const block = {
      id: 'figures', type: 'figure',
      props: {
        field: 'captions', assetId: 'stale-block-asset', alt: 'Stale block alt',
        value: [{ imageUrl: '/one.jpg', title: 'One', altText: 'First alt' }, sibling]
      },
      assetRefs: []
    };
    const updated = updateFigureBlock(block, 0, {
      assetId: 'rendition-1', sourceAssetId: 'original-1', sourceSrc: '', src: PNG,
      alt: 'First accessible alt', caption: 'First revised caption', location: 'Gauteng',
      crop: { zoom: 1.5, focalX: 0.4, focalY: 0.6 },
      rights: { creator: 'First creator', license: 'CC BY 4.0', licenseUrl: 'https://example.com/license' }
    });
    expect(updated.props).toMatchObject({
      assetId: '', sourceAssetId: '', src: '', alt: '', caption: '', crop: null,
      rights: { creator: '', license: '', licenseUrl: '', sourceUrl: '', note: '' }
    });
    expect(updated.props.value[0]).toMatchObject({
      assetId: 'rendition-1', sourceAssetId: 'original-1', imageUrl: PNG,
      title: 'First revised caption', caption: 'First revised caption', altText: 'First accessible alt'
    });
    expect(updated.props.value[1]).toEqual(sibling);
    expect(getFiguresFromBlock(updated).map((figure) => figure.alt)).toEqual(['First accessible alt', 'Second alt']);

    const patched = applyCanonicalSemanticPatch({ pages: [{ id: 'page-1', blocks: [block] }] }, {
      pageId: 'page-1', blocks: [{ id: 'figures', props: updated.props }]
    });
    expect(patched.pages[0].blocks[0].assetRefs).toEqual(['original-1', 'rendition-1']);
  });

  it('keeps explicit canonical blanks distinct from legacy fallback aliases', () => {
    expect(normalizeFigure({ src: '/legacy.jpg', imageUrl: '/legacy.jpg', altText: 'Legacy alt' }).alt).toBe('Legacy alt');
    const canonical = normalizeFigure({
      src: '/new.jpg', imageUrl: '/stale.jpg', sourceAssetId: '',
      alt: '', altText: 'Stale alt', caption: '', title: 'Stale caption',
      rights: {
        creator: '', creatorAttribution: 'Stale creator', license: '', licenseType: 'stale',
        licenseUrl: '', sourceUrl: '', note: ''
      }
    });
    expect(canonical).toMatchObject({
      src: '/new.jpg', sourceAssetId: '', alt: '', caption: '',
      rights: expect.objectContaining({ creator: '', license: '' })
    });
  });

  it('rejects unsafe rights links and invalid crop values while warning about missing alt', () => {
    const missingAlt = validateFigure({ src: PNG, alt: '' });
    expect(missingAlt.valid).toBe(true);
    expect(missingAlt.warnings.join(' ')).toMatch(/alternative text/i);
    const invalid = validateFigure({
      src: PNG, alt: 'Description', crop: { zoom: 'wide' },
      rights: { sourceUrl: 'javascript:alert(1)' }
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.join(' ')).toMatch(/crop.zoom/);
    expect(invalid.errors.join(' ')).toMatch(/sourceUrl/);
    expect(validateFigure({ src: 'javascript:alert(1)', alt: 'Unsafe' }).valid).toBe(false);

    const applyFigure = (value) => applyCanonicalSemanticPatch({
      pages: [{ id: 'page-1', blocks: [{ id: 'figure-1', type: 'figure', props: { field: 'photoUrl', value } }] }]
    }, { pageId: 'page-1', blocks: [{ id: 'figure-1', props: { value } }] });
    expect(() => applyFigure({ src: PNG, alt: 'Description', crop: { zoom: 'wide' } })).toThrow(/crop.zoom/);
    expect(() => applyFigure({ src: PNG, alt: 'Description', crop: { zoom: 99 } })).toThrow(/between 1 and 3/);
    expect(() => applyFigure({ src: 'javascript:alert(1)', alt: 'Unsafe' })).toThrow(/raster image source/);

    const unsafeLegacyItem = { imageUrl: 'javascript:alert(1)', altText: 'Legacy alt' };
    const legacyCollection = {
      pages: [{ id: 'page-1', blocks: [{ id: 'figures', type: 'figure', props: {
        field: 'captions', assetId: '', sourceAssetId: '', src: '', alt: '',
        rights: { creator: '', license: '', licenseUrl: '', sourceUrl: '', note: '' },
        value: [unsafeLegacyItem]
      } }] }]
    };
    expect(() => applyCanonicalSemanticPatch(legacyCollection, {
      pageId: 'page-1', blocks: [{ id: 'figures', props: { value: [unsafeLegacyItem] } }]
    })).toThrow(/raster image source/);
  });
});
