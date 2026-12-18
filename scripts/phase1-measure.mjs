import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import JSZip from 'jszip';
import {
  legacyDocumentFixture,
  FIXTURE_IMAGE_URLS,
  fixtureChapterAsDbRow
} from '../tests/fixtures/legacyDocumentFixtures.js';

const require = createRequire(import.meta.url);
const {
  generateDocxExport,
  generatePdfExport,
  generateEpubExport
} = require('../server/exportEngine');
const { collectChapterContent } = require('../server/documentTraversal');
const { createChapterDesignSnapshot } = require('../server/documentContract');

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])));
  return Buffer.concat([length, typeBuffer, data, checksum]);
}

function createValidPngDataUrl() {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(Buffer.from([0, 255, 0, 0, 255]));
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

function replaceFixtureImages(value, validDataUrl) {
  if (typeof value === 'string') {
    let result = value;
    for (const dummyUrl of Object.values(FIXTURE_IMAGE_URLS)) {
      result = result.split(dummyUrl).join(validDataUrl);
    }
    return result;
  }
  if (Array.isArray(value)) return value.map((entry) => replaceFixtureImages(entry, validDataUrl));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, replaceFixtureImages(entry, validDataUrl)]));
  }
  return value;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function bundleMeasurements() {
  const assetsDir = path.resolve('dist/assets');
  const files = fs.existsSync(assetsDir)
    ? fs.readdirSync(assetsDir).filter((name) => fs.statSync(path.join(assetsDir, name)).isFile()).sort().map((name) => {
        const buffer = fs.readFileSync(path.join(assetsDir, name));
        return {
          name,
          bytes: buffer.length,
          gzipBytes: zlib.gzipSync(buffer, { level: 9 }).length,
          sha256: sha256(buffer)
        };
      })
    : [];
  return {
    source: 'fresh dist/assets produced by npm run build before this script',
    files,
    totalBytes: files.reduce((total, file) => total + file.bytes, 0),
    totalGzipBytes: files.reduce((total, file) => total + file.gzipBytes, 0)
  };
}

async function inspectArtifact(format, buffer) {
  if (format === 'pdf') {
    return {
      status: buffer.subarray(0, 5).toString() === '%PDF-' && buffer.length > 1000 ? 'passed' : 'failed',
      checks: ['PDF header', 'non-trivial byte length'],
      visualInspection: 'not performed'
    };
  }
  const zip = await JSZip.loadAsync(buffer);
  const names = Object.keys(zip.files);
  const required = format === 'docx' ? 'word/document.xml' : 'OEBPS/content.opf';
  return {
    status: names.includes(required) ? 'passed' : 'failed',
    checks: ['ZIP package readable', `${required} present`],
    entryCount: names.length,
    visualInspection: 'not performed',
    epubCheck: format === 'epub' ? 'not performed' : undefined
  };
}

