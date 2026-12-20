import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputRoot = path.join(root, 'public', 'handwriting');
const modelRoot = path.join(root, 'node_modules', '@arcships', 'light-ocr-model-ppocrv6-small', 'bundle');
const ortRoot = path.join(root, 'node_modules', 'onnxruntime-web');
const sdkRoot = path.join(root, 'node_modules', '@paddleocr', 'paddleocr-js');

const pinned = {
  sdk: {
    version: '0.4.2',
    workerSha256: '477db3f009c118823a5f9ebe15f1e96c1c464165715ba28a9884290f61addf52',
    sourceMapSha256: '9a04c3cb01c1558983a9ff03cd5ebc3bd3a81e271b2b394c388e097610a62d33'
  },
  models: { version: '0.3.4', bundleId: 'ppocrv6-small-native-20260719.1' },
  ort: { version: '1.24.3' }
};

const files = {
  detOnnx: {
    path: path.join(modelRoot, 'det', 'inference.onnx'),
    sha256: 'd73e0058b7a8086bbd57f3d10b8bcd4ff95363f67e06e2762b5e814fe9c9410e',
    source: 'PaddlePaddle/PP-OCRv6_small_det_onnx@28fe5895c24fd108c19eb3e8479f4ab385fbfc62'
  },
  detYaml: {
    path: path.join(modelRoot, 'det', 'inference.yml'),
    sha256: '193f435274bf9f0b5f71a929bbfbcf148282df7e633b34e7c373e8f44741b516',
    gitBlob: '9ce7e05c2621f968d47d4011c04c30cbd91be173',
    source: 'PaddlePaddle/PP-OCRv6_small_det_onnx@28fe5895c24fd108c19eb3e8479f4ab385fbfc62'
  },
  recOnnx: {
    path: path.join(modelRoot, 'rec', 'inference.onnx'),
    sha256: '5435fd747c9e0efe15a96d0b378d5bd157e9492ed8fd80edf08f30d02fa24634',
    source: 'PaddlePaddle/PP-OCRv6_small_rec_onnx@b8f84f0b80c529de40b4fbb3544b84fa7233a513'
  },
  recYaml: {
    path: path.join(modelRoot, 'rec', 'inference.yml'),
    sha256: 'ab078671bb49f06228eadccd34f1bb501e157f7a047095ffb943ba81512c77d1',
    gitBlob: 'f1887595d177511e6af56fabd0baa25756d33bd8',
    source: 'PaddlePaddle/PP-OCRv6_small_rec_onnx@b8f84f0b80c529de40b4fbb3544b84fa7233a513'
  },
  ortMjs: {
    path: path.join(ortRoot, 'dist', 'ort-wasm-simd-threaded.mjs'),
    sha256: '5687566b1bc1c8cf628d76c2ddb16b2a3b81a7997273d4666564880495088e57'
  },
  ortWasm: {
    path: path.join(ortRoot, 'dist', 'ort-wasm-simd-threaded.wasm'),
    sha256: 'be0e129949062ad50290ef94683fac8be5bb6156f709e030b7a5f1661a2f6c17'
  }
};

