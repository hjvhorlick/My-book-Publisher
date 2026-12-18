# Phase 1 — implementation and verification report

[Phase 1 index](README.md) · [Fixture migration receipt](fixture-migration-report.json) · [Reference measurements](reference-measurements.json) · [Phase 0 plan](../phase-0/03-detailed-implementation-plan.md)

**Status:** Phase 1 implementation and automated gates passed. Manual verification and the user's Phase 2 go/no-go decision remain open.
**Date:** 2026-12-18
**Branch:** `arena/b1abbe75-my-book-publisher`
**Baseline:** `13057404b79d4c139d21c0bc0cd38b87799ceafd`

## 1. Delivered foundations

| Area | Implementation | Compatibility / safety boundary |
|---|---|---|
| Shared document traversal | `server/documentTraversal.js` reads root HTML, nested pages, and structured fields; reports entries and per-page counts; deduplicates derived mirrors; excludes production metadata and image payloads from word counts. | Review, guidance, chapter saves, and initial creation counts use the same traversal. Legacy root-only documents remain readable. |
| Document contract | `server/documentContract.js` adds schema v1 validation for semantic documents, blocks, inlines, styles, and asset references; recursive object merges; deliberate array replacement; unknown-field preservation; prototype-key blocking. | This is the Phase 1 contract foundation, not the Phase 2 canonical editor. Existing structured shapes are not forcibly converted. |
| Legacy JSON protection | Detailed JSON parsing distinguishes valid objects from malformed/non-object payloads. Chapter/project writes and template switches return `409 INVALID_LEGACY_JSON` instead of replacing bad data with `{}`. | Raw malformed payloads are retained in snapshots as `structuredDataRaw`, `guidanceRaw`, or `styleRaw`; those snapshots are explicitly incomplete and cannot be used as complete restores. Manual repair is still required. |
| Asset reference safety | Shared usage lookup covers root/page HTML, nested JSON, cover, introduction, stable IDs, filenames, and legacy data URLs. Malformed JSON is scanned fail-closed for references. | Cleanup is report-first and revalidates references. Single deletion requires the exact reviewed usage fingerprint; changed reports return `409 ASSET_USAGE_CHANGED`. |
| Backups and deletion | Confirmed deletion writes schema-v1 JSON backups before removing assets. Backup metadata includes project, reason, timestamp, assets, and usage. | Backups default to ignored `data/backups/`; `ASSET_BACKUP_DIR` can override the location. A backup is not represented as a one-click restore system. |
| Complete-design versions | `chapter_versions.design_json` is added additively. Snapshots include chapter identity, pages/structured data, root HTML, layout, guidance, style, status, targets, timestamps, asset references, schema version, and SHA-256 content hash. | Hashing is an integrity check, not a cryptographic signature. Legacy HTML-only rows remain available and are labelled `legacy-partial`; they are not presented as complete designs. |
| Revision handling | Chapter saves/restores accept `expectedVersion`; stale writes return `409 REVISION_CONFLICT`. The active App sends the loaded revision, shows the conflict, preserves the editor draft, and requires explicit retry/reload. Note append supports the same token. | The token remains optional for older API compatibility. Clients that omit it do not gain optimistic-concurrency protection. Reorder, batch-layout, and delete routes still need Phase 2 queue/conflict work. |
| Snapshot coverage | New project/chapter/note/import/template-appended/duplicated chapters receive initial baselines. Saves snapshot on explicit request or a word-count delta of at least 25; restores write pre/post-restore checkpoints transactionally. | Not every keystroke or intermediate layout-only autosave receives a named snapshot. Legacy existing chapters gain complete snapshots when new checkpoints are created; old HTML-only history is not rewritten. |
| Authentication modes | Demo identity fallback and demo seeding require `FOLIO_QUILL_DEMO_MODE=true`. `dev` opts in; `dev:private` and production `start` do not. Arbitrary first-user fallback is removed. | Existing accounts/data are not deleted when demo mode is disabled. Real browser session, iframe, and cookie/storage behaviour still requires manual verification. |
| AI privacy status | `/api/ai/status` separates local-on-server assistance from explicit external generation and reports only providers the generation route can select. | Configuration does not prove provider availability, cost, quota, or output quality. Provider calls in tests are mocked. |
| Migration receipts | `server/migrationReport.js` streams logical content counts and SHA-256 fingerprints before/after additive changes and stores a local receipt. The authenticated status API exposes status/preservation only, not cross-user counts or content hashes. | The real local preview receipt reports `applied` with `contentPreserved: true`. This automated fingerprint match does not replace book-by-book manual review or a user-managed database backup. |
| Measurements | Repeatable scripts record JSON request bytes, fresh bundle sizes, three export timings per format, artifact hashes, and package structure. | Synthetic six-category fixtures only; no user content. Timings are local reference points, not performance guarantees. |

## 2. Verification results

### Passed

