const REQUEST_KIND = 'worker-transport-request';
const RESPONSE_KIND = 'worker-transport-response';
export const LOW_CONFIDENCE_THRESHOLD = 0.8;

function localAssetUrl(baseUrl, relativePath) {
  const url = new URL(relativePath, baseUrl);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Local handwriting assets require an HTTP(S) origin.');
  }
  if (url.username || url.password) throw new Error('Local handwriting asset URLs cannot contain credentials.');
  return url.href;
}

/**
 * Normalized pipeline shape consumed by PaddleOCR.js 0.4.2's official worker.
 * The unit tests compare this with the SDK's own normalizeOcrPipelineConfig().
 */
export function createLocalPipelineConfig(baseUrl) {
  const detUrl = localAssetUrl(baseUrl, 'handwriting/models/det.tar');
  const recUrl = localAssetUrl(baseUrl, 'handwriting/models/rec.tar');
  const raw = {
    pipeline_name: 'OCR',
    batch_size: 1,
    SubModules: {
      TextDetection: {
        model_name: 'PP-OCRv6_small_det',
        model_dir: { url: detUrl },
        batch_size: 1,
        limit_side_len: 64,
        limit_type: 'min',
        max_side_limit: 4000,
        thresh: 0.3,
        box_thresh: 0.6,
        unclip_ratio: 1.5
      },
      TextRecognition: {
        model_name: 'PP-OCRv6_small_rec',
        model_dir: { url: recUrl },
        batch_size: 1,
        score_thresh: 0
      }
    }
  };
  return {
    pipelineName: 'OCR',
    raw,
    warnings: [],
    unsupportedFeatures: [],
    modelSelection: {
      textDetectionModelName: 'PP-OCRv6_small_det',
      textRecognitionModelName: 'PP-OCRv6_small_rec'
    },
    assets: { det: { url: detUrl }, rec: { url: recUrl } },
    runtimeDefaults: {
      text_det_limit_side_len: 64,
      text_det_limit_type: 'min',
      text_det_max_side_limit: 4000,
      text_det_thresh: 0.3,
      text_det_box_thresh: 0.6,
      text_det_unclip_ratio: 1.5,
      text_rec_score_thresh: 0
    },
    pipelineBatchSize: 1,
    textDetectionBatchSize: 1,
    textRecognitionBatchSize: 1
  };
}

export function createLocalOcrOptions(baseUrl) {
  return {
    pipelineConfig: createLocalPipelineConfig(baseUrl),
    ortOptions: {
      backend: 'wasm',
      wasmPaths: {
        mjs: localAssetUrl(baseUrl, 'handwriting/ort/ort-wasm-simd-threaded.mjs'),
        wasm: localAssetUrl(baseUrl, 'handwriting/ort/ort-wasm-simd-threaded.wasm')
      },
      numThreads: 1,
      simd: true,
      proxy: false,
      disableWasmProxy: true
    }
  };
}

