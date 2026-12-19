import {
  sanitizeLinkHref,
  validateBlockStyle,
  validateFigure,
  validateTable
} from './semanticSchema.mjs';

/**
 * The Phase 2 block registry is deliberately small and descriptive. Existing
 * template components remain the compatibility renderers; these descriptors
 * give those components and future inspectors one validated semantic vocabulary.
 */
export const BLOCK_SCHEMA_VERSION = 1;
export const INLINE_SCHEMA_VERSION = 1;

export const INLINE_MARKS = Object.freeze([
  'bold', 'italic', 'underline', 'strike', 'superscript', 'subscript', 'link', 'color', 'highlight'
]);

const capabilities = (overrides = {}) => ({
  screen: true,
  inspector: true,
  docx: true,
  pdf: true,
  epub: true,
  ...overrides
});

const definition = (label, type, defaults, options = {}) => ({
  type,
  accessibleLabel: label,
  allowedParents: options.allowedParents || ['page'],
  defaultProps: defaults,
  inspectorSchema: options.inspectorSchema || [{ key: 'text', label: 'Text', input: 'richText' }],
  capabilities: capabilities(options.capabilities),
  validate: options.validate || null
});

export const BLOCK_REGISTRY = Object.freeze({
  heading: definition('Heading', 'heading', { level: 2, text: '' }, {
    inspectorSchema: [
      { key: 'level', label: 'Heading level', input: 'select', options: [1, 2, 3, 4] },
      { key: 'text', label: 'Heading text', input: 'richText' }
    ]
  }),
  paragraph: definition('Paragraph', 'paragraph', { text: '' }),
  list: definition('List', 'list', { ordered: false, items: [] }, {
    inspectorSchema: [
      { key: 'ordered', label: 'Numbered list', input: 'checkbox' },
      { key: 'items', label: 'List items', input: 'list' }
    ]
  }),
  quote: definition('Quotation', 'quote', { text: '', attribution: '' }, {
    inspectorSchema: [
      { key: 'text', label: 'Quotation', input: 'richText' },
      { key: 'attribution', label: 'Attribution', input: 'text' }
    ]
  }),
  figure: definition('Figure', 'figure', { assetId: '', alt: '', caption: '', src: '', crop: null }, {
    inspectorSchema: [
      { key: 'assetId', label: 'Asset', input: 'asset' },
      { key: 'alt', label: 'Alternative text', input: 'text' },
      { key: 'caption', label: 'Caption', input: 'richText' },
      { key: 'crop', label: 'Crop and focal point', input: 'crop' },
      { key: 'rights', label: 'Rights and attribution', input: 'rights' }
    ],
    capabilities: capabilities({ epub: true, docx: true, pdf: true })
  }),
  table: definition('Table', 'table', { caption: '', headers: [], rows: [], summary: '' }, {
    inspectorSchema: [
      { key: 'caption', label: 'Caption', input: 'text' },
      { key: 'headers', label: 'Header cells', input: 'list' },
      { key: 'rows', label: 'Rows', input: 'table' },
      { key: 'summary', label: 'Accessible summary', input: 'text' }
    ],
    capabilities: capabilities({ docx: true, pdf: true, epub: true })
  }),
  callout: definition('Callout', 'callout', { title: '', text: '', tone: 'note' }, {
    inspectorSchema: [
      { key: 'title', label: 'Callout heading', input: 'text' },
      { key: 'text', label: 'Callout text', input: 'richText' },
      { key: 'tone', label: 'Tone', input: 'select', options: ['note', 'tip', 'warning'] }
    ]
  }),
  sceneBreak: definition('Scene break', 'sceneBreak', { text: '* * *' }, {
    inspectorSchema: [{ key: 'text', label: 'Readable fallback', input: 'text' }]
  }),
  footnoteReference: definition('Footnote reference', 'footnoteReference', { noteId: '', text: '' }, {
    allowedParents: ['paragraph', 'heading', 'list', 'quote', 'callout'],
    capabilities: capabilities({ docx: false, pdf: false, epub: true })
  }),
  footnoteDefinition: definition('Footnote definition', 'footnoteDefinition', { noteId: '', text: '' }, {
    capabilities: capabilities({ docx: false, pdf: false, epub: true })
  }),
  diagram: definition('Diagram', 'diagram', { nodes: [], connectors: [], textAlternative: '' }, {
    inspectorSchema: [
      { key: 'nodes', label: 'Nodes', input: 'diagram' },
      { key: 'textAlternative', label: 'Text alternative', input: 'richText' }
    ],
    capabilities: capabilities({ screen: false, inspector: false, docx: false, pdf: false, epub: false })
  }),
  productionNote: definition('Production note', 'productionNote', { text: '' }, {
    inspectorSchema: [{ key: 'text', label: 'Private production note', input: 'richText' }],
    capabilities: capabilities({ screen: false, docx: false, pdf: false, epub: false })
  })
});

