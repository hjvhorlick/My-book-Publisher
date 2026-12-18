const { countWordsFromHtml, normalizePlainText } = require('./textUtils');
const { isPlainObject, mergeStructuredData, parseObject } = require('./documentContract');

const NON_CONTENT_KEYS = new Set([
  'id', 'pageid', 'assetid', 'imageurl', 'photourl', 'heroimageurl', 'dataurl', 'fileurl',
  'src', 'filename', 'originalname', 'mimetype', 'pagestructure', 'mosaicvariant', 'isflipped',
  'structurename', 'borderelement', 'frameelement', 'cardelement', 'layoutid', 'sectiontype',
  'stagekey', 'status', 'isoptional', 'targetwords', 'wordcount', 'version', 'createdat',
  'updatedat', 'orderindex', 'illustrationprompt', 'readaloudtip', 'backgroundcolor',
  'accentcolor', 'pagebg', 'pagetext', 'bordercolor', 'textcolor', 'fontfamily', 'fontsize',
  'alignment', 'align', 'span', 'aspect', 'illustrationaspect', 'illustrationposition',
  'gallerystyle', 'textoverlaystyle', 'columns', 'widthpercent', 'crop', 'focalx', 'focaly',
  'zoom', 'rotation', 'mirror', 'brightness', 'contrast', 'saturation', 'licensetype',
  'licenseurl', 'sourceurl', 'creatorattribution', 'placementnotes', 'showauthorphoto',
  'coveroverlay', 'step', 'pages', 'structuralsetup', 'productionnote', 'productionnotes'
]);
const NON_CONTENT_SUFFIX = /(?:Url|URL|Color|Colour|Element|Structure|Variant|Aspect|Position|Style|Id|ID|Index|Count|Words|Version|At|Status|Crop|Zoom|Rotation|Brightness|Contrast|Saturation|Width|Height|Overlay|Opacity)$/;

function parseTraversalValue(value, fallback = {}) {
  if (typeof value !== 'string') return value ?? fallback;
  if (!value.trim()) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    // Asset safety scans retain malformed raw JSON so a reference is not missed.
    return value;
  }
}

function structuredDataFor(chapter) {
  const value = parseTraversalValue(chapter?.structured_data_json ?? chapter?.structuredData, {});
  return isPlainObject(value) ? value : {};
}

function withoutPages(value) {
  const result = { ...(isPlainObject(value) ? value : {}) };
  delete result.pages;
  return result;
}

function rootContentHtml(chapter) {
  return String(chapter?.content_html ?? chapter?.contentHtml ?? '');
}

function chapterPagesForTraversal(chapter) {
  const rootData = structuredDataFor(chapter);
  const rootWithoutPages = withoutPages(rootData);
  const rootHtml = rootContentHtml(chapter);
  const chapterId = String(chapter?.id || 'chapter');
  const persistedPages = Array.isArray(rootData.pages) ? rootData.pages : [];

  if (persistedPages.length === 0) {
    return [{
      pageId: `${chapterId}-page-1`,
      pageIndex: 0,
      title: '',
      subtitle: chapter?.subtitle || '',
      contentHtml: rootHtml,
      structuredData: rootWithoutPages
    }];
  }

  return persistedPages.map((sourcePage, index) => {
    const page = isPlainObject(sourcePage) ? sourcePage : {};
    const {
      id,
      title,
      subtitle,
      contentHtml,
      structuredData,
      ...legacyPageFields
    } = page;
    delete legacyPageFields.pages;
    const ownData = withoutPages(parseTraversalValue(structuredData, {}));
    const pageData = mergeStructuredData(withoutPages(legacyPageFields), ownData);
    return {
      pageId: String(id || `${chapterId}-page-${index + 1}`),
      pageIndex: index,
      title: title || '',
      subtitle: subtitle || (index === 0 ? chapter?.subtitle || '' : ''),
      contentHtml: String(contentHtml || (index === 0 ? rootHtml : '')),
      structuredData: index === 0 ? mergeStructuredData(rootWithoutPages, pageData) : pageData
    };
  });
}

