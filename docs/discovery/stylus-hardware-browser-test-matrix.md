# Stylus real-hardware and browser test matrix

- **Date prepared:** 2026-12-18
- **Branch:** `arena/a2e36910-my-book-publisher`
- **Status:** Plan only — **no execution has occurred**. Rows are marked Not tested or Requires manual verification as applicable. No drawing prototype exists yet.
- **Feasibility and approval gates:** [Stylus discovery report](./stylus-feasibility.md)

This matrix becomes executable only after the author approves drawing requirements and an isolated prototype exists. It must be run on physical hardware; jsdom, synthetic pointer events, browser device emulation, and unit tests are supporting evidence, not substitutes.

## 1. Result rules

Use exactly one result per row:

- **Passed:** the stated procedure and pass criterion were executed on the recorded physical setup, and evidence is linked.
- **Failed:** the procedure ran and did not meet the criterion. Link the defect and do not average it away with other passes.
- **Not tested:** the procedure has not run, the build changed, or the evidence is incomplete.
- **Requires manual verification:** a human must inspect visual, reading, print, or assistive-technology behavior.
- **N/A — unsupported capability:** allowed only for an optional capability that the recorded hardware genuinely does not expose, or that requirements explicitly excluded. N/A is not a pass and must not be used for a required capability.

A browser/devtools report that an API exists does not prove that a pen supplies useful pressure, tilt, coalesced samples, or palm rejection. Record observed values and behavior.

### Release rule

Do not publish a blanket “stylus compatible” claim. Release only the exact tested device/OS/browser/capability combinations. Any unintended mark, lost manuscript data, cross-user exposure, unsafe markup, or silent stroke corruption is a release blocker. Failure of pressure or tilt blocks release only when that capability is required; otherwise record the approved fixed-width fallback.

## 2. Required run identity

Copy this block into every evidence report. Do not leave values as “latest” or “TBD” in a completed run.

```text
Run ID:
Date/time and tester:
Application commit:
Prototype/build identifier:
Device manufacturer and exact model:
Device hardware revision:
OS name, version, and build:
Browser name, exact version, and engine:
Pen manufacturer and exact model:
Pen firmware/driver and connection method:
Touchscreen digitizer details, if exposed by the manufacturer:
Display size, resolution, orientation, and browser zoom:
Input mode (automatic / pen-only / touch drawing / mouse):
Physical keyboard and assistive technology, where applicable:
Evidence directory and raw logs:
Deviations from this plan:
```

Store evidence outside Git under `data/stylus-validation/<run-id>/`. Include raw event logs, screenshots or screen recordings where permitted, exported files, exact test fixture ID, and a signed summary. Do not commit personal manuscripts, account tokens, or large media. Use synthetic content only.

## 3. Candidate physical setup matrix

These are **candidate targets, not tested devices**. Substitute an available equivalent only before execution and record the exact substitution. Pressure/tilt support must be established from the actual pen/digitizer and observed events, not inferred from the product family.

| Setup ID | Priority | Candidate physical setup | Browsers to exercise | Required capabilities | Actual setup / result |
|---|---|---|---|---|---|
| HW-WIN-PEN | P0 | Windows 11 touch laptop or tablet with an active pen; a Surface Pro/Slim Pen combination is one candidate | Current stable Chrome and Edge; Firefox if targeted | Pen stroke, capture/cancel, palm behavior, save/reopen; pressure/tilt only if exposed and approved | **Not tested** |
| HW-WIN-WACOM | P1 | Windows 10/11 computer with a Wacom Intuos Pro or equivalent pressure-sensitive tablet | Chrome and Firefox; Edge if targeted | Pressure variation, tilt if supported, coalesced sampling, mouse/keyboard coexistence | **Not tested** |
| HW-IPAD | P0 | iPadOS tablet with Apple Pencil; exact iPad/Pencil generation recorded | Safari; Chrome if targeted | Pen/touch arbitration, orientation, Safari save/reopen, VoiceOver | **Not tested** |
| HW-ANDROID | P0 | Android tablet with an active stylus; a Galaxy Tab S/S Pen combination is one candidate | Chrome; Samsung Internet if targeted | Pen/touch arbitration, orientation, Chrome save/reopen, TalkBack if targeted | **Not tested** |
| HW-MAC-TABLET | P1 | macOS computer with a supported external pen tablet | Safari and Chrome; Firefox if targeted | External-tablet pressure/tilt, pointer capture, VoiceOver | **Not tested** |
| HW-TOUCH-ONLY | P0 negative control | Physical touch-only laptop/tablet with no pen | One primary browser per OS | No phantom pen capability; approved touch behavior; no accidental drawing/scroll conflict | **Not tested** |
| HW-KEYBOARD | P0 alternative | Physical desktop/laptop with mouse and keyboard, no pen | Chrome plus Firefox or Safari according to OS target | Mouse fallback if approved, complete keyboard editing path, visible focus, text alternative | **Not tested** |

