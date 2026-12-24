# AGENTS.md — packages/swift-gui

Subordinate to the root `AGENTS.md`. Read before changing Swift UI code or bundling / installing the macOS app.

## Swift GUI feature

1. Add/extend API in `MokunAPIService+*.swift` matching an IPC route.
2. ViewModel for state + actions (`ViewModels/` — `@MainActor` + `@Observable`; own Tasks/debounce; call `cancelPendingWork()` on disappear). Prefer `@Environment(MokunAPIService.self)` in Views — do not call `MokunAPIService.shared` from Views.
3. View for layout only.
4. Unit tests in `MokunTests/` for pure Swift logic (parsers, formatters, grouping, chrome policy).
5. Shared collapse / diff-stat / thinking-duration helpers go in `packages/MokunGUIKit` (Mac + Companion); prefer runtime presentation scalars on the wire — the kit is the fallback, never a glyph label table.
6. `#Preview` samples: `Mokun/Fixtures/` + `Mokun/PreviewSupport/` decode real IPC JSON (the real wire shape, invented content) — no second preview protocol.
7. Agent file review is **post-apply** (Files Changed + checkpoint Undo + Open in Editor via `DiffApplyViewModel`); pre-apply Accept/Reject is deferred.
8. Platform floor: **macOS 26+**, Swift 6, complete concurrency.

## Bundling & deploying the macOS app

After runtime changes that affect the GUI (details: `docs/Development.md`):

```bash
./scripts/build-mac-app-local.sh             # bundle runtime, Release build, sign inside-out with Developer ID
./scripts/build-mac-app-local.sh --install   # …and replace /Applications/Mokun.app (quits + relaunches Mokun)
# --notarize also notarizes + staples (for copies to other Macs; one-time notarytool profile, see the script)
# --skip-bundle reuses the staged runtime; --identity "-" signs ad-hoc on a Mac without the Developer ID
```

Local builds are signed with the same Developer ID as releases (`scripts/sign-mac-app.sh`), so macOS keeps
microphone/folder/keychain grants across local and downloaded builds and Sparkle accepts updates between
them. Without `--notarize` a build only opens warning-free on this Mac (no quarantine flag here); a copy on another Mac needs `--notarize`. Releases are notarized in CI.

Gotchas learned in production:

- **SwiftTerm (the terminal) and Sparkle (updates) are the remote SPM packages** — exact pins in `project.pbxproj`, resolved set in `Mokun.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved` (commit it with a bump). It ships a build-tool plugin, so every `xcodebuild` needs `-skipPackagePluginValidation` (Xcode asks to trust it once).
- **No Xcode build phase runs the bundler** — skipping `bundle-runtime.sh` ships stale JS silently. The bundler writes `runtime/manifest.json` last; the _Verify Runtime Bundle_ phase fails a build whose runtime folder lacks it (a run that died, e.g. on a full disk). After installing, grep a marker from your change under `/Applications/Mokun.app/Contents/Resources/Resources/runtime/node_modules/@mokun/runtime/dist/`.
- `--skip-install` skips only the root `npm ci`; the script always builds its own **production** `node_modules`. New runtime deps must be regular `dependencies` (optional deps need explicit hoisting — see the `@excel.js/exceljs` entries in `scripts/resolve-bundle-deps.mjs`). Heavy libs (`@excel.js/exceljs`, `pptxgenjs`, `officeparser`) are **lazy-imported** so a missing install degrades one feature, not boot.
- **`runtime.log` has one writer:** every spawned runtime's stderr goes through `RuntimeLogSink` (one `O_APPEND` descriptor, whole lines, rotated at 10 MiB into `runtime.log.1`…`.3`). Never open the file with a per-runtime `FileHandle` — separate offsets overwrite each other mid-line. The child learns the directory from `MOKUN_LOG_DIR`.
- **Bundled models:** EmbeddingGemma + the Qwen3 reranker are staged into `runtime/models/` by `scripts/stage-model-assets.mjs` for both products — revision + `fileDigests` in `scripts/*-model-pin.json` define the shipped file set; a digest mismatch always fails.
- **Platform:** macOS Tahoe 26+, Apple Silicon only (`ARCHS=arm64`; the bundler strips linux/win32/Intel natives). Swift 6, complete strict concurrency. GitHub's runner builds with an older Xcode than a current Mac; its compiler crashes on a method name as the setter of a `Binding`, so write `set: { toggle($0) }`, never `set: toggle`. Linux/Windows ship via `apps/tauri-gui` (`npm run tauri:build`, sidecar via `tauri:sidecar:stage`).
- **Speech models:** Supertonic 3, Kokoro zh and Silero VAD are staged into `runtime/models/speech/<engine>/` by `scripts/stage-speech-models.mjs` (`bundle-runtime.sh` §10a', Tauri `prepare-backend-sidecar.mjs`); URL + size + sha256 per asset in `scripts/speech-model-pin.json`, a failed staging fails the bundle (no platform fallback). The `sherpa-onnx-<os>-<arch>` native package is pruned to the target by `pruneForeignNativeBinaries` and asserted by `assertSherpaNativePackage`.
- **Bundled npm deps:** `scripts/bundle-package-lock.json` is committed; staging uses `npm ci` only. Regenerate after adding/removing a runtime dep with `npm run bundle:update-deps -- --lock-only` (the bundler refuses a lock that drifted from the manifests before installing); update versions via `npm run bundle:update-deps`; release gate `npm run release:bundle:freshness`.
- **Bundled Python for `run_analysis`:** pinned CPython staged to `$MOKUN_RESOURCES/python` by `scripts/stage-python-runtime.mjs` (macOS bundle and Tauri sidecar alike; staged on the target host), sha256-hard per-target pins in `scripts/python-runtime-pin.json` + `scripts/python-packages-pin.json`. The program is a scripting sandbox, not a preload-only calculator: it reads the workspace + granted folders (audit hook `MOKUN_PY_READ_ROOTS` and, below it, the OS profile's `readRoots`: `/Users`·`/Volumes` resp. `/home`·`/media`… unreadable outside them, C-level opens included; a folder elsewhere goes through `read: [...]`, which the path-boundary plane asks the user about via `TOOL_EFFECTS.externalReadArguments`) and any document via `read_document(ref)` (stdin/stdout bridge to the document plane), writes only into the host-owned `OUT_DIR` (read-only OS sandbox; data → `artifacts/data/`, images → `artifacts/charts/`, checkpointed; `.xlsx/.docx/.pptx/.html` are refused there — deliverable tools render them from a data file via `from`), no network/pip/subprocess, CPU/file/open-file rlimits + host RSS ceiling (`tools/shell-sandbox/process-tree-memory.ts`). It is a per-session kernel (`tools/run-analysis/run-analysis-kernel.ts`, `AnalysisKernelHost` on the `SessionScope`): variables and loaded inputs persist between calls; idle / timeout / limits / cancel / new read roots restart it and the result's `sandbox` field says so. Relative paths start in the chat's working folder (like every other tool), `WORKSPACE` names the session root. Dev/CI without the bundle falls back to `run-analysis-js.ts`; `MOKUN_ANALYSIS_PYTHON` overrides the interpreter. Never add wheels ad hoc — extend the pin file and re-run the bundler.