function isContentKey(key) {
  const normalized = String(key || '').toLowerCase();
  return normalized && !NON_CONTENT_KEYS.has(normalized) && !NON_CONTENT_SUFFIX.test(String(key || ''));
}

function walkStrings(value, visitor, path = [], key = '') {
  if (typeof value === 'string') {
    visitor(value, path, key);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((child, index) => walkStrings(child, visitor, path.concat(index), key));
    return;
  }
  if (!isPlainObject(value)) return;
  for (const [childKey, child] of Object.entries(value)) {
    if (childKey === '__proto__' || childKey === 'prototype' || childKey === 'constructor') continue;
    walkStrings(child, visitor, path.concat(childKey), childKey);
  }
}

function isRepresentedInDerivedText(text, derivedText) {
  const needle = normalizePlainText(text).toLowerCase();
  const haystack = normalizePlainText(derivedText).toLowerCase();
  if (!needle || !haystack) return false;
  if (needle.length <= 3) return haystack.split(/\s+/).includes(needle);
  return haystack.includes(needle);
}

function collectPageContent(chapter, page) {
  const entries = [];
  const base = {
    chapterId: String(chapter?.id || ''),
    pageId: page.pageId,
    pageIndex: page.pageIndex
  };
  const derivedHtml = String(page.contentHtml || '');
  const derivedText = normalizePlainText(derivedHtml);
  if (derivedText) {
    entries.push({
      ...base,
      source: 'derived-html',
      path: 'contentHtml',
      html: derivedHtml,
      text: derivedText,
      wordCount: countWordsFromHtml(derivedHtml)
    });
  }

  walkStrings(page.structuredData, (value, path, key) => {
    if (!isContentKey(key) || /^(?:data:image\/|blob:)/i.test(value)) return;
    const text = normalizePlainText(value);
    if (!text || isRepresentedInDerivedText(text, derivedText)) return;
    entries.push({
      ...base,
      source: 'structured-field',
      path: `structuredData.${path.join('.')}`,
      html: value,
      text,
      wordCount: countWordsFromHtml(value)
    });
  });
  return entries;
}

