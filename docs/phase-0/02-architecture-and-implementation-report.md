# Smart Publisher v1.0 — Phase 0 architecture and implementation report

[Phase 0 index](README.md) · [Feature inventory](01-existing-feature-inventory.md) · [Implementation plan](03-detailed-implementation-plan.md) · [Editor wireframe](04-upgraded-editor-wireframe.svg)

## 1. Executive assessment

The existing Publisher already contains valuable publishing infrastructure: React/Express application flow, SQLite persistence, chapter/page structure, 48 reachable visual templates with five layouts each, block-level rich text and AI review, image upload/stock/crop tooling, notes, guided templates, manuscript review, and real DOCX/PDF/EPUB generation.

The recommended Smart Publisher direction is therefore **enhancement, not replacement**. The main problem is not absence of all publishing code; it is fragmentation:

- the active five-step app coexists with older/dormant editors and views;
- frontend and backend catalogues describe different product surfaces;
- content is split between root HTML, per-page HTML, and loosely structured JSON;
- browser preview, DOCX, PDF, and EPUB each interpret that content differently;
- versioning, review, asset usage, and word counts do not consistently traverse the complete page design;
- several requested editor capabilities have no implementation at all.

The upgrade should first establish a **versioned semantic document contract and one canonical traversal/serialization layer**, then improve the active editor and format renderers against that contract. Adding more independent controls to the current renderer would increase divergence and regression risk.

## 2. Current architecture

```text
React / Vite browser application
  App.jsx: dashboard → wizard → index → writing → export
  WritingStudioView
    ├─ ExactTemplatePageRenderer
    │  ├─ layout / flip / upload / stock / crop coordination
    │  └─ TemplateStructurePageRenderer
    │     ├─ six category-specific page compositions
    │     ├─ RichTextField → BlockTextEditor
    │     └─ draft state → generated contentHtml + structuredData
    ├─ IntroductionPageEditor
    └─ CoverEditor → CoverArtwork
  ExportPublishView → same React renderers in read-only mode
             ↓ HTTPS /api (Express + Vite middleware in development)
Express routes
  ├─ auth / projects / chapters / assets / notes / templates
  ├─ AI providers + field generation + local editorial assistance
  ├─ publishing: review / specifications / import / export
  └─ SQLite via server/db.js
       ├─ chapters.content_html + structured_data_json (pages)
       ├─ projects cover/introduction/metadata/formatting JSON
       ├─ assets (base64 data URLs + rights/alt metadata)
       └─ versions, notes, users, sessions, provider settings
             ↓
server/exportEngine.js
  ├─ docx → real DOCX ZIP/XML
  ├─ pdfkit → paginated PDF
  └─ jszip → EPUB 3 XHTML/CSS/package archive
```

### Important current-state distinctions

1. **Live editor:** `WritingStudioView` → `ExactTemplatePageRenderer` → `TemplateStructurePageRenderer` → `RichTextField`/`BlockTextEditor`.
2. **Older/dormant editor code:** `RichTextEditor`, `SpecializedPageComposer`, and `LivingTemplatePanel` are not imported by the current app.
3. **Dormant but potentially reusable views:** Assets, Metadata, Outline, Research Notes, Review Quality, Templates, and Account Settings are not imported by `App.jsx`. Their APIs may nevertheless be live and tested.
4. **Catalogue mismatch:** six frontend categories/48 reachable visual templates; two additional workbook visual entries are not reachable; backend has eight publication types and 12 guided starter templates.
5. **Preview mismatch:** read-only React HTML is not a rendering of the final DOCX/PDF/EPUB. Each export engine reparses and simplifies content independently.

## 3. Design principles and decisions

### Preserve

- React/Vite/Tailwind frontend and Express backend.
- Existing authentication mechanisms, Gemini integration, encrypted provider credentials, and SQLite storage, subject to fixing the demo-auth fallback and privacy disclosures.
- Current project/chapter/page IDs, Index behaviour, five-step navigation, working exports, visual templates, and existing user content.
- Explicit author approval for AI suggestions and manual selection for images.

