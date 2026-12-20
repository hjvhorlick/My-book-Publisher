# Stylus handwriting real-hardware and browser test matrix

- **Date prepared:** 2026-12-18
- **Branch:** `arena/631d17e7-my-book-publisher`
- **Status:** Listed synthetic Chromium smoke tests executed. Physical hardware, Firefox/Safari, representative personal handwriting, and memory-budget rows remain **Not tested**.
- **Decision/evidence record:** [Local-recognition feasibility and verification](./stylus-feasibility.md)

This matrix covers the existing handwriting-to-text canvas. It does not claim a persisted vector-drawing feature or drawing-export support. jsdom, synthetic pointer input, font fixtures, and browser device emulation are supporting evidence, not substitutes for personal handwriting or physical hardware.

## 1. Result rules

Use exactly one primary result per row:

- **Passed:** the stated procedure and narrow pass criterion ran on the recorded setup and evidence is linked.
- **Failed:** the procedure ran and did not meet its criterion. Record the defect; do not average it away.
- **Not tested:** the procedure has not run, the build changed, or evidence is incomplete.
- **Requires manual verification:** a person must inspect visual, reading, input, or assistive-technology behavior.
- **N/A — unsupported capability:** only for an optional capability genuinely absent or explicitly excluded. N/A is not a pass.

A browser reporting an API does not prove useful pen pressure, tilt, coalesced samples, or palm rejection. Record observed values and behavior. Any changed application build invalidates affected rows until rerun.

### Release rule

Do not publish a blanket “stylus compatible,” “accurate handwriting,” “memory safe,” or “fully offline app” claim. Release only exact tested device/OS/browser/capability combinations. Unintended marks, lost manuscript data, cross-user exposure, unsafe markup, silent stroke corruption, or a silent cloud fallback is a release blocker.

## 2. Completed synthetic run identity

```text
Run ID: local-ocr-chromium-20261218
Date/time and tester: 2026-12-18; Arena agent; synthetic automated run
Application commit: working tree on arena/631d17e7-my-book-publisher, based on bda331b751d7ec10bc3d26ef7c0f3fe605e40b9b; changes uncommitted
Prototype/build identifier: dist/assets/index-DZiAPNr8.js; cache book-publisher-offline-2304cf4a864d5a4118f4
Device manufacturer and exact model: Linux x86_64 sandbox; no physical device model
Device hardware revision: N/A — sandbox
OS name, version, and build: Debian GNU/Linux 12 (bookworm); kernel 6.1.158+; Node 22.22.3
Browser name, exact version, and engine: HeadlessChrome/158.0.8127.0; Chromium
Pen manufacturer and exact model: None
Pen firmware/driver and connection method: None
Touchscreen digitizer details: None
Display size, resolution, orientation, and browser zoom: 1440×1000 for UI/offline; 1200×800 for direct fixtures; landscape; default zoom
Input mode: Puppeteer mouse pointer and direct synthetic canvas images; no physical pen/touch
Physical keyboard and assistive technology: Not used
Evidence directory and raw logs: data/stylus-validation/local-ocr-chromium-20261218/
Deviations from this plan: offline-reload OCR used a test-only bundled transport; direct fixture tests bypassed the authenticated editor; service-worker precache completed before offline testing
```

Store future evidence outside Git under `data/stylus-validation/<run-id>/`. Include raw logs, expected/raw transcriptions, screenshots where permitted, exact fixture IDs, and a signed summary. Do not commit personal manuscripts, account tokens, or large media. Use author-approved synthetic or non-sensitive content only.

## 3. Automated and Chromium coverage

