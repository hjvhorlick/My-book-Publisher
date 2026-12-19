# PDF inspection record — Phase 3 checkpoint

Status: **automated structural and decoded-content inspection passed; manual visual, tagging, and reading-order inspection pending**

## Automated evidence

`tests/phase3SemanticFormatting.test.js` generates a real PDF and verifies its `%PDF-` header, nontrivial content, and external `/URI` link annotation. The implementation uses verified PDFKit link, underline, and strike options. Script, highlight, keep-with-next, drop-cap, text-art, and tagged-table behavior have explicit readable fallbacks/warnings.

`scripts/phase3-inspect.mjs` inflates the fixture's FlateDecode streams and decodes its ASCII hex `TJ` text arrays. It verifies authored cover/chapter words, inline wording, table captions/cells/summary, and distinct figure alternative text, caption, and rights fallback content. This is a fixture-specific structural check, not a general PDF text extractor. The fixture also retains readable relative/query/root/fragment link text without unresolved URI annotations and exposes visible unsupported/missing/broken-image alternatives, captions, and rights. The latest combined DOCX/PDF/EPUB result is **14/14 structural checks passed**, and the complete suite is **201/201 tests across 42 files**.

The generated PDF has no verified tagged-PDF structure, alt-text tagging, or reading-order certification. Image alternative text is retained as readable fallback text, not claimed as an accessible PDF tag.

## Manual inspection still required

- [ ] Extract text with an independent PDF tool and verify all original words, table cells, captions, alt-text fallbacks, and rights attribution remain readable.
- [ ] Inspect pagination, spacing, indentation, table-row breaks, and cover wording in a PDF reader.
- [ ] Verify reading order, tags, and link annotations with accessibility tooling.
- [ ] Confirm that unsupported script/highlight/drop-cap/text-art properties use the documented normal-text fallback.
- [ ] Record reader/tool versions, date, inspector, findings, and corrective commits here.

No manual PDF visual, reading-order, tagging, or assistive-technology inspection has been performed in this checkpoint.