### Change deliberately

- Treat a versioned semantic document model as the canonical editing representation.
- Keep HTML as a derived interchange/accessibility representation where useful, not as the sole source of truth for every design property.
- Use stable asset IDs and references rather than endlessly duplicating base64 image data in page/project JSON.
- Make all capabilities format-aware: the UI must explain what DOCX, PDF, and EPUB can preserve and what fallback will be used.
- Prefer small focused modules and native browser capabilities over a large editor, diagram, math, or collaboration dependency.

### Defer or reject unless separately justified

- No realtime collaboration in the initial upgrade: it would require identity/presence, conflict resolution, persistence semantics, and substantially different testing. Current explicit-save/version history is a safer foundation.
- No new paid AI/image API by default.
- No arbitrary HTML/CSS editing, remote SVG/MathML injection, or screenshot-only “formatting.”
- No claim of WYSIWYG parity across screen, print, EPUB, and DOCX. These formats have different capabilities.
- No automatic book-wide restyling, rewriting, image insertion, or deletion.

## 4. Proposed target architecture

```text
Active five-step React workspace
  ├─ existing Start / Style / Index / Export
  └─ upgraded Pages workspace
     ├─ chapter + page outline (existing IDs)
     ├─ block canvas / structured inspector
     ├─ semantic inline editor adapter
     ├─ asset library + crop/placement inspector
     ├─ optional guidance/review inspector
     ├─ explicit AI suggestion review
     └─ Screen / Print / EPUB preview modes
             │  Versioned DocumentService + save coordinator
             ▼
Express document API (additive/versioned)
  ├─ existing project/chapter/asset/note/template routes
  ├─ document load/save/migrate/validate/version endpoints
  ├─ scoped AI suggestion service (minimum context)
  └─ transaction + ownership + schema validation
             │
       Canonical Document Model
       Project ─ Chapter ─ Page ─ Block ─ InlineNode
         │         │        │       │         │
         │         │        │       │         └─ marks/link/note reference
         │         │        │       └─ type + props + children + asset/style refs
         │         │        └─ layout + page style + ordered block IDs
         │         └─ title/status/guidance + ordered page IDs
         └─ metadata + cover + global style tokens
             │
       ├─ SQLite persistence + complete-design snapshots
       ├─ legacy read/write adapters + migration report
       ├─ shared traversal: text, assets, headings, notes, review
       └─ format renderers
          ├─ accessible HTML/screen preview
          ├─ DOCX semantic renderer
          ├─ PDF fixed-layout renderer + preflight
          ├─ EPUB reflowable semantic renderer + fallback
          └─ versioned JSON import/export
```

### Canonical document model (logical, not a mandate for one giant JSON column)

```text
Document {
  schemaVersion,
  project: { identity, metadata, cover, globalStyles },
  chapters: [{
    id, title, status, guidance,
    pages: [{
      id, title, subtitle, layoutId, pageStyle,
      blocks: [{
        id, type, role, props, style,
        assetRefs, children
      }]
    }]
  }],
  assets: [{ id, original, renditions, alt, caption, rights }],
  notesAndReferences: [...]
}

Initial block types:
  heading, paragraph, list, quote, figure, table, callout,
  sceneBreak, footnoteReference/definition, diagram (structured fallback)

Deferred until justified:
  freeform drawing, math, tracked changes, realtime collaboration
```

The physical implementation can retain existing `chapters` and `structured_data_json` columns initially. A separate document table is justified only if measurements show that the current JSON representation cannot provide atomic versioning, querying, or acceptable save behaviour. The logical contract matters more than prematurely changing database technology.

### Block and inline semantics

