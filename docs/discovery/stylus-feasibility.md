# Stylus and drawing discovery: feasibility and decision gate

- **Date:** 2026-12-18
- **Branch:** `arena/a2e36910-my-book-publisher`
- **Status:** Discovery report only. **No Pointer Events drawing prototype or production stylus implementation has been approved or created.**
- **Companion plan:** [Real hardware/browser test matrix](./stylus-hardware-browser-test-matrix.md)

## 1. Decision summary

| Decision | Current disposition | Reason |
|---|---|---|
| Repository discovery | **Go — completed for this increment** | Active input, persistence, block registry, sanitization, and export paths were inspected. |
| Requirements approval | **Pending — required next** | The author must choose the drawing purpose, required input capabilities, export fallbacks, and accessibility alternative. |
| Isolated Pointer Events prototype | **No-go until requirements are approved** | The existing implementation plan explicitly requires this separate approval gate. |
| Production drawing/stylus feature | **No-go** | There is no drawing schema, editor, renderer, export path, or validation suite. |
| Pressure/tilt support claim | **Not tested; no claim** | No pen-specific code or real pen hardware test exists. |
| Palm-rejection claim | **Not tested; no claim** | Pointer Events alone does not establish reliable palm rejection on a device/browser combination. |
| Handwriting-to-text | **Out of scope unless separately approved** | Drawing input is not handwriting recognition; recognition adds accuracy, provider, privacy, and cost questions. |
| Device/browser compatibility claim | **No-go** | Every physical-device row in the companion matrix is **Not tested**. |

**Recommendation:** if the author wants drawing, approve a small, constrained **vector drawing/annotation block** spike before considering a freeform page canvas. Store editable strokes as validated data, derive a raster publication fallback, and require a meaningful text alternative. Do not start with a whiteboard dependency, arbitrary SVG authoring, or handwriting recognition.

## 2. What is actually in the repository

These are code-inspection facts, not device-capability claims.

| Area | Observed implementation | Consequence for stylus work |
|---|---|---|
| Active pointer input | `src/components/ImageCropEditor.jsx` handles pointer down/move/up/cancel for image panning and calls `setPointerCapture`. Its viewport uses `touch-none` and also supports arrow-key positioning. | This is crop dragging, not drawing. It provides no stroke model or handwriting behavior. |
| Pen-specific input | Repository searches found no `pointerType`, `pressure`, `tiltX`, `tiltY`, or `getCoalescedEvents` handling in application code. | Pressure, tilt, pen/touch arbitration, and high-frequency pen sampling are unimplemented. |
| Drawing surface | Canvas use is for cropping/resizing images. `CoverArtwork.jsx` uses CSS text stroke; `AssetsView.jsx` contains a static SVG placeholder. | None is an editable freehand drawing surface. |
| Semantic blocks | `shared/blockRegistry.mjs` registers headings, paragraphs, lists, quotes, figures, tables, callouts, scene breaks, notes, diagrams, and production notes, but no drawing block. The diagram descriptor is not an active screen/inspector/export implementation. | A drawing feature needs an explicit schema, inspector, screen renderer, capability notices, and tests. |
| Unknown blocks | `validateBlock` preserves unknown future block types with a warning rather than claiming support. | Merely placing stroke JSON in a chapter does not make it render or export safely. |
| Persistence | Chapters have `structured_data_json` and `canonical_data_json`; snapshots have `design_json`. Assets have their own rows and `data_url` payloads. | Vector ownership, atomic chapter saves, snapshot restore, backup/restore, quotas, and asset-reference cleanup must be designed and tested. |
| HTML safety | `shared/richText.mjs` removes `svg` and `math` from rich/semantic HTML sanitization paths. | Raw author-supplied SVG must not be inserted into manuscript HTML as a shortcut. |
| Publication | Existing engines produce DOCX, PDF, EPUB, and JSON. They have image/figure paths but no stroke renderer. | Publication fallback and vector round-trip behavior are new work, not existing stylus support. |
| Final-export policy | The current branch gates final DOCX/PDF/EPUB exports on completion and supports completed-chapter-scoped files. Skipped chapters are omitted from full-book collection. | Any future drawing export must pass through these same route gates and scope rules. |

