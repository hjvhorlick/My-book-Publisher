import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const templatePath = path.join(root, 'scripts', 'offline-service-worker.template.js');
const handwritingRoot = path.join(root, 'public', 'handwriting');

function walkFiles(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name);
    return entry.isDirectory() ? walkFiles(absolute) : [absolute];
  });
}

function sourceBytes(output) {
  if (typeof output.code === 'string') return Buffer.from(output.code);
  const source = typeof output.source === 'function' ? output.source() : output.source;
  return Buffer.isBuffer(source) ? source : Buffer.from(source || '');
}

export function offlineWorkerPlugin() {
  return {
    name: 'book-publisher-offline-worker',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const required = [
        path.join(handwritingRoot, 'paddleocr-worker.js'),
        path.join(handwritingRoot, 'models', 'det.tar'),
        path.join(handwritingRoot, 'models', 'rec.tar'),
        path.join(handwritingRoot, 'ort', 'ort-wasm-simd-threaded.mjs'),
        path.join(handwritingRoot, 'ort', 'ort-wasm-simd-threaded.wasm'),
        path.join(handwritingRoot, 'provenance.json')
      ];
      for (const file of required) {
        if (!fs.existsSync(file)) throw new Error(`Offline handwriting asset is missing: ${file}. Run npm run handwriting:assets.`);
      }

      const hash = createHash('sha256');
      const urls = ['./', './index.html', './scenering-logo.svg'];
      for (const name of Object.keys(bundle).sort()) {
        if (name === 'sw.js' || name.endsWith('.map')) continue;
        const url = `./${name}`;
        if (!urls.includes(url)) urls.push(url);
        hash.update(name);
        hash.update(sourceBytes(bundle[name]));
      }
      for (const file of walkFiles(handwritingRoot).sort()) {
        const relative = path.relative(path.join(root, 'public'), file).split(path.sep).join('/');
        // Licenses remain available online but need not consume offline quota.
        if (relative.startsWith('handwriting/licenses/')) continue;
        const url = `./${relative}`;
        if (!urls.includes(url)) urls.push(url);
        hash.update(relative);
        hash.update(fs.readFileSync(file));
      }
      for (const publicFile of ['scenering-logo.svg', 'favicon.ico']) {
        const file = path.join(root, 'public', publicFile);
        if (fs.existsSync(file)) {
          const url = `./${publicFile}`;
          if (!urls.includes(url)) urls.push(url);
          hash.update(fs.readFileSync(file));
        }
      }

      const precache = { version: hash.digest('hex').slice(0, 20), urls: urls.sort() };
      const template = fs.readFileSync(templatePath, 'utf8');
      const marker = '/*__OFFLINE_PRECACHE__*/';
      if (!template.includes(marker)) throw new Error('Offline worker template marker is missing.');
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template.replace(marker, JSON.stringify(precache))
      });
    }
  };
}
