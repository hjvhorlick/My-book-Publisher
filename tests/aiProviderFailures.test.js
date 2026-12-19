import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import path from 'node:path';
import fs from 'node:fs';

const testDbPath = path.join(__dirname, '..', 'data', `ai-provider-failures-${Date.now()}.db`);
const originalEnv = {
  DB_PATH: process.env.DB_PATH,
  AI_CREDENTIAL_ENCRYPTION_KEY: process.env.AI_CREDENTIAL_ENCRYPTION_KEY,
  FOLIO_QUILL_DEMO_MODE: process.env.FOLIO_QUILL_DEMO_MODE,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY
};
process.env.DB_PATH = testDbPath;
process.env.AI_CREDENTIAL_ENCRYPTION_KEY = 'vitest-ai-provider-failure-regression-key';
process.env.FOLIO_QUILL_DEMO_MODE = 'false';
delete process.env.GEMINI_API_KEY;

const { createApp } = require('../server/index');
const { db, initDatabase } = require('../server/db');
const { encryptCredential, decryptCredential } = require('../server/aiCredentialCrypto');
const { PROVIDERS } = require('../server/aiProviders');

const auth = (token) => ({ Authorization: `Bearer ${token}` });
const prompt = 'Write a concise opening for this book field.';

describe('AI provider failure regressions', () => {
  let app;
  let token;
  let userId;

  beforeAll(async () => {
    app = createApp();
    const registration = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'ai-provider-failures@example.com',
        password: 'StrongPassword123!',
        name: 'Provider Test Author'
      });
    expect(registration.status).toBe(201);
    token = registration.body.token;
    userId = db.prepare('SELECT user_id FROM sessions WHERE token = ?').get(token).user_id;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env.FOLIO_QUILL_DEMO_MODE = 'false';
    delete process.env.GEMINI_API_KEY;
  });

  afterAll(() => {
    for (const [name, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        if (fs.existsSync(`${testDbPath}${suffix}`)) fs.unlinkSync(`${testDbPath}${suffix}`);
      } catch {
        // Ignore cleanup errors.
      }
    }
  });

  it('seeds a missing demo key without overwriting saved credentials on restart', () => {
    const environmentKey = 'AIza-test-environment-key-000000000000';
    const savedKey = 'AIza-test-author-saved-key-00000000000';
    process.env.FOLIO_QUILL_DEMO_MODE = 'true';
    process.env.GEMINI_API_KEY = environmentKey;

    initDatabase();
    let row = db.prepare(`
      SELECT * FROM ai_provider_settings WHERE user_id = 'user-demo-clara' AND provider = 'gemini'
    `).get();
    expect(row).toBeTruthy();
    expect(decryptCredential(row.encrypted_api_key)).toBe(environmentKey);
    expect(row.model).toBe(PROVIDERS.gemini.defaultModel);

    db.prepare(`
      UPDATE ai_provider_settings
      SET encrypted_api_key = ?, model = ?, priority = ?, last_error = ?
      WHERE user_id = 'user-demo-clara' AND provider = 'gemini'
    `).run(encryptCredential(savedKey), 'gemini-3.8-flash', 7, 'keep this diagnostic');

    initDatabase();
    row = db.prepare(`
      SELECT * FROM ai_provider_settings WHERE user_id = 'user-demo-clara' AND provider = 'gemini'
    `).get();
    expect(decryptCredential(row.encrypted_api_key)).toBe(savedKey);
    expect(row.model).toBe('gemini-3.8-flash');
    expect(row.priority).toBe(7);
    expect(row.last_error).toBe('keep this diagnostic');
  });

  it('migrates the retired OpenAI model, uses saved keys, and reports every Auto error', async () => {
    const openAiKey = 'sk-test-openai-saved-key-0000000000';
    const geminiKey = 'AIza-test-gemini-saved-key-000000000';
    const environmentKey = 'AIza-test-different-environment-key-0000';

    const openAiSave = await request(app)
      .put('/api/ai/providers/openai')
      .set(auth(token))
      .send({ apiKey: openAiKey, model: 'gpt-5-mini', priority: 1 });
    expect(openAiSave.status).toBe(200);
    const geminiSave = await request(app)
      .put('/api/ai/providers/gemini')
      .set(auth(token))
      .send({ apiKey: geminiKey, model: 'gemini-3.8-flash', priority: 2 });
    expect(geminiSave.status).toBe(200);

    initDatabase();
    const migrated = db.prepare(`
      SELECT model FROM ai_provider_settings WHERE user_id = ? AND provider = 'openai'
    `).get(userId);
    expect(migrated.model).toBe('gpt-6.1-terra');

    process.env.GEMINI_API_KEY = environmentKey;
    const fetchMock = vi.fn(async (url) => {
      if (String(url).includes('api.openai.com')) {
        return {
          ok: false,
          status: 404,
          json: async () => ({ error: { message: 'model is retired' } })
        };
      }
      if (String(url).includes('generativelanguage.googleapis.com')) {
        return {
          ok: false,
          status: 400,
          json: async () => ({ error: { message: 'API key not valid. Please pass a valid API key.' } })
        };
      }
      throw new Error(`Unexpected test URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const generated = await request(app)
      .post('/api/ai/generate')
      .set(auth(token))
      .send({ prompt, maxWords: 40, provider: 'auto' });

    expect(generated.status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(generated.body.triedProviders).toEqual(['OpenAI (ChatGPT)', 'Google Gemini']);
    expect(generated.body.providerErrors).toHaveLength(2);
    expect(generated.body.error).toContain('OpenAI (ChatGPT) (gpt-6.1-terra): model is retired');
    expect(generated.body.error).toContain('Google Gemini (gemini-3.8-flash): API key not valid. Please pass a valid API key.');

    const openAiCall = fetchMock.mock.calls.find(([url]) => String(url).includes('api.openai.com'));
    const openAiBody = JSON.parse(openAiCall[1].body);
    expect(openAiCall[1].headers.Authorization).toBe(`Bearer ${openAiKey}`);
    expect(openAiBody.model).toBe('gpt-6.1-terra');
    expect(openAiBody.reasoning).toEqual({ effort: 'low' });

    const geminiCalls = fetchMock.mock.calls.filter(([url]) => String(url).includes('generativelanguage.googleapis.com'));
    expect(geminiCalls).toHaveLength(1);
    expect(geminiCalls[0][1].headers['x-goog-api-key']).toBe(geminiKey);
    expect(geminiCalls[0][1].headers['x-goog-api-key']).not.toBe(environmentKey);

    fetchMock.mockClear();
    const explicit = await request(app)
      .post('/api/ai/generate')
      .set(auth(token))
      .send({ prompt, maxWords: 40, provider: 'openai' });
    expect(explicit.status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('api.openai.com');
    expect(explicit.body.error).toContain('OpenAI (ChatGPT)');
    expect(explicit.body.error).not.toContain('Google Gemini');
    expect(explicit.body.providerErrors).toHaveLength(1);
  });

  it('does not substitute an environment key when a saved credential cannot be decrypted', async () => {
    const savedKey = 'AIza-test-decryption-saved-key-00000000';
    const save = await request(app)
      .put('/api/ai/providers/gemini')
      .set(auth(token))
      .send({ apiKey: savedKey, model: 'gemini-3.8-flash', priority: 1 });
    expect(save.status).toBe(200);
    db.prepare(`
      UPDATE ai_provider_settings SET encrypted_api_key = 'malformed'
      WHERE user_id = ? AND provider = 'gemini'
    `).run(userId);
    process.env.GEMINI_API_KEY = 'AIza-test-environment-must-not-be-used-0000';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const tested = await request(app)
      .post('/api/ai/providers/gemini/test')
      .set(auth(token))
      .send({});

    expect(tested.status).toBe(502);
    expect(tested.body.error).toContain('saved API key could not be read');
    expect(tested.body.error).toContain('Save the key again');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('still supports an environment Gemini key when the account has no saved provider', async () => {
    const registration = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'ai-environment-only@example.com',
        password: 'StrongPassword123!',
        name: 'Environment Test Author'
      });
    expect(registration.status).toBe(201);
    const environmentKey = 'AIza-test-environment-only-key-000000000';
    process.env.GEMINI_API_KEY = environmentKey;
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Environment key worked.' }] } }],
        usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 3, totalTokenCount: 11 }
      })
    });
    vi.stubGlobal('fetch', fetchMock);

    const generated = await request(app)
      .post('/api/ai/generate')
      .set(auth(registration.body.token))
      .send({ prompt, maxWords: 20, provider: 'auto' });

    expect(generated.status).toBe(200);
    expect(generated.body.provider).toBe('gemini');
    expect(generated.body.text).toBe('Environment key worked.');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].headers['x-goog-api-key']).toBe(environmentKey);
  });
});
