# Mokun License Inventory

Reference for what ships with the app and under which license. Read this
before adding a new dependency or bundled component. Re-audit after any
dependency or native-tool bump (see _Maintenance_ at the bottom).

The complete, per-package list is generated: `THIRD_PARTY_NOTICES` (licence
texts) and `sbom.cdx.json` (CycloneDX), both at the repo root, by
`node scripts/release/third-party-notices.mjs` from the lockfiles, Cargo
metadata, the pins and `scripts/release/third-party-assets.json`. The ratchet
`scripts/release/third-party-notices.inventory.test.mjs` fails when a shipped
package is missing from it or has a licence outside the allowlist in
`scripts/release/third-party-policy.json` (copyleft and custom licences are
listed there, with what each demands, for the owner to decide). This file stays
the prose reference.

## Our license

All first-party code (`packages/core`, `packages/runtime`, `packages/host`,
`packages/swift-gui`, `packages/ios-gui`, `packages/MokunGUIKit`,
`packages/platform-helper`, `apps/tauri-gui`, scripts) is **Apache-2.0**
(`LICENSE`; root `package.json` → `"license": "Apache-2.0"`;
`apps/tauri-gui/src-tauri/Cargo.toml` → `license = "Apache-2.0"`). The
workspace `package.json` files carry no `license` field of their own.
Dev-only tooling (eslint, vitest, tsx, typescript, prettier, `@types/*`) is
never distributed with the app and is excluded from this inventory.

Apache-2.0 gives an explicit patent grant from contributors, a
patent-retaliation clause and defined contribution terms. All bundled
dependencies are compatible with an Apache-2.0 parent; copyleft
process-boundary entries are unaffected (aggregation is license-agnostic).

## Rules for adding bundled components

1. **Prefer MIT / ISC / BSD-2/3 / Apache-2.0** — no review needed beyond this
   file being updated.
2. **Copyleft (GPL/AGPL/LGPL) is allowed only behind a process boundary:**
   ship as a standalone binary, spawn via exec/stdio, never link, never port
   code into this repo (that would make a derivative and pull our Apache-2.0
   code into copyleft). Each entry in that class needs an explicit note here.
3. **Custom licenses (model licenses, SDK terms)** need an explicit review of
   flow-down duties — what we must ship alongside the artifact.
4. **Optional external engines** (user-installed at runtime) can have any
   license; we never distribute them.
5. When adding a component: add one row here. When removing one: delete the
   row. Keep this file the single source of truth.

## Bundled native tools — `Resources/tools` (`scripts/bundle-native-tools.sh`)

Copied from Homebrew (`copy-macos-binary.sh` fixes install names/rpaths).
Licenses follow the Homebrew formula defaults at audit time — re-verify on bump.

| Tool     | License          | Role                   | Class      |
| -------- | ---------------- | ---------------------- | ---------- |
| ripgrep  | MIT OR Unlicense | fast workspace search  | permissive |
| ast-grep | MIT              | structural code search | permissive |

No tesseract, Ghostscript or Poppler ships: PDF text comes from pdfjs-dist
(a PDF it cannot open is reported as unreadable), OCR and PDF rasterization
run on the macOS platform helper or on the portable tier — PP-OCRv5 (models
below) and pdf.js in Chromium.

`copy-macos-binary.sh` also copies the Homebrew dylibs these binaries load
into `Resources/tools/lib` (libpcre2-8 for ripgrep at the last bundle). Its
licence is recorded in `third-party-assets.json`.

| Tool                                                                           | License                  | Role                                                                         | Class       |
| ------------------------------------------------------------------------------ | ------------------------ | ---------------------------------------------------------------------------- | ----------- |
| mokun-platform (`packages/platform-helper`, built by `bundle-native-tools.sh`) | Apache-2.0 (first-party) | macOS OCR (Vision), PDF rasterize/edit (PDFKit), transcription, iWork export | first-party |

| Tool                                                                                                                  | License | Role                                                    | Class                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| whisper-cli (whisper.cpp, built from pinned source by `scripts/stage-whisper.mjs`)                                    | MIT     | portable speech-to-text tier (`transcribe-whisper.ts`)  | permissive                                                                                                              |
| llama-server, llama-fit-params (llama.cpp release build, `scripts/llama-cpp-pin.json`, `scripts/stage-llama-cpp.mjs`) | MIT     | engine for local chat models, run as a separate process | permissive; `LICENSE` and `NOTICE.txt` beside it, the Windows build also carries LLVM's OpenMP runtime with its licence |