This stylus discovery changed no application source.

## 3. Requirements that need an explicit author decision

The recommendations below are **proposed defaults, not approvals**. “Required” means required before the corresponding implementation can be called complete.

| ID | Question | Recommended discovery baseline | Decision status |
|---|---|---|---|
| S-01 | Is the purpose annotation, illustration, diagrams, or handwritten manuscript drafting? | Start with a constrained drawing/annotation block inside an approved page region; do not replace structured manuscript editing with an unrestricted canvas. | **Pending author approval** |
| S-02 | Which input methods are required? | Pen and mouse for the first spike; touch drawing only behind an explicit mode. Keyboard-accessible controls and a non-drawing authoring alternative are required. | **Pending author approval** |
| S-03 | Must drawings remain editable after save? | Yes. Store ordered vector strokes in the canonical document; a flattened image alone is not sufficient for the editable baseline. | **Pending author approval** |
| S-04 | Is pressure-sensitive width required? | Optional enhancement. Capture and display it only where available, with a fixed-width fallback. Do not promise equal behavior across pens. | **Pending author approval** |
| S-05 | Is tilt-sensitive shading required? | Defer unless a concrete authoring use case justifies it. If approved, store raw tilt separately from the derived appearance. | **Pending author approval** |
| S-06 | Must a resting palm be ignored while the pen draws? | Required whenever pen and touch can coexist. Provide an explicit pen-only mode as a fallback; verify any automatic arbitration on each target device/browser. | **Pending author approval** |
| S-07 | Is smooth high-frequency input required? | Yes for a usable drawing spike. Use coalesced events when available, with a standards-based event fallback; measure rather than assume smoothness. | **Pending author approval** |
| S-08 | Which publication formats must include the drawing? | JSON must round-trip vectors. DOCX/PDF/EPUB should use a reviewed high-resolution PNG fallback with alternative text unless native vector support is separately approved. | **Pending author approval** |
| S-09 | What is the accessible alternative? | Require alt text plus a longer text description where needed, labelled controls, keyboard operation for editing actions, and a structured text/diagram alternative for authors who cannot use a pen. | **Required if drawing is approved; exact UX pending** |
| S-10 | Should handwriting become editable text? | No in the baseline. Recognition needs a separate accuracy, language, provider, privacy, retention, and cost spike. | **Not approved** |
| S-11 | What save/recovery behavior is required? | Atomic saves, revision conflicts, snapshots, reload recovery, backup/restore, ownership checks, and payload limits are required. | **Required if drawing is approved** |
| S-12 | Are undo, redo, erase, and stroke selection required? | At minimum undo/redo, delete, and clear with confirmation for the spike; eraser and pressure/tilt tools are separate tool decisions. | **Pending author approval** |
| S-13 | May stroke simplification discard input? | Only under an approved, disclosed budget. Preserve raw points or record the simplification version and tolerance; never silently degrade a saved drawing. | **Pending author approval** |

### Questions to resolve before a prototype

1. What author task is impossible with the existing text, figure, table, and diagram fallbacks?
2. Is the drawing decorative, informative, or manuscript content? That changes the alternative-text and export requirements.
3. Which exact devices and browsers are launch targets? A successful test on one pen does not establish general compatibility.
4. Are pressure and tilt authoring requirements or optional enhancements?
5. Is automatic palm rejection required, or is an explicit pen-only mode acceptable?
6. What maximum strokes, points, file size, and save time are acceptable on the target hardware?
7. Must DOCX/PDF/EPUB remain editable as vectors, or is a flattened image with a text alternative acceptable?
8. Who supplies and pays for handwriting recognition, if requested, and what manuscript data may leave the device?

## 4. Feasible storage direction

### Recommended: versioned vector data plus derived publication renditions

Use a new validated canonical block type rather than embedding arbitrary markup. An **illustrative, unimplemented** contract could have this logical shape:

