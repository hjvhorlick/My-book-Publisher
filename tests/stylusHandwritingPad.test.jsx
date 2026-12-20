// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StylusHandwritingPad from '../src/components/StylusHandwritingPad.jsx';

const recognizer = vi.hoisted(() => ({ recognize: vi.fn(), dispose: vi.fn() }));
vi.mock('../src/services/localHandwritingRecognition.js', () => ({
  LocalHandwritingRecognizer: class {
    recognize(...args) { return recognizer.recognize(...args); }
    dispose(...args) { return recognizer.dispose(...args); }
  }
}));

function canvasContext() {
  return {
    save: vi.fn(), restore: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(),
    moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), setLineDash: vi.fn(),
    arc: vi.fn(), fill: vi.fn(), quadraticCurveTo: vi.fn(), scale: vi.fn(), translate: vi.fn(),
    setTransform: vi.fn()
  };
}

async function drawAndConvert() {
  const canvas = screen.getByRole('img', { name: /Handwriting input pad/ });
  fireEvent.pointerDown(canvas, { button: 0, pointerId: 7, pointerType: 'pen', clientX: 30, clientY: 40, pressure: 0.6 });
  fireEvent.pointerMove(canvas, { pointerId: 7, pointerType: 'pen', clientX: 80, clientY: 70, pressure: 0.7 });
  fireEvent.pointerUp(canvas, { pointerId: 7, pointerType: 'pen', clientX: 80, clientY: 70, pressure: 0 });
  fireEvent.click(screen.getByRole('button', { name: 'Convert now' }));
  await waitFor(() => expect(recognizer.recognize).toHaveBeenCalledTimes(1));
}

describe('StylusHandwritingPad review policy', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => canvasContext());
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 180, width: 640, height: 180,
      toJSON: () => ({})
    });
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });

  afterEach(() => {
    cleanup();
    recognizer.recognize.mockReset();
    recognizer.dispose.mockReset();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('reviews by default and inserts the edited preview, not the raw OCR text', async () => {
    recognizer.recognize.mockResolvedValue({ text: 'CAT', confidence: 0.99, lowConfidence: false });
    const onInsertText = vi.fn();
    render(<StylusHandwritingPad open onInsertText={onInsertText} />);

    const autoType = screen.getByRole('checkbox', { name: /Auto-type into section/ });
    expect(autoType.checked).toBe(false);
    await drawAndConvert();
    const preview = await screen.findByLabelText('Recognized handwriting preview');
    expect(preview.value).toBe('CAT');
    expect(onInsertText).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toContain('review and edit below');

    fireEvent.change(preview, { target: { value: 'CAT — edited' } });
    fireEvent.click(screen.getByRole('button', { name: 'Insert' }));
    expect(onInsertText).toHaveBeenCalledWith('CAT — edited');
    expect(onInsertText).not.toHaveBeenCalledWith('CAT');
  });

  it('keeps a low-confidence result editable even when Auto-type is enabled', async () => {
    recognizer.recognize.mockResolvedValue({ text: 'ca7', confidence: 0.42, lowConfidence: true });
    const onInsertText = vi.fn();
    render(<StylusHandwritingPad open onInsertText={onInsertText} />);

    fireEvent.click(screen.getByRole('checkbox', { name: /Auto-type into section/ }));
    await drawAndConvert();
    const preview = await screen.findByLabelText('Recognized handwriting preview');
    expect(preview.value).toBe('ca7');
    expect(onInsertText).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toContain('recognizer was uncertain');

    fireEvent.change(preview, { target: { value: 'cat' } });
    fireEvent.click(screen.getByRole('button', { name: 'Insert' }));
    expect(onInsertText).toHaveBeenCalledExactlyOnceWith('cat');
  });

  it('disposes the local worker when the pad unmounts', async () => {
    recognizer.recognize.mockResolvedValue({ text: 'CAT', confidence: 0.99, lowConfidence: false });
    const view = render(<StylusHandwritingPad open />);
    await drawAndConvert();
    await screen.findByLabelText('Recognized handwriting preview');
    view.unmount();
    expect(recognizer.dispose).toHaveBeenCalledTimes(1);
  });
});