### Minimum evidence set before any broad claim

At minimum, complete one Windows active-pen setup, one iPadOS active-pen setup, one Android active-pen setup, the touch-only negative control, and the keyboard/mouse alternative. Add Wacom/macOS rows when those are launch targets or when pressure/tilt claims depend on them. If a target is unavailable, its rows remain **Not tested** and the claim excludes it.

## 4. Synthetic fixture and preconditions

Create a disposable test book through the public UI/API; never use a private manuscript.

### Fixture contents

- Two non-skipped chapters and one skipped chapter, each with unique visible markers.
- One approved drawing region containing at least three strokes: a slow curve, a fast zigzag, and a crossing stroke.
- A second drawing with known geometry for resize/orientation comparison.
- Short alt text and a longer description containing a unique marker such as `DRAWING-ALT-7F3A`.
- If approved, separate light/medium/heavy pressure strokes and left/right tilt strokes.
- A large boundary fixture at the approved stroke/point/payload limits and one fixture just beyond each limit.
- Malicious fixtures containing scripts, event attributes, external URLs, invalid numbers, excessive points, duplicate IDs, and arbitrary SVG/HTML.

### Preconditions

1. Record the approved requirements and pass thresholds before testing. In particular, decide whether pressure, tilt, touch drawing, automatic palm rejection, and native vector publication are required.
2. Finalize chapters/book through the same public completion routes used by the UI before final export tests. Verify that drafting fixtures still receive `409` where expected.
3. Start with a clean profile and a second unrelated user account for ownership tests.
4. Enable device touch and pen input; disconnect unrelated input devices where practical.
5. Record browser/OS versions and disable no browser security feature to make a test pass.
6. Save the original fixture and a hash/count of its strokes and points for round-trip comparison.
7. Run the existing automated suite before hardware testing and again after any fix. A green suite does not change a hardware row to Passed.

## 5. Physical input and browser cases

All rows below begin **Not tested**. “Observe” means save the raw event evidence as well as the visible result.