```json
{
  "type": "drawing",
  "props": {
    "schemaVersion": 1,
    "canvas": { "aspectRatio": 1.5 },
    "alt": "Short meaningful description",
    "textAlternative": "Longer explanation of the information conveyed",
    "strokes": [
      {
        "id": "stable-stroke-id",
        "color": "#173F5F",
        "width": 0.004,
        "points": [
          { "x": 0.10, "y": 0.20, "pressure": 0.35, "tiltX": 12, "tiltY": -8 },
          { "x": 0.14, "y": 0.24, "pressure": 0.55, "tiltX": 15, "tiltY": -5 }
        ]
      }
    ]
  }
}
```

This example is a design input, not an accepted schema. A production contract must define:

- normalized coordinate bounds and aspect-ratio rules;
- stable drawing/stroke/point identity and ordering;
- allowed colors, widths, opacity, tools, and finite numeric ranges;
- optional pressure/tilt semantics and behavior when values are absent or constant;
- maximum strokes, points, coordinates, JSON bytes, and rendition dimensions;
- schema versioning and migration from malformed or legacy payloads;
- canonical/legacy compatibility snapshots and fingerprint behavior;
- asset references for derived PNGs, including backup/restore and deletion safety;
- server-side validation independent of browser validation;
- explicit rejection of scripts, event handlers, external references, and arbitrary SVG/HTML.

Normalized points make resize/orientation testing possible, but they do not by themselves guarantee correct rendering. Stroke-width scaling, non-uniform aspect ratios, cropping, and export resolution need golden fixtures.

### Alternatives not recommended for the baseline

| Option | Assessment |
|---|---|
| Raster-only canvas/data URL | Reject as the editable baseline: strokes cannot be individually revised, payloads can grow quickly, and meaningful vector round-trips are lost. A raster rendition is still useful for publication. |
| Raw SVG stored in rich HTML | Reject: current sanitization removes SVG, and arbitrary author markup expands the security and export-compatibility surface. Generate SVG only from validated data if a later spike needs it. |
| Full whiteboard/editor framework | Defer. No dependency is justified until the constrained spike demonstrates requirements that the existing React/canonical architecture cannot meet. Record license, bundle, security, maintenance, and cost evidence before selection. |
| Handwriting recognition in the drawing spike | Separate it. Pointer Events captures geometry; it does not supply recognized words or reading order. |

## 5. Rendering and export feasibility

| Surface | Feasible direction after approval | Current status / limitation |
|---|---|---|
| Active editor | Render validated strokes from one shared model; handle pointer capture, cancellation, coalesced input, and explicit pen/touch modes. | **Not implemented.** Crop dragging is not reusable stroke logic. |
| Read-only preview | Use the same validated model and a readable text alternative; do not maintain a second divergent drawing interpretation. | **Not implemented.** |
| JSON backup/restore | Preserve versioned vector data and references; validate on import and verify exact or explicitly versioned simplified round-trips. | **Not implemented for drawings.** Existing JSON backup handling is not drawing validation. |
| DOCX | Derive a high-resolution PNG and use the existing figure/asset path with alt text and caption/description. Native editable vector strokes would be a separate capability. | **Not implemented or visually verified for drawings.** |
| PDF | Place a sufficient-resolution rendition within the approved page region and inspect actual trim-size output. Tagged-PDF/reading-order claims need separate validation. | **Not implemented or visually verified for drawings.** |
| EPUB | Use a supported raster image with alt text and a readable nearby/long description; validate the archive and reading experience. Native SVG needs a separate compatibility decision and fallback. | **Not implemented; no EPUBCheck or reader test for drawings.** |
| Chapter-scoped export | Include only the selected completed chapter and its drawings; do not leak cover, index, front/back matter, or other chapters. | Existing chapter-scope tests cover text fixtures, **not drawings**. |
| Full-book export | Preserve completion gates and omit skipped chapters; reject an all-skipped book. | Existing gates cover current fixtures, **not drawing payloads**. |

A flattened publication file is not an editable vector round-trip. Reports must state which representation each format preserves. Visual fidelity, alt-text exposure, pagination, and reader behavior require manual artifact inspection even after structural tests pass.

## 6. Input and accessibility design constraints for the approved spike

These are requirements to prototype and verify, not claims about current behavior:

