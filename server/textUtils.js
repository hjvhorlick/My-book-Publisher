function decodeBasicEntities(value = '') {
  return String(value)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const point = Number(code);
      return Number.isFinite(point) && point >= 0 && point <= 0x10ffff
        ? String.fromCodePoint(point)
        : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => {
      const point = Number.parseInt(code, 16);
      return Number.isFinite(point) && point >= 0 && point <= 0x10ffff
        ? String.fromCodePoint(point)
        : '';
    });
}

function stripHtml(html = '') {
  return decodeBasicEntities(
    String(html ?? '')
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  ).replace(/\s+/g, ' ').trim();
}

function normalizePlainText(value = '') {
  return stripHtml(String(value ?? ''));
}

function countWordsFromText(value = '') {
  const text = normalizePlainText(value);
  return text ? text.split(' ').filter(Boolean).length : 0;
}

function countWordsFromHtml(html = '') {
  return countWordsFromText(html);
}

module.exports = {
  decodeBasicEntities,
  stripHtml,
  normalizePlainText,
  countWordsFromText,
  countWordsFromHtml
};
