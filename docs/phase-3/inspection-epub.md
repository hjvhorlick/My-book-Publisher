# EPUB inspection record — Phase 3 checkpoint

Status: **automated archive/XHTML inspection passed; EPUBCheck and e-reader inspection pending**

## Automated evidence

`tests/phase3SemanticFormatting.test.js` opens the generated EPUB archive and inspects chapter XHTML for:

- real links, superscript, subscript, strike, and highlight markup;
- semantic drop-cap/text-art classes on original text;
- table caption, `th scope="col"`, body cells, summary, and `aria-describedby`;
- figure `img alt`, caption, asset ID, and visible rights attribution; and
- persisted block spacing/alignment/keep-with-next after an HTTP save/reopen/export round-trip.

## Manual inspection still required

- [ ] Run EPUBCheck and record the exact version and every warning/error.
- [ ] Validate all XHTML and CSS with the target reading systems.
- [ ] Inspect keyboard navigation, link activation, table navigation, image alt text, and text resizing with a screen reader.
- [ ] Check CSS first-letter/text-stroke behavior and readable fallbacks in representative e-readers.
- [ ] Record reading-system versions, date, inspector, findings, and corrective commits here.

No EPUBCheck, manual e-reader, or screen-reader inspection has been performed in this checkpoint.
