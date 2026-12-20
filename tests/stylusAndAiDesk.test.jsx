import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRequire } from 'node:module';
import BlockTextEditor from '../src/components/BlockTextEditor.jsx';
import StylusHandwritingPad from '../src/components/StylusHandwritingPad.jsx';
import { getTextSlotRule } from '../src/data/slotRules.js';

const require = createRequire(import.meta.url);
const {
  isPlaceholderKey,
  generateWithProvider
} = require('../server/aiProviders.js');

describe('local stylus handwriting and AI writing desk', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('flags placeholder API keys while accepting valid keys', () => {
    expect(isPlaceholderKey('MY_GEMINI_API_KEY')).toBe(true);
    expect(isPlaceholderKey('YOUR_API_KEY_HERE')).toBe(true);
    expect(isPlaceholderKey('PLACEHOLDER_123456')).toBe(true);
    expect(isPlaceholderKey('short')).toBe(true);
    expect(isPlaceholderKey('has space inside key')).toBe(true);
    expect(isPlaceholderKey('sk-proj-abc123def456ghi789')).toBe(false);
    expect(isPlaceholderKey('AIzaSyFakeValidLookingKey1234567890')).toBe(false);
  });

  it('fails over to the next Gemini model when the first model times out', async () => {
    const timeoutErr = new Error('The operation timed out.');
    timeoutErr.name = 'TimeoutError';

    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(timeoutErr)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: 'Recovered draft.' }] } }],
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2, totalTokenCount: 12 }
        })
      });

    const result = await generateWithProvider({
      providerId: 'gemini',
      apiKey: 'AIzaSyTestKey1234567890abcdef',
      model: 'gemini-3.8-flash',
      prompt: 'Write a short opening sentence.',
      maxWords: 20
    });

    expect(result.text).toBe('Recovered draft.');
    expect(result.model).toBe('gemini-3.5-flash-lite');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('uses semantic HTML instructions when responseFormat is html', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: '<h3>Morning Notes</h3><p><strong>First light</strong> settled on the pier.</p>' }] } }],
        usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 15, totalTokenCount: 35 }
      })
    });

    const result = await generateWithProvider({
      providerId: 'gemini',
      apiKey: 'AIzaSyTestKey1234567890abcdef',
      model: 'gemini-3.8-flash',
      prompt: 'Format this paragraph nicely.',
      maxWords: 60,
      responseFormat: 'html'
    });

    expect(result.text).toContain('<h3>Morning Notes</h3>');
    const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(body.systemInstruction.parts[0].text).toContain('clean semantic HTML');
  });

  it('renders Stylus Write, Writing ideas, Make it look good, and Gemini custom instruction box', () => {
    const rule = getTextSlotRule({ categoryId: 'book', fieldKey: 'chapterText', rows: 6, maxWords: 120 });
    const markup = renderToStaticMarkup(
      <BlockTextEditor
        open
        value="<p>Draft words.</p>"
        rule={rule}
        fieldLabel="Chapter manuscript"
        aiConfigured
        aiProviders={[
          { id: 'gemini', name: 'Google Gemini', configured: true }
        ]}
        aiContext={{ categoryId: 'book', fieldKey: 'chapterText', bookTitle: 'Harbor Light' }}
        onCancel={() => {}}
        onDone={() => {}}
      />
    );

    expect(markup).toContain('Stylus Write');
    expect(markup).toContain('Writing ideas');
    expect(markup).toContain('Make it look good');
    expect(markup).toContain('Google Gemini');
    expect(markup).toContain('key saved');
    expect(markup).not.toContain('OpenAI');
    expect(markup).not.toContain('ChatGPT');
    expect(markup).not.toContain('Groq');
    expect(markup).toContain('Custom refinement instructions');
    expect(markup).toContain('Ask Gemini');

    const padMarkup = renderToStaticMarkup(
      <StylusHandwritingPad open onInsertText={() => {}} />
    );
    expect(padMarkup).toContain('Stylus Live Write-to-Text');
    expect(padMarkup).toContain('On-device · no upload');
    expect(padMarkup).toContain('Auto-type into section');
    expect(padMarkup).toContain('review is the default');
    expect(padMarkup).toContain('Pen only (palm reject)');
    expect(padMarkup).toContain('Convert now');
    expect(padMarkup).not.toContain('open API settings');
  });
});
