import zlib from 'node:zlib';

/**
 * Decode the fixture-specific PDF text-showing arrays used by Phase 3 tests.
 * This is deliberately not a general PDF extractor, tagged-PDF validator, or
 * reading-order evaluation; those require separate manual/tool-based checks.
 */
export function decodedPdfText(buffer) {
  const raw = buffer.toString('latin1');
  const parts = [raw];
  const streamPattern = /stream\r?\n/g;
  let match;
  while ((match = streamPattern.exec(raw))) {
    const end = raw.indexOf('endstream', streamPattern.lastIndex);
    if (end < 0) continue;
    const data = raw.slice(streamPattern.lastIndex, end).replace(/\r?\n$/, '');
    try { parts.push(zlib.inflateSync(Buffer.from(data, 'latin1')).toString('latin1')); }
    catch { parts.push(data); }
    streamPattern.lastIndex = end + 9;
  }
  const arrays = [];
  for (const arrayMatch of parts.join('\n').matchAll(/\[([\s\S]*?)\]\s*TJ/g)) {
    const tokens = arrayMatch[1].match(/<([0-9a-f\s]+)>|\((?:\\.|[^\\)])*\)/gi) || [];
    const text = tokens.map((token) => {
      if (token.startsWith('<')) {
        const hex = token.slice(1, -1).replace(/\s/g, '');
        return hex.length % 2 === 0 ? Buffer.from(hex, 'hex').toString('latin1') : '';
      }
      return token.slice(1, -1).replace(/\\([()\\])/g, '$1')
        .replace(/\\([0-7]{1,3})/g, (_, octal) => String.fromCharCode(parseInt(octal, 8)));
    }).join('');
    if (text) arrays.push(text);
  }
  return arrays.join('\n').replace(/\s+/g, ' ');
}