- **Block identity and order:** stable IDs, explicit order, parent/page reference, and type-specific validated props.
- **Text:** paragraphs/headings/lists/quotes contain inline nodes rather than arbitrary layout HTML.
- **Marks:** bold, italic, underline, strike, superscript, subscript, constrained colour/highlight, and semantic link. Font choices should be style tokens where possible, with documented direct-format overrides.
- **Figures:** asset ID, alt text, caption, crop/focal metadata, alignment/width, and license reference. Decorative images use empty alt; meaningful images require author-reviewed alt text.
- **Tables:** caption, header cells/scope, rows/cells, and optional accessible summary. No layout-only table for ordinary text positioning.
- **Notes/references:** stable IDs and targets, with readable fallback text if a format cannot implement dynamic linking.
- **Diagrams:** initially constrained nodes/connectors/labels with a text alternative and tabular/list fallback. Arbitrary SVG upload is not required.
- **Style:** global tokens → template → page → block → inline override, with explicit precedence and reset-to-inherited behaviour.

## 5. Editor analysis and proposed interaction model

### Reuse

- `WritingStudioView` for chapter/page navigation and save flushing.
- `ExactTemplatePageRenderer` as a compatibility coordinator during migration.
- `RichTextField`/`BlockTextEditor` as the first semantic-editor adapter boundary.
- Slot rules as advisory fit guidance, not proof of print fit.
- Existing upload/stock/crop components and rights metadata.
- Existing AI suggestion preview and explicit accept/dismiss behaviour.

### Refactor boundary

`TemplateStructurePageRenderer.jsx` should stop being the sole owner of category layout, draft state, HTML derivation, and every field editor. Introduce:

1. **Block registry:** type, allowed parent, default props, inspector schema, validation, accessible label, export support/fallback.
2. **Renderer adapters:** current category templates map existing fields to blocks; new blocks use the same registry.
3. **Editor command layer:** selection, block insertion/move/delete, inline marks, undo/redo, and asset placement. Every command has a keyboard-accessible alternative.
4. **Document store/save coordinator:** one dirty model, serialized saves, visible errors, local recovery, and stale-response protection.
5. **Format capability registry:** each block/property declares DOCX/PDF/EPUB support and fallback, driving honest UI notices.

### Interaction proposal

- Default to **structured flow editing**, not an unrestricted absolute-position canvas. It is more accessible, more predictable in EPUB/DOCX, and closer to the existing product.
- Provide layout templates and constrained regions for visual books. Drag/reorder, resize, alignment, and distribution apply to blocks within those regions.
- Layers/grouping/locking are only needed if free positioning is approved; they should not be simulated with decorative controls.
- Drawing/stylus and mathematics require separate discovery spikes because no current foundation exists. They must not delay the semantic publishing core.

### Accessibility and input

- Semantic headings/lists/tables/figures and meaningful alt text in the document, not only in editor chrome.
- Visible focus, logical tab order, keyboard block movement, labelled inspectors, dialog focus trap/return, and status announcements.
- Pointer Events can unify mouse/touch/pen later, but pressure/tilt support and palm rejection need real-device verification.
- Respect reduced motion and provide non-colour fit/warning indicators.

## 6. Integration strategy by subsystem

| Subsystem | Integration approach |
|---|---|
| Existing books | Read legacy root/page fields through adapters; assign stable block IDs; preserve unknown keys; write a migration report; require author review before destructive cleanup. |
| Current templates | Map the 48 visual templates and five structures to layout descriptors. Keep current rendering as the compatibility reference while adapters are introduced. |
| Save/version | Serialize per document/page, reject stale writes where appropriate, snapshot complete design state, and test restore/reopen/export. |
| Assets | Add stable references and usage traversal across root HTML, every page/block, introduction, and cover. Fix cleanup safety before exposing enhanced deletion. |
| AI | Reuse provider adapters and credentials. Build per-action context packages with field/passage limits and a preview of sent context. Return suggestions, never mutations. |
| Review/guidance | Run shared traversal over all pages/blocks. Findings link to exact locations and remain advisory. |
| Import/export | Render from canonical blocks. Maintain legacy export adapters until parity fixtures pass. Add versioned JSON round-trip and clear unsupported-feature warnings. |
| Authentication/privacy | Retain login/session/ownership checks; remove or explicitly configure the default-user fallback; align `/ai/status` with actual provider/configuration state. |

