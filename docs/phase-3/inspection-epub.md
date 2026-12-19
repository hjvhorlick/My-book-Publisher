# EPUB inspection record — Phase 3 checkpoint

Status: **automated archive/XHTML structural inspection passed; EPUBCheck and e-reader inspection pending**

## Automated evidence

`tests/phase3SemanticFormatting.test.js` opens the generated EPUB archive and inspects chapter XHTML for:

- real absolute web/email links, superscript, subscript, strike, and highlight markup;
- readable relative/query/root/fragment link text with unresolved hrefs removed;
- repeated, unsupported, missing, and broken image fixtures with visible alternative/caption/rights fallbacks;
- semantic drop-cap/text-art classes on original text;
- table caption, `th scope="col"`, body cells, summary, and `aria-describedby`;
- figure `img alt`, caption, asset ID, and visible rights attribution; and
- persisted block spacing/alignment/keep-with-next after an HTTP save/reopen/export round-trip.

`scripts/phase3-inspect.mjs` additionally checks XML/XHTML/OPF/NCX/relationship well-formedness, the container rootfile, manifest resource existence, spine `idref` resolution, internal links/fragments/image targets, image alt attributes and nonempty content alternatives, and authored semantics/rights. These checks are part of the latest **14/14 structural-check** result. The complete suite result is **212/212 tests across 43 files**.

Reproduce with `npm run phase3:artifacts && npm run phase3:inspect`. Generated files and `inspection-results.json` are under the Git-ignored `data/phase-3-artifacts/` directory. This script is not EPUBCheck and does not certify reading-system behavior.

## Manual inspection still required

- [ ] Run EPUBCheck and record the exact version and every warning/error.
- [ ] Validate all XHTML and CSS with the target reading systems.
- [ ] Inspect keyboard navigation, link activation, table navigation, image alt text, and text resizing with a screen reader.
- [ ] Check CSS first-letter/text-stroke behavior and readable fallbacks in representative e-readers.
- [ ] Record reading-system versions, date, inspector, findings, and corrective commits here.

No EPUBCheck, manual e-reader, platform-upload, or screen-reader inspection has been performed in this checkpoint.
