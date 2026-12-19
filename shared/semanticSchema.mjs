import {
  TEXT_LOOKS,
  getTextLookBlockStyle,
  getTextLookPreset,
  getTextLookTag
} from './textLooks.mjs';

export { TEXT_LOOKS, getTextLookBlockStyle, getTextLookPreset, getTextLookTag };

export const BLOCK_STYLE_SCHEMA_VERSION = 1;
export const SEMANTIC_FORMAT_VERSION = 1;

export const BLOCK_STYLE_FIELDS = Object.freeze([
  'spaceBeforePt',
  'spaceAfterPt',
  'lineSpacing',
  'indentPt',
  'firstLineIndentPt',
  'alignment',
  'keepWithNext',
  'dropCap',
  'textArt',
  'textLook'
]);

const STYLE_FIELD_SET = new Set(BLOCK_STYLE_FIELDS);
const NUMBER_FIELDS = new Set(['spaceBeforePt', 'spaceAfterPt', 'lineSpacing', 'indentPt', 'firstLineIndentPt']);
const ALIGNMENTS = new Set(['inherit', 'left', 'center', 'right', 'justify']);
const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function preferredString(source, key, aliases, explicitEmpty) {
  const values = [source[key], ...aliases.map((alias) => source[alias])];
  if (explicitEmpty) {
    const value = values.find((candidate) => candidate !== undefined && candidate !== null);
    return String(value ?? '');
  }
  return String(values.find((candidate) => Boolean(candidate)) || '');
}

export function cloneSemanticJson(value) {
  if (Array.isArray(value)) return value.map(cloneSemanticJson);
  if (isObject(value)) {
    const result = {};
    for (const [key, child] of Object.entries(value)) {
      if (!['__proto__', 'prototype', 'constructor'].includes(key)) result[key] = cloneSemanticJson(child);
    }
    return result;
  }
  return value;
}

function validNumber(field, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  if (field === 'lineSpacing') return value >= 1 && value <= 3;
  if (field === 'firstLineIndentPt') return value >= -144 && value <= 144;
  return value >= 0 && value <= (field === 'indentPt' ? 144 : 96);
}

export function validateBlockStyle(style, path = '$.style') {
  const errors = [];
  const warnings = [];
  if (style === undefined) return { valid: true, errors, warnings };
  if (!isObject(style)) return { valid: false, errors: [`${path} must be an object.`], warnings };
  for (const [key, value] of Object.entries(style)) {
    if (!STYLE_FIELD_SET.has(key)) {
      warnings.push(`${path}.${key} preserves an unknown future style field.`);
      continue;
    }
    if (value === null || value === undefined || value === 'inherit') continue;
    if (key === 'textLook' && !getTextLookPreset(value)) {
      errors.push(`${path}.textLook is not an approved named text look.`);
    } else if (NUMBER_FIELDS.has(key) && !validNumber(key, value)) {
      errors.push(`${path}.${key} is outside its approved numeric range.`);
    } else if (key === 'alignment' && !ALIGNMENTS.has(value)) {
      errors.push(`${path}.alignment is not an approved alignment.`);
    } else if (['keepWithNext', 'dropCap', 'textArt'].includes(key) && typeof value !== 'boolean') {
      errors.push(`${path}.${key} must be a boolean or inherit.`);
    }
  }
  return { valid: errors.length === 0, errors, warnings };
}

/** Keep only approved, explicitly set values; unknown future keys are retained. */
export function normalizeBlockStyle(style, { preserveUnknown = true } = {}) {
  if (!isObject(style)) return {};
  const result = {};
  for (const [key, value] of Object.entries(style)) {
    if (!STYLE_FIELD_SET.has(key)) {
      if (preserveUnknown) result[key] = cloneSemanticJson(value);
      continue;
    }
    if (value === null || value === undefined || value === 'inherit') continue;
    const candidate = { [key]: value };
    if (validateBlockStyle(candidate).valid) result[key] = cloneSemanticJson(value);
  }
  return result;
}

