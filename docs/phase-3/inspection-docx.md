# DOCX inspection record — Phase 3 checkpoint

Status: **automated structural inspection passed; manual application inspection pending**

## Automated evidence

`tests/phase3SemanticFormatting.test.js` generates a real DOCX and inspects `word/document.xml` and `word/_rels/document.xml.rels`. The fixture verifies:

- strike, superscript, subscript, and highlight run properties;
- an external hyperlink relationship;
- paragraph spacing and keep-with-next;
- a native Word drop-cap frame;
- a real table, repeating header row, caption, body text, and readable summary;
- figure alternative text, caption, and rights attribution; and
- authored cover wording as real text.

The complete suite result is 157/157 tests across 34 files.

## Manual inspection still required

- [ ] Open in Microsoft Word and LibreOffice Writer.
- [ ] Inspect drop-cap framing, negative first-line/hanging indentation, spacing, and keep-with-next across page boundaries.
- [ ] Inspect table widths, repeating headers, caption/summary placement, and page breaks.
- [ ] Follow the external hyperlink and verify image alternative text with Word's accessibility tools.
- [ ] Record application names/versions, date, inspector, findings, and corrective commits here.

No manual Word/LibreOffice or accessibility inspection has been performed in this checkpoint.
