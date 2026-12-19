# Phase 3 semantic editing checkpoint

Date: 2026-12-18

Branch: `arena/7eb30a97-my-book-publisher`

Status: **work in progress; Phase 3 exit criteria are not yet met**

## Implemented in this checkpoint

- Shared client/server inline sanitization for links, strike, superscript, subscript, and highlight, with unsafe-link and attribute-escaping fixtures.
- A selection-preserving wrapper around deprecated editing commands, native undo/redo preservation, a Range-based paste fallback, and checked link-command failure handling.
- Keyboard-native paragraph/block controls for spacing, line spacing, indentation, alignment, keep-with-next, inheritance, reset, semantic drop caps, and semantic text art.
- Per-block format-capability matrices with explicit PDF/internal-link fallbacks. Original text remains present; no drop-cap or text-art screenshots were introduced.
- Atomic `semanticPatch` handling through the existing chapter save coordinator, canonical validation, legacy derivation, compatibility snapshots, and recovery payload path. The chapter PUT API now also accepts patch-only requests and rejects invalid patches without saving; style operations are complete snapshots so an empty snapshot resets inheritance.
- Active native controls for heading level, numbered-list flags, quote attribution, and callout title/tone. Props and styles save together without changing coordinator ordering; visible attribution/titles count toward the existing word budget. Template-dependent heading/list semantics and tone appearance retain explicit review notices.
- Active template editors and the read-only studio Preview now use pending semantic operations in their working canonical snapshot. Successive unsaved callout edits, quote attribution, heading/list props, second-page isolation, and coordinator payload derivation have integration coverage; opening Preview does not save or mutate the saved canonical chapter.
- The read-only page Preview now uses the shared dialog-focus hook: Close receives initial focus, Tab is contained, Escape closes, and focus returns to the invoking control. A jsdom regression covers this keyboard path; real-browser and screen-reader verification remain pending.
- Legacy chapters without a stored canonical snapshot now receive a non-mutating full-chapter projection in the page-editor adapter, so semantic inspectors also work on later pages. The projection preserves page IDs and unknown legacy fields, does not replace explicit null/malformed canonical data, and is memoized in the writing studio.
- Canonical validation for known semantic props and raw figure/table shapes, traced through route derivation, design snapshots/restore, and export adaptation. Unknown future props remain retained.
- Informational `diagramNodes` round-trip coverage and readable publication fallbacks. Diagram geometry has no active template screen renderer or structure inspector in this phase; the capability matrix says so rather than implying screen support.
- Safe browser-relative link handling with a shared standalone-publication policy. Relative, `./`, `../`, query, root-relative, and fragment links remain readable text without unresolved DOCX/PDF/EPUB destinations; unsafe and host-switching links are rejected.
- Shared inline-node parsing with refreshed children/source HTML after textual patches, nested asset references, canonical alias clearing, stable block applied-value snapshots, and content/render fingerprint separation. Text, table, and nested-figure round-trip audits verify stable reopen hashes and sibling isolation.
- A keyboard-operable semantic table inspector and on-page table rendering with captions, column headers, body cells, and accessible summaries. Table and text dialogs contain focus, support Escape, and restore focus to their invoking controls. Row/column removal moves focus to an adjacent remaining control, or to Add row when no rows remain; jsdom regressions cover these paths while real-browser and screen-reader verification remain pending.
- An active figure-details inspector and crop workflow with original/rendition asset identity, alt text, caption, crop/focal data, rights, and asset metadata handoff. New images pause for required alt text before placement; recropping preserves attribution; reset/cancel remains local until save.
- DOCX inline/run properties, external hyperlinks, paragraph properties, native drop-cap frames, real tables with repeating header rows, and figure drawing alternative text.
- PDF verified link/underline/strike options, block spacing/indentation, and readable table/text/figure fallbacks. Distinct figure alt text remains readable alongside captions and rights. Script, highlight, keep-with-next, drop-cap, text-art, and tagged-PDF limitations are explicit rather than silently claimed.
- EPUB semantic HTML for supported marks/links/lists/tables/styles, plus figure alt text, captions, and rights attribution.
- Real-text cover wording fallbacks in DOCX/PDF and a cover-editor pre-save limitation notice for advanced word-art controls.
- Opt-in DOCX/PDF/EPUB artifact generation and a reproducible structural inspection script. Generated artifacts are excluded from Git.

## Automated evidence

- Focused Phase 3 run: **39/39 tests passed across 5 files** (`phase3SemanticFormatting`, `phase3SemanticProps`, `phase3PropertyMatrix`, `blockPropertiesInspector`, and `templateSemanticPropsWorkflow`).
- `npm test -- --reporter=dot`: **212/212 tests passed across 43 files**.
- `npm run build`: **2,294 modules transformed**; main JS **650.22 kB / 187.80 kB gzip**. The existing chunk-size warning remains.
- `git diff --check`: passed.
- `npm run phase3:artifacts`: **9/9 tests passed** and generated the semantic DOCX, PDF, and EPUB fixtures under `data/phase-3-artifacts/`.
- `npm run phase3:inspect`: **14/14 structural checks passed**. The report is written to `data/phase-3-artifacts/inspection-results.json`.
- Additional regressions cover real HTTP original/rendition upload and figure reopen/export, direct-API semantic patches and invalid-patch rejection, active crop/reset/cancel workflows, raw figure/crop validation, dialog focus, link failure, canonical clearing, nested fingerprints, and table/figure sibling isolation.
- Existing coverage still includes all **48 templates × 5 layouts = 240 paths**.

These are automated structural checks, not visual or assistive-technology certification. The PDF inspector decodes the fixture's ASCII hex text operators; it is not a general PDF text extractor, tagged-PDF validator, or reading-order evaluator. The EPUB inspector is not EPUBCheck.

## Remaining before Phase 3 can be called complete

1. The automated all-category save/reopen/export matrix now covers every registered field. Complete interactive keyboard and screen-reader testing of the enabled properties, including focus behavior, table navigation, figure alternatives, template-dependent heading/list semantics, and text resizing.
2. Complete the separate manual DOCX, PDF, and EPUB inspection records in this directory. Word/LibreOffice rendering, PDF pagination/reading order/tagging, EPUBCheck, platform upload, printer, and e-reader behavior have not been manually verified.
3. Resolve any issues found by those inspections and rerun the complete gates.

Footnotes/endnotes/internal cross-references remain excluded because plan item 6 was conditional and was not separately approved. Relative, query, root-relative, and same-page links have an explicit readable-text fallback in DOCX, PDF, and EPUB rather than an implied cross-reference implementation.
