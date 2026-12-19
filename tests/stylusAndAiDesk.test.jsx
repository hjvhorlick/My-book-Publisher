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
  generateWithProvider,
  recognizeHandwritingWithProvider
} = require('../server/aiProviders.js');

const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('stylus handwriting recognition and ChatGPT writing desk', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('flags placeholder API keys while accepting valid keys', () => {
    expect(isPlaceholderKey('MY_GEMINI_API_KEY')).toBe(true);
    expect(isPlaceholderKey('YOUR_OPENAI_KEY_HERE')).toBe(true);
    expect(isPlaceholderKey('PLACEHOLDER_123456')).toBe(true);
    expect(isPlaceholderKey('short')).toBe(true);
    expect(isPlaceholderKey('has space inside key')).toBe(true);
    expect(isPlaceholderKey('sk-proj-abc123def456ghi789')).toBe(false);
    expect(isPlaceholderKey('AIzaSyFakeValidLookingKey1234567890')).toBe(false);
  });

  it('recognizes handwriting via OpenAI (ChatGPT) Responses API input_image', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        output_text: 'Morning sunlight across the harbor.',
        usage: { input_tokens: 40, output_tokens: 8, total_tokens: 48 }
      })
    });

    const result = await recognizeHandwritingWithProvider({
      providerId: 'openai',
      apiKey: 'sk-proj-test-key-1234567890',
      model: 'gpt-6.1-terra',
      imageDataUrl: TINY_PNG,
      existingContext: 'Chapter one opens with'
    });

    expect(result.text).toBe('Morning sunlight across the harbor.');
    expect(result.model).toBe('gpt-6.1-terra');
    const [url, options] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/responses');
    const body = JSON.parse(options.body);
    expect(body.reasoning).toEqual({ effort: 'none' });
    const content = body.input[0].content;
    expect(content[1].type).toBe('input_image');
    expect(content[1].image_url).toBe(TINY_PNG);
  });

  it('recognizes handwriting via Google Gemini Vision inline_data and rejects Groq', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'quiet harbor' }] } }],
        usageMetadata: { promptTokenCount: 30, candidatesTokenCount: 3, totalTokenCount: 33 }
      })
    });

    const result = await recognizeHandwritingWithProvider({
      providerId: 'gemini',
      apiKey: 'AIzaSyTestKey1234567890abcdef',
      model: 'gemini-3.8-flash',
      imageDataUrl: TINY_PNG
    });
    expect(result.text).toBe('quiet harbor');
    const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(body.contents[0].parts[1].inline_data.mime_type).toBe('image/png');

    await expect(
      recognizeHandwritingWithProvider({
        providerId: 'groq',
        apiKey: 'gsk_test_key_1234567890',
        model: 'openai/gpt-oss-20b',
        imageDataUrl: TINY_PNG
      })
    ).rejects.toThrow(/does not support vision handwriting recognition/i);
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
        output_text: '<h3>Morning Notes</h3><p><strong>First light</strong> settled on the pier.</p>',
        usage: { input_tokens: 20, output_tokens: 15, total_tokens: 35 }
      })
    });

    const result = await generateWithProvider({
      providerId: 'openai',
      apiKey: 'sk-proj-test-key-1234567890',
      model: 'gpt-6.1-terra',
      prompt: 'Format this paragraph nicely.',
      maxWords: 60,
      responseFormat: 'html'
    });

    expect(result.text).toContain('<h3>Morning Notes</h3>');
    const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(body.instructions).toContain('clean semantic HTML');
  });

  it('renders Stylus Write, Writing ideas, Make it look good, and custom ChatGPT instruction box', () => {
    const rule = getTextSlotRule({ categoryId: 'book', fieldKey: 'chapterText', rows: 6, maxWords: 120 });
    const markup = renderToStaticMarkup(
      <BlockTextEditor
        open
        value="<p>Draft words.</p>"
        rule={rule}
        fieldLabel="Chapter manuscript"
        aiConfigured
        aiProviders={[
          { id: 'openai', name: 'OpenAI (ChatGPT)', configured: true },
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
    expect(markup).toContain('OpenAI (ChatGPT)');
    expect(markup).toContain('Auto (try saved providers)');
    expect(markup).toContain('key saved');
    expect(markup).not.toContain('· ready');
    expect(markup).toContain('Custom refinement instructions');
    expect(markup).toContain('Ask ChatGPT or AI');

    const padMarkup = renderToStaticMarkup(
      <StylusHandwritingPad open aiConfigured provider="openai" onInsertText={() => {}} />
    );
    expect(padMarkup).toContain('Stylus Live Write-to-Text');
    expect(padMarkup).toContain('Auto-type into section');
    expect(padMarkup).toContain('Pen only (palm reject)');
    expect(padMarkup).toContain('Convert now');
  });
});