const field = (field, type, label, role = 'body', extra = {}) => ({
  field,
  type,
  role,
  accessibleLabel: label,
  ...extra
});

// Only author-facing/content-bearing fields become blocks. Layout tokens,
// production metadata, and unknown future fields remain in compatibility data.
export const CATEGORY_BLOCK_FIELDS = Object.freeze({
  photobook: [
    field('curatorialNote', 'paragraph', 'Curatorial note'),
    field('captions', 'figure', 'Photo captions and artwork', 'gallery', { valueType: 'array' }),
    field('photos', 'figure', 'Photo plates', 'gallery', { valueType: 'array', aliasOf: 'captions' }),
    field('heroImageUrl', 'figure', 'Hero artwork', 'hero', { valueType: 'image' }),
    field('secondaryImageUrl', 'figure', 'Secondary artwork', 'secondary', { valueType: 'image' })
  ],
  cookbook: [
    field('headnote', 'quote', 'Recipe headnote', 'introduction'),
    field('ingredientsHtml', 'list', 'Ingredients', 'ingredients', { valueType: 'richText' }),
    field('ingredients', 'list', 'Ingredient data', 'ingredients', { valueType: 'array', aliasOf: 'ingredientsHtml' }),
    field('stepsHtml', 'list', 'Preparation steps', 'method', { valueType: 'richText' }),
    field('steps', 'list', 'Preparation data', 'method', { valueType: 'array', aliasOf: 'stepsHtml' }),
    field('chefNotes', 'callout', 'Chef’s note', 'note'),
    field('pairingSuggestion', 'paragraph', 'Pairing suggestion', 'note'),
    field('photoUrl', 'figure', 'Recipe photograph', 'hero', { valueType: 'image' }),
    // This legacy field contains caption text, not an image URL. Keeping it as
    // a figure made the canonical projection mistake the caption for a src.
    field('photoCaption', 'paragraph', 'Recipe photograph caption', 'caption', { valueType: 'text' })
  ],
  magazine: [
    field('kicker', 'heading', 'Feature kicker', 'kicker', { valueType: 'text' }),
    field('headline', 'heading', 'Feature headline', 'heading', { valueType: 'text' }),
    field('deck', 'paragraph', 'Feature deck', 'deck'),
    field('byline', 'paragraph', 'Byline', 'byline', { valueType: 'text' }),
    field('articleBody', 'paragraph', 'Article body', 'body'),
    field('bodyText', 'paragraph', 'Article body fallback', 'body', { aliasOf: 'articleBody' }),
    field('pullQuote', 'quote', 'Pull quote', 'quote'),
    field('sidebarTitle', 'heading', 'Sidebar heading', 'sidebar', { valueType: 'text' }),
    field('sidebarContent', 'list', 'Sidebar and highlights', 'sidebar'),
    field('sidebarItems', 'list', 'Sidebar items', 'sidebar', { valueType: 'array', aliasOf: 'sidebarContent' })
  ],
  storybook: [
    field('storyText', 'paragraph', 'Story text', 'body'),
    field('narrative', 'paragraph', 'Story fallback', 'body', { aliasOf: 'storyText' }),
    field('moral', 'callout', 'Story takeaway', 'takeaway'),
    field('illustrationPrompt', 'productionNote', 'Illustration production note', 'production', { private: true }),
    field('readAloudTip', 'productionNote', 'Read-aloud production note', 'production', { private: true }),
    field('illustrationUrl', 'figure', 'Story illustration', 'hero', { valueType: 'image' }),
    field('heroImageUrl', 'figure', 'Story artwork', 'hero', { valueType: 'image' })
  ],
  informational: [
    field('overview', 'paragraph', 'Guide overview', 'body'),
    field('frameworkSummary', 'paragraph', 'Framework summary', 'body', { aliasOf: 'overview' }),
    field('calloutTitle', 'heading', 'Callout heading', 'callout', { valueType: 'text' }),
    field('calloutBody', 'callout', 'Callout and key takeaways', 'callout'),
    field('learningObjectives', 'list', 'Learning objectives', 'objectives', { valueType: 'array' }),
    field('roadmapSteps', 'list', 'Roadmap steps', 'roadmap'),
    field('diagramNodes', 'diagram', 'Diagram nodes', 'diagram', { valueType: 'array' }),
    field('dataTable', 'table', 'Reference data table', 'table', { valueType: 'object' }),
    field('referenceTable', 'table', 'Reference table', 'table', { valueType: 'object', aliasOf: 'dataTable' }),
    field('tableNotes', 'paragraph', 'Reference notes', 'notes'),
    field('comparisonLeft', 'paragraph', 'Comparison option A', 'comparison'),
    field('comparisonRight', 'paragraph', 'Comparison option B', 'comparison'),
    field('keyTerms', 'list', 'Key terms', 'glossary', { valueType: 'array' })
  ],
  book: [
    field('chapterText', 'paragraph', 'Chapter manuscript', 'body'),
    field('manuscript', 'paragraph', 'Manuscript fallback', 'body', { aliasOf: 'chapterText' }),
    field('epigraph', 'quote', 'Chapter epigraph', 'epigraph'),
    field('openingQuote', 'quote', 'Opening quotation', 'epigraph', { aliasOf: 'epigraph' }),
    field('marginNote', 'callout', 'Margin note', 'margin'),
    field('authorNote', 'callout', 'Author note', 'margin', { aliasOf: 'marginNote' }),
    field('pullQuote', 'quote', 'Chapter pull quote', 'quote')
  ]
});

