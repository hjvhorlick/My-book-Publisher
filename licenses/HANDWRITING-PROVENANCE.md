# Local handwriting asset provenance and notices

This is the source notice for the generated copy at `public/handwriting/licenses/HANDWRITING-PROVENANCE.md`. Edit this file and run `npm run handwriting:assets`; do not edit the generated copy directly.

URLs in this document identify sources and licenses. They are **not runtime endpoints**. The application loads the worker, models, and ONNX Runtime only from its own origin.

## Primary components

| Component | Pinned version / revision | License and provenance |
|---|---|---|
| PaddleOCR.js worker | npm `@paddleocr/paddleocr-js` **0.4.2** | Apache-2.0. [npm package](https://www.npmjs.com/package/@paddleocr/paddleocr-js/v/0.4.2), [upstream source](https://github.com/PaddlePaddle/PaddleOCR/tree/main/paddleocr-js). The original worker SHA-256 is `477db3f009c118823a5f9ebe15f1e96c1c464165715ba28a9884290f61addf52`; its source-map SHA-256 is `9a04c3cb01c1558983a9ff03cd5ebc3bd3a81e271b2b394c388e097610a62d33`. |
| PP-OCRv6 Small detector | `PaddlePaddle/PP-OCRv6_small_det_onnx` at **28fe5895c24fd108c19eb3e8479f4ab385fbfc62** | The official model repository/card declares Apache-2.0. ONNX SHA-256 `d73e0058b7a8086bbd57f3d10b8bcd4ff95363f67e06e2762b5e814fe9c9410e`; YAML Git blob `9ce7e05c2621f968d47d4011c04c30cbd91be173`. [Model card](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_det_onnx). |
| PP-OCRv6 Small recognizer | `PaddlePaddle/PP-OCRv6_small_rec_onnx` at **b8f84f0b80c529de40b4fbb3544b84fa7233a513** | The official model repository/card declares Apache-2.0. ONNX SHA-256 `5435fd747c9e0efe15a96d0b378d5bd157e9492ed8fd80edf08f30d02fa24634`; YAML Git blob `f1887595d177511e6af56fabd0baa25756d33bd8`. [Model card](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx). |
| Model redistribution package | npm `@arcships/light-ocr-model-ppocrv6-small` **0.3.4**, bundle `ppocrv6-small-native-20260719.1` | Apache-2.0 package license and contributor notice are included. [Package](https://www.npmjs.com/package/@arcships/light-ocr-model-ppocrv6-small/v/0.3.4), [source](https://github.com/arcships/light-ocr). The builder checks its ONNX bytes and YAML Git blobs against the official revisions above; a third-party package tag is not treated as a substitute for those checks. |
| ONNX Runtime Web | **1.24.3** | MIT. [Upstream](https://github.com/microsoft/onnxruntime). The separate MJS/WASM files and the ORT bundle embedded in the worker are hash-pinned. Runtime configuration selects WASM, one thread, and explicit same-origin paths. |

The generated `public/handwriting/provenance.json` records full hashes and byte counts for the worker, model archives and their contents, ORT files, embedded dependencies, and every shipped notice. `scripts/prepare-handwriting-assets.mjs` fails closed on a pinned-version or hash mismatch. Model archives are deterministic uncompressed ustar files containing exactly `inference.onnx` and `inference.yml`.

## Worker dependency audit

The official worker is served directly; Vite does not rebundle it. A same-origin/data-URL fetch guard is prepended and the devtools source-map comment is removed. The remaining worker bytes are the pinned official worker.

The worker source map was used to audit its direct embedded dependencies:

- **OpenCV.js 4.10.0-release.1** — Apache-2.0; the embedded source matches `node_modules/@techstark/opencv-js/dist/opencv.js` byte-for-byte. [Source](https://github.com/TechStark/opencv-js).
- **ClipperLib** — npm package **6.4.2**, embedded source version **6.4.2.2**; Boost Software License 1.0. The embedded source matches the pinned package byte-for-byte. Its Angus Johnson/Timo attribution headers and Tom Wu JSBN header are preserved in `clipper-SOURCE-NOTICE.txt`, because minification omits those comments. [Source](https://github.com/junmer/clipper-lib).
- **js-yaml 4.1.1** — MIT; the embedded source header identifies 4.1.1. Its notice was taken from the npm 4.1.1 package. The app’s separately installed js-yaml 4.3.3 is **not** represented as the worker’s embedded version. [Source](https://github.com/nodeca/js-yaml).
- **ONNX Runtime Web 1.24.3** — MIT; the embedded `ort.bundle.min.mjs` matches the pinned package byte-for-byte.

Notices for ORT’s locked transitive dependencies (FlatBuffers, Long, Platform, ProtobufJS and related packages) are also included conservatively. The prebuilt worker hash is authoritative for its exact code; inclusion of a notice does not assert that every locked transitive package survives tree-shaking. `guid-typescript-ISC.txt` is explicitly labeled as reconstructed from package metadata because that package supplies no upstream LICENSE file. `jsbn-Tom-Wu-LICENSE.txt` covers the JSBN code embedded by ClipperLib.

## Review boundary

These files record source, version, license, and hash provenance; they are **not a legal opinion or a completed commercial-redistribution/training-data clearance**. Official model-card license declarations and third-party npm tags were reviewed, but upstream training-data terms and every transitive redistributed component were not independently cleared. Review that boundary before commercial distribution.

No synthetic test font is included in the production handwriting pack. No handwriting image, manuscript context, or AI-provider credential is sent to these source URLs or to an OCR provider at runtime.

## Rebuild

```bash
npm ci
npm run handwriting:assets
npm test
npm run build
```

`predev`, `predev:private`, and `prebuild` also run the asset builder. The model package is a production dependency because clean production builds need it.