function sha256(filePath) {
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function verifyPrebuiltAssets() {
  const provenancePath = path.join(outputRoot, 'provenance.json');
  if (!fs.existsSync(provenancePath)) {
    throw new Error('OCR source packages are not installed and public/handwriting/provenance.json is missing.');
  }
  const provenance = JSON.parse(fs.readFileSync(provenancePath, 'utf8'));
  const required = [
    ['publicWorker', path.join(outputRoot, 'paddleocr-worker.js')],
    ['detTar', path.join(outputRoot, 'models', 'det.tar')],
    ['recTar', path.join(outputRoot, 'models', 'rec.tar')],
    ['ortMjs', path.join(outputRoot, 'ort', 'ort-wasm-simd-threaded.mjs')],
    ['ortWasm', path.join(outputRoot, 'ort', 'ort-wasm-simd-threaded.wasm')]
  ];
  for (const [key, filePath] of required) {
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing pre-built handwriting asset: ${path.relative(root, filePath)}`);
    }
    if (sha256(filePath) !== provenance.files?.[key]?.sha256) {
      throw new Error(`Hash mismatch for pre-built handwriting asset: ${path.relative(root, filePath)}`);
    }
  }
  console.log('Verified pre-built local handwriting assets in public/handwriting');
}

if (!fs.existsSync(modelRoot) || !fs.existsSync(ortRoot) || !fs.existsSync(sdkRoot)) {
  verifyPrebuiltAssets();
  process.exit(0);
}

function readVersion(packageRoot) {
  return JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8')).version;
}

function assertVersion(packageRoot, expected, label) {
  const actual = readVersion(packageRoot);
  if (actual !== expected) throw new Error(`${label} ${expected} is required; found ${actual}. Run npm ci.`);
}

function gitBlob(filePath) {
  return execFileSync('git', ['hash-object', filePath], { encoding: 'utf8' }).trim();
}

function writeOctal(header, offset, length, value) {
  const text = value.toString(8).padStart(length - 1, '0');
  if (text.length > length - 1) throw new Error('ustar numeric field overflow.');
  header.write(text, offset, length - 1, 'ascii');
  header[offset + length - 1] = 0;
}

/** Create a deterministic, uncompressed ustar archive accepted by PaddleOCR.js. */
export function createUstar(entries) {
  const chunks = [];
  for (const { name, data } of entries) {
    const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data);
    if (Buffer.byteLength(name) > 100) throw new Error(`ustar path is too long: ${name}`);
    const header = Buffer.alloc(512);
    header.write(name, 0, 100, 'utf8');
    writeOctal(header, 100, 8, 0o644);
    writeOctal(header, 108, 8, 0);
    writeOctal(header, 116, 8, 0);
    writeOctal(header, 124, 12, bytes.length);
    writeOctal(header, 136, 12, 0);
    header.fill(0x20, 148, 156);
    header[156] = 0x30;
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');
    writeOctal(header, 329, 8, 0);
    writeOctal(header, 337, 8, 0);
    const checksum = header.reduce((sum, byte) => sum + byte, 0);
    header.write(checksum.toString(8).padStart(6, '0'), 148, 6, 'ascii');
    header[154] = 0;
    header[155] = 0x20;
    chunks.push(header, bytes);
    const padding = (512 - (bytes.length % 512)) % 512;
    if (padding) chunks.push(Buffer.alloc(padding));
  }
  chunks.push(Buffer.alloc(1024));
  const archive = Buffer.concat(chunks);
  const recordPadding = (10240 - (archive.length % 10240)) % 10240;
  return recordPadding ? Buffer.concat([archive, Buffer.alloc(recordPadding)]) : archive;
}

function copy(source, destination) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
}

const manifest = {
  schemaVersion: 1,
  generatedBy: 'scripts/prepare-handwriting-assets.mjs',
  runtime: 'ONNX Runtime Web WASM, single thread; no network fallback',
  licenseNotice: 'licenses/HANDWRITING-PROVENANCE.md',
  reviewBoundary: 'Provenance records are not legal clearance for commercial redistribution or training-data terms.',
  packages: pinned,
  officialModels: {
    detection: { repository: 'PaddlePaddle/PP-OCRv6_small_det_onnx', revision: '28fe5895c24fd108c19eb3e8479f4ab385fbfc62', license: 'Apache-2.0' },
    recognition: { repository: 'PaddlePaddle/PP-OCRv6_small_rec_onnx', revision: 'b8f84f0b80c529de40b4fbb3544b84fa7233a513', license: 'Apache-2.0' }
  },
  files: {}
};

assertVersion(sdkRoot, pinned.sdk.version, 'PaddleOCR.js');
assertVersion(path.dirname(modelRoot), pinned.models.version, 'PP-OCRv6 model package');
assertVersion(ortRoot, pinned.ort.version, 'ONNX Runtime Web');

const workerPath = path.join(sdkRoot, 'dist', 'assets', 'worker-entry-C9UNuyOJ.js');
if (sha256(workerPath) !== pinned.sdk.workerSha256) {
  throw new Error('The PaddleOCR.js worker changed. Review its transport and embedded ORT version before rebuilding.');
}
const workerSource = fs.readFileSync(workerPath, 'utf8');
if (!workerSource.includes('ONNX Runtime Web v1.24.3')) {
  throw new Error('The pinned worker does not contain the expected ONNX Runtime 1.24.3 runtime.');
}
manifest.files.sdkWorker = { sha256: sha256(workerPath), bytes: fs.statSync(workerPath).size, embeddedOrt: pinned.ort.version };

const workerMapPath = `${workerPath}.map`;
if (sha256(workerMapPath) !== pinned.sdk.sourceMapSha256) {
  throw new Error('The PaddleOCR.js worker source map changed. Repeat the embedded-dependency license audit.');
}
const workerMap = JSON.parse(fs.readFileSync(workerMapPath, 'utf8'));
function embeddedSource(packageName) {
  const marker = `node_modules/${packageName}/`;
  const index = workerMap.sources.findIndex((source) => source.includes(marker));
  const content = workerMap.sourcesContent?.[index];
  if (index < 0 || typeof content !== 'string') throw new Error(`Worker source map lacks ${packageName}.`);
  return content;
}

manifest.embeddedDependencies = [];
for (const dependency of [
  {
    name: '@techstark/opencv-js', version: '4.10.0-release.1', license: 'Apache-2.0',
    file: 'node_modules/@techstark/opencv-js/dist/opencv.js', notice: 'OpenCV-Apache-2.0.txt'
  },
  {
    name: 'clipper-lib', version: '6.4.2', sourceVersion: '6.4.2.2', license: 'BSL-1.0',
    file: 'node_modules/clipper-lib/clipper.js', marker: "ClipperLib.version = '6.4.2.2'",
    notice: 'clipper-BSL-1.0.txt + clipper-SOURCE-NOTICE.txt + jsbn-Tom-Wu-LICENSE.txt'
  },
  {
    name: 'js-yaml', version: '4.1.1', license: 'MIT',
    file: 'node_modules/js-yaml/dist/js-yaml.mjs', marker: 'js-yaml 4.1.1',
    notice: 'js-yaml-MIT.txt (from the npm 4.1.1 package, not the separately installed app copy)'
  },
  {
    name: 'onnxruntime-web', version: '1.24.3', license: 'MIT',
    file: 'node_modules/onnxruntime-web/dist/ort.bundle.min.mjs', marker: 'ONNX Runtime Web v1.24.3',
    notice: 'onnxruntime-MIT.txt + locked transitive dependency notices'
  }
]) {
  const packageRoot = path.join(root, 'node_modules', dependency.name);
  const embedded = embeddedSource(dependency.name);
  const installed = fs.readFileSync(path.join(root, dependency.file), 'utf8');
  const matchesInstalledPackage = embedded === installed;
  if (dependency.marker && !embedded.includes(dependency.marker)) {
    throw new Error(`Embedded ${dependency.name} does not contain its expected version marker.`);
  }
  // js-yaml is intentionally checked by its embedded header: the SDK prebuilt
  // worker contains 4.1.1 while the app's separate current install is newer.
  if (dependency.name !== 'js-yaml') {
    assertVersion(packageRoot, dependency.version, `Embedded ${dependency.name}`);
    if (!matchesInstalledPackage) throw new Error(`Embedded ${dependency.name} differs from its pinned package.`);
  }
  if (dependency.name === 'clipper-lib') {
    const headers = [...embedded.matchAll(/^\/\*{10,}[\s\S]*?\*\//gm)].slice(0, 3).map((match) => match[0]);
    const notice = fs.readFileSync(path.join(root, 'licenses', 'clipper-SOURCE-NOTICE.txt'), 'utf8');
    if (headers.length !== 3 || headers.some((header) => !notice.includes(header))) {
      throw new Error('Clipper source attribution notices do not match the embedded worker source.');
    }
  }
  manifest.embeddedDependencies.push({
    name: dependency.name,
    version: dependency.version,
    ...(dependency.sourceVersion ? { sourceVersion: dependency.sourceVersion } : {}),
    installedVersion: readVersion(packageRoot),
    license: dependency.license,
    embeddedSha256: createHash('sha256').update(embedded).digest('hex'),
    matchesInstalledPackage,
    notice: dependency.notice
  });
}

for (const [key, file] of Object.entries(files)) {
  if (!fs.existsSync(file.path)) throw new Error(`Missing pinned input: ${file.path}. Run npm ci.`);
  const actualHash = sha256(file.path);
  if (actualHash !== file.sha256) throw new Error(`${key} SHA-256 mismatch: ${actualHash}`);
  if (file.gitBlob) {
    const actualBlob = gitBlob(file.path);
    if (actualBlob !== file.gitBlob) throw new Error(`${key} official Git blob mismatch: ${actualBlob}`);
  }
  manifest.files[key] = { sha256: actualHash, bytes: fs.statSync(file.path).size, ...(file.source ? { source: file.source } : {}), ...(file.gitBlob ? { gitBlob: file.gitBlob } : {}) };
}

fs.rmSync(outputRoot, { recursive: true, force: true });
fs.mkdirSync(path.join(outputRoot, 'models'), { recursive: true });
fs.mkdirSync(path.join(outputRoot, 'ort'), { recursive: true });

// Ship the official worker directly instead of asking a bundler to tree-shake
// its side-effect-only message-handler registration. The guard runs first;
// the remainder is the exact pinned worker except for its devtools map comment.
const guard = fs.readFileSync(path.join(root, 'scripts', 'handwriting-worker-guard.js'), 'utf8');
const distributableWorker = `${guard}\n${workerSource.replace(/^\/\/# sourceMappingURL=.*$/gm, '')}`;
const publicWorker = path.join(outputRoot, 'paddleocr-worker.js');
fs.writeFileSync(publicWorker, distributableWorker);
manifest.files.publicWorker = { sha256: sha256(publicWorker), bytes: fs.statSync(publicWorker).size };

for (const role of ['det', 'rec']) {
  const archive = createUstar([
    { name: 'inference.onnx', data: fs.readFileSync(files[`${role}Onnx`].path) },
    { name: 'inference.yml', data: fs.readFileSync(files[`${role}Yaml`].path) }
  ]);
  const destination = path.join(outputRoot, 'models', `${role}.tar`);
  fs.writeFileSync(destination, archive);
  manifest.files[`${role}Tar`] = { sha256: sha256(destination), bytes: archive.length };
}

copy(files.ortMjs.path, path.join(outputRoot, 'ort', 'ort-wasm-simd-threaded.mjs'));
copy(files.ortWasm.path, path.join(outputRoot, 'ort', 'ort-wasm-simd-threaded.wasm'));

const licenseCopies = [
  [path.join(modelRoot, 'LICENSES', 'PaddleOCR-Apache-2.0.txt'), 'PaddleOCR-Apache-2.0.txt'],
  [path.join(modelRoot, 'LICENSES', 'MODEL-NOTICE.md'), 'PP-OCRv6-MODEL-NOTICE.md'],
  [path.join(path.dirname(modelRoot), 'NOTICE'), 'Arcships-NOTICE.txt'],
  [path.join(path.dirname(modelRoot), 'LICENSE'), 'Arcships-Apache-2.0.txt'],
  [path.join(root, 'licenses', 'PaddleOCR-SDK-Apache-2.0.txt'), 'PaddleOCR-SDK-Apache-2.0.txt'],
  [path.join(root, 'licenses', 'HANDWRITING-PROVENANCE.md'), 'HANDWRITING-PROVENANCE.md'],
  [path.join(root, 'node_modules', '@techstark', 'opencv-js', 'LICENSE'), 'OpenCV-Apache-2.0.txt'],
  [path.join(root, 'node_modules', 'js-yaml', 'LICENSE'), 'js-yaml-MIT.txt'],
  [path.join(root, 'node_modules', 'flatbuffers', 'LICENSE'), 'flatbuffers-Apache-2.0.txt'],
  [path.join(root, 'node_modules', 'long', 'LICENSE'), 'long-Apache-2.0.txt'],
  [path.join(root, 'node_modules', 'platform', 'LICENSE'), 'platform-MIT.txt'],
  [path.join(root, 'node_modules', 'protobufjs', 'LICENSE'), 'protobufjs-BSD-3-Clause.txt'],
  [path.join(root, 'licenses', 'onnxruntime-MIT.txt'), 'onnxruntime-MIT.txt'],
  [path.join(root, 'licenses', 'onnxruntime-common-MIT.txt'), 'onnxruntime-common-MIT.txt'],
  [path.join(root, 'licenses', 'guid-typescript-ISC.txt'), 'guid-typescript-ISC.txt'],
  [path.join(root, 'licenses', 'clipper-BSL-1.0.txt'), 'clipper-BSL-1.0.txt'],
  [path.join(root, 'licenses', 'clipper-SOURCE-NOTICE.txt'), 'clipper-SOURCE-NOTICE.txt'],
  [path.join(root, 'licenses', 'jsbn-Tom-Wu-LICENSE.txt'), 'jsbn-Tom-Wu-LICENSE.txt']
];
for (const [source, name] of licenseCopies) {
  if (!fs.existsSync(source)) throw new Error(`Missing license notice: ${source}`);
  copy(source, path.join(outputRoot, 'licenses', name));
}
manifest.licenses = licenseCopies.map(([source, name]) => {
  const destination = path.join(outputRoot, 'licenses', name);
  return {
    file: `licenses/${name}`,
    source: path.relative(root, source).split(path.sep).join('/'),
    sha256: sha256(destination),
    bytes: fs.statSync(destination).size
  };
});
manifest.runtimeAssetBytes = ['publicWorker', 'detTar', 'recTar', 'ortMjs', 'ortWasm']
  .reduce((total, key) => total + manifest.files[key].bytes, 0);

fs.writeFileSync(path.join(outputRoot, 'provenance.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Prepared local handwriting assets in ${path.relative(root, outputRoot)}`);
for (const role of ['det', 'rec']) {
  const file = manifest.files[`${role}Tar`];
  console.log(`${role}.tar: ${file.bytes} bytes; sha256 ${file.sha256}`);
}