| ID | Procedure | Pass criterion | Evidence to capture | Result / evidence link |
|---|---|---|---|---|
| IN-01 | Draw a slow curve with the pen at normal writing distance and angle. | One continuous intended stroke; correct location; no page scroll, zoom, selection, or duplicate stroke. Observe `pointerType`. | Video, event log, screenshot, pointer ID/type sequence | **Not tested** |
| IN-02 | Draw light, medium, and heavy strokes without changing tool settings. | If pressure is required and supported, width responds monotonically to measured pressure and fixed-width fallback is not silently substituted. If unsupported/excluded, mark N/A with evidence. | Raw pressure values, stroke widths, video, pen/digitizer identity | **Not tested** |
| IN-03 | Draw with several approved tilt angles in both axes. | If tilt is required and supported, appearance follows the approved mapping and raw tilt is retained. Otherwise record N/A or approved fallback. | Raw `tiltX`/`tiltY`, images, mapping version | **Not tested** |
| IN-04 | Draw fast zigzags and long curves at normal and fast writing speeds. | No visible gaps, unexpected straight-line jumps, or reordered segments. Record whether `getCoalescedEvents` exists and whether its samples were used; exercise the fallback separately. | Event/coalesced counts, video, frame log | **Not tested** |
| IN-05 | Rest the palm on the screen before pen contact, during drawing, and after pen lift; repeat left- and right-handed. | No palm-created stroke or page gesture. Identify whether OS, browser, app arbitration, or explicit pen-only mode produced the result. | Video, all pointer IDs/types, mode, OS/pen settings | **Not tested** |
| IN-06 | Touch the screen with a second finger while a pen stroke is active; then try two pens if available. | The active stroke is not corrupted, jumped, duplicated, or merged with another pointer. Additional-input policy matches the approved design. | Event log and video | **Not tested** |
| IN-07 | In each approved touch mode, attempt one-finger draw/pan and two-finger scroll/zoom inside and outside the drawing surface. | Only the explicit drawing mode creates touch strokes; page scrolling remains available outside it; behavior matches instructions. | Mode, gesture video, event log | **Not tested** |
| IN-08 | Begin a stroke, move outside the canvas, release outside; re-enter before release in a second run. | Pointer capture produces the approved continuous/clipped result; release always ends the stroke; no stuck “drawing” state. | Video and pointer/capture log | **Not tested** |
| IN-09 | Trigger `pointercancel`/lost capture using an OS gesture where possible; also blur the window, lock/unlock the device, and background/restore the browser. | No corrupted or phantom stroke. The app finishes or discards according to a disclosed rule and announces recovery state. | Event log, before/after fixture, video | **Not tested** |
| IN-10 | Use pen hover, barrel button, and eraser only if approved. | No unexpected mark or browser action; unsupported controls are absent or clearly disabled. | Raw button/pressure data and video; otherwise N/A rationale | **Not tested** |
| IN-11 | Rotate the device and resize/zoom the browser at 100%, 200%, and 400%; save, reopen, and export at each step. | Strokes retain their intended relative geometry; controls remain reachable; no unintended crop or stretched stroke. Any canvas-specific scrolling is documented. | Screenshots at each size, geometry comparison, exports | **Not tested** |
| IN-12 | Draw at the approved maximum complexity and just beyond it; repeat save/reopen/export. | Accepted work is complete and responsive against approved time/memory budgets; excess input is rejected or limited with a clear message, never silently truncated. | Point/byte counts, timings, memory profile, error text | **Not tested** |
| IN-13 | Use a mouse and keyboard without a pen. | Approved mouse fallback works; every editing action and text alternative is keyboard reachable with visible focus and logical focus return. | Keyboard video, focus order, accessible-name log | **Not tested** |
| IN-14 | Use the touch-only negative control and inspect emitted pointer types. | No pen-only claim or pen-only failure; approved touch fallback works or is clearly unavailable without damaging existing page gestures. | Device identity, event log, video | **Not tested** |

## 6. Persistence, security, and regression cases

| ID | Procedure | Pass criterion | Evidence to capture | Result / evidence link |
|---|---|---|---|---|
| DB-01 | Save, reload, reopen, and compare the vector fixture. | Drawing identity, order, geometry, approved raw pressure/tilt, alt text, and description round-trip exactly or under a disclosed simplification version. No duplicate strokes. | Before/after JSON, hashes/counts, harness output | **Not tested** |
| DB-02 | Create a snapshot, change the drawing, restore the snapshot, and export both states. | Restore returns the intended vector state and references without resurrecting deleted unrelated content. | Snapshot IDs, before/after files | **Not tested** |
| DB-03 | Simulate offline recovery, reload, and navigation during an in-flight save. | No silent loss or duplication; recovery/conflict state is visible and the author can review before overwrite. | Network log, recovery payload, screenshots | **Not tested** |
| DB-04 | Open the same chapter in two tabs, make different drawing edits, and save both. | `expectedVersion`/revision handling prevents silent overwrite; the newer draft remains recoverable. | Both responses, conflict message, recovered fixture | **Not tested** |
| DB-05 | Attempt to read/update/export another user’s project and drawing assets. | Existing authorization boundaries hold; no vector data, rendition, or metadata leaks. | Status codes and response bodies with tokens redacted | **Not tested** |
| DB-06 | Back up and restore a book containing vectors and derived renditions. | The approved vector/rendition representation survives; missing references are reported rather than silently replaced. | Backup schema validation and restore comparison | **Not tested** |
| DB-07 | Delete unused/used assets and renditions in the approved workflow. | Reference traversal protects used content and cleanup does not delete another user’s or another chapter’s asset. | Asset-reference report and API results | **Not tested** |
| SEC-01 | Submit every malicious and out-of-range fixture through client and direct server API paths. | Server-side validation rejects unsafe/invalid data without saving; no script, external request, arbitrary SVG/HTML, prototype-key pollution, or unbounded allocation occurs. | Request/response pairs and sanitized stored JSON | **Not tested** |
| SEC-02 | Inspect generated SVG/canvas/rendition code and network requests with a drawing containing external-looking text. | Only validated generated markup and approved same-origin/asset URLs are used; manuscript text cannot create active content or tracking requests. | CSP/network log and generated markup | **Not tested** |
| REG-01 | Run all existing unit/integration/template/export tests after integration. | All prior tests pass, including the existing template/layout matrix and completion gates; new failures are fixed rather than reclassified. | Exact test command, summary, log path | **Not tested** |
| REG-02 | Production build and bundle review. | Build succeeds; new dependency/bundle cost is recorded and approved; no non-functional drawing controls appear in production. | Build log, bundle report, dependency/license rationale | **Not tested** |