export const SECTION_TYPE_TO_CATEGORY = Object.freeze({
  photo_spread: 'photobook',
  photobook: 'photobook',
  recipe: 'cookbook',
  cookbook: 'cookbook',
  magazine_article: 'magazine',
  magazine: 'magazine',
  storybook_spread: 'storybook',
  storybook: 'storybook',
  informational_unit: 'informational',
  workbook_exercise: 'informational',
  informational: 'informational',
  chapter: 'book',
  book: 'book'
});

export function categoryForSection(sectionType, fallback = 'book') {
  return SECTION_TYPE_TO_CATEGORY[String(sectionType || '').toLowerCase()] || fallback;
}

export function getBlockDefinition(type) {
  return BLOCK_REGISTRY[type] || null;
}

export function getCategoryBlockDescriptors(categoryId) {
  const category = CATEGORY_BLOCK_FIELDS[categoryId] ? categoryId : 'book';
  return CATEGORY_BLOCK_FIELDS[category].map((descriptor) => ({
    ...getBlockDefinition(descriptor.type),
    ...descriptor,
    defaultProps: { ...(getBlockDefinition(descriptor.type)?.defaultProps || {}) },
    capabilities: { ...(getBlockDefinition(descriptor.type)?.capabilities || capabilities()) }
  }));
}

export function validateInlineNode(inline, path = '$.children[]') {
  const errors = [];
  const warnings = [];
  if (!inline || typeof inline !== 'object' || Array.isArray(inline)) {
    return { errors: [`${path} must be an object.`], warnings };
  }
  if (!String(inline.id || '').trim()) errors.push(`${path}.id is required.`);
  if (!String(inline.type || '').trim()) errors.push(`${path}.type is required.`);
  if (inline.type === 'text' && typeof inline.text !== 'string') errors.push(`${path}.text must be a string.`);
  if (inline.marks !== undefined && !Array.isArray(inline.marks)) errors.push(`${path}.marks must be an array.`);
  for (const mark of inline.marks || []) {
    const name = typeof mark === 'string' ? mark : mark?.type;
    if (!INLINE_MARKS.includes(name)) {
      warnings.push(`${path}.marks preserves unsupported mark ${String(name)}.`);
      continue;
    }
    if (name === 'link') {
      if (typeof mark === 'string' || !sanitizeLinkHref(mark?.href)) {
        errors.push(`${path}.marks link requires a safe HTTP, HTTPS, email, relative, or fragment href.`);
      }
    }
  }
  return { errors, warnings };
}

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);

function validateKnownBlockProps(block, path) {
  const errors = [];
  const warnings = [];
  const props = block.props || {};
  const stringProp = (key) => {
    if (props[key] !== undefined && typeof props[key] !== 'string') errors.push(`${path}.props.${key} must be a string.`);
  };
  if (block.type === 'heading' && props.level !== undefined
    && (!Number.isInteger(props.level) || props.level < 1 || props.level > 4)) {
    errors.push(`${path}.props.level must be an integer from 1 to 4.`);
  }
  if (block.type === 'list' && props.ordered !== undefined && typeof props.ordered !== 'boolean') {
    errors.push(`${path}.props.ordered must be a boolean.`);
  }
  if (block.type === 'quote') stringProp('attribution');
  if (block.type === 'callout') {
    stringProp('title');
    if (props.tone !== undefined && !['note', 'tip', 'warning'].includes(props.tone)) {
      errors.push(`${path}.props.tone must be note, tip, or warning.`);
    }
  }
  if (block.type === 'diagram') {
    stringProp('textAlternative');
    for (const key of ['nodes', 'connectors']) {
      if (props[key] !== undefined && !Array.isArray(props[key])) errors.push(`${path}.props.${key} must be an array.`);
    }
    for (const [index, node] of (Array.isArray(props.nodes) ? props.nodes : []).entries()) {
      if (!isObject(node)) errors.push(`${path}.props.nodes[${index}] must be an object.`);
    }
    if (props.semanticFormatVersion && !String(props.textAlternative || '').trim()
      && !(Array.isArray(props.value) ? props.value : []).length) {
      warnings.push(`${path}.props needs a text alternative or readable node text for accessible export.`);
    }
  }
  return { errors, warnings };
}