export async function runPhase1Measurements() {
  const validDataUrl = createValidPngDataUrl();
  const fixture = replaceFixtureImages(JSON.parse(JSON.stringify(legacyDocumentFixture)), validDataUrl);
  const { coverConfig, introduction, ...projectFields } = fixture.project;
  const project = {
    ...projectFields,
    cover_config_json: JSON.stringify(coverConfig),
    introduction_json: JSON.stringify(introduction)
  };
  const chapters = fixture.chapters.map((chapter, index) => {
    const row = { ...fixtureChapterAsDbRow(chapter), order_index: index };
    row.word_count = collectChapterContent(row).wordCount;
    return row;
  });
  const assets = fixture.assets.map((asset) => ({
    ...asset,
    mime_type: 'image/png',
    data_url: validDataUrl,
    size_bytes: Math.round(validDataUrl.length * 3 / 4)
  }));
  const formatting = {
    trimSize: fixture.formatting.trim_size,
    bodyFont: fixture.formatting.body_font,
    headingFont: fixture.formatting.body_font,
    marginInnerMm: fixture.formatting.margin_inner_mm,
    marginOuterMm: 16,
    marginTopMm: 19,
    marginBottomMm: 19,
    fontSizePt: 11.5,
    lineSpacing: 1.45,
    paragraphIndentEm: 1.2,
    includeToc: true
  };
  const metadata = {
    copyrightHolder: fixture.metadata.copyright_holder,
    copyrightYear: fixture.metadata.copyright_year,
    longDescription: fixture.metadata.long_description,
    language: 'en',
    frontMatter: JSON.parse(fixture.metadata.front_matter_json),
    backMatter: JSON.parse(fixture.metadata.back_matter_json)
  };
  const bundle = { project, chapters, formatting, metadata, assets, notes: fixture.notes };

  const savePayloads = chapters.map((row, index) => {
    const structuredData = JSON.parse(row.structured_data_json || '{}');
    const nestedPatch = {
      title: row.title,
      subtitle: row.subtitle,
      sectionType: row.section_type,
      layoutId: row.layout_id,
      contentHtml: row.content_html,
      structuredData,
      expectedVersion: row.version
    };
    const rootOnlyPatch = { title: row.title, contentHtml: row.content_html };
    return {
      chapterId: row.id,
      sectionType: row.section_type,
      rootOnlyBytes: Buffer.byteLength(JSON.stringify(rootOnlyPatch)),
      nestedPatchBytes: Buffer.byteLength(JSON.stringify(nestedPatch)),
      structuredTopLevelKeys: Object.keys(structuredData).length,
      pageCount: Array.isArray(structuredData.pages) ? structuredData.pages.length : 1,
      traversedWordCount: collectChapterContent(row).wordCount,
      categoryIndex: index
    };
  });
  const snapshot = createChapterDesignSnapshot(chapters[0], { assetRefs: ['asset-nested'] });
  const savePayloadSummary = {
    description: 'UTF-8 JSON request-body bytes; headers and multipart overhead excluded.',
    cases: savePayloads,
    completeDesignSnapshotBytes: Buffer.byteLength(JSON.stringify(snapshot)),
    maximumNestedPatchBytes: Math.max(...savePayloads.map((entry) => entry.nestedPatchBytes))
  };

  const artifactDir = path.resolve('data/phase-1-artifacts');
  fs.mkdirSync(artifactDir, { recursive: true, mode: 0o700 });
  const exporters = {
    docx: generateDocxExport,
    pdf: generatePdfExport,
    epub: generateEpubExport
  };
  const exports = {};
  for (const [format, generate] of Object.entries(exporters)) {
    const durations = [];
    let buffer;
    for (let run = 0; run < 3; run += 1) {
      const started = performance.now();
      buffer = await generate(bundle);
      durations.push(performance.now() - started);
    }
    const filename = `phase1-fixture-corpus.${format}`;
    const artifactPath = path.join(artifactDir, filename);
    fs.writeFileSync(artifactPath, buffer, { mode: 0o600 });
    const packageInspection = await inspectArtifact(format, buffer);
    exports[format] = {
      artifact: `data/phase-1-artifacts/${filename}`,
      bytes: buffer.length,
      sha256: sha256(buffer),
      durationMs: {
        runs: durations.map((value) => Number(value.toFixed(3))),
        median: Number(median(durations).toFixed(3)),
        min: Number(Math.min(...durations).toFixed(3)),
        max: Number(Math.max(...durations).toFixed(3))
      },
      packageInspection
    };
  }

  let git = { branch: 'unknown', baselineCommit: 'unknown', workingTreeDirty: null };
  try {
    git = {
      branch: execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim(),
      baselineCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
      workingTreeDirty: execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim().length > 0
    };
  } catch {
    // Measurements remain usable outside a Git checkout.
  }

  const report = {
    schemaVersion: 1,
    kind: 'folio-quill.phase1-reference-measurements',
    measuredAt: new Date().toISOString(),
    runtime: { node: process.version, platform: process.platform, arch: process.arch },
    git,
    fixture: 'Synthetic six-category compatibility corpus with generated valid PNG images; no user content.',
    savePayloads: savePayloadSummary,
    bundle: bundleMeasurements(),
    exports,
    verificationBoundary: 'Timings and package structure only. No visual-export, accessibility, EPUBCheck, real-provider, platform-upload, printer, e-reader, or hardware verification is claimed.'
  };
  return report;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const report = await runPhase1Measurements();
  const outputDir = path.resolve('docs/phase-1');
  fs.mkdirSync(outputDir, { recursive: true });
  const outputPath = path.join(outputDir, 'reference-measurements.json');
  fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`);
  const failed = Object.values(report.exports).some((entry) => entry.packageInspection.status !== 'passed');
  console.log(`${failed ? 'FAILED' : 'PASSED'}: ${outputPath}`);
  if (failed) process.exitCode = 1;
}