## Bundled browser — `Resources/ms-playwright` (`scripts/bundle-runtime.sh`)

| Component                          | License                                                  | Notes                                                          |
| ---------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------- |
| Playwright (npm, driver + library) | Apache-2.0                                               | optionalDependency, install pruned to darwin-arm64             |
| Chromium build                     | Chromium BSD-3-style (+ embedded third-party components) | browser binary, launched as separate process                   |
| Playwright ffmpeg (`ffmpeg-1013`)  | **LGPL-2.1-or-later** (`COPYING.LGPLv2.1` beside it)     | separate executable installed by `playwright install chromium` |

## Bundled native runtime pieces

| Component                                                                                | License                                                                 | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js runtime (`Resources/node`)                                                       | MIT (+ bundled deps under their own licenses)                           | the official nodejs.org release pinned in `scripts/bundle-dep-pin.json`, staged by `scripts/stage-node.mjs` for `bundle-runtime.sh` and `prepare-backend-sidecar.mjs`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| CPython (`Resources/python`, python-build-standalone, `scripts/python-runtime-pin.json`) | PSF License (`python/lib/python3.13/LICENSE.txt` ships with it)         | `run_analysis` interpreter, staged by `scripts/stage-python-runtime.mjs` (SHA256-pinned per target). **Open:** the third-party libraries statically built into the standalone distribution are not individually recorded here                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| node-pty                                                                                 | MIT                                                                     | optionalDependency; native PTY for agent shell tasks with `tty`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| donsetch (downloaded, not shipped)                                                       | **AGPL-3.0-only**                                                       | JS-render fetch engine for `web_fetch` escalation — Chrome-true TLS, bot-wall solve-and-bounce. **Not in the app bundle:** on first web use the runtime downloads the release pinned in `scripts/donsetch-pin.json` (repo, tag, per-platform asset, SHA-256) from `github.com/<repo>/releases/download/<tag>/`, verifies the hash and installs it into Mokun's own folder (`<config>/tools/donsetch/<tag>/`); a new Mokun with a new pin downloads that version once and removes the old one. Mokun never mirrors it and never fetches "latest". Invoked as a subprocess per fetch (`web-donsetch.ts` adapter, installer `web-donsetch-install.ts`); the licence text and source come from upstream's release |
| tree-sitter WASM grammars (`tree-sitter-wasms`)                                          | Unlicense (package field; upstream grammars MIT/Apache/Unlicense mixed) | data files in `runtime-dist/symbols/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| onnxruntime-node                                                                         | MIT                                                                     | direct dependency (PP-OCRv5, `tools/document/ocr/ppocr.ts`) and via `@huggingface/transformers`; binary pruned to darwin-arm64                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| esbuild + `@esbuild/<os>-<arch>`                                                         | MIT                                                                     | design-system code-components importer bundles an imported codebase's components (`design/code-components/bundle.ts`); per-platform binary installed on the build host by `npm ci`, only the target's `@esbuild/*` package ships; lazy-required — a missing install leaves components described                                                                                                                                                                                                                                                                                                                                                                                                               |
| sharp + `@img/sharp-<os>-<arch>`                                                         | Apache-2.0                                                              | image decode / resize for the portable OCR tier and corpus fixtures                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| libvips (`@img/sharp-libvips-<os>-<arch>`)                                               | **LGPL-3.0-or-later**                                                   | prebuilt shared library loaded by sharp's addon (dynamic linking, unmodified) — weak copyleft; ship its license file, never patch or statically link it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| srt-win.exe (`@anthropic-ai/sandbox-runtime/vendor/srt-win/<arch>`)                      | Apache-2.0 (package field)                                              | Windows OS-sandbox broker, spawned as a separate process by the Tauri/Windows runtime; transitive `node-forge` is BSD-3-Clause OR GPL-2.0 (used under BSD-3-Clause)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

## Node dependencies (runtime / cli / root workspaces)

`packages/runtime` dependencies:

| Package                                                    | License                        |
| ---------------------------------------------------------- | ------------------------------ |
| @anthropic-ai/sandbox-runtime                              | Apache-2.0                     |
| @huggingface/transformers                                  | Apache-2.0                     |
| @ghostery/adblocker-playwright                             | MPL-2.0 (file-level)           |
| @huggingface/jinja, @mozilla/readability                   | MIT, Apache-2.0                |
| @modelcontextprotocol/client, @modelcontextprotocol/server | MIT                            |
| ajv                                                        | MIT                            |
| chardet                                                    | MIT                            |
| esbuild                                                    | MIT (see native pieces)        |
| fflate                                                     | MIT                            |
| chokidar                                                   | MIT                            |
| clipboardy                                                 | MIT                            |
| diff                                                       | BSD-3-Clause                   |
| docx                                                       | MIT                            |
| gifenc, gpt-tokenizer, ignore, image-size, picomatch       | MIT                            |
| linkedom, semver                                           | ISC                            |
| postal-mime                                                | MIT-0                          |
| sherpa-onnx-node                                           | Apache-2.0                     |
| subset-font                                                | BSD-3-Clause                   |
| tldts, turndown                                            | MIT                            |
| jsonrepair                                                 | ISC                            |
| onnxruntime-node                                           | MIT (see native pieces)        |
| @cantoo/pdf-lib                                            | MIT                            |
| @kenjiuno/msgreader                                        | Apache-2.0                     |
| pdfjs-dist                                                 | Apache-2.0                     |
| pptxgenjs                                                  | MIT                            |
| react, react-dom                                           | MIT                            |
| svelte                                                     | MIT (two deps Apache-2.0)      |
| tailwindcss                                                | MIT                            |
| sharp                                                      | Apache-2.0 (see native pieces) |
| tree-sitter-wasms                                          | see above (native pieces)      |
| undici                                                     | MIT                            |
| vue                                                        | MIT (deps also BSD, ISC)       |
| web-tree-sitter                                            | MIT                            |
| ws                                                         | MIT                            |

`packages/runtime` optionalDependencies (lazy-imported; missing install degrades one feature):

| Package                      | License                   |
| ---------------------------- | ------------------------- |
| @sourcegraph/scip-typescript | Apache-2.0                |
| @upstash/context7-mcp        | MIT                       |
| epub2                        | ISC                       |
| node-pty                     | MIT                       |
| @excel.js/exceljs            | MIT                       |
| officeparser                 | MIT                       |
| playwright                   | see above (native pieces) |
| wikipedia-mcp                | MIT                       |

Root workspace dependencies (shipped): `clipboardy` (MIT).
`packages/core` has no third-party runtime deps. `packages/host` ships `packages/codegraph`: CodeGraph
0.9.9 (MIT, Colby Mchenry) imported from source and changed here (`packages/codegraph/UPSTREAM.md`);
its own runtime dependencies are `chokidar` 4, `ignore` 7, `jsonc-parser` and `picomatch` (all MIT),
plus the `tree-sitter-wasms` and `web-tree-sitter` copies the runtime uses.

## Offline preview assets — `Resources/web-preview` (`scripts/bundle-web-preview-assets.sh`)

| Component                                  | License                   | Notes                    |
| ------------------------------------------ | ------------------------- | ------------------------ |
| Mermaid 12.2.0 (`mermaid.min.js`)          | MIT (npm `license` field) | Markdown diagram preview |
| KaTeX 0.19.1 (JS, CSS, auto-render, fonts) | MIT (npm `license` field) | Markdown math preview    |

## Design pack — `Resources/runtime/design-pack` (`scripts/stage-design-pack.mjs`)

Every upstream file is pinned (revision + sha256) in `scripts/design-pack-pin.json`; the staged
`NOTICE.md` lists each source, derived work and bundled file with its license.

| Component                                                    | License     | Notes                                                                                                     |
| ------------------------------------------------------------ | ----------- | --------------------------------------------------------------------------------------------------------- |
| Anime.js 5.1.0 (`anime.umd.min.js`)                          | MIT         | pin `libraries`; copied beside motion pages; replaces GSAP, whose license forbids no-code animation tools |
| huashu-motion fonts (42 `.woff`, `fonts/LICENSES.md`)        | SIL OFL 1.1 | pin `fonts`; byte for byte (Reserved Font Names); the design-system font plane's offline fallback         |
| huashu-motion method, canvas engine, synthesizer (rewritten) | MIT         | derived work: `design-pack/parts/motion-*`, `skills/design-animation/`, `src/design/motion-sound/`        |

## Models & data shipped with the app

All of them are staged into `Resources/runtime/models/` — the three ONNX models
by `scripts/stage-model-assets.mjs` (one owner for the Mac bundle and the
Tauri sidecar; it hard-fails on a digest mismatch), Whisper by
`scripts/stage-whisper.mjs`, the speech models by
`scripts/stage-speech-models.mjs` (`models/speech/`). The `license` column matches each pin file's
`license` field.

| Artifact                                                                       | License               | Notes                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EmbeddingGemma 2 ONNX, text graph (`onnx-community/embeddinggemma-2-ONNX`, q4) | Apache-2.0            | pinned (revision + digests) in `scripts/embedding-model-pin.json`; fetched by `scripts/fetch-pinned-model-files.mjs` (only the pinned text-model files; the vision / audio encoders are not shipped)                                                                                                                            |
| Qwen3-Reranker 0.6B ONNX (`onnx-community/Qwen3-Reranker-0.6B-ONNX`, q4)       | Apache-2.0            | pinned (revision + digests) in `scripts/reranker-model-pin.json`; fetched by `scripts/fetch-reranker-model.mjs`; used for working-folder searches and, with "Sharper search everywhere", every search; off with "Search by meaning"                                                                                             |
| PP-OCRv5 mobile ONNX, detection + script recognizers (`monkt/paddleocr-onnx`)  | Apache-2.0            | pinned (revision + digests) in `scripts/ocr-model-pin.json`; fetched by `scripts/fetch-pinned-model-files.mjs`                                                                                                                                                                                                                  |
| Whisper `ggml-base-q5_1.bin` (OpenAI Whisper weights, ggml conversion)         | MIT                   | pinned (sha256) in `scripts/whisper-pin.json`; staged by `scripts/stage-whisper.mjs`                                                                                                                                                                                                                                            |
| Supertonic 3 int8 (`Supertone/supertonic-3`, sherpa-onnx export)               | BigScience OpenRAIL-M | pinned (sha256) in `scripts/speech-model-pin.json`; full licence text staged as `models/speech/supertonic/LICENSE`; the int8 files are a modification (§4c, `NOTICE.txt`); Attachment A use restrictions reach users as terms they accept before read-aloud or talk mode (`speech/speech-terms.ts`, enforced in the speech IPC) |
| Kokoro-82M v1.1-zh int8 (`hexgrad/Kokoro-82M-v1.1-zh`, sherpa-onnx export)     | Apache-2.0            | pinned in `scripts/speech-model-pin.json`; Mandarin voices; the Chinese training data carries no licence text of its own                                                                                                                                                                                                        |
| Silero VAD (`silero_vad.onnx`, sherpa-onnx release `asr-models`)               | MIT                   | pinned in `scripts/speech-model-pin.json`; text staged as `models/speech/vad/LICENSE`                                                                                                                                                                                                                                           |

## Bundled Python packages — `Resources/python` (`scripts/python-packages-pin.json`)

Wheels are pinned per target with sha256 and installed into the bundled
CPython by `scripts/stage-python-runtime.mjs`; licenses read from each
staged `METADATA`.

| Package                                                              | License                                            | Role                                                                                                              |
| -------------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| pandas, contourpy, cycler, kiwisolver, python-snappy, protobuf       | BSD-3-Clause                                       | `run_analysis` / numbers-parser                                                                                   |
| numpy                                                                | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0 | `run_analysis`                                                                                                    |
| matplotlib                                                           | Matplotlib license (PSF-based)                     | `run_analysis` plots                                                                                              |
| pillow                                                               | MIT-CMU                                            | matplotlib image backend                                                                                          |
| openpyxl, et-xmlfile, six, fonttools, pyparsing, setuptools, wcwidth | MIT                                                | spreadsheets / support                                                                                            |
| python-dateutil                                                      | Apache-2.0 OR BSD-3-Clause                         | pandas                                                                                                            |
| packaging                                                            | Apache-2.0 OR BSD-2-Clause                         | support                                                                                                           |
| pygments                                                             | BSD-2-Clause                                       | numbers-parser                                                                                                    |
| typing-extensions                                                    | PSF-2.0                                            | support                                                                                                           |
| numbers-parser, compact-json, cramjam, sigfig                        | MIT                                                | Apple Numbers reading without the Numbers app (`formats/iwork-numbers.ts`)                                        |
| importlib-resources                                                  | Apache-2.0                                         | numbers-parser                                                                                                    |
| enum-tools                                                           | **LGPL-3.0-or-later**                              | numbers-parser dependency; pure Python, imported unmodified — weak copyleft, its license ships in its `dist-info` |
| tabulate, beautifulsoup4, soupsieve, pyyaml, rapidfuzz               | MIT                                                | `run_analysis` scripting (markdown tables, HTML parsing, YAML, fuzzy matching across sources)                     |

## Optional external engines (user-installed, never bundled)

| Component                                                                        | License      | Role                                                                                                                                                                                                                |
| -------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Crawl4AI (Python)                                                                | Apache-2.0   | optional JS rendering fallback for `web_fetch` escalation (second engine in the slot, see `docs/Web-Engines.md`)                                                                                                    |
| LibreOffice (Office rendering pack, opt-in download from documentfoundation.org) | MPL-2.0      | Settings → Office rendering: pinned official build (sha256) installed into Mokun's own folder on the user's request; Mokun downloads it for the user and does not redistribute it (`tools/document/office-pack.ts`) |
| Any user-registered MCP server                                                   | own licenses | via GUI / `mcp.json`; we distribute nothing                                                                                                                                                                         |

donsetch is no longer bundled (an earlier build shipped it as an AGPL-3.0
binary behind a process boundary). Mokun downloads it from the author's own
GitHub release on first use, on the user's machine, so Mokun does not
redistribute it; it is still never linked, never ported. Until the download
has finished, or when it cannot (offline, blocked host, deleted release,
platform without a pinned build), `web_fetch` and `web_search` use the
built-in reader and the other engines.

## Swift packages

The Mac app links one remote SPM package, pinned to an exact version in
`packages/swift-gui/Mokun.xcodeproj` and its committed `Package.resolved`;
the local `packages/MokunGUIKit` and `packages/platform-helper` declare no
external dependencies. The Companion's local `packages/ios-gui/SpeechLibrary`
names the two prebuilt iOS archives of its on-device voice engine (below) by
URL and checksum.

| Package                                                                             | License                                      | Ships in                        | Notes                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SwiftTerm 1.99.1 (`github.com/migueldeicaza/SwiftTerm`)                             | MIT                                          | Mac app (terminal)              | Statically linked; the MIT notice (Miguel de Icaza, xterm.js authors, SourceLair, Christopher Jeffrey) must travel with the binary. Its build-tool plugin makes every `xcodebuild` need `-skipPackagePluginValidation` (Xcode asks once to trust it). |
| sherpa-onnx 2.0.4 (`github.com/k2-fsa/sherpa-onnx`), with `onnxruntime-libs` 1.28.2 | Apache-2.0 (sherpa-onnx), MIT (ONNX Runtime) | iOS Companion (on-device voice) | Pinned by checksum in `packages/ios-gui/SpeechLibrary/Package.swift`; the upstream packages also declare macOS archives with broken links, which Xcode 27 refuses.                                                                                    |
| swift-png, h, swift-argument-parser (SwiftTerm's own pins)                          | Apache-2.0                                   | not linked on macOS             | Resolved and fetched with SwiftTerm but only built for its Linux / Windows portable-graphics trait and its `termcast` executable. Re-check when SwiftTerm is bumped.                                                                                  |

## Fonts

| Font                                      | Ships in                                          | License                                                                                          | Notes |
| ----------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----- |
| Phosphor icon font (`Phosphor.ttf`)       | Mac `Resources/Fonts`, Tauri `src/ui/theme/fonts` | MIT (font `name` table)                                                                          |       |
| Geist (`GeistVariable*.woff2`)            | Tauri `src/ui/theme/fonts`                        | SIL OFL 1.1 (`GEIST-LICENSE.txt`)                                                                |       |
| TeX Gyre Pagella (`texgyrepagella-*.otf`) | Tauri `src/ui/theme/fonts`                        | GUST Font License 1.0 (`GUST-FONT-LICENSE.txt` beside the font, with the LPPL 1.3c it points to) |       |

## Tauri client (Linux / Windows)

The installers ship the same staged runtime as the Mac bundle — production
`node_modules`, models, CPython and whisper.cpp (`prepare-backend-sidecar.mjs
--release`) — but none of the Homebrew tools, donsetch or the Mac `web-preview`
assets. ripgrep and ast-grep come from the official release assets pinned in
`scripts/search-tools-pin.json` (`scripts/stage-search-tools.mjs`), and Playwright
Chromium from `scripts/chromium-pin.json` (`scripts/stage-chromium.mjs`). On top
of that:

| Component                                                                                                 | License                                    | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Microsoft Visual C++ runtime (`msvcp140*.dll`, `vcruntime140*.dll`, `scripts/stage-vc-runtime.mjs`)       | Microsoft Visual Studio distributable code | Windows only — unmodified, beside each prebuilt binary that imports it (ONNX Runtime, llama.cpp); Windows does not include it                                                                                                                                                                                                                                                                                                                                                                           |
| ffmpeg (`resources/ffmpeg/ffmpeg[.exe]`, BtbN/FFmpeg-Builds static LGPL build, `scripts/ffmpeg-pin.json`) | **LGPL-3.0-or-later**                      | Linux/Windows only — MP4 (H.264) design video export (`artifact-video-mp4.ts`); macOS uses AVFoundation. Only the executable ships, unmodified, run as a separate process (never linked), with upstream `LICENSE.txt` and a generated `NOTICE.txt` (exact release tag, FFmpeg + build-scripts commits as the source pointer, OpenH264 note). No GPL components (no x264/x265); H.264 comes from OpenH264 (BSD-2-Clause) built from source, so Cisco's patent coverage for its own binary does not apply |

| Component                                                                                               | License                                                                                       |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| react, react-dom, react-markdown, remark-gfm, @codemirror/\*, @lezer/highlight, katex, mermaid, i18next | MIT (npm `license` fields)                                                                    |
| maplibre-gl                                                                                             | BSD-3-Clause (npm `license` field)                                                            |
| @xterm/xterm, @xterm/addon-fit (terminal drawer)                                                        | MIT (npm `license` fields)                                                                    |
| @tauri-apps/api, @tauri-apps/plugin-notification                                                        | Apache-2.0 OR MIT                                                                             |
| dompurify                                                                                               | MPL-2.0 OR Apache-2.0 (used under Apache-2.0)                                                 |
| Rust crates (`apps/tauri-gui/src-tauri/Cargo.lock`: tauri + plugins, tokio, reqwest/rustls, keyring, …) | Listed per crate in `THIRD_PARTY_NOTICES` / `sbom.cdx.json` (generated from `cargo metadata`) |

## NOTICE file

`LICENSE`, `THIRD_PARTY_NOTICES` and `sbom.cdx.json` (generated, see the top of
this file) are staged next to the runtime by `scripts/bundle-runtime.sh` (Mac:
`Resources/runtime/`) and `scripts/stage-backend-bundle.mjs` (Tauri sidecar).
Where users find them:

- **Mac:** app menu › About Mokun › "Open-Source Licenses…" opens a window with
  the project licence and the notices in one searchable, selectable text
  (`Views/Licenses/`). A build without the bundled runtime says so.
- **Tauri:** Settings › Advanced › About › "Open-Source Licenses" opens a dialog
  that reads the same files through Rust (`open_source_licenses.rs`), one page
  at a time, with search.
- **iOS Companion:** Settings › About › "Open-Source Licenses". The iPhone app
  links the first-party `MokunGUIKit` and sherpa-onnx through the local
  `SpeechLibrary` package (Apache-2.0, with ONNX Runtime, MIT); besides that it ships `mermaid.min.js`
  (MIT, with its own embedded npm dependencies) and KaTeX (MIT), whose licences
  `scripts/bundle-web-preview-assets.sh` stages as `mermaid-LICENSE.txt` and
  `katex-LICENSE.txt`, and two Phosphor glyphs (MIT). The screen shows those texts and links to the
  repository's `THIRD_PARTY_NOTICES` for the per-package list.

`third-party-notices.inventory.test.mjs` pins that the names and folders the
viewers read equal what the bundle scripts write.

## Maintenance

- After dependency or pin changes: `node scripts/release/third-party-notices.mjs`,
  commit the two generated files, and update this file where prose changed.
- After native tool bumps: `brew info <tool>` shows the current license.
- After pin bumps (`scripts/*-pin.json`): keep the pin's `license` field and
  the row here in sync.
- After embedding-model changes: re-check the model card's license tag (a
  model under custom terms, such as the Gemma Terms of Use of EmbeddingGemma
  300M, needs its flow-down notice staged with the weights).
