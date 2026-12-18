# Smart Publisher v1.0 — detailed phased implementation plan

[Phase 0 index](README.md) · [Feature inventory](01-existing-feature-inventory.md) · [Architecture](02-architecture-and-implementation-report.md) · [Editor wireframe](04-upgraded-editor-wireframe.svg)

**Status:** proposed plan only; Phase 0 does not implement these steps.
**Entry condition for Phase 1:** user approval of the architecture, scope, migration approach, and format fallbacks.

## Phase 1 — Safety, measurement, and document contract

**Purpose:** remove data-loss/privacy ambiguity and establish testable contracts before changing the editor.

### Tasks

1. Freeze a baseline fixture set containing representative projects from all six live categories, legacy root-only chapters, multi-page chapters, every major structured-field shape, custom templates, cover/introduction data, notes, and assets.
2. Add a complete document traversal utility for root HTML, `structuredData.pages[]`, nested block/field data, introduction, and cover. Use it for word counts, review, guidance, and asset references.
3. Correct asset usage/cleanup so structured-only and cover-only images are protected. Default cleanup to a report/review flow rather than irreversible deletion.
4. Define `document.schemaVersion`, block/inline/style/asset-reference schemas, validation errors, and unknown-field preservation rules.
5. Specify complete-design snapshots, including pages, layout, blocks, styles, guidance, and asset references. Define restore behaviour and revision/conflict handling.
6. Gate the default-user authentication fallback to explicit local-demo configuration. Align AI status/privacy text with actual provider use.
7. Record current save payload sizes, export timing, bundle size, and representative export artifacts for later comparison.

### Files likely affected

`server/db.js`, `server/auth.js`, `server/routes/assetRoutes.js`, `server/routes/chapterRoutes.js`, `server/reviewEngine.js`, `server/guidanceEngine.js`, `server/routes/aiRoutes.js`, new shared document/schema modules, and `tests/`.

### Tests / exit criteria

- Existing 92 tests remain green.
- Legacy fixture migration preserves IDs, text, images, layout, notes, and unknown fields; before/after counts and content hashes are reported.
- Asset referenced only in nested JSON or cover is never classified as unused.
- Version restore recovers complete design state after reopen and export.
- Unauthenticated/cross-user requests cannot access private data; AI status is accurate.
- **No editor feature work begins until these gates pass.**

## Phase 2 — Canonical model and compatibility adapter

**Purpose:** introduce the semantic model without replacing the working application.

### Tasks

1. Implement document load/save adapters for current chapter/root/page structures.
2. Add stable IDs and ordered blocks for paragraphs, headings, lists, quotes, figures, callouts, and existing category-specific content.
3. Create a block registry with validation, default props, accessible labels, and renderer/inspector capabilities.
4. Adapt `TemplateStructurePageRenderer` to consume registry descriptors while retaining its current templates as compatibility renderers.
5. Centralize dirty state, save queue, local recovery, error display, and navigation flushes in the active writing workspace.
6. Derive legacy `contentHtml` and structured fields from canonical content for older routes/exports during the transition.
7. Retire or clearly isolate duplicate editor paths only after feature parity is demonstrated.

### Tests / exit criteria

- All 48 reachable templates × five layouts still render; existing component tests remain green.
- Edit → save → reload → reopen produces equivalent content and layout for every category.
- Multi-page and non-first-page title/Index behaviour remains unchanged.
- Delayed/out-of-order saves cannot overwrite newer content; recovery and failure states are visible.
- Legacy export adapter produces equivalent content to the baseline fixtures.

## Phase 3 — Semantic formatting and accessible inspectors

**Purpose:** deliver durable formatting through semantic structures rather than additional flat HTML.

### Tasks

1. Expand the shared inline schema and client/server sanitization conformance fixtures for approved marks and links.
2. Replace or wrap deprecated editing commands incrementally; preserve selection and undo/redo behaviour.
3. Add paragraph/block inspector controls for approved spacing, indentation, alignment, keep-with-next, and style reset/inheritance.
4. Implement semantic tables with captions and header cells; add DOCX/PDF/EPUB renderers and text fallback.
5. Normalize figures around asset ID, alt, caption, crop/focal data, and rights; connect the existing crop tool.
6. If approved in scope, implement footnotes/endnotes and internal cross-references with stable IDs and readable fallback text.
7. Add a format capability matrix to the inspector so authors see preservation/fallback before saving.
8. Implement drop caps/text art only as defined semantic styles with accessible original text and explicit format limitations; do not substitute screenshots.

### Tests / exit criteria

- Every enabled property survives save/reopen and each claimed export format.
- Unsupported properties show a warning and a tested fallback; no silent stripping.
- Tables, links, figures, and notes have accessible semantics and keyboard-operable inspectors.
- Manual DOCX/PDF/EPUB inspection is recorded separately from automated passes.

## Phase 4 — Visual composition and asset workflow

