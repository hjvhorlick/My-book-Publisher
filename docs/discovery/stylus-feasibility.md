# Stylus handwriting: local-recognition decision and verification record

- **Date:** 2026-12-18
- **Branch:** `arena/631d17e7-my-book-publisher`
- **Base:** `bda331b751d7ec10bc3d26ef7c0f3fe605e40b9b`; implementation is in the working tree
- **Status:** Local implementation and listed Chromium smoke tests are complete. Representative personal handwriting, other browsers, physical pens, memory limits, and the documented license-review boundary remain open.
- **Companion plan:** [Real hardware/browser test matrix](./stylus-hardware-browser-test-matrix.md)

This supersedes the earlier discovery-only statements that no stylus implementation existed. It concerns the existing **handwriting-to-text pad**, not a new persisted vector-drawing or drawing-export feature.

## 1. Decisions applied

| Decision | Approved direction | Implementation disposition |
|---|---|---|
| Runtime/privacy constraint (`local-no-cloud`) | Entirely on-device; zero external runtime requests; offline-capable; no OCR credentials, native handwriting service, CDN, Hugging Face, or cloud fallback; preserve the existing canvas and avoid a full-screen keyboard. | **Implemented for the tested Chromium path.** Assets are same-origin and the worker has an external-fetch guard. No silent fallback is used. |
| Accuracy tradeoff (`small-with-review`) | Use PP-OCRv6 Small, make editable review the default, keep Auto-type optional, document accuracy limits, and test the author’s handwriting afterward. | **Implemented; personal-handwriting validation remains Not tested.** Auto-type requires confidence ≥ 0.8; uncertain output stays in the editable preview. |
| Other AI writing | Leave unrelated writing-generation features unchanged. | **Retained.** Only handwriting OCR routing/helpers/settings were removed. |
| General stylus/drawing claims | Do not infer vector persistence, drawing export, pressure/tilt support, palm rejection, or device compatibility from OCR smoke tests. | **No broad claim.** Physical rows remain Not tested. |

## 2. Current implementation

- `src/components/StylusHandwritingPad.jsx` preserves pointer/canvas editing, undo, clear, pressure-derived stroke width, coalesced-input use where exposed, and optional pen-only filtering. It renders a cropped canvas directly instead of sending a PNG data URL to a server.
- `src/services/localHandwritingRecognition.js` starts `handwriting/paddleocr-worker.js` as a same-origin module worker, supplies explicit local detector/recognizer archives and ORT WASM paths, serializes `ImageBitmap` requests, normalizes nonblank confidence scores, and disposes the worker. A non-same-origin default asset base is rejected.
- The official PaddleOCR.js **0.4.2** worker is served directly rather than rebundled by Vite. It retains dormant upstream default-model URL strings, but the app supplies explicit local archives and `scripts/handwriting-worker-guard.js` rejects every non-data, cross-origin fetch; inline local bytes remain available to the runtime. The negative test targets an actual embedded Paddle default URL.
- Detection defaults use min-side **64**, max-side **4000**, and box threshold **0.6**. Recognition runs in ONNX Runtime Web **1.24.3**, WASM, one thread.
- Review is the default. **Insert** inserts the edited preview. Optional **Auto-type** bypasses the preview only for confidence ≥ **0.8**; low-confidence text remains visible and editable even when Auto-type is enabled. Stale results are invalidated by clear, undo, new strokes, and close.
- `server/routes/aiRoutes.js` and `server/aiProviders.js` no longer expose handwriting OCR. Manuscript context and AI-provider settings are not passed to the recognizer. Other AI generation remains intact.
- A secure production build registers a service worker that atomically precaches the app shell and **54,939,686 bytes (54.94 MB / 52.39 MiB)** of runtime OCR assets. Development does not register it. The first online visit is therefore required before offline OCR reuse.

Offline OCR is not offline account authentication. `/api/auth/me` and `/api/auth/config` still require the server; an offline reload returned the cached shell/sign-in screen in the test. The offline-reload OCR assertion used a test-only bundled transport, not an authenticated editor.

## 3. Executed evidence

Run identity: **HeadlessChrome/158.0.8127.0**, Linux sandbox, synthetic mouse/canvas input, no physical pen. Build: `dist/assets/index-DZiAPNr8.js`; service-worker cache `book-publisher-offline-2304cf4a864d5a4118f4`. Raw logs and fixtures are under `data/stylus-validation/local-ocr-chromium-20261218/` (excluded from Git).

