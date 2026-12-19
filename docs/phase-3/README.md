# Phase 3 semantic editing checkpoint

Date: 2026-12-18

Branch: `arena/2cf05ff9-my-book-publisher`

Status: **work in progress; Phase 3 exit criteria are not yet met**

## Implemented in this checkpoint

- Shared client/server inline sanitization for links, strike, superscript, subscript, and highlight, with unsafe-link and attribute-escaping fixtures.
- A selection-preserving wrapper around deprecated editing commands, native undo/redo preservation, a Range-based paste fallback, and checked link-command failure handling.
- Keyboard-native paragraph/block controls for spacing, line spacing, indentation, alignment, keep-with-next, inheritance, reset, semantic drop caps, and semantic text art.
- Per-block format-capability matrices with explicit PDF/internal-link fallbacks. Original text remains present; no drop-cap or text-art screenshots were introduced.
- Atomic `semanticPatch` handling through the existing chapter save coordinator, canonical validation, legacy derivation, compatibility snapshots, and recovery payload path. The chapter PUT API now also accepts patch-only requests and rejects invalid patches without saving; style operations are complete snapshots so an empty snapshot resets inheritance.
- Shared inline-node parsing with refreshed children/source HTML after textual patches, nested asset references, canonical alias clearing, stable block applied-value snapshots, and content/render fingerprint separation. Text, table, and nested-figure round-trip audits verify stable reopen hashes and sibling isolation.
- A keyboard-operable semantic table inspector and on-page table rendering with captions, column headers, body cells, and accessible summaries. Table and text dialogs contain focus, support Escape, and restore focus to their invoking controls.
- An active figure-details inspector and crop workflow with original/rendition asset identity, alt text, caption, crop/focal data, rights, and asset metadata handoff. New images pause for required alt text before placement; recropping preserves attribution; reset/cancel remains local until save.
- DOCX inline/run properties, external hyperlinks, paragraph properties, native drop-cap frames, real tables with repeating header rows, and figure drawing alternative text.
- PDF verified link/underline/strike options, block spacing/indentation, and readable table/text/figure fallbacks. Distinct figure alt text remains readable alongside captions and rights. Script, highlight, keep-with-next, drop-cap, text-art, and tagged-PDF limitations are explicit rather than silently claimed.
- EPUB semantic HTML for supported marks/links/lists/tables/styles, plus figure alt text, captions, and rights attribution.
- Real-text cover wording fallbacks in DOCX/PDF and a cover-editor pre-save limitation notice for advanced word-art controls.
- Opt-in DOCX/PDF/EPUB artifact generation and a reproducible structural inspection script. Generated artifacts are excluded from Git.

## Automated evidence

- `npm test -- --reporter=dot`: **177/177 tests passed across 39 files**.
- `npm run build`: **2,293 modules transformed**; main JS **639.18 kB / 184.71 kB gzip**. The existing chunk-size warning remains.
- `git diff --check`: passed.
- `npm run phase3:artifacts`: **8/8 tests passed** and generated the semantic DOCX, PDF, and EPUB fixtures under `data/phase-3-artifacts/`.
- `npm run phase3:inspect`: **14/14 structural checks passed**. The report is written to `data/phase-3-artifacts/inspection-results.json`.
- Additional regressions cover real HTTP original/rendition upload and figure reopen/export, direct-API semantic patches and invalid-patch rejection, active crop/reset/cancel workflows, raw figure/crop validation, dialog focus, link failure, canonical clearing, nested fingerprints, and table/figure sibling isolation.
- Existing coverage still includes all **48 templates × 5 layouts = 240 paths**.

These are automated structural checks, not visual or assistive-technology certification. The PDF inspector decodes the fixture's ASCII hex text operators; it is not a general PDF text extractor, tagged-PDF validator, or reading-order evaluator. The EPUB inspector is not EPUBCheck.

## Remaining before Phase 3 can be called complete

1. Exercise every enabled property through save/reopen in every applicable category and every claimed export; add warnings and tested fallbacks for any unsupported combination found.
2. Complete interactive keyboard and screen-reader testing, including focus behavior, table navigation, figure alternatives, and text resizing.
3. Complete the separate manual DOCX, PDF, and EPUB inspection records in this directory. Word/LibreOffice rendering, PDF pagination/reading order/tagging, EPUBCheck, platform upload, printer, and e-reader behavior have not been manually verified.
4. Resolve any issues found by those inspections and rerun the complete gates.

Footnotes/endnotes/internal cross-references remain excluded because plan item 6 was conditional and was not separately approved. Same-page links have an explicit readable-text fallback in DOCX and PDF rather than an implied cross-reference implementation.