1. Track one active pointer ID; ignore or explicitly arbitrate additional contacts so two inputs cannot corrupt a stroke.
2. Handle `pointerdown`, `pointermove`, `pointerup`, `pointercancel`, and lost capture; release capture and finish or discard the stroke deterministically.
3. Restrict `touch-action` to the drawing surface rather than disabling scrolling across the whole page.
4. Inspect `pointerType`; do not infer pen capability from a `pointermove` event alone.
5. Read pressure/tilt only as optional input. Record whether a device emits meaningful varying values or constant/zero placeholders.
6. Consume coalesced events when available and test the fallback path independently.
7. Provide an explicit pen-only mode if automatic palm rejection is not reliable on a target combination.
8. Keep every toolbar, mode, undo/redo, delete, clear, alt-text, and description control keyboard operable with visible focus and an accessible name.
9. Provide a non-pen authoring path with equivalent information, such as structured text/diagram content. Do not claim that simulated mouse movement is an equivalent freehand experience.
10. Announce save, conflict, cancellation, and export-fallback states without unexpectedly moving focus.
11. Test zoom, reflow, orientation, reduced motion, high contrast/forced colors where targeted, and screen readers. A canvas image without a text alternative is not sufficient.

## 7. Approval-gated implementation sequence

No step below has been started.

1. **Contract gate:** approve S-01 through S-13, target devices, performance/payload budgets, and format fallbacks.
2. **Schema spike:** add validated vector fixtures, malicious-input cases, migrations, ownership tests, and canonical save/restore round-trips.
3. **Isolated input spike:** prototype Pointer Events outside the production editor; compare pen, mouse, touch, cancellation, coalesced input, and pen-only behavior.
4. **Integration spike:** connect one approved page region to atomic chapter saves, recovery, snapshots, undo/redo, and accessible inspectors.
5. **Publication spike:** derive renditions and implement JSON/DOCX/PDF/EPUB behavior with explicit capability notices.
6. **Verification gate:** run the full automated suite and the companion real-hardware/browser matrix; inspect actual exported artifacts and assistive-technology behavior.
7. **Release decision:** approve only the exact device/browser/capability combinations with evidence. Otherwise retain a documented fallback or do not release the feature.

## 8. Verification record for this discovery

| Check | Status | Evidence / limitation |
|---|---|---|
| Active pointer-handler and drawing-code inspection | **Passed — inspection completed** | Searches and file inspection found crop-only pointer handling and no pen-specific stroke implementation. This is not a runtime device test. |
| Persistence/registry/sanitizer/export boundary inspection | **Passed — inspection completed** | Findings are recorded in section 2. |
| Final automated regression baseline for the combined branch | **Passed — 240/240 tests across 49 files** | Recorded in `.arena/final-combined-full-1.log`; experimental `node:sqlite` warnings remain non-fatal. |
| Final production build for the combined branch | **Passed — 2,299 modules** | Recorded in `.arena/final-combined-build-1.log`; the existing main-chunk-size warning remains non-fatal. |
| Pointer Events drawing prototype | **Not tested** | Not created; requirements approval is still required. |
| Real stylus, pressure, tilt, coalesced input, or palm rejection | **Not tested** | No compatible physical hardware run was performed. |
| Browser interaction and screen-reader audit for drawing | **Not tested** | No drawing UI exists to audit. |
| Drawing save/reopen/export round-trip | **Not tested** | No drawing schema or renderer exists. |
| DOCX/PDF/EPUB visual fidelity, EPUBCheck, tagged PDF, printers, and e-readers | **Requires manual verification** | No drawing artifacts were generated; current structural tests are not visual or platform certification. |
| Live AI provider or handwriting-recognition accuracy/privacy/cost | **Not tested** | No provider request or recognition spike was made. |

**Discovery conclusion:** a constrained vector-drawing spike is conditionally feasible to investigate, but feasibility is unproven until the approved prototype and hardware matrix run. The current code provides no basis for a stylus compatibility claim. The next safe action is requirements approval, followed by the smallest schema and Pointer Events spike—not production implementation under this discovery increment.
