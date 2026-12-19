# DOCX inspection record — Phase 3 checkpoint

Status: **automated structural inspection passed; manual application inspection pending**

## Automated evidence

`tests/phase3SemanticFormatting.test.js` generates a real DOCX and inspects `word/document.xml` and `word/_rels/document.xml.rels`. The fixture verifies:

- strike, superscript, subscript, and highlight run properties;
- an external hyperlink relationship, with relative/query/root/fragment link text retained but no unresolved external relationships;
- repeated, unsupported, missing, and broken image fixtures with visible alternative/caption/rights fallbacks;
- paragraph spacing and keep-with-next;
- a native Word drop-cap frame;
- a real table, repeating header row, caption, body text, and readable summary;
- figure alternative text, caption, and rights attribution; and
- authored cover wording as real text.

`scripts/phase3-inspect.mjs` additionally checks that DOCX XML/relationship parts are well-formed, native drop-cap/table-header/image-alt structures remain present, the external hyperlink relationship exists, and independent Mammoth extraction retains authored content and readable fallbacks. These checks are part of the latest **14/14 structural-check** result. The complete suite result is **212/212 tests across 43 files**.

Reproduce with `npm run phase3:artifacts && npm run phase3:inspect`. Generated files and `inspection-results.json` are under the Git-ignored `data/phase-3-artifacts/` directory.

## Manual inspection still required

- [ ] Open in Microsoft Word and LibreOffice Writer.
- [ ] Inspect drop-cap framing, negative first-line/hanging indentation, spacing, and keep-with-next across page boundaries.
- [ ] Inspect table widths, repeating headers, caption/summary placement, and page breaks.
- [ ] Follow the external hyperlink and verify image alternative text with Word's accessibility tools.
- [ ] Record application names/versions, date, inspector, findings, and corrective commits here.

No manual Word/LibreOffice or accessibility inspection has been performed in this checkpoint. Mammoth extraction and XML checks do not establish Word rendering, pagination, or assistive-technology behavior.
