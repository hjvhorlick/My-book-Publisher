# Scenering Book Publisher

A full-stack writing and publishing app built with React, Vite, Express, and SQLite. Authors choose a book category and visual template, plan a chapter Index, write in per-page editors, and export a manuscript.

## Current workflow

1. **Start** — choose one of six categories: Photo Book, Cookbook, Magazine, Children’s Picture Book, How-To & Guide, or Story / Memoir / Chapter Book.
2. **Style** — choose from eight visual templates in the selected category. The style is applied automatically; page layout choices do not require manual typesetting.
3. **Index** — plan 5, 10, 20, or 30 chapter entries. The chapter title entered on the first writing page supplies its Index label.
4. **Pages** — each chapter contains one or more pages. Next Page adds a page to the current chapter; Delete Page keeps at least one page and preserves the chapter. The designed page itself stays clean: every text block shows the author's words exactly as they will print, with one small **Edit** button (including a tiny fit counter, e.g. `18/36`). All tools live inside the editor that the button opens.
5. **Introduction page** — beside Chapter pages, the writing studio offers a full-page Introduction editor for the author's words of expression, dedications, and opening notes. The page uses the chosen template's palette, heading treatment, and border, supports the same rich-text toolbar and Write with AI, and is saved on the project. Exports place it first among the front sections (before Dedication/Epigraph), in DOCX, PDF, and EPUB.
6. **Book cover** — also beside Chapter pages, the cover designer composes the cover: a background image (upload, asset library, free sample artwork, or stock photos, with a dim slider) plus word art of the book name. Word art defaults to outline-only letters — no background behind them, just a narrow border around each letter — with controls for border colour and width and an optional solid-fill mode. Editable sections cover the short wording from the author and the author's name, and an optional author photo is a yes/no choice. The cover preview follows the book's template theme and trim size and appears in the Export preview's Front Cover reader; cover settings persist as sibling keys in `coverConfig`.
7. **Export** — preview the front cover, Introduction, and Chapter Index, then download the manuscript as DOCX, PDF, EPUB 3, or a JSON archive.

## Writing and AI

### One editor per block, sized to its space

Every text area in every template has a recorded **slot rule** (`src/data/slotRules.js`): the kind of writing it holds, how many lines the design gives it, its ideal word range, and its hard maximum. The rules were audited across all 48 templates and five page structures (text blocks use 1–13 lines; image frames use eleven recorded frame sizes) and are the single source of truth shared by the editor, the AI prompts, the stock-photo search, and the image cropper.

Pressing a block's **Edit** button opens a professional document editor with a grouped toolbar (undo/redo, paragraph styles where they make sense, bold/italic/underline/strikethrough, lists, alignment, text colour, clear formatting) over a clean paper surface. A live **fit metre** shows how full the space is; long pastes are shortened to the remaining budget; **Trim to fit** repairs over-limit text; and the editor will not place more words on the page than the block's space holds. Changes are applied only on **Done** (or discarded with Cancel/Esc), then autosaved.

### Local stylus handwriting — no AI key

- Open a block editor and choose **Stylus Write**. The existing canvas accepts stylus or mouse input; pause briefly or choose **Convert now**. **Pen only** is an optional touch-filtering mode, not a tested hardware palm-rejection guarantee.
- Handwriting recognition runs entirely in the browser with **PP-OCRv6 Small**, the pinned PaddleOCR.js worker, and single-threaded ONNX Runtime Web WASM. The canvas image and manuscript context are not uploaded, no AI-provider key is used, and the former cloud handwriting route has been removed. There is no native-API, CDN, Hugging Face, or cloud fallback. Other AI writing features are unchanged.
- **Editable review is the default.** Edit the preview and choose **Insert**. Optional **Auto-type** inserts only results with confidence at least `0.8`; uncertain results remain editable for review. Confidence is a heuristic, not a guarantee that the words are correct.
- The first secure production visit downloads and atomically precaches the **54.94 MB (52.39 MiB)** same-origin worker/model/runtime pack for offline reuse. Development deliberately does not register a service worker. Offline OCR does not make account authentication or server APIs offline: an offline reload can return the cached shell/sign-in screen when `/api/auth/*` is unavailable.
- The official Small model cards report handwritten-English detection **87.1%** and recognition **61.1%**; those are model-card benchmarks, not this app’s accuracy score. Synthetic Chromium fixtures passed, but representative personal handwriting, Safari/Firefox, memory limits, and physical stylus behavior still require validation. See the [decision record](docs/discovery/stylus-feasibility.md) and [verification matrix](docs/discovery/stylus-hardware-browser-test-matrix.md).
- `npm run handwriting:assets` deterministically rebuilds `public/handwriting/` and fails on pinned-version, model-hash, worker-hash, archive, or notice mismatches. It runs automatically before development and production builds. Sources, hashes, embedded-dependency audit, licenses, and the commercial-redistribution review boundary are recorded in [the provenance notice](licenses/HANDWRITING-PROVENANCE.md) and `public/handwriting/provenance.json`.

### AI that writes to fit

