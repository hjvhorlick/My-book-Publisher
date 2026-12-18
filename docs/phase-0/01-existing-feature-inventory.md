# Smart Publisher v1.0 — Phase 0

[Phase 0 index](README.md) · [Architecture](02-architecture-and-implementation-report.md) · [Implementation plan](03-detailed-implementation-plan.md) · [Editor wireframe](04-upgraded-editor-wireframe.svg)

## 1. Existing-feature inventory and required modification

**Audit date:** 2026-12-18
**Branch:** `arena/b1abbe75-my-book-publisher`
**Baseline commit:** `13057404b79d4c139d21c0bc0cd38b87799ceafd`
**Scope:** inspection and design only. No application behaviour has been changed.

### Status vocabulary

- **Live:** imported by the application's current entry point and therefore part of the five-step workflow.
- **Dormant:** source exists, but the current `src/App.jsx` does not import it. Its backend may still be live and directly tested; a dormant view is not proof that the capability is absent.
- **Partial:** some useful implementation exists, but the current workflow, persistence, or export path does not deliver the complete behaviour.
- **Not found:** no implementation was located in the inspected source.

“Required modification” below is a recommendation for a later approved phase, not work performed in Phase 0.

---

## 2. Runtime and application shell

| Area | Current implementation and dependencies | Behaviour and reachability | Required modification for Smart Publisher |
|---|---|---|---|
| Frontend stack | `src/App.jsx`, React, Vite 6, Tailwind, lucide-react | Live single-page application. The current navigation is **Start → Style → Index → Pages → Export**. | Retain React/Vite/Tailwind and the five-step workflow. Add capabilities through focused workspace panels/components rather than a new framework or application shell. |
| Backend stack | `server/index.js`, Express, CommonJS routes | Live JSON API and binary download endpoints. JSON and URL-encoded body limits are 15 MB. In development, the same Express server registers API routes and then Vite middleware; this is not a separate Vite `/api` proxy. | Keep Express and current API conventions. Introduce versioned additive payload fields/endpoints where the editor contract must change. Measure large base64 saves against the body limit. |
| Persistence | `server/db.js`, Node `node:sqlite`, WAL, foreign keys, migrations | Live SQLite storage for users, sessions, projects, chapters/pages, notes, assets, templates, provider credentials, formatting, and publishing metadata. | Preserve SQLite and existing rows. Add schema-versioned document/style metadata and transactional, backwards-compatible migrations with a JSON backup before rollout. |
| Authentication | `server/auth.js`, `server/routes/authRoutes.js`, `src/views/AuthView.jsx`, bearer token in `src/api/client.js` | Registration, login, 14-day sessions, password reset, profile and account deletion exist. Project routes check ownership. **Important exception:** `requireAuth` falls back to the default demo author when a token is absent/expired, if a demo user exists. | Preserve the authentication mechanisms, but explicitly resolve the fallback before calling the product private or production-ready. Gate the fallback to an intentional local-demo configuration; test unauthenticated and cross-user requests. |
| Account UI | `src/views/AccountSettingsView.jsx` | Profile/preferences/privacy/delete-account UI exists but is **dormant** in the current app and has no direct component test reference. | Reconnect deliberately, or replace with a smaller settings panel that uses the existing endpoints. Do not assume the existing view is currently usable. |
| Local recovery | `RichTextEditor.jsx` and `src/api/client.js` | Local-draft backup exists in the older editor, not as a uniform guarantee for all active page, cover, and introduction drafts. | Create one draft/save coordinator for the upgraded editor; define recovery, conflict, and navigation-flush behaviour for every content type. |
| Project scripts | `package.json` | `artwork:prepare` and `artwork:gallery` reference `scripts/prepare-sample-artwork.mjs` and `scripts/build-artwork-gallery.mjs`; neither script file exists in the checkout. | Repair or remove the broken script entries before relying on them. Do not report these artwork commands as working. |
| Dependency observations | `package.json`, inspected source imports | No inspected source import was found for `@google/genai` or `react-router-dom`. This is an audit observation, not proof that the packages can be removed safely. | Trace dynamic/configuration usage and bundle impact before pruning dependencies; justify every addition or removal. |
| Development host configuration | `vite.config.mjs`, `server/index.js` | Vite development uses `allowedHosts: true` in both the standalone config and Express middleware setup. | Retain the preview-compatible configuration deliberately, but review host validation and exposure before using the development server as a production deployment. |

---

## 3. Book creation, catalogues, and navigation

