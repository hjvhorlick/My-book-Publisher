// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import TableInspector from '../src/components/TableInspector';
import BlockTextEditor from '../src/components/BlockTextEditor';
import PagePreviewModal from '../src/components/PagePreviewModal';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('Phase 3 semantic dialog keyboard behavior', () => {
  it('focuses the table caption, traps Tab, and saves keyboard-edited cells', () => {
    const onSave = vi.fn();
    render(
      <TableInspector
        open
        value={{ caption: 'Old caption', headers: ['Old header'], rows: [['Old cell']], summary: 'Summary' }}
        onSave={onSave}
        onCancel={() => {}}
      />
    );
    const caption = screen.getByLabelText('Table caption');
    expect(document.activeElement).toBe(caption);
    fireEvent.change(caption, { target: { value: 'Keyboard caption' } });
    fireEvent.change(screen.getByLabelText('Column 1 header'), { target: { value: 'Keyboard header' } });
    fireEvent.change(screen.getByLabelText('Row 1, column 1'), { target: { value: 'Keyboard cell' } });

    const close = screen.getByRole('button', { name: 'Close table inspector' });
    const save = screen.getByRole('button', { name: 'Save table' });
    save.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      table: expect.objectContaining({
        caption: 'Keyboard caption', headers: ['Keyboard header'], rows: [['Keyboard cell']]
      })
    }));
  });

  it('moves focus to an adjacent row control after removing the last row', () => {
    render(
      <TableInspector
        open
        value={{ caption: '', headers: ['Header'], rows: [['First'], ['Last']], summary: '' }}
        onSave={() => {}}
        onCancel={() => {}}
      />
    );
    const removeLast = screen.getByRole('button', { name: 'Remove row 2' });
    removeLast.focus();
    fireEvent.click(removeLast);

    expect(screen.queryByRole('button', { name: 'Remove row 2' })).toBeNull();
    const removeOnly = screen.getByRole('button', { name: 'Remove row 1' });
    expect(document.activeElement).toBe(removeOnly);

    fireEvent.click(removeOnly);
    expect(screen.queryByRole('button', { name: /Remove row/ })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add row' }));
  });

  it('moves focus to an adjacent column control after removing the last column', () => {
    render(
      <TableInspector
        open
        value={{ caption: '', headers: ['First', 'Last'], rows: [['A', 'B']], summary: '' }}
        onSave={() => {}}
        onCancel={() => {}}
      />
    );
    const removeLast = screen.getByRole('button', { name: 'Remove column 2' });
    removeLast.focus();
    fireEvent.click(removeLast);

    expect(screen.queryByRole('button', { name: 'Remove column 2' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Remove column 1' }));
  });

  it('keeps the link form open and reports failure when the browser rejects createLink', () => {
    document.execCommand = vi.fn(() => false);
    render(<BlockTextEditor open value="<p>Readable words</p>" fieldLabel="Chapter text" onCancel={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add link' }));
    fireEvent.change(screen.getByLabelText('Link URL or email'), { target: { value: 'https://example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply link' }));
    expect(document.execCommand).toHaveBeenCalledWith('createLink', false, 'https://example.com');
    expect(screen.getByText(/browser could not add this link/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Apply link' })).toBeTruthy();
    expect(screen.queryByText(/^Link added\./)).toBeNull();
  });

  it('traps focus in the page preview and restores it to the invoking control', () => {
    function Harness() {
      const [open, setOpen] = React.useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Open preview</button>
          <PagePreviewModal open={open} onClose={() => setOpen(false)} onSave={() => {}}>
            <button type="button">Preview content action</button>
          </PagePreviewModal>
          <button type="button">Outside action</button>
        </>
      );
    }

    render(<Harness />);
    const invoke = screen.getByRole('button', { name: 'Open preview' });
    invoke.focus();
    fireEvent.click(invoke);
    const dialog = screen.getByRole('dialog', { name: 'Page preview' });
    const close = within(dialog).getByRole('button', { name: 'Close page preview' });
    expect(document.activeElement).toBe(close);

    const save = within(dialog).getByRole('button', { name: 'Save Page' });
    save.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(close);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Page preview' })).toBeNull();
    expect(document.activeElement).toBe(invoke);
  });

  it('restores focus to the invoking control when a text editor closes with Escape', () => {
    const onCancel = vi.fn();
    const invoke = document.createElement('button');
    document.body.appendChild(invoke);
    invoke.focus();
    const view = render(<BlockTextEditor open plainText value="Readable" fieldLabel="Chapter text" onCancel={onCancel} />);
    expect(document.activeElement).toBe(screen.getByLabelText('Chapter text text'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledOnce();
    view.unmount();
    expect(document.activeElement).toBe(invoke);
  });
});