/** Reset approved formatting to inheritance without deleting future fields. */
export function resetBlockStyle(style) {
  if (!isObject(style)) return {};
  return Object.fromEntries(Object.entries(style)
    .filter(([key]) => !STYLE_FIELD_SET.has(key))
    .map(([key, value]) => [key, cloneSemanticJson(value)]));
}

export function hasApprovedBlockStyle(style) {
  return isObject(style) && BLOCK_STYLE_FIELDS.some((key) => hasOwn(style, key)
    && style[key] !== null && style[key] !== undefined && style[key] !== 'inherit');
}

export function blockStyleToCss(style) {
  const value = normalizeBlockStyle(style, { preserveUnknown: false });
  const look = getTextLookPreset(value.textLook);
  const resolved = { ...getTextLookBlockStyle(value.textLook), ...value };
  const declarations = [];
  if (look) {
    declarations.push(`font-family:${look.fontFamily}`);
    declarations.push(`font-size:${look.fontSizePt}pt`);
    declarations.push(`font-weight:${look.fontWeight}`);
    declarations.push(`font-style:${look.fontStyle}`);
  }
  if (hasOwn(resolved, 'spaceBeforePt')) declarations.push(`margin-top:${resolved.spaceBeforePt}pt`);
  if (hasOwn(resolved, 'spaceAfterPt')) declarations.push(`margin-bottom:${resolved.spaceAfterPt}pt`);
  if (hasOwn(resolved, 'lineSpacing')) declarations.push(`line-height:${resolved.lineSpacing}`);
  if (hasOwn(resolved, 'indentPt')) declarations.push(`padding-left:${resolved.indentPt}pt`);
  if (hasOwn(resolved, 'firstLineIndentPt')) declarations.push(`text-indent:${resolved.firstLineIndentPt}pt`);
  if (hasOwn(resolved, 'alignment')) declarations.push(`text-align:${resolved.alignment}`);
  if (resolved.keepWithNext === true) declarations.push('break-after:avoid');
  return declarations.join(';');
}

export function blockStyleToReactStyle(style) {
  const value = normalizeBlockStyle(style, { preserveUnknown: false });
  const look = getTextLookPreset(value.textLook);
  const resolved = { ...getTextLookBlockStyle(value.textLook), ...value };
  const result = look ? {
    fontFamily: look.fontFamily,
    fontSize: `${look.fontSizePt}pt`,
    fontWeight: look.fontWeight,
    fontStyle: look.fontStyle
  } : {};
  if (hasOwn(resolved, 'spaceBeforePt')) result.marginTop = `${resolved.spaceBeforePt}pt`;
  if (hasOwn(resolved, 'spaceAfterPt')) result.marginBottom = `${resolved.spaceAfterPt}pt`;
  if (hasOwn(resolved, 'lineSpacing')) result.lineHeight = String(resolved.lineSpacing);
  if (hasOwn(resolved, 'indentPt')) result.paddingLeft = `${resolved.indentPt}pt`;
  if (hasOwn(resolved, 'firstLineIndentPt')) result.textIndent = `${resolved.firstLineIndentPt}pt`;
  if (hasOwn(resolved, 'alignment')) result.textAlign = resolved.alignment;
  if (resolved.keepWithNext === true) result.breakAfter = 'avoid';
  return result;
}

export function blockStyleFromCss(cssText = '') {
  const style = {};
  for (const declaration of String(cssText || '').split(';')) {
    const colon = declaration.indexOf(':');
    if (colon < 0) continue;
    const property = declaration.slice(0, colon).trim().toLowerCase();
    const raw = declaration.slice(colon + 1).trim();
    const number = Number(raw.replace(/pt$/i, ''));
    if (property === 'margin-top' && raw.endsWith('pt')) style.spaceBeforePt = number;
    else if (property === 'margin-bottom' && raw.endsWith('pt')) style.spaceAfterPt = number;
    else if (property === 'line-height' && raw && !raw.endsWith('pt')) style.lineSpacing = number;
    else if (property === 'padding-left' && raw.endsWith('pt')) style.indentPt = number;
    else if (property === 'text-indent' && raw.endsWith('pt')) style.firstLineIndentPt = number;
    else if (property === 'text-align' && ALIGNMENTS.has(raw.toLowerCase())) style.alignment = raw.toLowerCase();
    else if (property === 'break-after' && raw.toLowerCase() === 'avoid') style.keepWithNext = true;
  }
  return normalizeBlockStyle(style, { preserveUnknown: false });
}