## 7. Technical risks and mitigations

| Risk | Severity | Mitigation / exit criterion |
|---|---|---|
| Legacy content loss during canonical-model migration | **High** | Additive versioned adapters, representative fixtures for every category, unknown-key preservation, backup, counts/hash comparison, and author-visible migration report. |
| Browser preview diverges from exported book | **High** | Label preview modes; shared capabilities/fallback registry; format-specific renderers; visual export inspection and overflow preflight. |
| Shallow merge/stale autosave overwrites newer page data | **High** | Explicit nested update semantics, per-document save queue, revision checks, conflict/recovery UI, and multi-tab tests. |
| Asset cleanup deletes images used only in structured JSON/cover | **High** | Comprehensive reference graph, stable asset IDs, usage report, safe default against automatic deletion, regression fixtures. |
| Sanitization strips new semantics or permits unsafe markup | **High** | Shared schema/allowlist specification, independent client/server fixtures, no arbitrary SVG/MathML/HTML, CSP review. |
| Unpublished manuscript sent more broadly than necessary | **High** | Server-side minimum-context packages, per-action limits, explicit user action, redaction/log tests, accurate privacy disclosure. |
| Demo authentication fallback exposes another user's workspace | **High** | Environment-gated demo mode only; unauthenticated/cross-user tests; production configuration check. |
| Export engines cannot represent requested feature | **High** | Capability matrix and fallback designed with the feature; no control labelled as preserved until round-trip tests pass. |
| Large renderer refactor regresses all 48 templates | **High** | Strangler adapters, existing 240 template/layout render checks retained, category golden fixtures, incremental rollout. |
| Base64 JSON causes large saves/memory pressure | **Medium–High** | Measure first; store asset binaries/renditions separately if justified; lazy-load asset payloads and retain references. |
| `execCommand` and regex HTML parsing produce inconsistent results | **Medium–High** | Incremental command adapter and real HTML parser/evaluator spike; do not expand regex parsing for complex nested semantics. |
| Word-fit estimates create false confidence | **Medium** | Mark estimates advisory; measure actual overflow in browser and export preflight. |
| Font availability/licensing and PDF/EPUB substitution | **Medium** | Use licensed/local/system fallback stacks; verify embedding/substitution; do not promise exact typography. |
| Scope expands into collaboration/math/drawing too early | **Medium** | Separate discovery spikes and acceptance gates after the semantic core; no decorative placeholders. |
| Bundle and component complexity grow | **Medium** | Route/panel code splitting, focused modules, bundle budgets, and dependency justification for every addition. |

## 8. Dependencies

### Retain

React, Vite, Tailwind, lucide-react, Express, Node SQLite, `docx`, `pdfkit`, `jszip`, Mammoth, and existing test tooling. These already support the current product and should not be replaced without measured justification.

### Possible additions only after a spike

- A maintained HTML parser/sanitizer shared by server and export code if the current regex approach cannot safely represent nested semantics.
- A lightweight schema validator for document/import/AI payloads.
- Browser automation and accessibility tooling for real workflow tests.
- EPUBCheck and PDF/DOCX inspection tools in the verification environment.
- Font files with confirmed redistribution licences if typography must be embedded.

### Not justified yet

A full commercial editor framework, CRDT/realtime stack, math editor, vector-design suite, generative-image service, new database, or new frontend/backend framework. Each would add cost, complexity, migration risk, and testing obligations without a demonstrated requirement outweighing them.

## 9. Delivery stages and decision gates