| Feature | Implementation / dependencies | Current behaviour | Required modification |
|---|---|---|---|
| Start/dashboard | `src/views/DashboardView.jsx`, `src/components/BookCoverPreview.jsx` | Live category selection and saved-project library. Current visible categories are six: photobook, cookbook, magazine, storybook, informational, book. | Preserve saved books and category selection. Add the new capabilities as options within the existing start/library experience, not a parallel product. |
| Visual-template catalogue | `src/data/visualTemplatesCatalog.js`, `src/components/TemplateVisualPreview.jsx`, local files in `public/template-previews/` | **48 reachable visual templates**: eight in each of six categories. A separate `workbook` array contains two entries, but workbook is not in `BOOK_CATEGORIES`, so those entries are not reachable through the current category workflow. | Make catalogue reachability explicit. Either integrate workbook intentionally with full editor/export/test support or label it unsupported; do not advertise it merely because data exists. |
| Backend living-template catalogue | `server/templatesData.js`, `server/routes/templateRoutes.js`, `src/views/TemplatesView.jsx` | Eight backend publication types (including workbook and blank), 12 starter templates, and a separate 12-item layout library. Template gallery/customizer is **dormant**. APIs are live and covered by API tests. | Reconcile frontend and backend catalogues through explicit capability mappings. Reuse guided stages; do not create a second unrelated template system. |
| Style and Index planning | `src/views/WizardView.jsx`, `src/data/templatePageStructures.js` | Live template/font selection and planning for 5, 10, 20, or 30 chapters. Each new chapter receives a first page and layout metadata. | Preserve planning and existing chapter IDs. Extend it with explicit document/block capabilities and, if approved, drag/reorder interactions with keyboard alternatives. |
| Index display | `src/views/IndexStepView.jsx`, `src/components/BookIndexPageRenderer.jsx` | Live clickable chapter list; page-one title supplies the Index label. | Keep the Index as a chapter-level navigation model. Add page/block outline separately rather than flattening chapters and pages. |

---

## 4. Editor and page-composition inventory

| Feature | Implementation / dependencies | Current behaviour and limitations | Required modification |
|---|---|---|---|
| Active page workspace | `src/views/WritingStudioView.jsx` | **Live.** Chapter pages, Introduction, and cover tabs; page selection, add/delete, save, preview, per-page autosave serialization, and navigation flushes. | This is the integration point for the upgraded editor. Retain its page/chapter model and save orchestration while extracting reusable editor state and commands. |
| Page renderer/coordinator | `src/components/ExactTemplatePageRenderer.jsx` | **Live.** Five layout choices, flip, upload/stock/crop controls, legacy migration, and delegation to the structured renderer. | Adapt rather than replace. Move towards data-driven block descriptors so new block types do not require another large category-specific branch. |
| Structured page renderer | `src/components/TemplateStructurePageRenderer.jsx` (1,584 lines) | **Live.** Six category renderers, five structures, text/photo slots, cards, headers, footers, draft state, generated `contentHtml`, and AI contexts. | Highest-priority refactor boundary. Introduce a shared block registry/renderer and adapters for existing category fields. Preserve all current field keys during migration. |
| Block text editor | `src/components/BlockTextEditor.jsx`, `RichTextField.jsx`, `src/utils/richText.js` | **Live.** Modal `contentEditable` editor; bold, italic, underline, strike, H2/H3, quote, lists, alignment, colour, undo/redo, paste sanitization, fit meter, trimming, and AI suggestion preview. | Extend the sanitization/schema first, then add semantic inline/block commands. Replace deprecated `document.execCommand` incrementally behind tested adapters; do not make a new editor framework a prerequisite. |
| Legacy rich-text editor | `src/components/RichTextEditor.jsx` | **Dormant.** Separate autosaving `contentEditable` manuscript editor with assets, versions, selection AI hand-off, and local recovery. No current import or direct test reference. | Do not build the upgrade on two competing editors. Reuse proven recovery/version ideas in the active workspace; remove or clearly retire duplicates only after parity is demonstrated. |
| Older page composer | `src/components/SpecializedPageComposer.jsx` | **Dormant.** Category-specific textareas and a separate live preview, including workbook fields not supported by the active renderer. | Use as a migration/field inventory reference only. Do not silently revive it alongside the active renderer. |
| Fit/slot rules | `src/data/slotRules.js`, `src/data/aiPromptCatalog.js` | Live word budgets derived from `rows × 12` words, curated field maxima, image aspect recommendations, and fit labels. These are estimates, not measured pagination. | Retain as advisory guidance. Add overflow/clipping detection and export-layout feedback; do not present the current word estimate as a guarantee that text fits print. |
| Introduction | `src/components/IntroductionPageEditor.jsx` | **Live.** Rich-text front-of-book page stored in project `introduction_json`; included before other front matter in DOCX/PDF/EPUB. | Migrate to the same semantic inline schema and preview contract; retain ordering and existing content. |
| Cover design | `src/components/CoverEditor.jsx`, `CoverArtwork.jsx`, `src/utils/imageResize.js` | **Live.** Background/author photos, dimming, title text with solid/outline styling, blurb, author name/photo, trim-ratio preview, uploads and stock images. PDF/DOCX do not reproduce the full React cover; EPUB has a separate cover implementation. | Define a format-capability matrix and shared cover model. Keep editable text/metadata and a sensible fallback; never claim pixel parity across all formats without verification. |
| Clean preview | `src/components/PagePreviewModal.jsx`, read-only renderer props | **Live.** Shows current draft without editor controls and does not itself save. Browser preview is responsive HTML, not the final paginated PDF. | Add explicit **Screen / Print / EPUB** preview modes and warnings for unsupported constructs. Verify exported files independently. |
| Styling | `src/index.css`, extensive Tailwind and inline-style usage | Live responsive styling, dark-mode variables, reduced-motion CSS, rich-preview rules, image-loading shimmer. | Introduce scoped design tokens for editor chrome versus document styles. Keep print/document CSS separate from application chrome and respect reduced motion. |