export function normalizeOcrResults(results) {
  const items = (Array.isArray(results) ? results : []).flatMap((result) => (
    Array.isArray(result?.items) ? result.items : []
  ));
  const lines = items.map((item) => String(item?.text || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const scores = items
    .filter((item) => String(item?.text || '').trim())
    .map((item) => Number(item?.score))
    .filter((score) => Number.isFinite(score));
  const confidence = scores.length
    ? scores.reduce((sum, score) => sum + score, 0) / scores.length
    : 0;
  return {
    text: lines.join(' ').replace(/\s{2,}/g, ' ').trim(),
    confidence,
    lineCount: lines.length,
    lowConfidence: lines.length > 0 && confidence < LOW_CONFIDENCE_THRESHOLD,
    metrics: Array.isArray(results) ? results[0]?.metrics || null : null
  };
}

function defaultWorkerFactory(baseUrl) {
  if (typeof Worker !== 'function') {
    throw new Error('This browser cannot start the on-device recognizer. Use a current browser with Web Worker and OffscreenCanvas support.');
  }
  return new Worker(localAssetUrl(baseUrl, 'handwriting/paddleocr-worker.js'), {
    type: 'module',
    name: 'book-publisher-local-handwriting'
  });
}

function defaultBaseUrl() {
  if (!globalThis.location?.origin) throw new Error('Local handwriting recognition requires a browser origin.');
  const baseUrl = new URL(import.meta.env.BASE_URL || '/', globalThis.location.origin);
  if (baseUrl.origin !== globalThis.location.origin) {
    throw new Error('Local handwriting assets must use the app’s own origin; external base URLs are not allowed.');
  }
  return baseUrl.href;
}

function deserializeError(serialized) {
  const error = new Error(serialized?.message || 'The on-device recognizer failed.');
  error.name = serialized?.name || 'Error';
  if (serialized?.stack) error.stack = serialized.stack;
  return error;
}

/** Small client for the official PaddleOCR worker protocol; no OCR code runs on the UI thread. */
export class LocalHandwritingRecognizer {
  constructor({ workerFactory = null, baseUrl = defaultBaseUrl() } = {}) {
    if (!workerFactory && globalThis.location?.origin && new URL(baseUrl).origin !== globalThis.location.origin) {
      throw new Error('Local handwriting assets must use the app’s own origin.');
    }
    this.workerFactory = workerFactory || (() => defaultWorkerFactory(baseUrl));
    this.baseUrl = baseUrl;
    this.worker = null;
    this.pending = new Map();
    this.nextRequestId = 1;
    this.initPromise = null;
    this.queue = Promise.resolve();
    this.disposed = false;
  }

  ensureWorker() {
    if (this.disposed) throw new Error('The on-device recognizer has been disposed.');
    if (this.worker) return this.worker;
    const worker = this.workerFactory();
    worker.onmessage = (event) => {
      const message = event.data;
      if (message?.kind !== RESPONSE_KIND) return;
      const pending = this.pending.get(message.requestId);
      if (!pending) return;
      this.pending.delete(message.requestId);
      if (message.status === 'success') pending.resolve(message.payload);
      else pending.reject(deserializeError(message.error));
    };
    worker.onerror = (event) => {
      const error = new Error(event.message || 'The on-device recognizer worker stopped unexpectedly.');
      for (const { reject } of this.pending.values()) reject(error);
      this.pending.clear();
      worker.terminate();
      if (this.worker === worker) this.worker = null;
      this.initPromise = null;
    };
    this.worker = worker;
    return worker;
  }

  request(type, payload, transferables = []) {
    const worker = this.ensureWorker();
    const requestId = this.nextRequestId++;
    return new Promise((resolve, reject) => {
      this.pending.set(requestId, { resolve, reject });
      try {
        worker.postMessage({ kind: REQUEST_KIND, type, payload, requestId }, transferables);
      } catch (error) {
        this.pending.delete(requestId);
        reject(error);
      }
    });
  }

  ensureInitialized() {
    if (!this.initPromise) {
      this.initPromise = this.request('init', { options: createLocalOcrOptions(this.baseUrl) })
        .catch((error) => {
          this.initPromise = null;
          throw error;
        });
    }
    return this.initPromise;
  }

  async performRecognize(canvas) {
    if (this.disposed) throw new Error('The on-device recognizer has been disposed.');
    if (typeof createImageBitmap !== 'function') {
      throw new Error('This browser cannot prepare canvas images for on-device recognition.');
    }
    const imageBitmap = await createImageBitmap(canvas);
    try {
      await this.ensureInitialized();
      const results = await this.request('predict', {
        sources: [{ kind: 'imageBitmap', imageBitmap }],
        params: {}
      }, [imageBitmap]);
      return normalizeOcrResults(results);
    } finally {
      try { imageBitmap.close(); } catch { /* Already transferred and closed by the worker. */ }
    }
  }

  recognize(canvas) {
    if (this.disposed) return Promise.reject(new Error('The on-device recognizer has been disposed.'));
    const result = this.queue.then(() => this.performRecognize(canvas));
    this.queue = result.catch(() => {});
    return result;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const error = new Error('The on-device recognizer was closed.');
    for (const { reject } of this.pending.values()) reject(error);
    this.pending.clear();
    this.worker?.terminate();
    this.worker = null;
    this.initPromise = null;
  }
}