## 7. Accessibility and non-pen alternative cases

These require human observation. Automated accessibility scans may supplement but cannot replace them.

| ID | Procedure | Pass criterion | Evidence to capture | Result / evidence link |
|---|---|---|---|---|
| A11Y-01 | Complete drawing editing using keyboard only: open, choose approved tools, undo/redo, select/delete, clear, describe, cancel, save, and close. | Every action has an approved keyboard path or a documented equivalent; focus is visible, contained in dialogs, and returned to the invoking control. | Keyboard-only video and focus-order notes | **Requires manual verification** |
| A11Y-02 | With NVDA + Chrome/Firefox/Edge on Windows, inspect names, roles, values, instructions, errors, and save/conflict announcements. | All controls and states are understandable; no unlabeled canvas-only workflow or unexpected focus move. | Speech viewer/transcript and browser versions | **Requires manual verification** |
| A11Y-03 | With VoiceOver + Safari on macOS and/or iPadOS, repeat the core workflow and inspect the drawing alternative. | Controls, alt text, long description, and status messages are exposed as approved; touch exploration does not create accidental strokes. | Recording/transcript and exact OS/browser versions | **Requires manual verification** |
| A11Y-04 | With TalkBack + Chrome on a targeted Android device, repeat core navigation and drawing alternative review. | Equivalent labels/state/description behavior; no accidental drawing during exploration. | Recording/transcript and exact versions | **Requires manual verification** |
| A11Y-05 | Test 200%/400% zoom, text resizing, reflow, orientation, reduced motion, and forced-colors/high-contrast mode where targeted. | Controls and alternatives remain readable/operable; information is not conveyed by color or pressure alone; only the drawing surface may require two-dimensional navigation. | Screenshots/video and settings | **Requires manual verification** |
| A11Y-06 | Ask a non-pen user to convey the fixture’s meaning using the approved structured text/diagram alternative. | The information and authoring workflow are usable without freehand input; the result has equivalent publication alternative text. | Task notes, resulting content, issues | **Requires manual verification** |
| A11Y-07 | Inspect contrast and target size for every new control and non-color tool/state indicator. | Approved accessibility criteria are met in every targeted theme/mode; pressure/tilt is never the sole status indicator. | Measurements and screenshots | **Requires manual verification** |

## 8. Export and publication cases

Run these on the exact build used for input testing. Structural archive checks are necessary but do not establish visual fidelity or accessibility.