### Requested editor capabilities: current coverage

| Requested capability | Phase 0 finding |
|---|---|
| Rich inline formatting | **Partial.** Basic marks, headings, lists, quote, alignment, and colour exist. Font family/size, superscript/subscript, links, and a unified semantic style model are not complete across save/export. |
| Paragraph and page styling | **Partial.** Spacing, indentation, margins, chapter opening, running header/footer data exists; active UI and all exporters do not expose/honour the full set. |
| Drop caps and ornamental initials | **Not found as an editable, persistent document feature.** Some catalogue copy mentions drop caps; the active renderer does not implement a general drop-cap block. |
| Text art / decorative lettering | **Partial, cover-only.** Outline/solid title styling exists on the cover. It is not a reusable inline/block feature and export support differs. |
| Tables | **Partial.** Legacy structured recipe/reference data exists, but table markup is not in the client/server HTML allowlists and current guide tables are text areas. Exports flatten several structures. |
| Labelled diagrams | **Partial/dormant.** Legacy diagram-node/reference fields and an SVG generator in dormant `AssetsView.jsx`; no active semantic diagram editor. SVG is stripped by rich-HTML sanitization and asset upload rejects SVG. |
| Mathematical expressions | **Not found.** `math` is explicitly stripped. No equation editor, persistence, or accessible export fallback was found. |
| Footnotes/endnotes and cross-references | **Not found.** No dedicated schema, editor, or export implementation. |
| Comments, tracked changes, suggestions | **Not found.** AI results can be previewed and explicitly accepted, which is a useful foundation but is not review/comment tracking. |
| Drag-and-drop blocks, resize, align/distribute | **Not found in the active editor.** Layout choice and flip exist; free block manipulation does not. |
| Layers, grouping, locking | **Not found.** |
| Image placement/cropping | **Partial, useful foundation.** Upload, stock search/import, crop, pan, zoom, 90° rotation, mirror, brightness/contrast/saturation, alt/caption/license data exist. Active page images are stored as URLs in structured JSON rather than uniformly as asset IDs. |
| Drawing and stylus input | **Not found.** No pressure, tilt, stylus, or coalesced-pointer implementation. Ordinary pointer dragging is used for image cropping. **Physical stylus compatibility: Not tested; no real compatible hardware was available.** |
| Undo/redo and history | **Partial.** Browser `execCommand` undo/redo exists inside block editing; chapter snapshots exist, but full structured design state is not reliably versioned. |
| Collaboration | **Not found.** No presence, shared editing, operational transforms, CRDTs, or realtime transport. |
| Templates and reusable assets | **Partial.** Visual templates, guided stages, custom guided templates, and asset library exist but are split across live and dormant experiences. |

---

## 5. Content structure, saving, and versioning

