import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { offlineWorkerPlugin } from '../scripts/offline-worker-plugin.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetRoot = path.join(root, 'public', 'handwriting');
const provenance = JSON.parse(fs.readFileSync(path.join(assetRoot, 'provenance.json'), 'utf8'));

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

function readTar(filePath) {
  const archive = fs.readFileSync(filePath);
  const entries = [];
  for (let offset = 0; offset + 512 <= archive.length;) {
    const header = archive.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '');
    const size = Number.parseInt(header.subarray(124, 136).toString('ascii').replace(/\0.*$/s, '').trim(), 8);
    const dataStart = offset + 512;
    entries.push({ name, data: archive.subarray(dataStart, dataStart + size), magic: header.subarray(257, 263).toString('ascii') });
    offset = dataStart + Math.ceil(size / 512) * 512;
  }
  return entries;
}

describe('vendored local handwriting assets', () => {
  it.each([
    ['det', 'PP-OCRv6_small_det'],
    ['rec', 'PP-OCRv6_small_rec']
  ])('contains only the pinned %s ONNX and YAML files', (role, modelName) => {
    const entries = readTar(path.join(assetRoot, 'models', `${role}.tar`));
    expect(entries.map((entry) => entry.name)).toEqual(['inference.onnx', 'inference.yml']);
    expect(entries.every((entry) => entry.magic === 'ustar\0')).toBe(true);
    const onnx = entries.find((entry) => entry.name === 'inference.onnx');
    const yaml = entries.find((entry) => entry.name === 'inference.yml');
    expect(sha256(onnx.data)).toBe(provenance.files[`${role}Onnx`].sha256);
    expect(sha256(yaml.data)).toBe(provenance.files[`${role}Yaml`].sha256);
    expect(provenance.files[`${role}Yaml`].gitBlob).toMatch(/^[a-f0-9]{40}$/);
    expect(yaml.data.toString('utf8')).toContain(`model_name: ${modelName}`);
    expect(sha256(fs.readFileSync(path.join(assetRoot, 'models', `${role}.tar`)))).toBe(provenance.files[`${role}Tar`].sha256);
  });

  it('pins official Paddle revisions and the matching ORT runtime', () => {
    expect(provenance.officialModels.detection).toMatchObject({
      repository: 'PaddlePaddle/PP-OCRv6_small_det_onnx',
      revision: '28fe5895c24fd108c19eb3e8479f4ab385fbfc62',
      license: 'Apache-2.0'
    });
    expect(provenance.officialModels.recognition).toMatchObject({
      repository: 'PaddlePaddle/PP-OCRv6_small_rec_onnx',
      revision: 'b8f84f0b80c529de40b4fbb3544b84fa7233a513',
      license: 'Apache-2.0'
    });
    expect(provenance.packages.ort.version).toBe('1.24.3');
    expect(provenance.packages.models).toMatchObject({ version: '0.3.4', bundleId: 'ppocrv6-small-native-20260719.1' });
    expect(provenance.packages.sdk.sourceMapSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(provenance.files.sdkWorker.embeddedOrt).toBe('1.24.3');
    expect(provenance.runtimeAssetBytes).toBe(54_939_686);
    expect(provenance.embeddedDependencies).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: '@techstark/opencv-js', version: '4.10.0-release.1', matchesInstalledPackage: true }),
      expect.objectContaining({ name: 'clipper-lib', version: '6.4.2', sourceVersion: '6.4.2.2', matchesInstalledPackage: true }),
      expect.objectContaining({ name: 'js-yaml', version: '4.1.1', matchesInstalledPackage: false }),
      expect.objectContaining({ name: 'onnxruntime-web', version: '1.24.3', matchesInstalledPackage: true })
    ]));
    for (const [key, relative] of [
      ['ortMjs', 'ort/ort-wasm-simd-threaded.mjs'],
      ['ortWasm', 'ort/ort-wasm-simd-threaded.wasm'],
      ['publicWorker', 'paddleocr-worker.js']
    ]) {
      const data = fs.readFileSync(path.join(assetRoot, relative));
      expect(sha256(data)).toBe(provenance.files[key].sha256);
    }
  });

  it('ships the official message handler behind the external-request guard', () => {
    const worker = fs.readFileSync(path.join(assetRoot, 'paddleocr-worker.js'), 'utf8');
    expect(worker).toContain('Blocked external handwriting OCR request');
    expect(worker).toContain('attachWorkerMessageHandler(createPaddleOCRWorkerMessageHandler())');
    expect(worker).toContain('ONNX Runtime Web v1.24.3');
    expect(worker.indexOf('Blocked external handwriting OCR request')).toBeLessThan(worker.indexOf('const REQUEST_KIND'));
    expect(worker).not.toContain('sourceMappingURL=worker-entry');
  });

  it('includes license and provenance notices', () => {
    const licenses = fs.readdirSync(path.join(assetRoot, 'licenses'));
    for (const required of [
      'PaddleOCR-SDK-Apache-2.0.txt',
      'PaddleOCR-Apache-2.0.txt',
      'Arcships-Apache-2.0.txt',
      'Arcships-NOTICE.txt',
      'OpenCV-Apache-2.0.txt',
      'onnxruntime-MIT.txt',
      'clipper-BSL-1.0.txt',
      'clipper-SOURCE-NOTICE.txt',
      'jsbn-Tom-Wu-LICENSE.txt',
      'PP-OCRv6-MODEL-NOTICE.md',
      'HANDWRITING-PROVENANCE.md'
    ]) {
      expect(licenses).toContain(required);
      expect(fs.statSync(path.join(assetRoot, 'licenses', required)).size).toBeGreaterThan(100);
    }
    expect(provenance.licenses).toHaveLength(fs.readdirSync(path.join(assetRoot, 'licenses')).length);
    for (const notice of provenance.licenses) {
      const data = fs.readFileSync(path.join(assetRoot, notice.file));
      expect(sha256(data)).toBe(notice.sha256);
      expect(data.length).toBe(notice.bytes);
    }
    const clipperNotice = fs.readFileSync(path.join(assetRoot, 'licenses', 'clipper-SOURCE-NOTICE.txt'), 'utf8');
    expect(clipperNotice).toContain('Copyright :  Angus Johnson 2010-2017');
    expect(clipperNotice).toContain('Copyright (c) 2005  Tom Wu');
    const guideNotice = fs.readFileSync(path.join(assetRoot, 'licenses', 'guid-typescript-ISC.txt'), 'utf8');
    expect(guideNotice).toContain('no separate LICENSE file');
    const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    expect(packageJson.dependencies['@arcships/light-ocr-model-ppocrv6-small']).toBe('0.3.4');
    expect(packageJson.devDependencies['@arcships/light-ocr-model-ppocrv6-small']).toBeUndefined();
  });

  it('generates a deterministic offline worker with OCR assets and an API bypass', () => {
    const generate = () => {
      const emitted = [];
      const plugin = offlineWorkerPlugin();
      plugin.generateBundle.call({ emitFile: (file) => emitted.push(file) }, {}, {
        'index.html': { source: '<html></html>' },
        'assets/app.js': { code: 'console.log("app")' }
      });
      expect(emitted).toHaveLength(1);
      return emitted[0];
    };
    const first = generate();
    const second = generate();
    expect(first).toEqual(second);
    expect(first.fileName).toBe('sw.js');
    expect(first.source).toContain('./handwriting/paddleocr-worker.js');
    expect(first.source).toContain('./handwriting/models/det.tar');
    expect(first.source).toContain('./handwriting/models/rec.tar');
    expect(first.source).toContain('./handwriting/ort/ort-wasm-simd-threaded.wasm');
    expect(first.source).toContain('url.pathname.startsWith(apiRoot)');
    expect(first.source).not.toContain('cache.addAll(PRECACHE.urls.map((url) => fetch)');
  });
});