/** Allow web, email, and same-origin relative links; reject active content. */
export function sanitizeLinkHref(value) {
  const href = String(value || '').trim();
  if (!href || /[\u0000-\u001f\u007f\\]/.test(href)) return '';
  try {
    const base = 'https://relative.invalid/';
    const parsed = new URL(href, base);
    if (!['http:', 'https:', 'mailto:'].includes(parsed.protocol)) return '';
    const hasExplicitScheme = /^[a-z][a-z\d+.-]*:/i.test(href);
    if (hasExplicitScheme) return href;
    // Protocol-relative and backslash variants must not escape to another host.
    if (href.startsWith('//') || parsed.origin !== new URL(base).origin) return '';
    return href;
  } catch {
    return '';
  }
}

/** Only absolute web/email destinations are meaningful in standalone files. */
export function isStandalonePublicationHref(value) {
  const href = String(value || '').trim();
  return /^(?:https?:\/\/|mailto:)/i.test(href) && Boolean(sanitizeLinkHref(href));
}

export function sanitizeFigureSrc(value) {
  const src = String(value || '').trim();
  if (/^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(src)) return src.replace(/\s/g, '');
  if ((src.startsWith('/') && !src.startsWith('//')) || /^https:\/\//i.test(src)) return src;
  return '';
}

export function normalizeTable(value = {}) {
  const source = isObject(value) ? value : {};
  const rows = Array.isArray(source.rows) ? source.rows : [];
  return {
    ...cloneSemanticJson(source),
    caption: String(source.caption || ''),
    headers: (Array.isArray(source.headers) ? source.headers : []).map((cell) => String(cell ?? '')),
    rows: rows.map((row) => (Array.isArray(row) ? row : [row]).map((cell) => String(cell ?? ''))),
    summary: String(source.summary || '')
  };
}

export function validateTable(value, path = '$.props') {
  const errors = [];
  const table = normalizeTable(value);
  const width = table.headers.length || (table.rows[0] || []).length;
  if (width === 0) errors.push(`${path} requires at least one header or body column.`);
  table.rows.forEach((row, index) => {
    if (width > 0 && row.length !== width) errors.push(`${path}.rows[${index}] must have ${width} cells.`);
  });
  return { valid: errors.length === 0, errors, warnings: [] };
}

export function normalizeCrop(value) {
  if (!isObject(value)) return null;
  const crop = cloneSemanticJson(value);
  for (const key of ['zoom', 'offsetX', 'offsetY', 'rotation', 'aspectRatio', 'width', 'height', 'focalX', 'focalY']) {
    if (crop[key] !== undefined && (typeof crop[key] !== 'number' || !Number.isFinite(crop[key]))) delete crop[key];
  }
  if (crop.zoom !== undefined) crop.zoom = Math.max(1, Math.min(3, crop.zoom));
  if (crop.aspectRatio !== undefined && crop.aspectRatio <= 0) delete crop.aspectRatio;
  if (crop.width !== undefined && crop.width <= 0) delete crop.width;
  if (crop.height !== undefined && crop.height <= 0) delete crop.height;
  for (const key of ['focalX', 'focalY']) {
    if (crop[key] !== undefined) crop[key] = Math.max(0, Math.min(1, crop[key]));
  }
  if (crop.sourceRect !== undefined && !isObject(crop.sourceRect)) delete crop.sourceRect;
  if (crop.adjustments !== undefined && !isObject(crop.adjustments)) delete crop.adjustments;
  return crop;
}

export function normalizeRights(value) {
  if (!isObject(value)) return { creator: '', license: '', licenseUrl: '', sourceUrl: '', note: '' };
  const normalizedShaped = ['creator', 'license', 'licenseUrl', 'sourceUrl', 'note'].every((key) => hasOwn(value, key));
  return {
    ...cloneSemanticJson(value),
    creator: preferredString(value, 'creator', ['creatorAttribution'], normalizedShaped),
    license: preferredString(value, 'license', ['licenseType'], normalizedShaped),
    licenseUrl: preferredString(value, 'licenseUrl', [], normalizedShaped),
    sourceUrl: preferredString(value, 'sourceUrl', [], normalizedShaped),
    note: preferredString(value, 'note', ['placementNotes'], normalizedShaped)
  };
}

export function normalizeFigure(value = {}, { canonicalShape } = {}) {
  const source = isObject(value) ? value : { src: String(value || '') };
  const canonicalShaped = canonicalShape === undefined
    ? hasOwn(source, 'sourceAssetId') && hasOwn(source, 'src') && hasOwn(source, 'rights')
    : Boolean(canonicalShape);
  return {
    ...cloneSemanticJson(source),
    assetId: preferredString(source, 'assetId', ['asset_id'], canonicalShaped),
    sourceAssetId: preferredString(source, 'sourceAssetId', [], canonicalShaped),
    sourceSrc: preferredString(source, 'sourceSrc', [], canonicalShaped),
    src: preferredString(source, 'src', ['imageUrl', 'photoUrl', 'dataUrl', 'fileUrl', 'url'], canonicalShaped),
    alt: preferredString(source, 'alt', ['altText', 'description'], canonicalShaped),
    caption: preferredString(source, 'caption', ['title'], canonicalShaped),
    location: preferredString(source, 'location', [], canonicalShaped),
    crop: normalizeCrop(source.crop || source.focal || null),
    rights: normalizeRights(source.rights || null)
  };
}

export function validateFigure(value, path = '$.props', { canonicalShape } = {}) {
  const errors = [];
  const warnings = [];
  const source = isObject(value) ? value : { src: String(value || '') };
  const figure = normalizeFigure(source, { canonicalShape });
  if (source.crop !== undefined && source.crop !== null && !isObject(source.crop)) {
    errors.push(`${path}.crop must be an object or null.`);
  }
  if (source.rights !== undefined && source.rights !== null && !isObject(source.rights)) {
    errors.push(`${path}.rights must be an object or null.`);
  }
  for (const key of ['zoom', 'offsetX', 'offsetY', 'rotation', 'aspectRatio', 'width', 'height', 'focalX', 'focalY']) {
    const cropValue = source.crop?.[key];
    if (cropValue !== undefined && (typeof cropValue !== 'number' || !Number.isFinite(cropValue))) {
      errors.push(`${path}.crop.${key} must be a finite number.`);
    }
  }
  const crop = source.crop || {};
  if (crop.zoom !== undefined && (crop.zoom < 1 || crop.zoom > 3)) errors.push(`${path}.crop.zoom must be between 1 and 3.`);
  if (crop.rotation !== undefined && ![0, 90, 180, 270].includes(crop.rotation)) errors.push(`${path}.crop.rotation must be a 90-degree step.`);
  for (const key of ['aspectRatio', 'width', 'height']) {
    if (crop[key] !== undefined && crop[key] <= 0) errors.push(`${path}.crop.${key} must be positive.`);
  }
  for (const key of ['focalX', 'focalY']) {
    if (crop[key] !== undefined && (crop[key] < 0 || crop[key] > 1)) errors.push(`${path}.crop.${key} must be between 0 and 1.`);
  }
  for (const key of ['src', 'sourceSrc']) {
    if (figure[key] && !sanitizeFigureSrc(figure[key])) errors.push(`${path}.${key} is not an approved raster image source.`);
  }
  for (const key of ['sourceUrl', 'licenseUrl']) {
    const url = figure.rights[key];
    if (url && !sanitizeLinkHref(url)) errors.push(`${path}.rights.${key} is not a safe link.`);
  }
  if (figure.src && !String(figure.alt || '').trim()) {
    warnings.push(`${path} needs alternative text before accessible export.`);
  }
  return { valid: errors.length === 0, errors, warnings };
}
