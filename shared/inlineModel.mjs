import { INLINE_SCHEMA_VERSION } from './blockRegistry.mjs';
import { stableId } from './modelIdentity.mjs';

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const cloneJson = (value) => {
  if (Array.isArray(value)) return value.map(cloneJson);
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, cloneJson(child)]));
  return value;
};

function decodeEntities(value) {
  return String(value || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'");
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function marksFromTag(tag, attributes, current) {
  const marks = current.filter((mark) => typeof mark === 'object' || !['bold', 'italic', 'underline', 'strike', 'superscript', 'subscript'].includes(mark));
  const add = (mark) => { if (!marks.includes(mark)) marks.push(mark); };
  if (['strong', 'b'].includes(tag)) add('bold');
  if (['em', 'i'].includes(tag)) add('italic');
  if (tag === 'u') add('underline');
  if (['s', 'strike', 'del'].includes(tag)) add('strike');
  if (tag === 'sup') add('superscript');
  if (tag === 'sub') add('subscript');
  if (tag === 'a') {
    const href = decodeEntities(String(attributes || '').match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1] || '');
    if (href) marks.push({ type: 'link', href });
  }
  if (tag === 'mark') marks.push({ type: 'highlight', value: '#FFF3B0' });
  const style = String(attributes || '').match(/\bstyle\s*=\s*["']([^"']*)["']/i)?.[1] || '';
  const color = style.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i)?.[1]?.trim();
  const highlight = style.match(/(?:^|;)\s*background-color\s*:\s*([^;]+)/i)?.[1]?.trim();
  if (color) marks.push({ type: 'color', value: color });
  if (highlight) marks.push({ type: 'highlight', value: highlight });
  return marks;
}

/** Parse the supported inline formatting into stable, ordered inline nodes. */
export function htmlToInlineNodes(html, blockId = 'block') {
  const source = String(html ?? '');
  if (!source) return [];
  const tokens = source.split(/(<[^>]+>)/g).filter((token) => token !== '');
  const stack = [{ tag: '', marks: [] }];
  const nodes = [];
  let textIndex = 0;
  const pushText = (text) => {
    const decoded = decodeEntities(text);
    if (!decoded) return;
    const marks = cloneJson(stack[stack.length - 1].marks);
    nodes.push({
      id: stableId('inline', blockId, textIndex, decoded, marks),
      type: 'text',
      text: decoded,
      marks,
      schemaVersion: INLINE_SCHEMA_VERSION
    });
    textIndex += 1;
  };
  for (const token of tokens) {
    if (!token.startsWith('<')) {
      pushText(token);
      continue;
    }
    const closing = token.match(/^<\/\s*([a-z0-9]+)/i);
    if (closing) {
      const tag = closing[1].toLowerCase();
      if (stack.length > 1 && stack[stack.length - 1].tag === tag) stack.pop();
      else if (stack.length > 1) stack.splice(stack.length - 1, 1);
      continue;
    }
    const opening = token.match(/^<\s*([a-z0-9]+)\b([^>]*)>/i);
    if (!opening) continue;
    const tag = opening[1].toLowerCase();
    if (tag === 'br') {
      nodes.push({ id: stableId('inline', blockId, textIndex, 'break'), type: 'break', schemaVersion: INLINE_SCHEMA_VERSION });
      textIndex += 1;
      continue;
    }
    if (['p', 'div', 'h1', 'h2', 'h3', 'h4', 'blockquote', 'ul', 'ol', 'li'].includes(tag)) {
      // Block boundaries belong to the parent; retain readable list separation.
      if (tag === 'li' && nodes.length > 0) pushText('\n');
      continue;
    }
    const parentMarks = stack[stack.length - 1].marks;
    stack.push({ tag, marks: marksFromTag(tag, opening[2], parentMarks) });
    if (token.trim().endsWith('/>')) stack.pop();
  }
  return nodes;
}

function inlineMarkHtml(text, mark) {
  if (typeof mark === 'string') {
    if (mark === 'bold') return `<strong>${text}</strong>`;
    if (mark === 'italic') return `<em>${text}</em>`;
    if (mark === 'underline') return `<u>${text}</u>`;
    if (mark === 'strike') return `<s>${text}</s>`;
    if (mark === 'superscript') return `<sup>${text}</sup>`;
    if (mark === 'subscript') return `<sub>${text}</sub>`;
    return text;
  }
  if (mark?.type === 'link') return `<a href="${escapeHtml(mark.href || '')}">${text}</a>`;
  if (mark?.type === 'color') return `<span style="color:${escapeHtml(mark.value || '')}">${text}</span>`;
  if (mark?.type === 'highlight') return `<span style="background-color:${escapeHtml(mark.value || '')}">${text}</span>`;
  return text;
}

export function inlineNodesToHtml(nodes = []) {
  return nodes.map((node) => {
    if (node.type === 'break') return '<br />';
    let html = escapeHtml(node.text ?? '');
    for (const mark of node.marks || []) html = inlineMarkHtml(html, mark);
    return html;
  }).join('');
}

export function textValueForInline(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(textValueForInline).filter(Boolean).join('\n');
  if (isObject(value)) return Object.values(value).map(textValueForInline).filter(Boolean).join(' ');
  return value === null || value === undefined ? '' : String(value);
}
