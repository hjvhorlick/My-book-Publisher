// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ExactTemplatePageRenderer from '../src/components/ExactTemplatePageRenderer';
import { apiRequest } from '../src/api/client';
import { legacyChapterToCanonical } from '../shared/documentModel.mjs';
import { BOOK_CATEGORIES, TEMPLATES_BY_CATEGORY } from '../src/data/visualTemplatesCatalog';

vi.mock('../src/api/client', () => ({ apiRequest: vi.fn() }));

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGM4UaGBFTEMLQkAUtVaAV8W4QQAAAAASUVORK5CYII=';
const originalAsset = {
  id: 'asset-original', dataUrl: PNG, altText: 'Original alt', creatorAttribution: 'Original creator',
  licenseType: 'cc_by', licenseUrl: 'https://example.com/license', sourceUrl: 'https://example.com/photo'
};

function makeChapter() {
  const category = BOOK_CATEGORIES.find((item) => item.id === 'photobook');
  const template = TEMPLATES_BY_CATEGORY.photobook[0];
  const slot = {
    assetId: originalAsset.id, sourceAssetId: originalAsset.id, sourceSrc: '', imageUrl: PNG,
    title: 'Original caption', altText: 'Original alt', location: 'Benoni', crop: null,
    rights: {
      creator: 'Original creator', license: 'cc_by', licenseUrl: 'https://example.com/license',
      sourceUrl: 'https://example.com/photo', note: 'Keep this rights note'
    }
  };
  const base = {
    id: 'chapter-crop', version: 1, title: 'Crop page', subtitle: '',
    sectionType: category.sectionType, layoutId: template.layoutId,
    updatedAt: '2026-01-01T00:00:00.000Z', contentHtml: '<p>Gallery note</p>',
    structuredData: {
      pageStructure: 0, curatorialNote: '<p>Gallery note</p>', captions: [slot],
      pages: [{ id: 'page-crop', contentHtml: '<p>Gallery note</p>', structuredData: {
        pageStructure: 0, curatorialNote: '<p>Gallery note</p>', captions: [slot]
      } }]
    }
  };
  return {
    chapter: { ...base, canonicalData: legacyChapterToCanonical(base, { categoryId: 'photobook' }) },
    template
  };
}

function renderPage() {
  const { chapter, template } = makeChapter();
  const onSaveChapter = vi.fn(async () => chapter);
  const onDraftChange = vi.fn();
  const onAssetsChanged = vi.fn(async () => {});
  let registeredSave = null;
  render(
    <ExactTemplatePageRenderer
      project={{ id: 'project-crop', title: 'Crop book', publicationType: 'photobook', coverConfig: { visualTemplateId: template.id } }}
      chapter={chapter}
      assets={[originalAsset]}
      editable
      onSaveChapter={onSaveChapter}
      onDraftChange={onDraftChange}
      onAssetsChanged={onAssetsChanged}
      onRegisterSave={(save) => { registeredSave = save; }}
    />
  );
  return { chapter, onSaveChapter, onDraftChange, onAssetsChanged, flush: () => registeredSave?.() };
}

function loadCropImage() {
  const image = screen.getByAltText('Photo being fitted to its frame');
  Object.defineProperties(image, { naturalWidth: { value: 400 }, naturalHeight: { value: 300 } });
  fireEvent.load(image);
}

async function applyCrop() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Use this framing' }));
    await Promise.resolve();
  });
}

async function savedFigurePatch(onSaveChapter, flush) {
  await act(async () => { await flush(); });
  const call = [...onSaveChapter.mock.calls].reverse().find((entry) => entry[1]?.semanticPatch);
  expect(call).toBeTruthy();
  return call[1].semanticPatch.blocks.find((block) => block.props?.field === 'captions').props.value[0];
}