**Purpose:** improve layout control while retaining predictable reflow and accessibility.

### Tasks

1. Add constrained block reorder, move between compatible regions, resize, align, and distribute commands with keyboard alternatives.
2. Convert suitable existing template layouts to descriptors; retain category-specific adapters where required.
3. Add Screen, Print, and EPUB preview modes with honest capability labels.
4. Add overflow/clipping and image-resolution warnings based on measurement rather than word estimates alone.
5. Improve asset renditions/crop metadata and reference-based storage only if measurements justify it.
6. Reconnect a streamlined asset library and relevant existing metadata/review panels without reviving every dormant screen wholesale.
7. Implement print preflight for margins, overflow, fonts, and image quality.

### Tests / exit criteria

- Browser end-to-end tests cover layout editing, save/reopen, preview, and download.
- Dragged operations have equivalent keyboard commands and announced results.
- Asset cleanup/usage tests cover every reference location.
- Print/EPUB differences are visible before export; manual artifact review passes or issues are logged.

## Phase 5 — Author-controlled AI, review, and guidance

**Purpose:** extend existing assistance without automating the author's book.

### Tasks

1. Define per-action minimum-context packages: target field/passage, necessary title/synopsis, strict character/word limits, and no unrelated notes/chapters by default.
2. Show authors what context will be sent and require an explicit action before external provider calls.
3. Reuse current Gemini/provider adapters, encrypted keys, usage accounting, and fallbacks.
4. Return structured suggestions with target range, original text, proposed text, rationale, and validation status; never apply them server-side.
5. Add before/after comparison, accept/replace/append/dismiss controls, and final limit validation.
6. Extend review/guidance to every page/block with exact-location links and no automatic fixes.
7. Sanitize and schema-check all AI/output HTML before preview or insertion.

### Tests / exit criteria

- Mock-provider tests prove minimal payloads, redaction, fallback, timeout, malformed output, and ownership.
- No generation endpoint mutates manuscript/assets/styles.
- Manual verification confirms dismiss leaves content unchanged and accept affects only the chosen target.
- Real provider availability/cost is reported as **Not tested** unless separately exercised with the user's account.

## Phase 6 — Publishing and exchange hardening

**Purpose:** make the upgraded document reliable outside the browser.

### Tasks

1. Move DOCX/PDF/EPUB renderers to canonical blocks with explicit per-format capabilities.
2. Preserve semantic headings, real lists/tables/figures, notes/links, alt text, and readable fallbacks.
3. Add versioned Smart Publisher JSON export/import with asset manifest, validation, migration, and conflict report.
4. Improve DOCX/Markdown import mapping using round-trip fixtures; retain current import routes.
5. Add EPUBCheck, DOCX package inspection, PDF preflight, and export artifact retention for manual review.
6. Revalidate publishing-specification guidance against current target-platform documentation at implementation time.
7. Update README/user guidance with supported features, fallbacks, privacy behaviour, backup/recovery, and known limitations.

### Tests / exit criteria

- Full round-trip suite passes for every supported construct and representative legacy book.
- EPUBCheck and target-reader checks are run and reported; DOCX/PDF are visually inspected.
- No phase is called complete with a required Failed or unrun check.

## Separate discovery spikes — not committed implementation phases

### Mathematics

Determine required notation, authoring method, accessible text alternative, persistence, and DOCX/PDF/EPUB support. Compare a constrained semantic representation with a maintained math renderer. Do not allow arbitrary MathML/HTML injection. Deliver a dependency/cost/security recommendation before implementation.

### Drawing and stylus

Determine whether vector strokes, pressure/tilt, palm rejection, export format, accessibility alternative, and storage are required. Prototype Pointer Events only after requirements are approved; test real compatible hardware before any compatibility claim.

### Freeform layers/grouping/locking and collaboration

Establish whether constrained layout regions are insufficient. For collaboration, specify identity, presence, offline behaviour, conflict resolution, authorization, and persistence before selecting CRDT/OT/realtime dependencies. Neither should be represented by non-functional controls in the initial upgrade.

## Suggested implementation order within each phase

1. Write failing regression/acceptance tests and fixtures.
2. Implement pure schema/traversal/command logic.
3. Add server validation, authorization, and persistence.
4. Add the smallest active-UI adapter.
5. Add format renderer/fallback and artifact tests.
6. Run full regression/build and manual verification.
7. Document results, limitations, and the next go/no-go decision.

## Definition of done for every phase

- Existing functionality is preserved or any intentional change is explicitly approved and documented.
- Content and formatting survive save, reopen, and every claimed export.
- AI and image actions remain explicit and author-controlled.
- Accessibility and failure/recovery behaviour are implemented, not left as decorative UI.
- Automated and manual results are reported using **Passed / Failed / Not tested / Requires manual verification**.
- Dependencies and generated artifacts are justified, bounded, and excluded from Git unless required.
- The user receives a concise demonstration and a go/no-go summary before the next phase.
