# Phase 3 semantic editing checkpoint

Date: 2026-12-18

Branch: `arena/35ec5488-my-book-publisher`

Status: **work in progress; Phase 3 exit criteria are not yet met**

## Implemented in this checkpoint

- Shared client/server inline sanitization for links, strike, superscript, subscript, and highlight, with unsafe-link and attribute-escaping fixtures.
- A selection-preserving wrapper around deprecated editing commands, native undo/redo preservation, and a Range-based paste fallback.
- Keyboard-native paragraph/block controls for spacing, line spacing, indentation, alignment, keep-with-next, inheritance, reset, semantic drop caps, and semantic text art.
- Per-block format-capability matrices with explicit PDF/internal-link fallbacks. Original text remains present; no drop-cap or text-art screenshots were introduced.
- Atomic `semanticPatch` handling through the existing chapter save coordinator, canonical validation, legacy derivation, compatibility snapshots, and recovery payload path.
- A keyboard-operable semantic table inspector and on-page table rendering with captions, column headers, body cells, and accessible summaries.
- DOCX inline/run properties, external hyperlinks, paragraph properties, native drop-cap frames, and real tables with repeating header rows.
- PDF verified link/underline/strike options, block spacing/indentation, and readable table/text fallbacks. Script, highlight, keep-with-next, drop-cap, and text-art limitations are explicit rather than silently claimed.
- EPUB semantic HTML for supported marks/links/lists/tables/styles, plus figure alt text, captions, and rights attribution.
- Canonical figure normalization/export helpers for asset ID, alt text, caption, crop/focal data, and rights. The export pipeline can resolve assets and embed the saved cropped rendition.
- Real-text cover wording fallbacks in DOCX/PDF when custom cover word-art wording is present.

## Automated evidence

- `npm test -- --reporter=dot`: **157/157 tests passed across 34 files**.
- `npm run build`: **2,288 modules transformed**; main JS **616.34 kB / 177.62 kB gzip**. The existing chunk-size warning remains.
- `tests/phase3SemanticFormatting.test.js`: seven tests covering sanitizer conformance, untouched legacy preservation, style derivation/reset, warnings, actual DOCX XML and relationships, EPUB XHTML, PDF container/link annotation, and an HTTP browser-payload → save → reopen → EPUB round-trip.
- `tests/richTextCommands.test.js`: three tests covering command wrapping/selection, Range paste fallback, and unsafe-link rejection.
- Existing coverage still includes all **48 templates × 5 layouts = 240 paths**.

These are automated structural checks, not visual or assistive-technology certification.

## Remaining before Phase 3 can be called complete

1. Connect the active figure-details UI and existing crop tool to asset ID, alt text, caption, crop/focal metadata, and rights. The canonical/export helpers exist, but the active crop callback and figure inspector are not yet fully wired.
2. Add the cover-editor-specific pre-save capability notice for the existing advanced word-art controls. Block-level text art already has a matrix; DOCX/PDF cover wording has a plain-text fallback.
3. Exercise every enabled property through save/reopen in every applicable category and complete interactive keyboard/screen-reader testing, including dialog focus behavior.
4. Complete the separate manual DOCX, PDF, and EPUB inspection records in this directory. Word/LibreOffice rendering, PDF pagination/reading order, EPUBCheck, and e-reader behavior have not been manually verified.
5. Resolve any issues found by those inspections and rerun the complete gates.

Footnotes/endnotes/internal cross-references remain excluded because plan item 6 was conditional and was not separately approved. Same-page links have an explicit readable-text fallback in DOCX/PDF rather than an implied cross-reference implementation.