| Feature | Implementation | Current behaviour / risk | Required modification |
|---|---|---|---|
| Chapter/page model | `chapters.content_html`, `structured_data_json`, `layout_id`; `structuredData.pages[]` | Live. A chapter owns one or more pages; page one mirrors chapter title/subtitle/HTML. Other pages carry their own title/subtitle/HTML/structured data. | Preserve IDs and first-page Index behaviour. Introduce an explicit versioned document schema with lossless adapters from current root/page data. |
| Structured category fields | Recipes, articles, story spreads, informational units, photo captions | Live in JSON. Some legacy fields (`ingredients`, `steps`, `dataTable`, `diagramNodes`, etc.) coexist with newer HTML fields. | Inventory every key and write one-way, additive migrations with validation reports. Never discard unknown/legacy keys. |
| HTML synchronization | `server/db.js`, `TemplateStructurePageRenderer.buildSavePatch`, `src/utils/chapterPages.js` | Saves derive/search word counts and export HTML from selected structured fields. Server structured-data updates use shallow merging. | Make canonical block serialization and derived HTML a shared, tested contract. Use deliberate deep merge/replace semantics for arrays and nested pages/blocks. |
| Sanitization | Client `src/utils/richText.js`; server `sanitizeRichHtmlServer` in `server/db.js` | Limited tags and inline CSS. Links, tables, figures, footnotes, SVG, and MathML are not supported by the active rich-text schema. | Use one shared allowlist/schema specification with independent client/server conformance fixtures. Prefer semantic elements and constrained attributes over arbitrary HTML/CSS. |
| Autosave | Active renderer (650 ms), writing-view serialization, cover (1,100 ms), introduction explicit/debounced paths | Useful but distributed across components. Failures in some paths are logged rather than surfaced consistently. | Centralize dirty state, retries, error visibility, save ordering, and navigation flushes. |
| Versions | `chapter_versions`, chapter version/restore routes | Live API. Snapshots/restoration primarily cover title/HTML/word count, not the complete page/layout/block design state. | Version the complete versioned document plus style/asset references. Test restore after reopen and export; preserve current snapshots through migration. |
| Asset usage/cleanup | `server/routes/assetRoutes.js` | Usage detection searches chapter `content_html`; active structured JSON image URLs are not reliably included. Cleanup can therefore misclassify assets. | **Fix before enhancing cleanup.** Traverse all page/block/cover references and prefer stable asset IDs. Make deletion/cleanup a reviewed operation with usage report and backup. |

---

## 6. AI, guidance, privacy, and security

| Feature | Implementation / dependencies | Current behaviour | Required modification |
|---|---|---|---|
| Gemini and fallback providers | `server/aiProviders.js`, `server/routes/aiRoutes.js` | Live server adapters for Gemini, Groq, and OpenAI; model discovery, token usage, timeouts, quota detection, fallback order, and output word trimming. External provider calls were mocked in automated tests, not verified against real accounts. | Preserve Gemini and provider settings. Add narrowly scoped suggestion endpoints/schemas only where needed; no automatic book-wide generation or rewriting. |
| Field-aware AI | `src/data/aiPromptCatalog.js`, `BlockTextEditor.jsx` | **Live.** Prompts include book/chapter/page/template/field context and word budgets. Result is shown before “Use this instead”, “Add after my text”, or dismiss. | Retain explicit inspection/approval. Add before/after comparison, target block/range, and a visible record of exactly what context will be sent. Applying “append” must still respect the final limit. |
| Editorial assistant | `/api/ai/assist`, dormant `LivingTemplatePanel.jsx` | Mostly deterministic local editorial rules/templates. It reads project/chapter/notes on the server. `/api/ai/status` discusses other environment keys, not the full configured-provider state, so its privacy wording can be misleading. | Reuse useful local checks, but correct capability/privacy disclosures and sanitize any suggested HTML before rendering/insertion. Do not describe deterministic output as cloud AI. |
| Context minimization | `buildAiFieldPrompt`, `/api/ai/assist` | Field prompts are bounded but include substantial project/chapter context and up to 14 chapter summaries. `/assist` can load all chapter HTML and all notes, although many actions use only part. | Introduce per-action context budgets and server-side selection of only necessary fields/passages. Default to local processing; require explicit action before any unpublished text leaves the server. |
| Credential protection | `server/aiCredentialCrypto.js`, AI/image provider routes | AES-256-GCM encryption with random IV; local persistent key or `AI_CREDENTIAL_ENCRYPTION_KEY`; only key suffix/status returned. Image downloads validate provider hosts, redirects, MIME, and size. | Preserve. Add secret-redaction tests, key rotation/recovery tests, authorization tests for every new endpoint, and strict output/schema validation for AI responses. |
| Guidance | `server/guidanceEngine.js`, template routes, dormant `LivingTemplatePanel.jsx` | Stage purposes, questions, approaches, examples, completion criteria, next-step suggestions, and optional scaffolds exist. Current guidance analysis primarily reads root chapter HTML. | Reconnect selectively as an optional inspector panel. Extend analysis to all pages/blocks; scaffolds remain explicit author-approved insertions. |
| Image providers | `server/imageProviders.js`, asset routes, `StockImageSearchModal.jsx` | Live Pexels/Pixabay search and import with creator/source/license metadata. No generative-image provider was found. | Reuse existing stock workflow. Do not add a paid image-generation API without a separate justified decision. Images are inserted only after selection/crop confirmation. |