| Stage | Outcome | Gate before continuing |
|---|---|---|
| **0 — Specification and baseline (this report)** | Inventory, architecture, risks, plan, wireframe, verification status | User approves scope, canonical-model direction, format fallbacks, and which deferred features are actually required. |
| **1 — Safety and contract foundation** | Authentication/privacy corrections; complete traversal; asset-reference safety; full-design version model; schema and migration fixtures | All existing tests plus new safety/migration tests pass; no content loss in representative legacy books. |
| **2 — Canonical model and active-editor adapter** | Versioned blocks/inlines, compatibility adapters, centralized save/recovery, block registry | Save/reopen/preview/export parity for existing categories; all 48×5 layouts still render; no duplicate editor path. |
| **3 — Semantic formatting and inspectors** | Approved inline/paragraph styles, tables, figures, notes/references, accessible fallbacks, format capability notices | Round-trip tests for every enabled property; keyboard/screen-reader manual audit; unsupported features clearly reported. |
| **4 — Visual composition and asset workflow** | Constrained block move/resize/align, improved crop/renditions, reusable library, print/EPUB previews | Browser workflow tests, asset cleanup safety, overflow/preflight and manual print/EPUB inspection. |
| **5 — AI/review/guidance integration** | Minimum-context suggestion packages, exact-location findings, explicit approval and before/after comparison | Privacy/security tests and manual verification that no suggestion mutates content without approval. |
| **6 — Publishing hardening** | Format renderers, versioned JSON exchange, import improvements, export preflight | DOCX/PDF/EPUB/JSON round-trips, EPUBCheck, visual inspection, target-reader/platform checks. |
| **Discovery only, separately approved** | Math, drawing/stylus, freeform layers/grouping, collaboration | Written spike evidence, dependency/cost rationale, real hardware or protocol feasibility, and a new approved plan. |

## 10. Testing strategy

### Automated layers

1. **Unit:** schema validation, inline/block commands, style precedence, migration, reference traversal, context minimization, crop geometry, and format fallbacks.
2. **Component:** every block inspector and renderer; keyboard alternatives; dialog focus; read-only output; all existing template/layout combinations.
3. **API/integration:** ownership, validation, revision conflicts, complete snapshots/restores, asset usage, AI no-mutation behaviour, and legacy compatibility.
4. **Round-trip:** author content → save → reload → reopen → export → inspect/import; include every supported mark/block and malformed/legacy input.
5. **Browser end-to-end:** the complete active five-step workflow, offline/recovery, navigation during save, and two-tab conflict handling.
6. **Artifact validation:** DOCX XML/styles/relationships, PDF page/content/preflight checks, EPUB archive plus EPUBCheck, JSON schema validation.

### Manual verification matrix

- Word and LibreOffice (or the user's actual DOCX target) for styles, notes, tables, images, and links.
- Printed/PDF inspection at actual trim size for margins, overflow, orphan/widow behaviour, image quality, and cover/bleed.
- At least two EPUB readers plus keyboard-only navigation and text resizing.
- NVDA or JAWS + Chrome/Firefox/Edge, VoiceOver + Safari where available; keyboard-only, zoom/reflow, contrast, and reduced motion.
- Real touch/pen hardware only if stylus functionality is later approved; record device, OS, browser, pressure/tilt/palm-rejection results.

### Reporting rule

Every phase report must list individual checks as **Passed**, **Failed**, **Not tested**, or **Requires manual verification**. A green unit suite must never be described as proof of visual export fidelity, accessibility, provider availability, or stylus compatibility.

## 11. Phase 0 conclusion

Proceed with a semantic-document enhancement of the current Publisher, beginning with safety, persistence, and compatibility foundations. Do not begin the new editor until the user approves the proposed scope and format fallbacks. The highest-value first implementation step is not another toolbar: it is a reliable canonical content/reference model that lets every existing and future feature save, review, and export the same author intent.
