import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const JSZip = require('jszip');
const mammoth = require('mammoth');
const { DOMParser } = require('@xmldom/xmldom');

const artifactDir = path.resolve(process.argv[2] || 'data/phase-3-artifacts');
const paths = {
  docx: path.join(artifactDir, 'semantic.docx'),
  pdf: path.join(artifactDir, 'semantic.pdf'),
  epub: path.join(artifactDir, 'semantic.epub')
};
for (const [format, filePath] of Object.entries(paths)) {
  if (!fs.existsSync(filePath)) {
    console.error(`Missing ${format} artifact: ${filePath}`);
    console.error('Run: PHASE3_ARTIFACT_DIR=data/phase-3-artifacts npx vitest run tests/phase3SemanticFormatting.test.js');
    process.exit(2);
  }
}

const results = [];
const check = (name, pass, details = null) => {
  results.push({ name, pass: Boolean(pass), ...(details === null ? {} : { details }) });
};
const parseXml = (source) => {
  const errors = [];
  const document = new DOMParser({
    errorHandler: {
      warning: () => {},
      error: (message) => errors.push(String(message)),
      fatalError: (message) => errors.push(String(message))
    }
  }).parseFromString(source, 'application/xml');
  return { document, errors };
};
const internalPath = (fromFile, href) => {
  const clean = String(href || '').split('#')[0];
  try {
    return path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), decodeURIComponent(clean)));
  } catch {
    return path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), clean));
  }
};
const elements = (document, name) => Array.from(document?.getElementsByTagName?.(name) || []);
const fragmentExists = (document, fragment) => !fragment || elements(document, '*')
  .some((element) => element.getAttribute?.('id') === fragment);

// DOCX: package/XML integrity plus an independent raw-text extraction.
const docxBuffer = fs.readFileSync(paths.docx);
const docx = await JSZip.loadAsync(docxBuffer);
const docxXmlErrors = [];
for (const name of Object.keys(docx.files).filter((name) => /\.(?:xml|rels)$/.test(name))) {
  const source = await docx.file(name).async('string');
  const { errors } = parseXml(source);
  if (errors.length) docxXmlErrors.push({ name, errors });
}
check('DOCX XML and relationship parts are well-formed', docxXmlErrors.length === 0, docxXmlErrors);
const documentXml = await docx.file('word/document.xml').async('string');
const documentRels = await docx.file('word/_rels/document.xml.rels').async('string');
check('DOCX retains native drop-cap, table-header, and image-alt structures',
  documentXml.includes('w:dropCap') && documentXml.includes('w:tblHeader') && documentXml.includes('descr="Accessible alternative"'));
check('DOCX external hyperlink relationship is present', documentRels.includes('https://example.com'));
const extracted = await mammoth.extractRawText({ buffer: docxBuffer });
const docxMarkers = [
  'Real cover words', 'Readable', 'bold', 'strike', 'Comparison caption',
  'Semantic header cells', 'Two plans compared by benefit', 'Accessible caption',
  'A. Photographer', 'https://example.com/license', 'Root words', 'Fragment words',
  'Second caption', 'Second creator', 'Image not embedded', 'WebP alternative',
  'WebP caption', 'WebP creator', 'Missing alternative', 'Missing caption', 'Missing creator'
];
const missingDocxMarkers = docxMarkers.filter((marker) => !extracted.value.includes(marker));
check('DOCX independent Mammoth text extraction retains authored content and fallbacks', missingDocxMarkers.length === 0, {
  missingMarkers: missingDocxMarkers,
  messages: extracted.messages.map((message) => message.message)
});