function canonicalFigureItemShape(item) {
  return isObject(item) && hasOwn(item, 'sourceAssetId') && hasOwn(item, 'src') && hasOwn(item, 'rights');
}

export function validateBlock(block, path = '$.blocks[]') {
  const errors = [];
  const warnings = [];
  if (!block || typeof block !== 'object' || Array.isArray(block)) {
    return { errors: [`${path} must be an object.`], warnings };
  }
  if (!String(block.id || '').trim()) errors.push(`${path}.id is required.`);
  const descriptor = getBlockDefinition(block.type);
  if (!descriptor) {
    // Unknown future blocks are retained, but never silently claimed as supported.
    warnings.push(`${path}.type preserves unknown block type ${String(block.type)}.`);
  } else if (block.parentType && !descriptor.allowedParents.includes(block.parentType)) {
    errors.push(`${path} cannot be a child of ${block.parentType}.`);
  }
  if (block.props !== undefined && (!block.props || typeof block.props !== 'object' || Array.isArray(block.props))) {
    errors.push(`${path}.props must be an object.`);
  }
  if (block.style !== undefined && (!block.style || typeof block.style !== 'object' || Array.isArray(block.style))) {
    errors.push(`${path}.style must be an object.`);
  } else {
    const styleResult = validateBlockStyle(block.style, `${path}.style`);
    errors.push(...styleResult.errors);
    warnings.push(...styleResult.warnings);
  }
  if (isObject(block.props)) {
    const knownProps = validateKnownBlockProps(block, path);
    errors.push(...knownProps.errors);
    warnings.push(...knownProps.warnings);
  }
  if (block.type === 'table' && block.props?.semanticFormatVersion) {
    const tableValue = block.props.value !== undefined ? block.props.value : block.props;
    if (!isObject(tableValue)) {
      errors.push(`${path}.props.value must be a table object.`);
    } else {
      for (const key of ['headers', 'rows']) {
        if (tableValue[key] !== undefined && !Array.isArray(tableValue[key])) errors.push(`${path}.props.${key} must be an array.`);
      }
      for (const [index, row] of (Array.isArray(tableValue.rows) ? tableValue.rows : []).entries()) {
        if (!Array.isArray(row)) errors.push(`${path}.props.rows[${index}] must be an array.`);
      }
      const tableResult = validateTable(tableValue, `${path}.props`);
      errors.push(...tableResult.errors);
      warnings.push(...tableResult.warnings);
    }
  }
  if (block.type === 'figure' && block.props?.semanticFormatVersion) {
    const value = block.props.value;
    const figures = Array.isArray(value) ? value : [value];
    figures.forEach((figure, index) => {
      const raw = isObject(figure)
        ? { ...block.props, ...figure }
        : { ...block.props, src: typeof figure === 'string' ? figure : (block.props.src || '') };
      const figureResult = validateFigure(raw, `${path}.props.value[${index}]`, {
        canonicalShape: canonicalFigureItemShape(figure)
      });
      errors.push(...figureResult.errors);
      warnings.push(...figureResult.warnings);
    });
  }
  if (block.assetRefs !== undefined && !Array.isArray(block.assetRefs)) errors.push(`${path}.assetRefs must be an array.`);
  if (block.children !== undefined && !Array.isArray(block.children)) {
    errors.push(`${path}.children must be an array.`);
  } else {
    (block.children || []).forEach((inline, index) => {
      const result = validateInlineNode(inline, `${path}.children[${index}]`);
      errors.push(...result.errors);
      warnings.push(...result.warnings);
    });
  }
  if (descriptor?.validate) {
    const result = descriptor.validate(block.props || {}, block);
    errors.push(...(result.errors || []));
    warnings.push(...(result.warnings || []));
  }
  return { errors, warnings };
}

export function blockCapabilityNotice(block, format) {
  const descriptor = getBlockDefinition(block?.type);
  if (!descriptor) return `Unknown ${block?.type || 'block'} content is preserved; ${format} uses the legacy fallback.`;
  if (block?.type === 'diagram' && ['screen', 'inspector'].includes(format)) {
    return 'Diagram structure is retained in canonical JSON; no active template screen renderer or structure inspector is available in this phase.';
  }
  if (block?.type === 'productionNote' || block?.compatibility?.private) {
    return format === 'json'
      ? 'Private production notes are preserved in canonical JSON.'
      : 'Private production notes are intentionally excluded from this format.';
  }
  return descriptor.capabilities[format]
    ? `${descriptor.accessibleLabel} supports ${format}.`
    : `${descriptor.accessibleLabel} uses a readable legacy fallback for ${format}.`;
}