beforeEach(() => {
  const context = {
    drawImage: vi.fn(), translate: vi.fn(), scale: vi.fn(), rotate: vi.fn(),
    imageSmoothingEnabled: true, imageSmoothingQuality: 'high', filter: 'none'
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (callback) {
    callback(new Blob(['jpeg'], { type: 'image/jpeg' }));
  });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('Phase 3 active crop workflow', () => {
  it('recrops an attributed asset without losing alt, caption, rights, or source identity', async () => {
    apiRequest.mockResolvedValue({
      asset: { id: 'asset-rendition', dataUrl: PNG, originalName: 'page-photo-framed.jpg' }
    });
    const { onSaveChapter, onAssetsChanged, flush } = renderPage();
    fireEvent.click(screen.getByRole('button', { name: /Edit image 1: crop/ }));
    loadCropImage();
    await applyCrop();

    expect(apiRequest).toHaveBeenCalledOnce();
    const form = apiRequest.mock.calls[0][1].body;
    expect(form.get('altText')).toBe('Original alt');
    expect(form.get('creatorAttribution')).toBe('Original creator');
    expect(form.get('licenseType')).toBe('cc_by');
    expect(form.get('placementNotes')).toBe('Keep this rights note');
    expect(onAssetsChanged).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog', { name: /Figure details and accessibility/ })).toBeNull();

    const figure = await savedFigurePatch(onSaveChapter, flush);
    expect(figure).toMatchObject({
      assetId: 'asset-rendition', sourceAssetId: 'asset-original', sourceSrc: '',
      imageUrl: PNG, title: 'Original caption', altText: 'Original alt',
      rights: expect.objectContaining({ creator: 'Original creator', note: 'Keep this rights note' }),
      crop: expect.objectContaining({ zoom: 1, focalX: 0.5, focalY: 0.5 })
    });
    expect(figure.crop.sourceRect.width).toBeGreaterThan(0);
  });

  it('retains original and derivative uploads and requires alt before placing a new image', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:new-photo');
    URL.revokeObjectURL = vi.fn();
    apiRequest.mockImplementation(async (url, options) => {
      const filename = options.body.get('file').name;
      const original = filename === 'new-photo.png';
      return { asset: {
        id: original ? 'asset-new-original' : 'asset-new-rendition',
        dataUrl: PNG,
        originalName: filename
      } };
    });
    const { onSaveChapter, onAssetsChanged, flush } = renderPage();
    fireEvent.click(screen.getAllByRole('button', { name: 'Upload' })[0]);
    const file = new File(['new image'], 'new-photo.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Upload an image for this page'), { target: { files: [file] } });
    loadCropImage();
    await applyCrop();

    expect(apiRequest).toHaveBeenCalledTimes(2);
    expect(apiRequest.mock.calls.map((call) => call[1].body.get('file').name)).toEqual(['new-photo.png', 'new-photo-framed.jpg']);
    for (const call of apiRequest.mock.calls) {
      expect(call[1].body.get('licenseType')).toBe('own_work');
      expect(call[1].body.get('creatorAttribution')).toBe('');
    }
    expect(onAssetsChanged).toHaveBeenCalledTimes(2);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:new-photo');
    expect(screen.getByRole('dialog', { name: /Figure details and accessibility/ })).toBeTruthy();
    expect(onSaveChapter.mock.calls.some((call) => call[1]?.semanticPatch)).toBe(false);

    fireEvent.change(screen.getByLabelText('Figure alternative text'), { target: { value: 'New image accessible alt' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save figure details' }));
      await Promise.resolve();
    });
    const figure = await savedFigurePatch(onSaveChapter, flush);
    expect(figure).toMatchObject({
      assetId: 'asset-new-rendition', sourceAssetId: 'asset-new-original',
      altText: 'New image accessible alt', title: 'Original caption',
      rights: { creator: '', license: '', licenseUrl: '', sourceUrl: '', note: '' }
    });
  });

  it('keeps reset and cancel local, then restores saved figure details on reopen', async () => {
    const { onSaveChapter, flush } = renderPage();
    fireEvent.click(screen.getByRole('button', { name: /Edit image 1: crop/ }));
    loadCropImage();
    fireEvent.change(screen.getByRole('slider', { name: 'Zoom' }), { target: { value: '2' } });
    expect(screen.getByRole('slider', { name: 'Zoom' }).value).toBe('2');
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    expect(screen.getByRole('slider', { name: 'Zoom' }).value).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(apiRequest).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Edit figure 1 details/ }));
    fireEvent.change(screen.getByLabelText('Figure alternative text'), { target: { value: 'Unsaved alt' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: /Edit figure 1 details/ }));
    expect(screen.getByLabelText('Figure alternative text').value).toBe('Original alt');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    await act(async () => { await flush(); });
    expect(onSaveChapter.mock.calls.some((call) => call[1]?.semanticPatch)).toBe(false);
    expect(apiRequest).not.toHaveBeenCalled();
  });
});