// EPUB: XML, OPF manifest/spine, internal links/fragments, and image alternatives.
const epubBuffer = fs.readFileSync(paths.epub);
const epub = await JSZip.loadAsync(epubBuffer);
const epubXmlErrors = [];
const xmlDocuments = new Map();
for (const name of Object.keys(epub.files).filter((name) => /\.(?:xml|rels|xhtml|opf|ncx)$/.test(name))) {
  const source = await epub.file(name).async('string');
  const { document, errors } = parseXml(source);
  xmlDocuments.set(name, document);
  if (errors.length) epubXmlErrors.push({ name, errors });
}
check('EPUB XML, XHTML, OPF, NCX, and relationship parts are well-formed', epubXmlErrors.length === 0, epubXmlErrors);
const container = xmlDocuments.get('META-INF/container.xml');
const rootfile = elements(container, 'rootfile')[0]?.getAttribute('full-path');
check('EPUB container declares a rootfile', Boolean(rootfile && epub.file(rootfile)), rootfile);
const opf = xmlDocuments.get(rootfile);
const manifest = new Map();
for (const item of elements(opf, 'item')) {
  const id = item.getAttribute('id');
  const href = item.getAttribute('href');
  if (id && href) manifest.set(id, internalPath(rootfile, href));
}
const missingManifestFiles = [...manifest.entries()].filter(([, href]) => !epub.file(href));
check('EPUB every manifest resource exists in the archive', missingManifestFiles.length === 0, missingManifestFiles);
const spineRefs = elements(opf, 'itemref').map((item) => item.getAttribute('idref'));
const missingSpineRefs = spineRefs.filter((id) => !manifest.has(id));
check('EPUB every spine idref resolves to a manifest item', missingSpineRefs.length === 0, missingSpineRefs);
const brokenLinks = [];
const missingAltAttributes = [];
const emptyAltAttributes = [];
for (const [name, document] of xmlDocuments.entries()) {
  if (!name.endsWith('.xhtml')) continue;
  for (const anchor of elements(document, 'a')) {
    const href = anchor.getAttribute('href') || '';
    if (!href || /^(?:https?:|mailto:)/i.test(href)) continue;
    const [targetRef, fragment] = href.split('#');
    const target = targetRef ? internalPath(name, targetRef) : name;
    const targetDocument = xmlDocuments.get(target);
    if (!epub.file(target) || !targetDocument || !fragmentExists(targetDocument, fragment)) {
      brokenLinks.push({ from: name, href, target });
    }
  }
  for (const image of elements(document, 'img')) {
    if (!image.hasAttribute('alt')) missingAltAttributes.push(name);
    else if (!String(image.getAttribute('alt') || '').trim()) emptyAltAttributes.push(name);
    const src = image.getAttribute('src') || '';
    if (src && !/^(?:https?:|data:)/i.test(src) && !epub.file(internalPath(name, src))) {
      brokenLinks.push({ from: name, href: src, target: internalPath(name, src) });
    }
  }
}
check('EPUB internal links, fragments, and image targets resolve', brokenLinks.length === 0, brokenLinks);
check('EPUB every image has an alt attribute', missingAltAttributes.length === 0, missingAltAttributes);
check('EPUB content images have nonempty alternatives (decorative empty alt would need review)', emptyAltAttributes.length === 0, emptyAltAttributes);
const epubText = await Promise.all(Object.keys(epub.files).filter((name) => name.endsWith('.xhtml'))
  .map((name) => epub.file(name).async('string'))).then((parts) => parts.join('\n'));
const epubMarkers = [
  'Real cover words', 'Readable', '<sup>up</sup>', '<sub>down</sub>', '<mark>highlight</mark>',
  'Comparison caption', 'Semantic header cells', 'Two plans compared by benefit',
  'alt="Accessible alternative"', 'Accessible caption', 'A. Photographer', 'https://example.com/license',
  'Root words', 'Fragment words', 'alt="Second alternative"', 'Second caption', 'Second creator',
  'Image not embedded', 'Alternative text: WebP alternative', 'WebP caption', 'WebP creator',
  'Alternative text: Missing alternative', 'Missing caption', 'Missing creator'
];
const missingEpubMarkers = epubMarkers.filter((marker) => !epubText.includes(marker));
const opfText = await epub.file('OEBPS/content.opf').async('string');
const invalidFallbackResources = [
  epubText.includes('href="/relative"') ? 'root-relative href' : '',
  epubText.includes('href="#local"') ? 'unresolved fragment href' : '',
  epubText.includes('alt="WebP alternative"') ? 'WebP embedded without fallback' : '',
  epubText.includes('alt="Missing alternative"') ? 'missing image embedded' : '',
  opfText.includes('image/webp') ? 'WebP manifest resource' : ''
].filter(Boolean);
check('EPUB authored semantics, figure alternatives, rights, and readable fallbacks remain present',
  missingEpubMarkers.length === 0 && invalidFallbackResources.length === 0,
  { missingMarkers: missingEpubMarkers, invalidFallbackResources });

