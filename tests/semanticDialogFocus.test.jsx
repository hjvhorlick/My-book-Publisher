// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import TableInspector from '../src/components/TableInspector';
import BlockTextEditor from '../src/components/BlockTextEditor';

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