| ID | Procedure and narrow pass criterion | Result | Evidence / limitation |
|---|---|---|---|
| REG-01 | Run the complete project Vitest suite, excluding `.arena` scratch files with other runners. | **Passed** | **54 files, 264 tests**; `npm test -- --reporter=dot`. Non-fatal experimental `node:sqlite` warnings remain. |
| REG-02 | Produce a fresh production build and record bundle cost. | **Passed** | `build.log`; 2,302 modules, 3.92 s; main JS 701.01 kB / gzip 202.05 kB; existing large-chunk warning. |
| OCR-01 | Draw synthetic CAT in the production canvas; default mode must show editable preview and Insert must insert it. | **Passed** | `production-stylus.log`; preview CAT, no alert, Insert succeeded. Synthetic mouse input only. |
| OCR-02 | Opt into Auto-type and repeat a confident synthetic recognition. | **Passed** | `production-stylus.log`; CAT inserted with proofread notice. |
| OCR-03 | Mock a low-confidence result with Auto-type enabled; it must remain editable and must not auto-insert. Edit before manual Insert. | **Passed** | `tests/stylusHandwritingPad.test.jsx`; policy test with mocked OCR, not a real-model accuracy case. |
| OCR-04 | After precache, disable networking before first recognition in an already loaded editor. | **Passed** | `offline-stylus.log`; synthetic CAT returned with no alert. |
| OCR-05 | Reload offline and exercise the local transport from the cached shell. | **Passed** | Transport only: `offline-stylus.log`; test-only bundle returned CAT. See AUTH-01 for the unauthenticated UI limitation. |
| OCR-06 | Audit production worker/model/ORT requests. | **Passed** | 28 requests in the UI run; `CROSS_ORIGIN_REQUESTS []`; no `/api/ai/recognize-handwriting`. |
| OCR-07 | Attempt an actual embedded upstream Paddle default-model fetch inside the worker; it must fail without a network request, while inline local bytes and the official handler still work. | **Passed** | `worker-guard.log`; `paddle-model-ecology.bj.bcebos.com` blocked; inline status 200; handler attached. |
| OCR-08 | Recognize three synthetic font renderings of `Hello local writer`. | **Passed** | `synthetic-fixtures.log`; Caveat, Patrick Hand, Homemade Apple all exact. Not personal handwriting. |
| OCR-09 | Recognize three separated synthetic Caveat lines and reuse one worker for five further recognitions. | **Passed** | `segmentation-memory.log`; three boxes/exact combined text; five exact single-line results; no page errors or cross-origin requests. |
| ACC-01 | Measure raw and corrected accuracy on representative personal handwriting, including punctuation and multiple lines. | **Not tested** | Author sample and expected transcriptions required. Font fixtures do not satisfy this row. |
| ACC-02 | Observe real-model uncertain/illegible input and verify low-confidence review behavior on each target browser. | **Not tested** | Mocked policy coverage in OCR-03 is not a substitute. |
| MEM-01 | Meet an approved page/worker memory and latency budget during a sustained target-hardware soak. | **Not tested** | No approved budget or comprehensive worker telemetry. Coarse identical heap values in OCR-09 do not prove absence of leaks. |
| BR-01 | Chromium synthetic smoke cases above. | **Passed** | Exact version and narrow limitations recorded in section 2. |
| BR-02 | Current stable Firefox: canvas, worker/WASM, review/Insert, Auto-type policy, offline reuse. | **Not tested** | No Firefox executable was available. |
| BR-03 | Current stable Safari on macOS/iPadOS: same core workflow and offline reuse. | **Not tested** | No Safari executable or Apple hardware was available. |
| AUTH-01 | Reload into a fully authenticated editor offline and complete recognition/Insert without a server. | **Not tested** | Observed offline reload returned cached sign-in; `/api/auth/me` and `/api/auth/config` failed. Current server auth does not establish this capability. |

## 4. Candidate physical setup matrix

These are **candidate targets, not tested devices**. Record exact substitutions before execution. Pressure/tilt support must come from observed events, not product-family assumptions.

| Setup ID | Priority | Candidate physical setup | Browsers to exercise | Required capabilities | Actual setup / result |
|---|---|---|---|---|---|
| HW-WIN-PEN | P0 | Windows 11 touch laptop/tablet with active pen; Surface Pro/Slim Pen is one candidate | Current Chrome and Edge; Firefox if targeted | Pen stroke, capture/cancel, palm behavior, review/Insert, save/reopen; pressure/tilt only if claimed | **Not tested** |
| HW-WIN-WACOM | P1 | Windows 10/11 with Wacom Intuos Pro or equivalent | Chrome and Firefox; Edge if targeted | Pressure variation, tilt if claimed, coalesced sampling, mouse/keyboard coexistence | **Not tested** |
| HW-IPAD | P0 | iPadOS tablet with Apple Pencil; record exact generations | Safari; Chrome if targeted | Pen/touch arbitration, orientation, review/Insert, offline reuse, VoiceOver | **Not tested** |
| HW-ANDROID | P0 | Android tablet with active stylus; Galaxy Tab S/S Pen is one candidate | Chrome; Samsung Internet if targeted | Pen/touch arbitration, orientation, review/Insert, offline reuse, TalkBack if targeted | **Not tested** |
| HW-MAC-TABLET | P1 | macOS computer with supported external pen tablet | Safari and Chrome; Firefox if targeted | External-tablet pressure/tilt if claimed, pointer capture, VoiceOver | **Not tested** |
| HW-TOUCH-ONLY | P0 negative control | Physical touch-only laptop/tablet with no pen | One primary browser per OS | No phantom pen claim; approved touch behavior; no accidental drawing/scroll conflict | **Not tested** |
| HW-KEYBOARD | P0 alternative | Physical desktop/laptop with mouse and keyboard, no pen | Chrome plus Firefox or Safari according to target | Mouse fallback, complete keyboard editing path, visible focus, text alternative | **Not tested** |

