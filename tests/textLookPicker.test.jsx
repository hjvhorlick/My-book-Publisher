// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import BlockTextEditor from '../src/components/BlockTextEditor';
import RichTextField from '../src/components/RichTextField';
import TextLookPicker from '../src/components/TextLookPicker';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const rule = {
  label: 'Chapter text', formatLabel: 'Text', guidance: '', maxWords: 100,
  idealMinWords: 20, maxChars: 5000, rows: 6, singleLine: false,
  plainText: true, tools: {}
};

describe('compact named text-look picker', () => {
  it('previews a look via TextLookPicker and keeps BlockTextEditor clean', () => {
    const onChange = vi.fn();
    const { rerender, unmount } = render(
      <TextLookPicker value={{}} onChange={onChange} idPrefix="test-look" />
    );

    const picker = screen.getByLabelText('Text look');
    expect(picker.className).toContain('min-h-10');
    fireEvent.change(picker, { target: { value: 'verse' } });
    expect(onChange).toHaveBeenCalledWith({ textLook: 'verse' });

    rerender(<TextLookPicker value={{ textLook: 'verse' }} onChange={onChange} idPrefix="test-look" />);
    const sample = screen.getByTestId('text-look-sample');
    expect(sample.textContent).toBe('A line of verse');
    expect(sample.style.fontStyle).toBe('italic');
    expect(sample.style.fontSize).toBe('14pt');
    unmount();

    const onDone = vi.fn();
    render(
      <BlockTextEditor
        open
        plainText
        value="Poem words"
        rule={rule}
        fieldLabel="Chapter text"
        semanticBlock={{ id: 'block-look', type: 'paragraph', props: { value: 'Poem words' }, style: { textLook: 'verse' }, children: [] }}
        onDone={onDone}
        onCancel={() => {}}
      />
    );
    expect(screen.queryByLabelText('Text look')).toBeNull();
    expect(screen.queryByText('More formatting')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Done — put on page' }));
    expect(onDone).toHaveBeenCalledWith('Poem words', undefined);
  });

  it('renders the selected look as semantic text in the read-only page', () => {
    const html = renderToStaticMarkup(
      <RichTextField
        readOnly
        plainText
        value="Heading words"
        ariaLabel="Chapter text"
        semanticBlock={{ id: 'block-look', type: 'paragraph', props: { value: 'Heading words' }, style: { textLook: 'heading' }, children: [] }}
      />
    );
    expect(html).toContain('<h2');
    expect(html).toContain('data-text-look="heading"');
    expect(html).toContain('text-look-heading');
    expect(html).toContain('font-size:24pt');
    expect(html).toContain('Heading words');
  });

  it('keeps rich marks inline inside a named semantic wrapper', () => {
    const html = renderToStaticMarkup(
      <RichTextField
        readOnly
        value={'<p>First <strong>bold</strong></p><p>Second <em>italic</em></p>'}
        semanticBlock={{ id: 'block-rich-look', type: 'paragraph', props: { value: 'First bold' }, style: { textLook: 'heading' }, children: [] }}
      />
    );
    expect(html).toContain('<h2');
    expect(html).toContain('First <strong>bold</strong>');
    expect(html).toContain('Second <em>italic</em>');
    expect(html).not.toContain('<h2><p>');
    expect(html).not.toContain('</p></h2>');
  });
});
