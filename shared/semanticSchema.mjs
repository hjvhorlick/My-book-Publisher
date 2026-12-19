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
  'textArt'
]);

const STYLE_FIELD_SET = new Set(BLOCK_STYLE_FIELDS);
const NUMBER_FIELDS = new Set(['spaceBeforePt', 'spaceAfterPt', 'lineSpacing', 'indentPt', 'firstLineIndentPt']);
const ALIGNMENTS = new Set(['inherit', 'left', 'center', 'right', 'justify']);
const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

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
    if (NUMBER_FIELDS.has(key) && !validNumber(key, value)) {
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
  const declarations = [];
  if (hasOwn(value, 'spaceBeforePt')) declarations.push(`margin-top:${value.spaceBeforePt}pt`);
  if (hasOwn(value, 'spaceAfterPt')) declarations.push(`margin-bottom:${value.spaceAfterPt}pt`);
  if (hasOwn(value, 'lineSpacing')) declarations.push(`line-height:${value.lineSpacing}`);
  if (hasOwn(value, 'indentPt')) declarations.push(`padding-left:${value.indentPt}pt`);
  if (hasOwn(value, 'firstLineIndentPt')) declarations.push(`text-indent:${value.firstLineIndentPt}pt`);
  if (hasOwn(value, 'alignment')) declarations.push(`text-align:${value.alignment}`);
  if (value.keepWithNext === true) declarations.push('break-after:avoid');
  return declarations.join(';');
}

export function blockStyleToReactStyle(style) {
  const value = normalizeBlockStyle(style, { preserveUnknown: false });
  const result = {};
  if (hasOwn(value, 'spaceBeforePt')) result.marginTop = `${value.spaceBeforePt}pt`;
  if (hasOwn(value, 'spaceAfterPt')) result.marginBottom = `${value.spaceAfterPt}pt`;
  if (hasOwn(value, 'lineSpacing')) result.lineHeight = String(value.lineSpacing);
  if (hasOwn(value, 'indentPt')) result.paddingLeft = `${value.indentPt}pt`;
  if (hasOwn(value, 'firstLineIndentPt')) result.textIndent = `${value.firstLineIndentPt}pt`;
  if (hasOwn(value, 'alignment')) result.textAlign = value.alignment;
  if (value.keepWithNext === true) result.breakAfter = 'avoid';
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

/** Allow web, email, root-relative, and same-document links; reject active content. */
export function sanitizeLinkHref(value) {
  const href = String(value || '').trim();
  if (!href || /[\u0000-\u001f\u007f]/.test(href)) return '';
  if (href.startsWith('#') && href.length > 1) return href;
  if (href.startsWith('/') && !href.startsWith('//')) return href;
  try {
    const parsed = new URL(href);
    if (['http:', 'https:', 'mailto:'].includes(parsed.protocol)) return href;
  } catch {
    return '';
  }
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
  for (const key of ['zoom', 'offsetX', 'offsetY', 'rotation', 'aspectRatio', 'width', 'height']) {
    if (crop[key] !== undefined && (typeof crop[key] !== 'number' || !Number.isFinite(crop[key]))) delete crop[key];
  }
  return crop;
}

export function normalizeRights(value) {
  if (!isObject(value)) return { creator: '', license: '', sourceUrl: '', note: '' };
  return {
    ...cloneSemanticJson(value),
    creator: String(value.creator || ''),
    license: String(value.license || ''),
    sourceUrl: String(value.sourceUrl || ''),
    note: String(value.note || '')
  };
}

export function normalizeFigure(value = {}) {
  const source = isObject(value) ? value : { src: String(value || '') };
  return {
    ...cloneSemanticJson(source),
    assetId: String(source.assetId || source.asset_id || ''),
    src: String(source.src || source.imageUrl || source.photoUrl || source.dataUrl || source.fileUrl || source.url || ''),
    alt: String(source.alt || source.altText || source.description || ''),
    caption: String(source.caption || source.title || ''),
    location: String(source.location || ''),
    crop: normalizeCrop(source.crop || source.focal || null),
    rights: normalizeRights(source.rights || null)
  };
}