---

## 7. Assets, notes, review, import, and publishing

| Feature | Implementation | Current behaviour / gap | Required modification |
|---|---|---|---|
| Asset library | Asset routes; live page/cover pickers; dormant `AssetsView.jsx` | Upload, base64 storage, captions, alt text, attribution, source/license, alignment/width, stock import, delete/cleanup. Full management UI is not reachable in the current app. | Reconnect a streamlined library inspector. Normalize references to asset IDs plus rendition/crop metadata; preserve existing data URLs during migration. |
| Notes/research | Note routes; dormant `ResearchNotesView.jsx` | Concepts, outlines, characters, worldbuilding, research, quotations, questions, discarded ideas; conversion/append to chapter preserves original note. | Reuse endpoints and note model in an optional planning panel. Do not send the whole notebook to AI by default. |
| Outline | Chapter routes; dormant `OutlineView.jsx` | Create/rename/status/synopsis/target/reorder/duplicate/delete chapters. | Reconcile with the live Index rather than maintaining two competing chapter managers. |
| Metadata/front and back matter | Project metadata routes; dormant `MetadataMatterView.jsx` | ISBN, copyright, language, description, keywords, contributors, dedication, epigraph, foreword, preface, acknowledgements, afterword, appendices, bibliography, further reading, author bio. Exports consume these fields. | Reconnect before expanding publishing claims. Add semantic rich text where needed and verify every section in every format. |
| Manuscript review | `server/reviewEngine.js`, publishing routes; dormant `ReviewQualityView.jsx` | Checks metadata, titles, empty chapters, placeholders, heading hierarchy, blank paragraphs, asset references, licensing/alt text, and gutter. Root `content_html` is the main chapter-analysis input. | Extend to every page/block and new semantic constructs. Findings must link to exact page/block and never auto-fix content. |
| Publishing specifications | `calculatePublishingSpecs` in `server/exportEngine.js` | Estimates trim, page count, spine/cover dimensions, paper factor, bleed, and KDP/Kobo checklist items. | Label estimates as estimates. Validate against current platform documentation at implementation time; do not treat the checklist as platform certification. |
| Import | `server/importEngine.js`, publishing routes, Mammoth | DOCX/Markdown/TXT/paste import; H1 splitting; headings, emphasis, lists, quotes, and some links. Markdown link HTML is subsequently constrained by sanitization. No Smart Publisher JSON round-trip yet. | Add versioned JSON export/import with schema validation, asset manifest, and conflict report. Improve DOCX semantics only with round-trip fixtures; retain existing imports. |
| DOCX export | `docx` package in `server/exportEngine.js` | Real DOCX with title/copyright/contents, internal chapter links, headings, inline emphasis/colour/alignment, images/captions/alt text, margins, headers, and page numbers. Images are collected ahead of text rather than maintained at exact page-slot positions; list handling is simplified. | Build from canonical blocks with format-specific renderers. Add real lists/tables/figures/notes/links and verify positioning and styles in Word/LibreOffice. |
| PDF export | `pdfkit` in `server/exportEngine.js` | Real paginated PDF, trim/margins, template colours/borders, text styling, images, chapter destinations, Index links, and page numbers. Built-in Times fonts; React layout is not reproduced exactly. | Define supported fixed-layout features and fallbacks. Add preflight for overflow, fonts, image resolution, bleed, and actual visual inspection. |
| EPUB export | `jszip` in `server/exportEngine.js` | Real EPUB 3 archive with package metadata, cover, nav/NCX, linked Index, XHTML sections, CSS, images, captions, and alt text. Lists become bullet paragraphs; complex layouts linearize. | Preserve reflowable fallback and semantic XHTML. Add EPUBCheck and reader testing; do not claim fixed-layout fidelity from the current generator. |
| JSON backup | Publishing routes | Current project/chapter data can be downloaded as JSON. | Specify a versioned, documented Smart Publisher document exchange format distinct from an opaque database dump. |

