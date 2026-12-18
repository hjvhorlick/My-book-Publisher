# Smart Publisher — Phase 0 discovery and design

> **Implementation addendum — 2026-12-18:** The Phase 0 statements below are the historical discovery baseline. The user subsequently approved implementation. See the [Phase 1 handoff and verification report](../phase-1/README.md) for the current source changes, 119-test result, compatibility limits, and Phase 2 go/no-go decision. Phase 0 itself made no application-source changes.

**Status:** Complete — inspection and design only
**Audit date:** 2026-12-18
**Branch:** `arena/b1abbe75-my-book-publisher`
**Baseline commit:** `13057404b79d4c139d21c0bc0cd38b87799ceafd`
**Implementation boundary:** no application source, tests, configuration, or dependencies were changed; Phase 1 has not started.

## Deliverables

| Document | Purpose | Status |
|---|---|---|
| [01 — Existing-feature inventory](01-existing-feature-inventory.md) | Feature/dependency inventory, live versus dormant behaviour, capability gaps, baseline tests, and regression risks | Complete |
| [02 — Architecture and implementation report](02-architecture-and-implementation-report.md) | Current/target architecture, editor boundary, integration strategy, risks, dependencies, stages, and verification strategy | Complete; proposed target requires approval |
| [03 — Detailed implementation plan](03-detailed-implementation-plan.md) | Safety-first Phases 1–6, exit gates, and separate discovery spikes | Proposed only; not implemented |
| [04 — Upgraded-editor wireframe](04-upgraded-editor-wireframe.svg) | Three-column semantic editor concept with outline, block canvas/toolbar, inspector, format modes, and explicit AI approval | Concept only; not implemented |

## Executive conclusion

The current Publisher already has a useful React/Express/SQLite foundation, an active five-step workflow, 48 reachable visual templates with five layouts each, structured chapter pages, rich-text editing, image/crop workflows, explicit AI suggestion acceptance, and real DOCX/PDF/EPUB generators.

The recommended direction is **enhance rather than rebuild**. The upgrade should first establish a versioned semantic **Project → Chapter → Page → Block → Inline** contract, stable asset references, shared traversal, complete-design versions, and compatibility adapters for the active editor. Format-specific capabilities and fallbacks must be explicit; browser preview must not be presented as proof of DOCX, PDF, or EPUB fidelity.

## Most consequential findings

1. **Live and dormant code coexist.** The active editor is `WritingStudioView` → `ExactTemplatePageRenderer` → `TemplateStructurePageRenderer` → `RichTextField`/`BlockTextEditor`. Assets, Metadata, Outline, Research Notes, Review Quality, Templates, and Account Settings views are dormant in `App.jsx`, even where their APIs remain live and tested.
2. **Content and rendering are fragmented.** Root HTML, per-page HTML, and structured JSON are interpreted differently by preview and export engines. The active structured renderer is 1,584 lines and is the highest-priority refactor boundary.
3. **Safety issues precede feature work.** The demo-user authentication fallback needs an explicit local-demo/privacy decision; asset cleanup does not reliably see structured/cover image references; shallow merges and distributed autosave create overwrite risk; versions do not reliably capture the complete design.
4. **Catalogues do not describe one product surface.** Six frontend categories expose 48 visual templates; two workbook visual entries are unreachable. The backend separately defines eight publication types, 12 starter templates, and 12 layouts.
5. **Several requested capabilities are absent or partial.** Mathematics, notes/references, comments/tracked changes, layers/grouping/locking, free block manipulation, drawing/stylus, and collaboration were not found. Tables, diagrams, drop caps, and text art are partial or dormant. Physical stylus compatibility is **Not tested**.
6. **AI is author-controlled but context is not yet minimal.** Suggestions require preview/explicit acceptance and credentials use AES-256-GCM. Field prompts can include substantial chapter context, and `/api/ai/assist` can load all chapter HTML/notes. No generative-image provider was found.
7. **Project maintenance issues were recorded.** Two artwork scripts reference absent files; no inspected source imports were found for `@google/genai` or `react-router-dom`; development uses `allowedHosts: true`; JSON and URL-encoded request limits are 15 MB.

## Baseline verification

| Check | Result | Boundary |
|---|---|---|
| `npm test` | **Passed — 20/20 files, 92/92 tests** | Repeated during Phase 0; provider calls are mocked and component tests use static markup. |
| `npm run build` | **Passed** | Vite 6.4.6 transformed 2,277 modules; approximately 558.47 kB JS/160.18 kB gzip and 68.37 kB CSS; chunk-size warning only. |
| Development preview/API | **Passed** | Preview returned HTTP 200 on port 3000; `/api/health` returned `ok`. |
| Application source diff | **Passed** | No application behaviour was changed during Phase 0; only these Phase 0 documents were added. |
| Real AI/stock providers | **Not tested** | No real account, quota, billing, model behaviour, or provider availability was verified. |
| Interactive browser/accessibility | **Not tested** | No real browser-event, screen-reader, keyboard-only, zoom/reflow, or physical-device audit was performed. |
| DOCX/PDF/EPUB visual fidelity | **Requires manual verification** | Structural export tests do not establish pagination, positioning, typography, or reader compatibility. |
| EPUBCheck/platform upload | **Not tested** | No EPUBCheck, KDP/Kobo/Apple upload, printer, or e-reader validation was run. |
| Drawing/stylus hardware | **Not tested** | No pressure-sensitive implementation or compatible physical hardware was available. |

## Final cross-check

- The inventory, architecture report, and plan agree on the active/dormant distinction, catalogue counts, canonical-model recommendation, and verification limits.
- All target architecture, editor interactions, and Phases 1–6 are labelled as proposals. The wireframe is explicitly marked **CONCEPT ONLY · NOT IMPLEMENTED**.
- Markdown table structures and relative document links were checked; the wireframe is well-formed SVG XML with a 1600 × 1040 viewBox.
- No Phase 1 implementation, migration, dependency change, or application-source edit was made.
- A green baseline is not represented as proof of visual export fidelity, accessibility, real provider availability, or stylus compatibility.

## Decisions required before Phase 1

Phase 1 remains gated until the user confirms:

1. **Direction:** enhance the current application and introduce the versioned semantic document contract rather than replace the stack.
2. **Migration:** preserve existing IDs, content, unknown/legacy fields, and complete designs through additive adapters, fixtures, backups, and author-visible migration reports.
3. **Format behaviour:** approve explicit DOCX/PDF/EPUB capability matrices and tested fallbacks rather than promised pixel/WYSIWYG parity.
4. **Privacy/security:** decide that demo authentication must be explicitly local-demo gated and that external AI calls require minimum context plus explicit author action.
5. **Scope:** confirm which semantic formatting, tables, figures, notes/references, constrained layout, and asset workflows are in the initial upgrade.
6. **Deferred discovery:** keep mathematics, drawing/stylus, freeform layers/grouping/locking, and collaboration as separately approved discovery spikes unless new requirements justify otherwise.
7. **Verification:** approve the browser, accessibility, exported-artifact, and—only if stylus is requested—real-hardware verification matrix.

Until those decisions are recorded, implementation remains paused at the end of Phase 0.