// PDF: decode Flate streams and inspect text-showing content, not just the header.
const pdfBuffer = fs.readFileSync(paths.pdf);
const rawPdf = pdfBuffer.toString('latin1');
const decodedParts = [rawPdf];
const streamPattern = /stream\r?\n/g;
let match;
while ((match = streamPattern.exec(rawPdf))) {
  const end = rawPdf.indexOf('endstream', streamPattern.lastIndex);
  if (end < 0) continue;
  const data = rawPdf.slice(streamPattern.lastIndex, end).replace(/\r?\n$/, '');
  const buffer = Buffer.from(data, 'latin1');
  try { decodedParts.push(zlib.inflateSync(buffer).toString('latin1')); }
  catch { decodedParts.push(data); }
  streamPattern.lastIndex = end + 9;
}
const pdfContent = decodedParts.join('\n');
const decodedTextArrays = [];
for (const arrayMatch of pdfContent.matchAll(/\[([\s\S]*?)\]\s*TJ/g)) {
  const tokens = arrayMatch[1].match(/<([0-9a-f\s]+)>|\((?:\\.|[^\\)])*\)/gi) || [];
  const text = tokens.map((token) => {
    if (token.startsWith('<')) {
      const hex = token.slice(1, -1).replace(/\s/g, '');
      return hex.length % 2 === 0 ? Buffer.from(hex, 'hex').toString('latin1') : '';
    }
    return token.slice(1, -1)
      .replace(/\\([()\\])/g, '$1')
      .replace(/\\([0-7]{1,3})/g, (_, octal) => String.fromCharCode(parseInt(octal, 8)));
  }).join('');
  if (text) decodedTextArrays.push(text);
}
// ASCII marker verification only. This is not a full PDF text extractor or a
// reading-order/accessibility evaluation; PDFDocEncoding needs a full parser.
const pdfText = decodedTextArrays.join('\n').replace(/\s+/g, ' ');
check('PDF header and external link annotation are present', rawPdf.startsWith('%PDF-') && rawPdf.includes('/URI') && rawPdf.includes('https://example.com'));
const pdfMarkers = [
  'Real cover words', 'Readable', 'bold', 'strike', 'Comparison caption',
  'Semantic header cells', 'Two plans compared by benefit', 'Accessible caption',
  'Alternative text: Accessible alternative', 'A. Photographer', 'Root words', 'Fragment words',
  'Second caption', 'Alternative text: Second alternative', 'Second creator', 'Image not embedded',
  'Alternative text: WebP alternative', 'WebP caption', 'WebP creator',
  'Alternative text: Missing alternative', 'Missing caption', 'Missing creator'
];
const missingPdfMarkers = pdfMarkers.filter((marker) => !pdfText.includes(marker));
check('PDF decoded content retains authored words, table text, and readable figure fallbacks', missingPdfMarkers.length === 0, missingPdfMarkers);

const report = {
  scope: 'Automated structural inspection only; not manual visual, application, EPUBCheck, printer, e-reader, or assistive-technology certification.',
  artifactDir,
  inspectedAt: new Date().toISOString(),
  runtime: { node: process.version, mammoth: require('mammoth/package.json').version, xmldom: require('@xmldom/xmldom/package.json').version },
  results
};
fs.writeFileSync(path.join(artifactDir, 'inspection-results.json'), `${JSON.stringify(report, null, 2)}\n`);
for (const result of results) console.log(`${result.pass ? 'PASS' : 'FAIL'} ${result.name}`);
const failures = results.filter((result) => !result.pass);
console.log(`\n${results.length - failures.length}/${results.length} structural checks passed. Report: ${path.join(artifactDir, 'inspection-results.json')}`);
if (failures.length) {
  console.error(JSON.stringify(failures, null, 2));
  process.exit(1);
}
