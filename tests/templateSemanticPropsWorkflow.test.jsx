// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TemplateStructurePageRenderer from '../src/components/TemplateStructurePageRenderer.jsx';
import WritingStudioView from '../src/views/WritingStudioView.jsx';
import { TEMPLATES_BY_CATEGORY } from '../src/data/visualTemplatesCatalog.js';
import { canonicalChapterToLegacy, legacyChapterToCanonical } from '../shared/documentModel.mjs';
import { buildCanonicalChapterSavePayload, buildChapterPagePatch } from '../src/utils/chapterPages.js';

function makeChapter({ categoryId = 'book', sectionType = 'chapter', layoutId = 'longform-chapter', structuredData } = {}) {
  const base = {
    id: `chapter-semantic-props-${categoryId}`, version: 1, title: 'Semantic props', subtitle: '',
    sectionType, layoutId, updatedAt: '2026-01-01T00:00:00.000Z', contentHtml: '',
    structuredData: structuredData || {
      pageStructure: 0,
      chapterText: '<p>Body words</p>',
      epigraph: '<p>Epigraph words</p>',
      marginNote: '<p>Margin words</p>'
    }
  };
  return { ...base, canonicalData: legacyChapterToCanonical(base, { categoryId }) };
}

function makeTwoPageChapter() {
  const base = makeChapter();
  const withPages = {
    ...base,
    structuredData: {
      ...base.structuredData,
      pages: [
        {
          id: 'page-semantic-one', contentHtml: '<p>Body words</p>',
          structuredData: {
            pageStructure: 0, chapterText: '<p>Body words</p>',
            epigraph: '<p>Epigraph words</p>', marginNote: '<p>First margin</p>'
          }
        },
        {
          id: 'page-semantic-two', contentHtml: '',
          structuredData: {
            pageStructure: 0, chapterText: '<p>Second body</p>', marginNote: '<p>Second margin</p>'
          }
        }
      ]
    }
  };
  return { ...withPages, canonicalData: legacyChapterToCanonical(withPages, { categoryId: 'book' }) };
}

function renderWorkflow(chapter, categoryId) {
  const onSaveChapter = vi.fn(() => new Promise(() => {}));
  const onDraftChange = vi.fn();
  render(<TemplateStructurePageRenderer
    project={{ id: `project-${categoryId}`, title: 'Property book', publicationType: categoryId }}
    chapter={chapter}
    categoryId={categoryId}
    visualTemplate={{
      id: `${categoryId}-test`, layoutId: chapter.layoutId, pageBg: '#ffffff', pageText: '#111111',
      accentColor: '#775522', borderColor: '#775522'
    }}
    structureIndex={0}
    editable
    onSaveChapter={onSaveChapter}
    onDraftChange={onDraftChange}
  />);
  return { onDraftChange, onSaveChapter };
}

function latestOperation(chapter, onDraftChange, field) {
  const draftPatch = onDraftChange.mock.lastCall?.[2];
  expect(draftPatch?.semanticPatch).toBeTruthy();
  const canonicalBlock = chapter.canonicalData.pages[0].blocks.find((block) => block.props.field === field);
  const operation = draftPatch.semanticPatch.blocks.find((block) => block.id === canonicalBlock.id);
  expect(operation).toBeTruthy();
  return { draftPatch, canonicalBlock, operation };
}

function payloadFor(chapter, categoryId, draftPatch) {
  return buildCanonicalChapterSavePayload(
    chapter,
    buildChapterPagePatch(chapter, 0, draftPatch),
    { categoryId }
  );
}

