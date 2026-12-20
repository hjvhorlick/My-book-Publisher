// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  ALL_WRITTEN_STYLES,
  WRITTEN_STYLES_BY_CATEGORY,
  getWrittenStylePreset,
  getWrittenStylesForCategory,
  writtenStyleToCssVars
} from '../src/data/writtenStyleCatalog.js';
import WrittenStylePicker from '../src/components/WrittenStylePicker.jsx';
import TemplateStructurePageRenderer from '../src/components/TemplateStructurePageRenderer.jsx';
import IntroductionPageEditor from '../src/components/IntroductionPageEditor.jsx';
import { TEMPLATES_BY_CATEGORY } from '../src/data/visualTemplatesCatalog.js';

const CATEGORIES = ['photobook', 'cookbook', 'magazine', 'storybook', 'informational', 'book'];

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('writtenStyleCatalog', () => {
  it('provides exactly 6 unique written styles for each of the 6 book categories (36 total)', () => {
    expect(Object.keys(WRITTEN_STYLES_BY_CATEGORY).sort()).toEqual([...CATEGORIES].sort());
    expect(ALL_WRITTEN_STYLES).toHaveLength(36);

    const ids = new Set();
    for (const cat of CATEGORIES) {
      const list = getWrittenStylesForCategory(cat);
      expect(list).toHaveLength(6);
      for (const preset of list) {
        expect(preset.categoryId).toBe(cat);
        expect(ids.has(preset.id)).toBe(false);
        ids.add(preset.id);
        expect(preset.name.length).toBeGreaterThan(2);
        expect(preset.sampleHeading.length).toBeGreaterThan(2);
        expect(preset.sampleSubheading.length).toBeGreaterThan(2);
        expect(preset.sampleParagraph.length).toBeGreaterThan(10);
        expect(preset.sampleSecondParagraph.length).toBeGreaterThan(10);
        expect(preset.sampleQuote.length).toBeGreaterThan(5);
        expect(preset.headingFont).toBeTruthy();
        expect(preset.bodyFont).toBeTruthy();
      }
    }
  });

  it('builds CSS custom properties for a chosen preset', () => {
    const preset = getWrittenStylePreset('storybook', 'storybook-bedtime-classic');
    expect(preset).not.toBeNull();
    const vars = writtenStyleToCssVars(preset, { accent: '#995522', border: '#CCAA66' });
    expect(vars['--ws-heading-font']).toBe(preset.headingFont);
    expect(vars['--ws-body-font']).toBe(preset.bodyFont);
    expect(vars['--ws-body-lh']).toBe(preset.lineHeight);
    expect(vars['--ws-accent']).toBe('#995522');
  });
});

describe('WrittenStylePicker', () => {
  it('renders 6 live visual example cards for each book category and saves selection book-wide', async () => {
    for (const cat of CATEGORIES) {
      const onUpdateProject = vi.fn().mockResolvedValue({});
      const onBeforeChange = vi.fn().mockResolvedValue(undefined);
      const notify = vi.fn();
      const presets = getWrittenStylesForCategory(cat);
      const { unmount } = render(
        <WrittenStylePicker
          project={{ id: `p-${cat}`, publicationType: cat, coverConfig: { writtenStyleId: presets[0].id } }}
          categoryId={cat}
          visualTemplate={TEMPLATES_BY_CATEGORY[cat][0]}
          onUpdateProject={onUpdateProject}
          onBeforeChange={onBeforeChange}
          notify={notify}
        />
      );

      for (const preset of presets) {
        const card = screen.getByTestId(`written-style-card-${preset.id}`);
        expect(card.textContent).toContain(preset.sampleHeading);
        expect(card.textContent).toContain(preset.sampleParagraph);
      }

      const second = presets[1];
      fireEvent.click(screen.getByTestId(`written-style-card-${second.id}`));
      await waitFor(() => {
        expect(onBeforeChange).toHaveBeenCalledTimes(1);
        expect(onUpdateProject).toHaveBeenCalledWith(expect.objectContaining({
          fontFamily: second.visualFontId,
          coverConfig: expect.objectContaining({
            writtenStyleId: second.id,
            fontFamily: second.visualFontId
          })
        }));
      });
      unmount();
    }
  });
});

describe('book-wide written style application', () => {
  it('applies data-written-style across chapter pages and the Introduction page', () => {
    const preset = getWrittenStylePreset('magazine', 'magazine-editorial-bold');
    const tpl = TEMPLATES_BY_CATEGORY.magazine[0];
    const project = {
      id: 'mag-1',
      title: 'City Pulse',
      publicationType: 'magazine',
      coverConfig: { writtenStyleId: preset.id, visualTemplateId: tpl.id }
    };
    const chapter = {
      id: 'ch-1',
      title: 'Cover Story',
      subtitle: '',
      layoutId: tpl.layoutId,
      structuredData: { pageStructure: 0, articleBody: '<p>Hello world</p>' }
    };

    const { container: pageContainer } = render(
      <TemplateStructurePageRenderer
        project={project}
        chapter={chapter}
        categoryId="magazine"
        visualTemplate={tpl}
        editable={false}
      />
    );
    const article = pageContainer.querySelector('article[data-written-style]');
    expect(article).not.toBeNull();
    expect(article.getAttribute('data-written-style')).toBe(preset.id);
    expect(article.className).toContain('written-style-scope');
    expect(article.style.getPropertyValue('--ws-heading-font')).toBe(preset.headingFont);

    const { container: introContainer } = render(
      <IntroductionPageEditor
        project={project}
        visualTemplate={tpl}
        introduction={{ title: 'Welcome', contentHtml: '<p>Opening words</p>' }}
        editable={false}
      />
    );
    const introPage = introContainer.querySelector('[data-written-style]');
    expect(introPage).not.toBeNull();
    expect(introPage.getAttribute('data-written-style')).toBe(preset.id);
    expect(introPage.className).toContain('written-style-scope');
  });
});