| Check | Final result | Evidence / boundary |
|---|---|---|
| Full automated regression | **Passed — 27/27 files, 119/119 tests** | Includes the original 92 tests plus 27 new Phase 1 tests. `npm test`, final run at 2026-12-18T23:15Z. |
| Production build | **Passed — 2,277 modules** | Vite 6.4.6. Fresh JS 559,909 bytes/160,352 gzip; CSS 68,369 bytes/11,872 gzip. Chunk-size warning remains non-fatal. |
| Six-category additive fixture migration | **Passed** | `npm run phase1:fixtures`; six chapters, six assets, notes, custom template, metadata, IDs, layouts, images, and unknown fields preserved. Before/after logical SHA-256: `54658dbe5a6e63401f53b09de476b01f74c2a854c5602374ef09b7e13e061608`. See [JSON receipt](fixture-migration-report.json). |
| Migration unit/API checks | **Passed** | Idempotent reinitialization, already-current labelling, raw legacy preservation, safe status metadata, and malformed-write rejection are covered. |
| Save/restore/export acceptance | **Passed** | Deep merges, array replacement, stale-write rejection, later-page traversal, complete restore, legacy-partial restore, duplicated/imported/note-created baselines, and EPUB content after restore are covered. |
| Asset safety acceptance | **Passed** | Nested/cover/introduction protection, report-first cleanup, stale single-delete fingerprint rejection, explicit referenced deletion, and real temporary backup files are covered. |
| Authentication/privacy acceptance | **Passed** | Anonymous/invalid-token 401 behaviour, explicit demo opt-in, no default demo seed, local/external AI status, and mixed account/environment provider selection are covered. |
| Reference export generation | **Passed — package checks only** | `npm run phase1:measure`; DOCX ZIP/`word/document.xml`, PDF header/length, and EPUB ZIP/`OEBPS/content.opf` checks passed. See [measurements](reference-measurements.json). |
| Restarted development preview | **Passed — HTTP 200** | `/`, `/api/health`, `/api/auth/config`, and `/api/auth/migration-status` returned HTTP 200 after the final backend restart. Demo config correctly reported `true` for the explicit `npm run dev` preview. |
| Diff hygiene | **Passed** | `git diff --check` reported no whitespace errors. Generated databases, backups, and export artifacts are ignored. |

### Failed

**None in the final verification run.** Earlier implementation failures were fixed and rerun; they are not hidden by the final green result. The Vite chunk-size warning, Node's experimental SQLite warning, and the fixture module-type warning remain visible warnings, not passed/failed test cases.

### Not tested

- Real Gemini/Groq/OpenAI, Pexels, or Pixabay accounts, quota, billing, network availability, model output, or provider terms.
- Interactive browser automation, real two-browser conflict behaviour, iframe/storage policies, keyboard-only operation, screen readers, zoom/reflow, or other accessibility conformance.
- Visual DOCX/PDF/EPUB fidelity, pagination, typography, image quality, EPUBCheck, target e-reader/printer behaviour, or KDP/Kobo/Apple platform upload.
- Drawing/stylus/freeform hardware or collaboration behaviour; these remain separate discovery items.
- A manual book-by-book comparison of the user's real library before/after migration.

### Requires manual verification

1. Back up the real SQLite database and encryption key material, then open representative books from every category and compare text, later pages, images, cover, introduction, notes, and unknown fields.
2. In a real browser, edit/save/reopen later pages; run review/guidance; verify counts and exact issue locations.
3. Open the same chapter in two sessions, create a stale save, and confirm the warning, preserved draft, explicit retry, and reload behaviour. Also test navigation while a save is pending or failed.
4. Create named checkpoints through the API, restore complete and legacy-partial versions, reopen, and inspect the resulting export. Test a malformed legacy payload only on a disposable copy.
5. When the asset panel is reconnected to the active App, exercise report → review → confirm/cancel for unused, nested, cover-only, and introduction-only assets; inspect and manually restore a backup on a disposable book.
6. Visually inspect the generated DOCX/PDF/EPUB artifacts, run EPUBCheck, and test intended readers/platforms before making publishing-readiness claims.

## 3. Reference measurements

Measured at `2026-12-18T23:16:04.354Z` on Node `v22.22.3`, Linux x64, using synthetic fixtures. Full runs and hashes are in [reference-measurements.json](reference-measurements.json).

| Measurement | Result |
|---|---:|
| Largest nested save request body in the six-case corpus | 679 bytes |
| Complete design snapshot for the sampled photo chapter | 1,161 bytes |
| Fresh `dist/assets` total | 628,278 bytes |
| Fresh `dist/assets` total, gzip-9 measurement | 172,224 bytes |
| DOCX median of three local generations | 22.620 ms; 12,990-byte artifact |
| PDF median of three local generations | 29.035 ms; 18,930-byte artifact |
| EPUB median of three local generations | 2.627 ms; 20,660-byte artifact |

Artifacts are in ignored `data/phase-1-artifacts/` for manual inspection. They are synthetic and are not evidence of visual fidelity or platform acceptance.

## 4. Removing ambiguity before Phase 2

- **Active versus dormant UI:** the active App now sends revision tokens and displays save/migration notices. `AssetsView.jsx` contains the report-first panel logic, but that panel is not currently mounted in `App.jsx`; its API and formatting helpers are tested, while its interactive workflow is not. Reconnecting the full asset library remains Phase 4 work.
- **Canonical editor:** no semantic block registry or canonical editor adapter has been started. Existing template renderers remain in place.
- **Save coordination:** per-page queues exist, but distributed autosave, reorder, batch layout, deletion, and every legacy API client do not yet share one conflict/recovery policy.
- **Recovery:** local JSON asset backups and hash-checked chapter snapshots exist; a general one-click backup/restore system does not.
- **Publishing readiness:** automated package checks are not visual, accessibility, EPUBCheck, device, or platform approval.

## 5. Go/no-go recommendation

**Conditional GO for Phase 2 design/implementation** after the user reviews this report and completes at least the real-browser save/reopen and stale-conflict smoke tests.
**NO-GO for claiming production publishing, accessibility, real-provider, or visual-export readiness.**

Phase 2 has not been started in this handoff. The next phase should begin with canonical load/save adapters and a single active-workspace save queue, while retaining all current renderers and routes as compatibility paths.
