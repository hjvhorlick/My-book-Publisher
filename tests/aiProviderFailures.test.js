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

  it('removes legacy paid provider rows, rejects OpenAI/Groq routes, and uses saved Gemini keys', async () => {
    const geminiKey = 'AIza-test-gemini-saved-key-000000000';
    const environmentKey = 'AIza-test-different-environment-key-0000';

    const openAiSave = await request(app)
      .put('/api/ai/providers/openai')
      .set(auth(token))
      .send({ apiKey: 'sk-test-openai-saved-key-0000000000', model: 'gpt-6.1-terra', priority: 1 });
    expect(openAiSave.status).toBe(404);

    const groqSave = await request(app)
      .put('/api/ai/providers/groq')
      .set(auth(token))
      .send({ apiKey: 'gsk_test-groq-saved-key-00000000000', model: 'openai/gpt-oss-20b', priority: 2 });
    expect(groqSave.status).toBe(404);

    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO ai_provider_settings (user_id, provider, encrypted_api_key, model, priority, created_at, updated_at)
      VALUES (?, 'openai', ?, 'gpt-6.1-terra', 1, ?, ?), (?, 'groq', ?, 'openai/gpt-oss-20b', 2, ?, ?)
    `).run(userId, encryptCredential('sk-legacy-openai-000000'), now, now, userId, encryptCredential('gsk_legacy_groq_000000'), now, now);

    const geminiSave = await request(app)
      .put('/api/ai/providers/gemini')
      .set(auth(token))
      .send({ apiKey: geminiKey, model: 'gemini-3.8-flash', priority: 1 });
    expect(geminiSave.status).toBe(200);

    initDatabase();
    const legacyRows = db.prepare(`
      SELECT provider FROM ai_provider_settings WHERE user_id = ? AND provider IN ('openai', 'groq')
    `).all(userId);
    expect(legacyRows).toEqual([]);

    process.env.GEMINI_API_KEY = environmentKey;
    const fetchMock = vi.fn(async (url) => {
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
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(generated.body.triedProviders).toEqual(['Google Gemini']);
    expect(generated.body.providerErrors).toHaveLength(1);
    expect(generated.body.error).toContain('Google Gemini (gemini-3.8-flash): API key not valid. Please pass a valid API key.');
    expect(fetchMock.mock.calls[0][1].headers['x-goog-api-key']).toBe(geminiKey);
    expect(fetchMock.mock.calls[0][1].headers['x-goog-api-key']).not.toBe(environmentKey);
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