- Inside the editor, **Write with AI** prepares a field-specific prompt using book, chapter outline and guidance, page, category, selected template, current-field context — and the block's ideal word range, so drafts fill the space instead of overflowing it. **Improve my wording**, **Make it fit**, and **Fix spelling & grammar** revise the current text under the same limit. The server also trims generated output to the block maximum. Authors always review a suggestion before using it.
- Configure Gemini from the header: get a key through Google AI Studio, paste it into the settings window, optionally discover available models, save, then run the connection test. Gemini is the recommended setup path; the default model is `gemini-3.8-flash`. OpenAI defaults to `gpt-6.1-terra`, and startup migrates the retired `gpt-5-mini` model IDs without changing the saved key.
- Keys are encrypted at rest and never returned to the browser. **Key saved** means stored, not connection-tested. Auto tries the saved providers and reports every failure; choosing a specific provider sends the request only to that provider. Demo startup seeds an environment Gemini key only when no saved Gemini row exists and never overwrites an author's saved credentials. Usage totals reflect provider-reported token counts. Model availability, quotas, pricing, and rate limits depend on the provider account and can change; the app does not promise a free quota or estimate costs.
- The Gemini connection test makes a real provider request when used. Automated tests mock provider responses; they do not verify a live key or provider availability.

## Stock image search

- Add a Pexels key, a Pixabay key, or both from the header’s **API keys** settings. The keys are encrypted at rest with the same server-side credential encryption used for AI providers; they are never sent to browser code or returned by the settings API.
- Use **Stock photos** on a page image slot to search either provider or both. The search is told the frame's shape (a portrait frame searches for portrait photos) and results are badged by how well they fit. Choosing a result downloads it into the current book’s asset library, then opens the built-in image editor. The saved asset includes the provider source page, creator credit, alt text, and a stock-provider license review marker.

## Image editing

- Every photo frame has a rule on record: aspect ratio, orientation, recommended print size, and minimum usable resolution. Uploads, stock downloads, and **Edit image** on an existing photo all open the frame-fitting editor: drag to centre the picture in a crop window locked to the frame's shape, zoom, turn by 90° steps, mirror, and adjust brightness, contrast, and colour strength. The saved photo is exported at the frame's recommended print size, with a warning when a source picture is small for its frame.

## Clean published pages

- Editor chrome never reaches the reader. The Step 5 preview and all downloads render the book only: the author's words, the placed images with their captions, page numbers, and Index links to each chapter. Builder labels (layout names, editing footers, word counters, production notes such as illustration briefs) are excluded everywhere.
- **DOCX** — clickable Contents entries linked to chapter Bookmarks, centred page-number footer (`PAGE` field), embedded page photos with captions.
- **PDF** — Index with internal `GoTo` links to named chapter destinations (and a back-to-Index link per chapter), printed page numbers, embedded page photos. Damaged PNGs are validated and skipped rather than failing the export.
- **EPUB 3** — navigation document plus a clickable in-book Index linking to chapter anchors, chapter photos embedded with captions and alt text. (Reflowable e-books have no fixed page numbers by format design; reading systems number locations themselves.)
- **JSON** is a project/metadata archive, not a complete disaster-recovery backup: it does not include asset binaries or chapter version history. Back up the SQLite database and local asset backups separately.
- The app does not claim that a live provider key or network connection has been verified until you run its test. Automated tests mock Pexels and Pixabay responses; this restricted sandbox cannot reach those provider hosts.

## Development

### Requirements

- Node.js 22 or newer (the server uses `node:sqlite`)

### Run locally

```bash
npm install
npm run dev         # explicit local demo mode; seeds/uses the demo identity
npm run dev:private # no demo seed or anonymous demo-user fallback
```

The server listens on port `3000` by default. Set `PORT` to use another port. Production `npm start` also disables demo mode. Use a separate `DB_PATH` for private work rather than mixing real books with the demo library.

### Build and tests

```bash
npm test
npm run build
npm run phase1:fixtures
npm run phase1:measure   # includes a fresh build
```

The [Phase 1 baseline](docs/phase-1/README.md) records its 119-test result, migration receipt, reference measurements, compatibility limits, and manual verification checklist. The [Phase 2 verification report](docs/phase-2/README.md) records the canonical-model/save work and its current automated evidence. Phase 2 is implemented on this working branch; its report explicitly separates automated checks from browser and external-tool verification that has not been performed.

Tests cover the six category prompt profiles, the slot-rule registry for every field and frame, fit enforcement and crop geometry, the Edit-button page workflow, clean previews, clean exports (embedded photos, linked Indexes, page numbers, excluded production notes), legacy-page migration and preservation, nested chapter pages, the Introduction page and book-cover design persistence, encrypted AI and image-provider routes, mocked Pexels/Pixabay search and asset import metadata, all 48 visual templates, and all five page structures per template. Local-handwriting tests cover the worker transport, same-origin policy, review/Auto-type behavior, model archives and hashes, license notices, and offline-worker generation. Vitest excludes `.arena/` scratch harnesses; real-browser evidence and its limitations are recorded separately in the stylus verification matrix.

## Credential and database configuration

- `DB_PATH` — SQLite database location (default: `./data/publisher.db`).
- `AI_CREDENTIAL_ENCRYPTION_KEY` — stable, high-entropy key for production AI and image-provider credential encryption. Configure and back it up securely before storing production API keys.
- `AI_CREDENTIAL_KEY_FILE` — optional path for the local development encryption-key file.
- `PORT` — HTTP port (default: `3000`).
- `FOLIO_QUILL_DEMO_MODE` — set exactly to `true` only for an intentional local demo. Any other value disables demo fallback/seeding.
- `ASSET_BACKUP_DIR` — optional asset-backup location (default: `./data/backups/`). Back up this directory and the SQLite database together; generated backups/artifacts are excluded from Git.

Gemini keys are available from [Google AI Studio](https://aistudio.google.com/app/apikey). Review the provider’s current [model](https://ai.google.dev/gemini-api/docs/models) and [pricing](https://ai.google.dev/gemini-api/docs/pricing) details before use.