## 5. Physical input and accessibility cases

All rows begin **Not tested** unless explicitly marked manual. “Observe” means retain raw event evidence as well as the visible result.

| ID | Procedure | Pass criterion | Result / evidence |
|---|---|---|---|
| IN-01 | Draw slow curves and normal words with a physical pen. | Continuous intended strokes at the correct location; no page scroll, zoom, selection, or duplicate stroke; record `pointerType`. | **Not tested** |
| IN-02 | Draw light/medium/heavy strokes and approved tilt angles only if those capabilities are claimed. | Width/appearance follows measured input and the disclosed mapping; otherwise record approved fixed-width fallback or N/A with evidence. | **Not tested** |
| IN-03 | Draw fast zigzags and long curves; inspect coalesced events and fallback separately. | No gaps, jumps, or reordered segments; record raw/coalesced counts. | **Not tested** |
| IN-04 | Rest palm before/during/after pen contact; repeat left- and right-handed and with Pen only mode. | No palm-created stroke or page gesture; identify OS/browser/app arbitration. | **Not tested** |
| IN-05 | Add a second finger during pen input; test approved one-finger and two-finger touch gestures. | Active stroke is not corrupted; additional-input policy and scrolling match instructions. | **Not tested** |
| IN-06 | Move outside canvas before release; trigger pointer cancel, blur, lock/unlock, and background/restore. | Capture/release is deterministic; no stuck drawing state, phantom stroke, or silent manuscript loss. | **Not tested** |
| IN-07 | Rotate and resize/zoom at 100%, 200%, and 400%; repeat review/Insert. | Controls remain reachable; canvas geometry and recognized text are not unintentionally cropped or stretched. | **Not tested** |
| IN-08 | Exercise approved maximum writing complexity and a sustained recognition soak. | Approved responsiveness/memory budget is met; excess input is limited clearly, never silently truncated. | **Not tested** |
| IN-09 | Complete open, draw or mouse alternative, undo, clear, review, edit, Insert, Discard, and Close using keyboard only. | Every action has an approved keyboard path, visible focus, logical focus return, and an accessible text alternative. | **Requires manual verification** |
| IN-10 | Use the touch-only negative control and inspect emitted pointer types. | No pen-only claim/failure; approved touch fallback works without damaging page gestures. | **Not tested** |
| A11Y-01 | Inspect names, roles, values, instructions, errors, and status announcements with targeted NVDA/VoiceOver/TalkBack combinations. | Controls and review state are understandable; touch exploration does not create accidental strokes. | **Requires manual verification** |
| A11Y-02 | Inspect contrast, target size, reduced motion, forced colors/high contrast, reflow, and text resizing in targeted themes. | Approved accessibility criteria are met; color/pressure is not the sole status indicator. | **Requires manual verification** |

## 6. Personal-handwriting accuracy procedure

Use author-approved, non-sensitive content and record expected text before recognition. Do not upload the sample to an external service; the test itself must remain local.

1. Capture single words and a short sentence with known capitalization and punctuation.
2. Include apostrophes, hyphens, digits, and punctuation chosen by the author.
3. Capture two or three separated lines, then closely spaced lines; record detected box count and reading order.
4. Repeat with small/large writing and fast/slow strokes on the physical target.
5. Include uncertain or illegible input; verify that optional Auto-type does not insert it automatically.
6. Save raw OCR, confidence, expected text, edited preview, final inserted text, device/pen, OS, and browser.
7. Report raw exact-match accuracy separately from corrected/inserted accuracy. List every failure; do not replace this procedure with synthetic font fixtures.

**Current result: Not tested.**

## 7. Current disposition

- **Synthetic Chromium canvas/review/Insert/Auto-type:** Passed only for the exact cases and build in section 3.
- **Offline OCR after precache:** Passed in a loaded editor and through the reloaded test transport; full offline authenticated workflow remains Not tested.
- **Representative personal handwriting and real-model uncertainty:** Not tested.
- **Firefox/Safari:** Not tested; no executables available.
- **Physical stylus/tablet, pressure, tilt, coalesced input, palm rejection, and multi-pointer behavior:** Not tested.
- **Memory/leak budget:** Not validated; the five-run reuse smoke is not a memory certification.
- **Screen reader, keyboard-only, zoom/reflow, and contrast:** Requires manual verification.
- **Commercial redistribution/training-data license review:** Open; see the provenance notice’s explicit review boundary.

No row in this document may be cited as evidence of universal stylus compatibility, representative handwriting accuracy, cross-browser support, memory safety, or a complete offline authenticated workflow.