async function finishEditor() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Done — put on page' }));
    await Promise.resolve();
  });
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('Phase 3 active template semantic props workflow', () => {
  it('retains successive unsaved callout props and styles in the preview and coordinator payload', async () => {
    const chapter = makeChapter();
    const { onDraftChange } = renderWorkflow(chapter, 'book');

    fireEvent.click(screen.getByRole('button', { name: 'Edit Margin note', exact: true }));
    fireEvent.change(screen.getByLabelText('Callout tone'), { target: { value: 'warning' } });
    await finishEditor();

    expect(document.querySelector('[data-block-field="marginNote"] .callout-tone-warning')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Margin note', exact: true }));
    expect(screen.getByLabelText('Callout tone').value).toBe('warning');
    fireEvent.change(screen.getByLabelText('Callout heading'), { target: { value: 'Draft title' } });
    fireEvent.change(screen.getByLabelText(/Alignment/), { target: { value: 'center' } });
    await finishEditor();

    expect(document.querySelector('[data-block-field="marginNote"] .rich-preview').style.textAlign).toBe('center');
    const { draftPatch, canonicalBlock, operation } = latestOperation(chapter, onDraftChange, 'marginNote');
    expect(operation.props).toMatchObject({ title: 'Draft title', tone: 'warning' });
    expect(operation.style).toMatchObject({ alignment: 'center' });
    const payload = payloadFor(chapter, 'book', draftPatch);
    const savedBlock = payload.canonicalData.pages[0].blocks.find((block) => block.id === canonicalBlock.id);
    expect(savedBlock.props).toMatchObject({ title: 'Draft title', tone: 'warning', value: '<p>Margin words</p>' });
    expect(savedBlock.style).toMatchObject({ alignment: 'center' });
  });

  it('includes unsaved semantic props in the studio read-only preview without saving', async () => {
    const template = TEMPLATES_BY_CATEGORY.book[0];
    const chapter = { ...makeChapter(), layoutId: template.layoutId };
    const onSaveChapter = vi.fn(() => new Promise(() => {}));
    render(<WritingStudioView
      project={{
        id: 'project-studio-preview', title: 'Preview book', publicationType: 'book',
        coverConfig: { visualTemplateId: template.id, fontFamily: template.fontFamily }
      }}
      chapters={[chapter]}
      activeChapter={chapter}
      activePageIndex={0}
      assets={[]}
      onSaveChapter={onSaveChapter}
      onAssetsChanged={() => {}}
      onUpdateProject={async () => {}}
      notify={() => {}}
    />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit Margin note', exact: true }));
    fireEvent.change(screen.getByLabelText('Callout tone'), { target: { value: 'warning' } });
    await finishEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Preview this page as readers will see it, before saving' }));

    const dialog = screen.getByRole('dialog', { name: 'Preview this page' });
    expect(within(dialog).getByText('Margin words')).toBeTruthy();
    expect(dialog.querySelector('[data-block-field="marginNote"] .callout-tone-warning')).not.toBeNull();
    expect(within(dialog).queryByRole('button', { name: /Edit Margin note/ })).toBeNull();
    expect(onSaveChapter).not.toHaveBeenCalled();
    const savedBlock = chapter.canonicalData.pages[0].blocks.find((block) => block.props.field === 'marginNote');
    expect(savedBlock.props.tone).toBe('note');
  });

  it('keeps a second-page semantic preview on its own canonical page', async () => {
    const template = TEMPLATES_BY_CATEGORY.book[0];
    const chapter = { ...makeTwoPageChapter(), layoutId: template.layoutId };
    render(<WritingStudioView
      project={{
        id: 'project-second-page-preview', title: 'Preview book', publicationType: 'book',
        coverConfig: { visualTemplateId: template.id, fontFamily: template.fontFamily }
      }}
      chapters={[chapter]}
      activeChapter={chapter}
      activePageIndex={1}
      assets={[]}
      onSaveChapter={() => new Promise(() => {})}
      onAssetsChanged={() => {}}
      onUpdateProject={async () => {}}
      notify={() => {}}
    />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit Margin note', exact: true }));
    fireEvent.change(screen.getByLabelText('Callout tone'), { target: { value: 'warning' } });
    await finishEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Preview this page as readers will see it, before saving' }));

    const dialog = screen.getByRole('dialog', { name: 'Preview this page' });
    const previewBlock = dialog.querySelector('[data-block-field="marginNote"]');
    expect(previewBlock.textContent).toContain('Second margin');
    expect(previewBlock.querySelector('.callout-tone-warning')).not.toBeNull();
    expect(dialog.textContent).not.toContain('First margin');
    expect(chapter.canonicalData.pages[1].blocks.find((block) => block.props.field === 'marginNote').props.tone).toBe('note');
  });

  it('provides semantic inspectors on later pages of legacy chapters without a canonical snapshot', async () => {
    const template = TEMPLATES_BY_CATEGORY.book[0];
    const { canonicalData: ignoredCanonical, ...legacyChapter } = makeTwoPageChapter();
    const chapter = { ...legacyChapter, layoutId: template.layoutId };
    render(<WritingStudioView
      project={{
        id: 'project-legacy-second-page', title: 'Legacy book', publicationType: 'book',
        coverConfig: { visualTemplateId: template.id, fontFamily: template.fontFamily }
      }}
      chapters={[chapter]}
      activeChapter={chapter}
      activePageIndex={1}
      assets={[]}
      onSaveChapter={() => new Promise(() => {})}
      onAssetsChanged={() => {}}
      onUpdateProject={async () => {}}
      notify={() => {}}
    />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit Margin note', exact: true }));
    expect(screen.getByLabelText('Callout tone')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Callout tone'), { target: { value: 'tip' } });
    await finishEditor();
    expect(document.querySelector('[data-block-field="marginNote"] .callout-tone-tip')).not.toBeNull();
  });

  it('shows quote attribution in the working preview and derived publication HTML', async () => {
    const chapter = makeChapter();
    const { onDraftChange } = renderWorkflow(chapter, 'book');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Chapter epigraph', exact: true }));
    fireEvent.change(screen.getByLabelText('Quote attribution'), { target: { value: 'Integrated author' } });
    await finishEditor();

    expect(document.querySelector('[data-block-field="epigraph"]').textContent).toContain('Integrated author');
    const { draftPatch, operation } = latestOperation(chapter, onDraftChange, 'epigraph');
    expect(operation.props).toMatchObject({ attribution: 'Integrated author' });
    const payload = payloadFor(chapter, 'book', draftPatch);
    expect(canonicalChapterToLegacy(payload.canonicalData, chapter).contentHtml).toContain('Integrated author');
  });

  it('reopens a pending heading level and derives the selected export heading', async () => {
    const chapter = makeChapter({
      categoryId: 'informational', sectionType: 'informational_unit', layoutId: 'info-reference-unit',
      structuredData: {
        pageStructure: 0, overview: '<p>Overview words</p>',
        calloutTitle: 'Original heading', calloutBody: '<p>Callout words</p>'
      }
    });
    const { onDraftChange } = renderWorkflow(chapter, 'informational');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Callout heading', exact: true }));
    fireEvent.change(screen.getByLabelText('Heading level'), { target: { value: '4' } });
    await finishEditor();

    fireEvent.click(screen.getByRole('button', { name: 'Edit Callout heading', exact: true }));
    expect(screen.getByLabelText('Heading level').value).toBe('4');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const { draftPatch, operation } = latestOperation(chapter, onDraftChange, 'calloutTitle');
    expect(operation.props).toMatchObject({ level: 4 });
    const payload = payloadFor(chapter, 'informational', draftPatch);
    const derived = canonicalChapterToLegacy(payload.canonicalData, chapter).contentHtml;
    expect(derived).toContain('<h4');
    expect(derived).toContain('Original heading');
  });

  it('reopens a pending numbered-list flag without dropping paragraph-based items', async () => {
    const chapter = makeChapter({
      categoryId: 'cookbook', sectionType: 'recipe', layoutId: 'recipe-classic-card',
      structuredData: {
        pageStructure: 0,
        ingredientsHtml: '<p>One</p><p>Two</p>', ingredients: ['One', 'Two'],
        stepsHtml: '<p>Mix</p>', steps: ['Mix']
      }
    });
    const { onDraftChange } = renderWorkflow(chapter, 'cookbook');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Recipe ingredients', exact: true }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Numbered list/ }));
    await finishEditor();

    fireEvent.click(screen.getByRole('button', { name: 'Edit Recipe ingredients', exact: true }));
    expect(screen.getByRole('checkbox', { name: /Numbered list/ }).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const { draftPatch, operation } = latestOperation(chapter, onDraftChange, 'ingredientsHtml');
    expect(operation.props).toMatchObject({ ordered: true });
    const payload = payloadFor(chapter, 'cookbook', draftPatch);
    const derived = canonicalChapterToLegacy(payload.canonicalData, chapter).contentHtml;
    expect(derived).toContain('<ol');
    expect(derived).toContain('<li>One</li>');
    expect(derived).toContain('<li>Two</li>');
  });
});
