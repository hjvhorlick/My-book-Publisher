// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import FigureInspector from '../src/components/FigureInspector';
import ImageCropEditor from '../src/components/ImageCropEditor';
import CoverEditor from '../src/components/CoverEditor';
import ExactTemplatePageRenderer from '../src/components/ExactTemplatePageRenderer';
import { legacyChapterToCanonical } from '../shared/documentModel.mjs';
import { buildCanonicalChapterSavePayload, buildChapterPagePatch } from '../src/utils/chapterPages';
import { BOOK_CATEGORIES, TEMPLATES_BY_CATEGORY } from '../src/data/visualTemplatesCatalog';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGM4UaGBFTEMLQkAUtVaAV8W4QQAAAAASUVORK5CYII=';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('Phase 3 accessible figure inspectors', () => {
  it('requires alt text, saves all figure fields, traps focus, and restores it on close', () => {
    const onSave = vi.fn();
    const invoke = document.createElement('button');
    document.body.appendChild(invoke);
    invoke.focus();
    const value = {
      assetId: 'asset-1', src: PNG, alt: '', caption: 'Caption', location: 'Benoni',
      crop: { zoom: 1.5, focalX: 0.4, focalY: 0.6 },
      rights: { creator: 'Creator', license: 'CC BY 4.0', licenseUrl: '', sourceUrl: '', note: '' }
    };
    const view = render(<FigureInspector open value={value} onSave={onSave} onCancel={() => {}} />);
    const alt = screen.getByLabelText('Figure alternative text');
    expect(document.activeElement).toBe(alt);

    fireEvent.click(screen.getByRole('button', { name: 'Save figure details' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/alternative-text/i);

    fireEvent.change(alt, { target: { value: 'A readable description' } });
    fireEvent.change(screen.getByLabelText('Figure caption'), { target: { value: 'Revised caption' } });
    fireEvent.change(screen.getByLabelText('Figure rights license URL'), { target: { value: 'https://example.com/license' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save figure details' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      assetId: 'asset-1', alt: 'A readable description', caption: 'Revised caption',
      crop: expect.objectContaining({ zoom: 1.5, focalX: 0.4 }),
      rights: expect.objectContaining({ creator: 'Creator', licenseUrl: 'https://example.com/license' })
    }));

    const close = screen.getByRole('button', { name: 'Close figure inspector' });
    const save = screen.getByRole('button', { name: 'Save figure details' });
    save.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(save);
    view.unmount();
    expect(document.activeElement).toBe(invoke);
  });

  it('restores crop settings, supports arrow-key positioning, and emits focal/source metadata', () => {
    const context = {
      drawImage: vi.fn(), translate: vi.fn(), scale: vi.fn(), rotate: vi.fn(),
      imageSmoothingEnabled: true, imageSmoothingQuality: 'high', filter: 'none'
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (callback) {
      callback(new Blob(['jpeg'], { type: 'image/jpeg' }));
    });
    const onApply = vi.fn();
    render(
      <ImageCropEditor
        open
        src={PNG}
        initialCrop={{ zoom: 1.25, offsetX: 0, offsetY: 0, rotation: 0, flipHorizontal: true, adjustments: { brightness: 110 } }}
        rule={{ aspectRatio: 1.5, aspectLabel: '3:2', orientation: 'landscape', sizeLabel: 'Photo', recommendedWidth: 1200, recommendedHeight: 800 }}
        onApply={onApply}
        onCancel={() => {}}
      />
    );
    const image = screen.getByAltText('Photo being fitted to its frame');
    Object.defineProperties(image, { naturalWidth: { value: 400 }, naturalHeight: { value: 300 } });
    fireEvent.load(image);
    expect(screen.getByLabelText('Zoom').value).toBe('1.25');
    expect(screen.getByRole('button', { name: 'Mirror' }).getAttribute('aria-pressed')).toBe('true');

    const viewport = screen.getByRole('application', { name: /Crop preview/ });
    viewport.focus();
    fireEvent.keyDown(viewport, { key: 'ArrowRight' });
    fireEvent.click(screen.getByRole('button', { name: 'Use this framing' }));
    expect(onApply).toHaveBeenCalledOnce();
    const [, size, crop] = onApply.mock.calls[0];
    expect(crop).toMatchObject({
      zoom: 1.25, rotation: 0, flipHorizontal: true,
      width: size.width, height: size.height,
      adjustments: expect.objectContaining({ brightness: 110, contrast: 100, saturation: 100 })
    });
    expect(crop.offsetX).toBeGreaterThan(0);
    expect(crop.focalX).toBeGreaterThanOrEqual(0);
    expect(crop.focalX).toBeLessThanOrEqual(1);
    expect(crop.sourceRect.width).toBeGreaterThan(0);
    expect(crop.sourceRect.width).toBeLessThanOrEqual(1);
  });

  it('emits the active page figure edit through the canonical save payload', async () => {
    const category = BOOK_CATEGORIES.find((item) => item.id === 'photobook');
    const template = TEMPLATES_BY_CATEGORY.photobook[0];
    const baseChapter = {
      id: 'chapter-photo', version: 1, title: 'Photo page', subtitle: '',
      sectionType: category.sectionType, layoutId: template.layoutId,
      updatedAt: '2026-01-01T00:00:00.000Z', contentHtml: '<p>Gallery note</p>',
      structuredData: {
        pageStructure: 0,
        curatorialNote: '<p>Gallery note</p>',
        captions: [{ imageUrl: PNG, title: 'Original caption', altText: 'Original alt', location: '' }],
        pages: [{ id: 'page-photo', contentHtml: '<p>Gallery note</p>', structuredData: {
          pageStructure: 0, curatorialNote: '<p>Gallery note</p>',
          captions: [{ imageUrl: PNG, title: 'Original caption', altText: 'Original alt', location: '' }]
        } }]
      }
    };
    const chapter = { ...baseChapter, canonicalData: legacyChapterToCanonical(baseChapter, { categoryId: 'photobook' }) };
    const onSaveChapter = vi.fn(async () => chapter);
    const onDraftChange = vi.fn();
    let registeredSave = null;
    render(
      <ExactTemplatePageRenderer
        project={{ id: 'project-photo', title: 'Photo book', publicationType: 'photobook', coverConfig: { visualTemplateId: template.id } }}
        chapter={chapter}
        assets={[]}
        editable
        onSaveChapter={onSaveChapter}
        onDraftChange={onDraftChange}
        onRegisterSave={(save) => { registeredSave = save; }}
      />
    );

    fireEvent.click(screen.getAllByRole('button', { name: /Edit figure 1 details/ })[0]);
    fireEvent.change(screen.getByLabelText('Figure alternative text'), { target: { value: 'Integrated accessible alt' } });
    fireEvent.change(screen.getByLabelText('Figure caption'), { target: { value: 'Integrated caption' } });
    fireEvent.change(screen.getByLabelText('Figure rights creator'), { target: { value: 'Integrated creator' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save figure details' }));
      await Promise.resolve();
    });
    expect(onDraftChange).toHaveBeenCalled();
    await act(async () => { await registeredSave?.(); });

    const saveCall = [...onSaveChapter.mock.calls].reverse().find((call) => call[1]?.semanticPatch);
    expect(saveCall).toBeTruthy();
    const patch = saveCall[1];
    const operation = patch.semanticPatch.blocks.find((block) => block.props?.field === 'captions');
    expect(operation.props.value[0]).toMatchObject({
      imageUrl: PNG, title: 'Integrated caption', altText: 'Integrated accessible alt',
      rights: expect.objectContaining({ creator: 'Integrated creator' })
    });
    const payload = buildCanonicalChapterSavePayload(chapter, buildChapterPagePatch(chapter, 0, patch), { categoryId: 'photobook' });
    const canonicalBlock = payload.canonicalData.pages[0].blocks.find((block) => block.props.field === 'captions');
    expect(canonicalBlock.props.value[0]).toMatchObject({
      imageUrl: PNG, title: 'Integrated caption', altText: 'Integrated accessible alt',
      rights: expect.objectContaining({ creator: 'Integrated creator' })
    });
  });

  it('shows the cover fallback notice before the save controls and word-art settings', () => {
    const markup = renderToStaticMarkup(
      <CoverEditor
        project={{ id: 'project-cover', title: 'Cover title', coverConfig: { wordArt: { text: 'Cover title' } } }}
        visualTemplate={{}}
        assets={[]}
        onUpdateProject={async () => {}}
      />
    );
    expect(markup).toContain('Cover export compatibility');
    expect(markup).toContain('DOCX uses a text-only cover fallback');
    expect(markup).toContain('No screenshot is substituted');
    expect(markup.indexOf('Cover export compatibility')).toBeLessThan(markup.indexOf('Saved</button>'));
    expect(markup.indexOf('Cover export compatibility')).toBeLessThan(markup.indexOf('Word-art heading'));
  });
});
