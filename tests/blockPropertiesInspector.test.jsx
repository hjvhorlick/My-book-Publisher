// @vitest-environment jsdom
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import BlockPropertiesInspector from '../src/components/BlockPropertiesInspector.jsx';
import BlockTextEditor from '../src/components/BlockTextEditor.jsx';
import RichTextField from '../src/components/RichTextField.jsx';

const rule = {
  label: 'Test block', formatLabel: 'Text', guidance: '', maxWords: 5, idealMinWords: 1,
  maxChars: 200, rows: 3, singleLine: false, plainText: true, tools: {}
};

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('Phase 3 registry property controls', () => {
  it('edits heading, list, quote, and callout props with native controls and resets defaults', () => {
    const onChange = vi.fn();
    const { rerender } = render(<BlockPropertiesInspector block={{ type: 'heading', props: { level: 2 } }} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Heading level'), { target: { value: '4' } });
    expect(onChange).toHaveBeenLastCalledWith({ level: 4 });

    rerender(<BlockPropertiesInspector block={{ type: 'list', props: { ordered: false } }} onChange={onChange} />);
    fireEvent.click(screen.getByRole('checkbox', { name: /Numbered list/ }));
    expect(onChange).toHaveBeenLastCalledWith({ ordered: true });

    rerender(<BlockPropertiesInspector block={{ type: 'quote', props: { attribution: '' } }} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Quote attribution'), { target: { value: 'A. Author' } });
    expect(onChange).toHaveBeenLastCalledWith({ attribution: 'A. Author' });

    rerender(<BlockPropertiesInspector block={{ type: 'callout', props: { title: 'Old', tone: 'note' } }} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Callout heading'), { target: { value: 'New heading' } });
    expect(onChange).toHaveBeenLastCalledWith({ title: 'New heading', tone: 'note' });
    rerender(<BlockPropertiesInspector block={{ type: 'callout', props: { title: 'Old', tone: 'note' } }} value={{ title: 'New heading', tone: 'note' }} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Callout tone'), { target: { value: 'warning' } });
    expect(onChange).toHaveBeenLastCalledWith({ title: 'New heading', tone: 'warning' });
    fireEvent.click(screen.getByRole('button', { name: 'Reset block properties' }));
    expect(onChange).toHaveBeenLastCalledWith({ title: '', tone: 'note' });
  });

  it('does not invent property controls for paragraphs or structured diagrams', () => {
    const { container, rerender } = render(<BlockPropertiesInspector block={{ type: 'paragraph', props: {} }} />);
    expect(container.innerHTML).toBe('');
    rerender(<BlockPropertiesInspector block={{ type: 'diagram', props: { nodes: [] } }} />);
    expect(container.innerHTML).toBe('');
  });

  it('keeps BlockTextEditor free of the More formatting section while preserving property word counts', () => {
    const onDone = vi.fn();
    const semanticBlock = {
      id: 'callout-1', type: 'callout',
      props: { value: 'One two', title: 'Saved title', tone: 'warning' },
      style: { spaceAfterPt: 6 }, children: []
    };
    const { unmount } = render(<BlockTextEditor open plainText value="One two" rule={rule} fieldLabel="Margin note" semanticBlock={semanticBlock} onDone={onDone} onCancel={() => {}} />);
    expect(screen.queryByText('More formatting')).toBeNull();
    expect(screen.queryByLabelText('Callout heading')).toBeNull();
    expect(screen.queryByLabelText(/Space after/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Done — put on page' }));
    expect(onDone).toHaveBeenCalledWith('One two', undefined);
    unmount();

    const quoteBlock = { id: 'quote-1', type: 'quote', props: { attribution: 'Three four' }, style: {}, children: [] };
    render(<BlockTextEditor open plainText value="One two" rule={{ ...rule, maxWords: 3 }} semanticBlock={quoteBlock} onDone={onDone} onCancel={() => {}} />);
    fireEvent.change(screen.getByLabelText('Page text text'), { target: { value: 'One two extra' } });
    const done = screen.getByRole('button', { name: 'Done — put on page' });
    expect(done.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Trim to fit' }));
    expect(done.disabled).toBe(false);
    fireEvent.click(done);
    expect(onDone).toHaveBeenLastCalledWith('One', undefined);
  });

  it('renders escaped attribution, callout titles, and tone classes in active previews', () => {
    const quote = renderToStaticMarkup(<RichTextField
      readOnly value="<p>Readable <strong>quote</strong>.</p>"
      semanticBlock={{ type: 'quote', props: { attribution: 'A. <Author>' } }}
    />);
    expect(quote).toContain('Readable <strong>quote</strong>.');
    expect(quote).toContain('quote-attribution');
    expect(quote).toContain('A. &lt;Author&gt;');
    expect(quote).not.toContain('<Author>');

    const callout = renderToStaticMarkup(<RichTextField
      readOnly value="<p>Callout words</p>"
      semanticBlock={{ type: 'callout', props: { title: 'Tip <one>', tone: 'warning' } }}
    />);
    expect(callout).toContain('callout-tone-warning');
    expect(callout).toContain('callout-title');
    expect(callout).toContain('Tip &lt;one&gt;');
    expect(callout.indexOf('Tip &lt;one&gt;')).toBeLessThan(callout.indexOf('Callout words'));
    expect(callout).not.toContain('<one>');
  });
});
