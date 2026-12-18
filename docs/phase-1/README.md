# Phase 1 — safety, measurement, and document contract

[Implementation and verification report](01-implementation-and-verification.md) · [Fixture migration receipt](fixture-migration-report.json) · [Reference measurements](reference-measurements.json) · [Phase 0 index](../phase-0/README.md)

**Status:** Phase 1 implementation and automated gates **passed**. This is the historical Phase 1 baseline; current Phase 2 implementation and verification status is recorded in [the Phase 2 report](../phase-2/README.md).

## What changed

- Shared nested-document traversal now feeds word counts, review, guidance, and asset usage.
- Recursive merges preserve unknown object fields; arrays replace deliberately. Malformed legacy JSON is rejected rather than silently erased.
- Nested, cover, and introduction asset references are protected. Cleanup/deletion is report-first, revalidated, and backed up locally.
- Additive, hash-checked complete-design snapshots support conflict-aware restore; old HTML-only versions remain explicitly partial.
- Demo authentication is opt-in. Private development/production no longer falls back to an arbitrary user.
- AI status separates local assistance from explicit external generation and matches actual provider selection.
- Six-category migration fixtures and repeatable payload/bundle/export measurements are recorded.

## Final verification

| Result | Status |
|---|---|
| **Passed** | **27/27 test files; 119/119 tests** (original 92 + 27 new), production build with 2,277 modules, six-category migration receipt, reference export package checks, and restarted preview/health endpoints. |
| **Failed** | **None in the final run.** Non-fatal chunk-size, SQLite experimental, and module-type warnings remain. |
| **Not tested** | Real providers, interactive browser/accessibility audits, visual export fidelity, EPUBCheck, platform uploads, devices/hardware, and manual book-by-book migration review. |
| **Requires manual verification** | Real-library backup/review, browser save/reopen and two-session conflicts, checkpoint restore, asset-panel workflow when mounted, and visual/reader/platform inspection. |

## Reference points

- Largest synthetic nested save: **679 bytes**; sampled complete snapshot: **1,161 bytes**.
- Fresh bundle: **628,278 bytes**, **172,224 bytes gzip-9**.
- Median local synthetic export generation: **DOCX 22.620 ms**, **PDF 29.035 ms**, **EPUB 2.627 ms**. These are reference timings, not guarantees or visual-quality checks.

See the [full report](01-implementation-and-verification.md) for exact evidence, compatibility limits, artifact hashes, and the manual verification checklist.

## Reproduce

```bash
npm test
npm run build
npm run phase1:fixtures
npm run phase1:measure   # includes a fresh production build
```

Generated export artifacts stay in ignored `data/phase-1-artifacts/`; asset backups default to ignored `data/backups/`.

## Decision

**Historical decision:** Phase 1 supplied a conditional GO for the canonical load/save adapter and unified active-workspace save queue after user review. That Phase 2 work is now present on this branch; see the current Phase 2 report for its evidence and open manual checks. **NO-GO for production publishing, accessibility, real-provider, or visual-export readiness claims.**
