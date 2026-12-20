// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TemplateStructurePageRenderer from '../src/components/TemplateStructurePageRenderer.jsx';
import WritingStudioView from '../src/views/WritingStudioView.jsx';
import { TEMPLATES_BY_CATEGORY } from '../src/data/visualTemplatesCatalog.js';
import { canonicalBlocksToHtml, legacyChapterToCanonical } from '../shared/documentModel.mjs';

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

function withBlockPatch(chapter, pageIdx, field, patch = {}) {
  return {
    ...chapter,
    canonicalData: {
      ...chapter.canonicalData,
      pages: chapter.canonicalData.pages.map((page, index) => (
        index !== pageIdx
          ? page
          : {
              ...page,
              blocks: page.blocks.map((block) => (
                (block.props?.field || block.compatibility?.field) !== field
                  ? block
                  : {
                      ...block,
                      ...(patch.props ? { props: { ...block.props, ...patch.props } } : {}),
                      ...(patch.style ? { style: { ...block.style, ...patch.style } } : {})
                    }
              ))
            }
      ))
    }
  };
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

describe('Phase 3 active template semantic props rendering and clean editor', () => {
  it('omits More formatting from BlockTextEditor while preserving saved callout props and styles', async () => {
    const chapter = withBlockPatch(makeChapter(), 0, 'marginNote', {
      props: { title: 'Saved title', tone: 'warning' },
      style: { alignment: 'center' }
    });
    renderWorkflow(chapter, 'book');

    expect(document.querySelector('[data-block-field="marginNote"] .callout-tone-warning')).not.toBeNull();
    expect(document.querySelector('[data-block-field="marginNote"] .rich-preview').style.textAlign).toBe('center');

    fireEvent.click(screen.getByRole('button', { name: 'Edit Margin note', exact: true }));
    expect(screen.queryByText('More formatting')).toBeNull();
    expect(screen.queryByLabelText('Callout heading')).toBeNull();
    expect(screen.queryByLabelText('Callout tone')).toBeNull();
    expect(screen.queryByLabelText(/Alignment/)).toBeNull();
    await finishEditor();

    expect(document.querySelector('[data-block-field="marginNote"] .callout-tone-warning')).not.toBeNull();
    expect(document.querySelector('[data-block-field="marginNote"] .rich-preview').style.textAlign).toBe('center');
  });

  it('includes saved semantic props in the studio read-only preview without saving', () => {
    const template = TEMPLATES_BY_CATEGORY.book[0];
    const chapter = withBlockPatch(
      { ...makeChapter(), layoutId: template.layoutId },
      0,
      'marginNote',
      { props: { tone: 'warning' } }
    );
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

    fireEvent.click(screen.getByRole('button', { name: 'Preview this page as readers will see it, before saving' }));
    const dialog = screen.getByRole('dialog', { name: 'Preview this page' });
    expect(within(dialog).getByText('Margin words')).toBeTruthy();
    expect(dialog.querySelector('[data-block-field="marginNote"] .callout-tone-warning')).not.toBeNull();
    expect(within(dialog).queryByRole('button', { name: /Edit Margin note/ })).toBeNull();
    expect(onSaveChapter).not.toHaveBeenCalled();
  });

  it('keeps a second-page semantic preview on its own canonical page', () => {
    const template = TEMPLATES_BY_CATEGORY.book[0];
    const chapter = withBlockPatch(
      { ...makeTwoPageChapter(), layoutId: template.layoutId },
      1,
      'marginNote',
      { props: { tone: 'warning' } }
    );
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

    fireEvent.click(screen.getByRole('button', { name: 'Preview this page as readers will see it, before saving' }));
    const dialog = screen.getByRole('dialog', { name: 'Preview this page' });
    const previewBlock = dialog.querySelector('[data-block-field="marginNote"]');
    expect(previewBlock.textContent).toContain('Second margin');
    expect(previewBlock.querySelector('.callout-tone-warning')).not.toBeNull();
    expect(dialog.textContent).not.toContain('First margin');
  });

  it('shows the Written Style picker at the top of WritingStudioView and keeps legacy editors clean', () => {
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

    expect(screen.getByRole('group', { name: /Written style examples/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Margin note', exact: true }));
    expect(screen.queryByText('More formatting')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  });

  it('renders saved quote attribution, heading levels, and numbered lists in publication HTML', () => {
    const quoteBase = makeChapter();
    const quoteChapter = withBlockPatch(quoteBase, 0, 'epigraph', { props: { attribution: 'Integrated author' } });
    renderWorkflow(quoteChapter, 'book');
    expect(document.querySelector('[data-block-field="epigraph"]').textContent).toContain('Integrated author');
    expect(canonicalBlocksToHtml(quoteChapter.canonicalData.pages[0])).toContain('Integrated author');
    cleanup();

    const infoBase = makeChapter({
      categoryId: 'informational', sectionType: 'informational_unit', layoutId: 'info-reference-unit',
      structuredData: {
        pageStructure: 0, overview: '<p>Overview words</p>',
        calloutTitle: 'Original heading', calloutBody: '<p>Callout words</p>'
      }
    });
    const infoChapter = withBlockPatch(infoBase, 0, 'calloutTitle', { props: { level: 4 } });
    const infoDerived = canonicalBlocksToHtml(infoChapter.canonicalData.pages[0]);
    expect(infoDerived).toContain('<h4');
    expect(infoDerived).toContain('Original heading');

    const cookBase = makeChapter({
      categoryId: 'cookbook', sectionType: 'recipe', layoutId: 'recipe-classic-card',
      structuredData: {
        pageStructure: 0,
        ingredientsHtml: '<p>One</p><p>Two</p>', ingredients: ['One', 'Two'],
        stepsHtml: '<p>Mix</p>', steps: ['Mix']
      }
    });
    const cookChapter = withBlockPatch(cookBase, 0, 'ingredientsHtml', { props: { ordered: true } });
    const cookDerived = canonicalBlocksToHtml(cookChapter.canonicalData.pages[0]);
    expect(cookDerived).toContain('<ol');
    expect(cookDerived).toContain('<li>One</li>');
    expect(cookDerived).toContain('<li>Two</li>');
  });
});