---

## 8. Baseline verification and regression assessment

### Checks actually run in Phase 0

| Check | Result | Evidence / limitation |
|---|---|---|
| Automated test suite, `npm test` | **Passed** | **20/20 files, 92/92 tests**, Vitest 3.2.7; repeated during Phase 0. Node emitted experimental SQLite warnings. |
| Production build, `npm run build` | **Passed** | Vite 6.4.6 transformed 2,277 modules. JS bundle about 558.47 kB (160.18 kB gzip), CSS 68.37 kB; chunk-size warning only. |
| Development server | **Passed** | Existing preview responds HTTP 200 on port 3000; earlier `/api/health` returned `ok`. |
| Repository state | **Passed** | No application source changes were made during inspection; branch remained clean before report files were added. |
| Real Gemini/provider generation | **Not tested** | Provider tests use mocks. No external account, quota, model behaviour, or billing was verified. |
| Real Pexels/Pixabay search/import | **Not tested** | Provider HTTP behaviour is mocked; trusted-host and ownership tests passed. |
| Browser interaction/accessibility | **Not tested** | No browser automation runtime or physical device run was performed in this audit. Current component tests use server-rendered static markup; they do not execute browser events or effects and are not a substitute for browser/accessibility testing. |
| DOCX/PDF/EPUB visual inspection | **Requires manual verification** | Automated tests inspect ZIP/XML, markers, byte signatures, and selected content; they do not establish visual fidelity, pagination, or reader compatibility. |
| EPUBCheck / platform upload | **Not tested** | No EPUBCheck or KDP/Kobo/Apple upload validation was run. |
| Physical stylus/tablet | **Not tested** | No compatible hardware or pressure-sensitive implementation was available. No compatibility claim is made. |
| Screen reader, keyboard-only, zoom/reflow, contrast | **Requires manual verification** | Some labels, roles, focus styles, touch targets, and reduced-motion CSS exist, but no complete audit was performed. |

### What the 92 tests cover well

- API acceptance flow: registration/login, project/chapter CRUD, reorder/skip, notes/assets, metadata/review, DOCX/PDF/EPUB generation, import, account deletion, template switching, and multi-user project isolation.
- Page helpers: legacy first-page migration, page append/delete, non-first-page title separation, and unsaved preview patches.
- All 48 reachable visual templates × five layouts are exercised through server-rendered static-markup tests; text blocks have Edit controls and read-only pages omit editor chrome. These tests do not execute browser events or effects.
- Rich-text sanitization, selected formatting persistence, word budgets/trimming, AI prompt field coverage, and provider adapter behaviour with mocked HTTP.
- Image crop geometry, stock-provider host validation/import authorization, cover/introduction persistence, and selected export contents.

### Material regression gaps to close before/during implementation

1. **No active-workspace end-to-end browser test** covers typing → save → reload → reopen → preview → download for every new format.
2. **Dormant views have no direct component tests** and are not imported by `App.jsx`; API coverage must not be reported as UI coverage.
3. **Version tests do not prove complete structured page/layout restoration.**
4. **Review/guidance/word-count tests do not consistently traverse nested pages and structured fields.**
5. **Asset cleanup does not have a regression fixture for images referenced only from structured JSON or cover configuration.**
6. **Export assertions are mostly structural.** They do not compare block order/position, table semantics, notes, links, font embedding, overflow, or final rendered pages.
7. **No concurrency/conflict tests** cover two tabs, stale autosaves, offline recovery, or navigation during an in-flight save.
8. **No migration fixture corpus** preserves a representative book from every category, legacy field shape, and custom template.
9. **No accessibility audit** covers focus trapping/return in all modals, visible focus, names/roles, table headers, alt text, keyboard operation, 200–400% zoom, or screen readers.
10. **No real hardware, stylus, printer, e-reader, or assistive-technology verification.**

### Required regression gate for later phases

Every later phase must report **Passed / Failed / Not tested / Requires manual verification** separately. A phase is not complete while a required check is Failed or unrun. At minimum: retain all 92 existing tests; add schema/migration fixtures; active editor integration tests; save/reopen/export round-trips; authorization/privacy tests; keyboard/accessibility checks; and manual exported-file review. New stylus claims require real compatible hardware and a recorded device/browser matrix.