function collectChapterContent(chapter) {
  const pages = chapterPagesForTraversal(chapter);
  const entries = [];
  const pageStats = pages.map((page) => {
    const pageEntries = collectPageContent(chapter, page);
    entries.push(...pageEntries);
    return {
      pageId: page.pageId,
      pageIndex: page.pageIndex,
      title: page.title || '',
      wordCount: pageEntries.reduce((total, entry) => total + entry.wordCount, 0)
    };
  });
  return {
    chapterId: String(chapter?.id || ''),
    entries,
    pages: pageStats,
    html: entries.map((entry) => entry.html).join('\n'),
    text: entries.map((entry) => entry.text).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim(),
    wordCount: entries.reduce((total, entry) => total + entry.wordCount, 0)
  };
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function boundaryPattern(values) {
  const clean = [...new Set(values.map(String).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (clean.length === 0) return null;
  return new RegExp(`(?<![A-Za-z0-9_-])(?:${clean.map(escapeRegExp).join('|')})(?![A-Za-z0-9_-])`, 'g');
}

function collectAssetUsage({ project = {}, chapters = [], assets = [] }) {
  const assetList = assets.filter((asset) => asset && asset.id);
  const byId = new Map(assetList.map((asset) => [String(asset.id), asset]));
  const byFilename = new Map(assetList.map((asset) => [String(asset.filename || ''), asset]).filter(([filename]) => filename));
  const byDataUrl = new Map(assetList.map((asset) => [String(asset.data_url || asset.dataUrl || ''), asset]).filter(([dataUrl]) => dataUrl));
  const idPattern = boundaryPattern(Array.from(byId.keys()));
  const filenamePattern = boundaryPattern(Array.from(byFilename.keys()));
  const usage = new Map(assetList.map((asset) => [String(asset.id), {
    asset,
    usageLocations: [],
    usedInChapters: [],
    referenceCount: 0,
    isUnused: true,
    _locations: new Set(),
    _chapters: new Map()
  }]));

  const addUsage = (asset, location) => {
    if (!asset) return;
    const entry = usage.get(String(asset.id));
    if (!entry) return;
    const locationKey = [location.type, location.chapterId || '', location.pageId || '', location.path || ''].join('|');
    if (entry._locations.has(locationKey)) return;
    entry._locations.add(locationKey);
    entry.usageLocations.push({ ...location });
    entry.referenceCount += 1;
    entry.isUnused = false;
    if (location.chapterId && !entry._chapters.has(location.chapterId)) {
      const chapter = { id: location.chapterId, title: location.chapterTitle || '' };
      entry._chapters.set(location.chapterId, chapter);
      entry.usedInChapters.push(chapter);
    }
  };

  const scanString = (value, location) => {
    if (!value) return;
    const directDataAsset = byDataUrl.get(value);
    if (directDataAsset) addUsage(directDataAsset, { ...location, match: 'dataUrl' });

    for (const match of value.matchAll(/data:image\/[a-zA-Z0-9+.-]+;base64,[A-Za-z0-9+/=]+/g)) {
      addUsage(byDataUrl.get(match[0]), { ...location, match: 'dataUrl' });
    }
    for (const match of value.matchAll(/data-asset-id\s*=\s*["']([^"']+)["']/gi)) {
      addUsage(byId.get(match[1]), { ...location, match: 'assetId' });
    }
    if (idPattern) {
      idPattern.lastIndex = 0;
      for (const match of value.matchAll(idPattern)) {
        addUsage(byId.get(match[0]), { ...location, match: 'assetId' });
      }
    }
    if (filenamePattern) {
      filenamePattern.lastIndex = 0;
      for (const match of value.matchAll(filenamePattern)) {
        addUsage(byFilename.get(match[0]), { ...location, match: 'filename' });
      }
    }
  };

  const scanValue = (value, location) => {
    walkStrings(value, (string, path) => scanString(string, {
      ...location,
      path: [location.path, ...path].filter(Boolean).join('.')
    }));
  };

  for (const chapter of chapters) {
    const chapterId = String(chapter.id || '');
    const chapterTitle = chapter.title || '';
    const rootHtml = rootContentHtml(chapter);
    scanString(rootHtml, {
      type: 'chapter-root', chapterId, chapterTitle, path: 'contentHtml'
    });
    const pages = chapterPagesForTraversal(chapter);
    const parsedStructured = parseTraversalValue(chapter?.structured_data_json ?? chapter?.structuredData, {});
    const rootStructured = isPlainObject(parsedStructured) ? parsedStructured : {};
    const hasPersistedPages = Array.isArray(rootStructured.pages) && rootStructured.pages.length > 0;
    if (!hasPersistedPages) {
      // Fail closed for asset safety: malformed/non-object legacy JSON is still
      // scanned as raw text instead of being treated as an empty document.
      scanValue(isPlainObject(parsedStructured) ? withoutPages(parsedStructured) : parsedStructured, {
        type: 'chapter-structured', chapterId, chapterTitle, path: 'structuredData'
      });
    }
    for (const page of pages) {
      if (!(page.pageIndex === 0 && page.contentHtml === rootHtml)) {
        scanString(page.contentHtml, {
          type: 'chapter-page-html', chapterId, chapterTitle, pageId: page.pageId,
          pageIndex: page.pageIndex, path: 'contentHtml'
        });
      }
      scanValue(page.structuredData, {
        type: 'chapter-structured', chapterId, chapterTitle, pageId: page.pageId,
        pageIndex: page.pageIndex, path: 'structuredData'
      });
    }
  }

  const cover = parseTraversalValue(project.cover_config_json ?? project.coverConfig, {});
  scanValue(cover, { type: 'cover', path: 'coverConfig' });
  const introduction = parseTraversalValue(project.introduction_json ?? project.introduction, {});
  scanValue(introduction, { type: 'introduction', path: 'introduction' });

  const result = {};
  for (const [id, entry] of usage.entries()) {
    const { _locations, _chapters, ...publicEntry } = entry;
    result[id] = publicEntry;
  }
  return { assets: result, list: Object.values(result) };
}

module.exports = {
  NON_CONTENT_KEYS,
  parseTraversalValue,
  structuredDataFor,
  chapterPagesForTraversal,
  walkStrings,
  collectChapterContent,
  collectAssetUsage
};
