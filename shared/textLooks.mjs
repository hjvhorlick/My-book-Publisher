/**
 * Author-facing text looks. These are deliberately small, named presets rather
 * than a second formatting engine. The selected ID is stored on the canonical
 * block; renderers derive their format-specific font and paragraph settings.
 */
export const TEXT_LOOKS = Object.freeze([
  Object.freeze({
    id: 'body', label: 'Body text', sample: 'Readable body text', tag: 'p',
    fontFamily: "Georgia, 'Times New Roman', serif", fontSizePt: 12,
    fontWeight: 'normal', fontStyle: 'normal', lineSpacing: 1.5,
    alignment: 'left', spaceAfterPt: 6,
    docxFont: 'Georgia', pdfFamily: 'Times'
  }),
  Object.freeze({
    id: 'heading', label: 'Heading', sample: 'Chapter heading', tag: 'h2',
    fontFamily: 'Arial, Helvetica, sans-serif', fontSizePt: 24,
    fontWeight: 'bold', fontStyle: 'normal', lineSpacing: 1.2,
    alignment: 'left', spaceBeforePt: 12, spaceAfterPt: 8,
    docxFont: 'Arial', pdfFamily: 'Helvetica'
  }),
  Object.freeze({
    id: 'subheading', label: 'Subheading', sample: 'Section subheading', tag: 'h3',
    fontFamily: 'Arial, Helvetica, sans-serif', fontSizePt: 18,
    fontWeight: 'bold', fontStyle: 'normal', lineSpacing: 1.25,
    alignment: 'left', spaceBeforePt: 10, spaceAfterPt: 6,
    docxFont: 'Arial', pdfFamily: 'Helvetica'
  }),
  Object.freeze({
    id: 'quote', label: 'Quote', sample: 'A quoted passage', tag: 'blockquote',
    fontFamily: "Georgia, 'Times New Roman', serif", fontSizePt: 14,
    fontWeight: 'normal', fontStyle: 'italic', lineSpacing: 1.5,
    alignment: 'left', indentPt: 18, spaceAfterPt: 8,
    docxFont: 'Georgia', pdfFamily: 'Times'
  }),
  Object.freeze({
    id: 'verse', label: 'Verse', sample: 'A line of verse', tag: 'p',
    fontFamily: "'Times New Roman', Times, serif", fontSizePt: 14,
    fontWeight: 'normal', fontStyle: 'italic', lineSpacing: 1.8,
    alignment: 'center', spaceAfterPt: 10,
    docxFont: 'Times New Roman', pdfFamily: 'Times'
  })
]);

export function getTextLookPreset(id) {
  return TEXT_LOOKS.find((look) => look.id === id) || null;
}

/** Preset paragraph defaults; explicit canonical block fields win over these. */
export function getTextLookBlockStyle(id) {
  const look = getTextLookPreset(id);
  if (!look) return {};
  return Object.fromEntries(
    ['lineSpacing', 'alignment', 'spaceBeforePt', 'spaceAfterPt', 'indentPt']
      .filter((key) => look[key] !== undefined)
      .map((key) => [key, look[key]])
  );
}

export function getTextLookTag(id, fallback = 'p') {
  return getTextLookPreset(id)?.tag || fallback;
}
