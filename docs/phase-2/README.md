# Phase 2 — canonical model and compatibility adapter

[Phase 1 baseline](../phase-1/README.md) · [Phase 0 plan](../phase-0/03-detailed-implementation-plan.md) · [Project README](../../README.md)

**Status:** Phase 2 implementation and automated gates **passed** on this branch. Real-browser, accessibility, visual-export, external-provider, and publishing-platform verification remain **open**. Phase 3 has not been started.

## What changed

- Added a shared schema-v2 chapter/page/block model, block registry, stable identities, inline marks, validation, and unknown-field preservation.
- Added the additive `chapters.canonical_data_json` column and canonical API hydration/save derivation. Legacy HTML and structured fields remain available to existing traversal, review, guidance, and export consumers.
- Canonical semantic fingerprints prevent stale compatibility data or client-supplied dirty flags from overriding edited blocks. Unchanged canonical fixtures can still reuse their exact legacy shape.
- Complete-design snapshots, chapter duplication/restore, layout/reorder compatibility writes, and DOCX/PDF/EPUB/JSON export loading retain canonical data or derive the legacy projection deliberately.
- Centralized active-workspace saving in a per-chapter coordinator with execution-time patch construction, revision checks, serialized operations, stale/empty-response rejection, local recovery drafts, navigation flushes, and visible failure/recovery state.
- Kept all existing compatibility renderers and connected their draft/save paths to the coordinator. Non-first-page headings remain page-local; page-one titles remain chapter/Index titles.

## Final automated verification

| Check | Result |
|---|---|
| Full test suite | **32/32 files; 147/147 tests passed** |
| Template/layout regression | **48 templates × 5 layouts = 240 paths passed** |
| Category persistence | Six category-specific browser-payload → API save → reload → reopen → EPUB content checks passed |
| Page behavior | Multi-page helpers and API coverage passed; later-page headings did not replace the chapter Index title |
| Save races/recovery | Coordinator and jsdom renderer regressions passed for queued work, stale responses, in-flight newer drafts, failures, and empty responses |
| Canonical snapshots/exports | Canonical edit, complete snapshot restore, malformed/stale write rejection, and derived EPUB content checks passed |
| Legacy fixture migration | `npm run phase1:fixtures` passed |
| Production build | `npm run build` passed; **2,282 modules**, main JS **583.42 kB / 168.36 kB gzip** |

Non-fatal warnings remain for the main chunk size, experimental `node:sqlite`, and module-type detection.

## Not verified / remaining limits

- No interactive real-browser or two-session manual test was performed. jsdom renderer tests and Supertest API tests are not a substitute for that review.
- No accessibility audit, hardware/device test, visual-export comparison, EPUBCheck validation, real-provider test, platform upload, printer test, or e-reader test was performed.
- Exports currently consume a derived legacy projection; native canonical per-format renderers and Phase 3 semantic inspectors are not implemented here.
- Automated category equivalence does not prove every visual layout or every real library migration. Back up real data and complete the manual checklist before production use.

## Reproduce

```bash
npm test
npm run build
npm run phase1:fixtures
```

The Phase 1 measurement command remains available as `npm run phase1:measure`; its synthetic timings are not visual-fidelity evidence.
