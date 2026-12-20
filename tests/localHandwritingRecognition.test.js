import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import {
  LocalHandwritingRecognizer,
  createLocalOcrOptions,
  createLocalPipelineConfig,
  normalizeOcrResults
} from '../src/services/localHandwritingRecognition.js';

const require = createRequire(import.meta.url);

class FakeWorker {
  constructor() {
    this.messages = [];
    this.terminated = false;
    this.predictCount = 0;
  }

  postMessage(message) {
    this.messages.push(message);
    queueMicrotask(() => {
      if (message.type === 'init') {
        this.onmessage?.({ data: {
          kind: 'worker-transport-response',
          status: 'success',
          requestId: message.requestId,
          payload: { summary: { backend: 'wasm' }, modelConfig: {} }
        } });
      } else if (message.type === 'predict') {
        this.predictCount += 1;
        this.onmessage?.({ data: {
          kind: 'worker-transport-response',
          status: 'success',
          requestId: message.requestId,
          payload: [{ items: [{ text: `Local line ${this.predictCount}`, score: 0.97 }], metrics: { totalMs: 10 } }]
        } });
      }
    });
  }

  terminate() {
    this.terminated = true;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('local handwriting recognition transport', () => {
  it('matches the pinned SDK normalized pipeline and uses only explicit local assets', () => {
    const baseUrl = 'https://books.example/';
    const config = createLocalPipelineConfig(baseUrl);
    expect(config.assets.det.url).toBe('https://books.example/handwriting/models/det.tar');
    expect(config.assets.rec.url).toBe('https://books.example/handwriting/models/rec.tar');
    expect(config.raw).toBeTruthy();

    const options = createLocalOcrOptions(baseUrl);
    const serialized = JSON.stringify(options);
    expect(serialized).not.toContain('cdn.jsdelivr.net');
    expect(serialized).not.toContain('huggingface.co');
    expect(serialized).not.toContain('openai.com');
    expect(serialized).not.toContain('googleapis.com');
    expect(options.pipelineConfig.assets.det.url).toBe('https://books.example/handwriting/models/det.tar');
    expect(options.pipelineConfig.assets.rec.url).toBe('https://books.example/handwriting/models/rec.tar');
    expect(options.ortOptions).toMatchObject({
      backend: 'wasm',
      numThreads: 1,
      simd: true,
      proxy: false,
      disableWasmProxy: true,
      wasmPaths: {
        mjs: 'https://books.example/handwriting/ort/ort-wasm-simd-threaded.mjs',
        wasm: 'https://books.example/handwriting/ort/ort-wasm-simd-threaded.wasm'
      }
    });
    expect(options).not.toHaveProperty('fetch');
    expect(options.pipelineConfig.runtimeDefaults.text_det_limit_side_len).toBe(64);
  });

  it('rejects credentialed asset origins', () => {
    expect(() => createLocalOcrOptions('https://user:secret@books.example/')).toThrow(/credentials/);
  });

  it('cleans lines, computes confidence, and flags uncertain results for review', () => {
    expect(normalizeOcrResults([{ items: [
      { text: '  Hello   local', score: 0.95 },
      { text: 'writer\n', score: 0.85 },
      { text: '   ', score: 0.1 }
    ] }])).toMatchObject({ text: 'Hello local writer', lineCount: 2, lowConfidence: false });

    expect(normalizeOcrResults([{ items: [{ text: 'Uncertain', score: 0.42 }] }])).toMatchObject({
      text: 'Uncertain',
      lowConfidence: true
    });
    expect(normalizeOcrResults([])).toMatchObject({ text: '', lineCount: 0, lowConfidence: false });
  });

  it('initializes one worker, serializes predictions, and disposes it', async () => {
    const worker = new FakeWorker();
    const workerFactory = vi.fn(() => worker);
    const bitmap = { close: vi.fn() };
    vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap));
    const recognizer = new LocalHandwritingRecognizer({
      workerFactory,
      baseUrl: 'https://books.example/'
    });

    const first = await recognizer.recognize({ width: 100, height: 60 });
    const second = await recognizer.recognize({ width: 100, height: 60 });
    expect(first.text).toBe('Local line 1');
    expect(second.text).toBe('Local line 2');
    expect(workerFactory).toHaveBeenCalledTimes(1);
    expect(worker.messages.filter((message) => message.type === 'init')).toHaveLength(1);
    expect(worker.messages.filter((message) => message.type === 'predict')).toHaveLength(2);
    expect(worker.messages.every((message) => message.kind === 'worker-transport-request')).toBe(true);
    const init = worker.messages.find((message) => message.type === 'init');
    expect(init.payload.options.pipelineConfig.assets.det.url).toMatch(/^https:\/\/books\.example\//);
    const predict = worker.messages.find((message) => message.type === 'predict');
    expect(predict.payload.sources[0]).toEqual({ kind: 'imageBitmap', imageBitmap: bitmap });

    recognizer.dispose();
    expect(worker.terminated).toBe(true);
    await expect(recognizer.recognize({})).rejects.toThrow(/disposed/);
  });

  it('surfaces worker failures without trying another provider', async () => {
    const worker = new FakeWorker();
    worker.postMessage = (message) => {
      queueMicrotask(() => worker.onmessage?.({ data: {
        kind: 'worker-transport-response',
        status: 'error',
        requestId: message.requestId,
        error: { name: 'Error', message: 'Blocked external handwriting OCR request' }
      } }));
    };
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ close: vi.fn() })));
    const recognizer = new LocalHandwritingRecognizer({ workerFactory: () => worker, baseUrl: 'https://books.example/' });
    await expect(recognizer.recognize({})).rejects.toThrow(/Blocked external/);
    expect(worker.messages).toHaveLength(0);
    recognizer.dispose();
  });

  it('constructs the vendored same-origin worker by default and rejects an external base', async () => {
    vi.stubGlobal('location', { origin: 'https://books.example' });
    const worker = new FakeWorker();
    const WorkerSpy = vi.fn(function (url, options) {
      worker.url = url;
      worker.options = options;
      return worker;
    });
    vi.stubGlobal('Worker', WorkerSpy);
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ close: vi.fn() })));

    expect(() => new LocalHandwritingRecognizer({ baseUrl: 'https://cdn.example/' })).toThrow(/own origin/);
    const recognizer = new LocalHandwritingRecognizer();
    await recognizer.recognize({});
    expect(WorkerSpy).toHaveBeenCalledWith(
      'https://books.example/handwriting/paddleocr-worker.js',
      { type: 'module', name: 'book-publisher-local-handwriting' }
    );
    recognizer.dispose();
  });

  it('removes the obsolete cloud handwriting route and provider export', () => {
    const router = require('../server/routes/aiRoutes.js');
    const paths = router.stack.filter((layer) => layer.route).map((layer) => layer.route.path);
    expect(paths).not.toContain('/recognize-handwriting');
    expect(require('../server/aiProviders.js').recognizeHandwritingWithProvider).toBeUndefined();
  });
});