| ID | Procedure | Pass criterion | Evidence to capture | Result / evidence link |
|---|---|---|---|---|
| EXP-01 | Download JSON backup, validate it, restore/import it, and compare vectors. | Approved vector data and alternatives round-trip; invalid/unsupported content is reported. Successful JSON downloads are not mistaken for errors. | JSON schema report, client result, comparison | **Not tested** |
| EXP-02 | Export a completed chapter to DOCX; inspect in the author’s actual Word target and LibreOffice where available. | Only the selected chapter appears; drawing position/resolution/alt text/caption match the approved fallback; no clipping or missing image. | DOCX XML inspection plus manual application checklist/screenshots | **Requires manual verification** |
| EXP-03 | Export the full book to DOCX with completed and skipped chapters. | Completion gate holds; skipped content is absent; all included drawings and alternatives survive. | Route responses, XML and manual inspection | **Requires manual verification** |
| EXP-04 | Export chapter and full-book PDF; inspect at actual trim size and at high zoom; print if printing is a target. | Correct scope, readable resolution, margins/pagination, and approved alternative. Do not claim tags/reading order unless separately inspected. | PDF structural report, page images, print record, tag/reading-order report if claimed | **Requires manual verification** |
| EXP-05 | Export chapter EPUB and inspect archive/navigation plus at least two targeted readers. | Only the selected chapter and approved resources are present; no whole-book cover/index/back-links leak into the chapter file; image alternative is available. | ZIP/XHTML report and reader checklists | **Requires manual verification** |
| EXP-06 | Run EPUBCheck on full-book and chapter EPUBs; test text resizing and navigation in at least two readers/e-readers if targeted. | No new validation errors; approved reading experience and alternatives work. Record reader/version and every warning. | EPUBCheck version/output and reader evidence | **Requires manual verification** |
| EXP-07 | Attempt final exports while the book/chapter is drafting, with unfinished required chapters, and with all chapters skipped. | Existing `409 CHAPTER_NOT_COMPLETED` / `409 BOOK_NOT_COMPLETED` behavior holds; no file is produced. JSON project backup remains available only under the approved backup policy. | Route status/body and download-client result | **Not tested** |
| EXP-08 | Export maximum-size and malformed/legacy drawing fixtures. | Valid boundary work is complete; invalid data produces a clear preflight error rather than a truncated/corrupt file or unbounded resource use. | Timings, memory, output integrity, error text | **Not tested** |
| EXP-09 | Compare screen preview, JSON vectors, DOCX, PDF, and EPUB for the same fixture. | Every difference is an approved, disclosed format fallback; no format is labelled “preserved” merely because a file downloads. | Side-by-side manual checklist and capability matrix | **Requires manual verification** |

## 9. Execution summary to complete after a real run

| Capability / target | Passed | Failed | Not tested | Requires manual verification | N/A with rationale | Release decision |
|---|---:|---:|---:|---:|---:|---|
| Basic pen stroke and capture | 0 | 0 | All | 0 | 0 | **No claim** |
| Pressure | 0 | 0 | All | 0 | 0 | **No claim** |
| Tilt | 0 | 0 | All | 0 | 0 | **No claim** |
| Coalesced input / fallback | 0 | 0 | All | 0 | 0 | **No claim** |
| Palm rejection / pen-only mode | 0 | 0 | All | 0 | 0 | **No claim** |
| Touch and multi-pointer behavior | 0 | 0 | All | 0 | 0 | **No claim** |
| Keyboard and non-pen alternative | 0 | 0 | 0 | All | 0 | **No claim** |
| Screen readers / zoom / reflow | 0 | 0 | 0 | All | 0 | **No claim** |
| Vector save/recovery/backup | 0 | 0 | All | 0 | 0 | **No claim** |
| Export structural/round-trip checks | 0 | 0 | All | 0 | 0 | **No claim** |
| Export visual/reader inspection | 0 | 0 | 0 | All | 0 | **No claim** |
| Security/ownership/regressions | 0 | 0 | All | 0 | 0 | **No claim** |

The zeros above describe this unexecuted plan, not test results. Replace them only from linked run evidence. Any changed application commit invalidates affected rows until rerun.

## 10. Current disposition

- **Physical stylus/tablet:** Not tested.
- **Pressure/tilt/coalesced events/palm rejection:** Not tested; no implementation exists to exercise.
- **Real browser drawing interaction:** Not tested; no drawing UI exists.
- **Screen reader, keyboard-only, zoom/reflow, and contrast for drawing:** Requires manual verification after implementation; not run.
- **Drawing export structural checks:** Not tested; no drawing artifacts exist.
- **Drawing export visual/reader inspection, EPUBCheck, tagged PDF, printers, e-readers, and platform uploads:** Requires manual verification after implementation; not run.
- **Handwriting recognition accuracy, privacy, provider availability, and cost:** Not tested and not approved.

No row in this document may be cited as evidence of current stylus compatibility.