| Check | Result | Evidence and limit |
|---|---|---|
| Full automated suite | **Passed — 54 files, 264 tests** | `npm test -- --reporter=dot`; includes transport, review policy, asset hashes/notices, and existing regressions. Experimental `node:sqlite` warnings are non-fatal. |
| Production build | **Passed — 2,302 modules, 3.92 s** | `build.log`; main JS 701.01 kB (gzip 202.05 kB), CSS 72.26 kB. Existing large-chunk warning remains. |
| Production canvas workflow | **Passed for synthetic CAT** | `production-stylus.log`; editable review, Insert, and opt-in Auto-type worked. 28 requests, `CROSS_ORIGIN_REQUESTS []`; no cloud OCR endpoint. |
| Offline loaded editor | **Passed for synthetic CAT after precache** | `offline-stylus.log`; networking was disabled before recognition. |
| Offline reload transport | **Limited pass** | Cached shell was controlled and test-only local transport returned CAT. Auth APIs failed offline and the UI showed sign-in; this is not a complete offline authenticated workflow. |
| Synthetic font fixtures | **Passed — 3/3 exact** | Caveat, Patrick Hand, and Homemade Apple each returned `Hello local writer`; `synthetic-fixtures.log`. These are font renderings, not representative personal handwriting. |
| External-request negative test | **Passed** | `worker-guard.log`; an actual embedded `paddle-model-ecology.bj.bcebos.com` default-model URL was rejected, emitted no request to that host, inline data remained readable, and the official handler was attached. |
| Synthetic segmentation/reuse | **Passed for the stated fixture** | `segmentation-memory.log`; three Caveat lines produced three boxes and the exact combined phrase; five reused-worker recognitions passed with no page errors or cross-origin requests. |
| Memory/leak budget | **Not validated** | Available heap telemetry reported coarse identical values and does not measure the worker comprehensively. The reuse smoke is not a memory-leak certification. |
| Representative personal handwriting | **Not tested** | Requires the author’s chosen non-sensitive samples and expected transcriptions. |
| Firefox, Safari, physical stylus/tablet | **Not tested** | Only Chromium was available in the sandbox; no physical input hardware was available. |

## 4. Accuracy interpretation and required personal test

The official PP-OCRv6 Small model cards report handwritten-English **detection 87.1%** and **recognition 61.1%**. These are upstream model-card metrics, not a benchmark of this application. High confidence can still be wrong; the `0.8` threshold is a review aid, not an accuracy guarantee.

For the personal-handwriting gate, use author-approved, non-sensitive words rather than a private manuscript. Record the expected text, raw OCR, confidence, corrections, device/pen, OS, and browser for:

1. single words and a short sentence;
2. capitalization, apostrophes, hyphens, digits, and punctuation;
3. two or three separated lines and closely spaced lines;
4. small/large writing and fast/slow strokes;
5. uncertain or illegible input, verifying that Auto-type does not insert it automatically.

Report raw exact-match accuracy separately from accuracy after the author edits the preview. Do not average away failed cases or substitute the synthetic font results.

## 5. Asset provenance and review boundary

`public/handwriting/provenance.json` pins official Paddle model revisions, ONNX/YAML hashes, the original worker and source map, ORT files, deterministic model archives, embedded dependencies, and every shipped notice. The builder verifies OpenCV, Clipper, and ORT source-map content byte-for-byte; it identifies the worker’s embedded js-yaml as **4.1.1**, separately from the app’s newer install. Arcships’ license/notice and Clipper’s otherwise-minified attribution headers are included.

See [licenses/HANDWRITING-PROVENANCE.md](../../licenses/HANDWRITING-PROVENANCE.md). These records are not a legal opinion or completed commercial-redistribution/training-data clearance; that review remains explicit rather than being inferred from npm tags.

## 6. Remaining release gates

1. Run and record representative personal-handwriting accuracy and correction workflow.
2. Run current Chrome/Edge plus targeted Firefox/Safari versions; record exact versions and failures.
3. Run physical pen/touch/keyboard matrix rows, including capture/cancel, coalesced input, pressure/tilt only where claimed, pen-only behavior, and palm/multi-pointer arbitration.
4. Establish an approved memory/performance budget and measure both page and worker on target hardware.
5. Complete the documented redistribution/license review before commercial distribution.
6. If a fully offline authenticated editor is required, design and test that separately; current server auth behavior does not provide it.

Until those gates are satisfied, claim only the exact synthetic Chromium cases above—not universal handwriting accuracy, stylus compatibility, memory safety, cross-browser support, or a complete offline authenticated workflow.
