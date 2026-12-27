# Development Guide

How to build, run, and modify Mokun.

---

## Prerequisites

- **macOS Tahoe 26+** on **Apple Silicon (arm64)** for the Mac app — Intel Macs unsupported
- **Xcode 26+** (Swift 6, complete concurrency) for the Mac app, the Companion and `packages/platform-helper`
- **Node.js** — exactly the release the app bundles, see [`.nvmrc`](../.nvmrc); install it with `nvm install` in the repo (Homebrew only tracks the latest release, not a pinned one). npm reports any other version through `devEngines`; bump all three places with `node scripts/update-node-pin.mjs v<version>`
- **npm 10+** (bundled with Node.js)
- **Ripgrep** — `brew install ripgrep` (required for `workspace_search` and its tests)

For a full app bundle (`bundle-runtime.sh`), the build machine also needs:

```bash
brew install ripgrep ast-grep   # required: copied into Resources/tools; bundle-runtime.sh fails without them
brew install cmake                      # optional: builds the bundled whisper.cpp transcription tier
```

OCR and PDF rasterization need no Homebrew tools: the macOS helper (Vision / PDFKit) comes first, the bundled PP-OCRv5 models and pdf.js in the bundled Chromium are the portable tier.

For the Linux/Windows client (`apps/tauri-gui`): a Rust toolchain (`apps/tauri-gui/src-tauri/rust-toolchain.toml`) and, on Linux, the WebKitGTK build dependencies listed in `.github/workflows/build-tauri.yml`.

CodeGraph is the vendored workspace package `packages/codegraph` (`npm run build` compiles it): `npx codegraph init`, then `callers|callees|impact <Symbol>`, `query <text>`, `status`. Its tests run with `npm run test:codegraph`.

---

## Setup

```bash
git clone https://github.com/mokun-app/mokun.git
cd mokun
npm install
npm run build
```

---

## Running the macOS app

### Debug builds (day-to-day)

```bash
npm run build                                  # compile core → runtime → cli
open packages/swift-gui/Mokun.xcodeproj        # Cmd+R (Debug)
```

A **Debug** build runs the repo's freshly built `packages/host/dist` (it looks for the checkout under `~/Developer/mokun`, `~/dev/mokun`, `~/projects/mokun`, `~/code/mokun`, or `~/Developer/*/mokun`), so backend changes need only `npm run build` and a relaunch — no bundling. A **Release** build runs only the bundled `Resources/runtime`; set `MOKUN_DEV_RUNTIME=1` to let a Release build use the repo dist while debugging locally.

### Full bundle (Release, production-like)

```bash
./scripts/bundle-runtime.sh                    # or --skip-install when root deps already exist
cd packages/swift-gui
xcodebuild -project Mokun.xcodeproj -scheme Mokun -configuration Release -skipPackagePluginValidation build
```

`bundle-runtime.sh` (with `--skip-install` it skips only the root `npm ci`):

1. Builds TypeScript from an empty `dist` (each package's `dist` and its tsbuildinfo are removed first, so a deleted module cannot ship) and copies the cli / runtime / core dists, without their `*.test.*` files, `__snapshots__` and tsbuildinfo (`scripts/prune-dist-tests.mjs`, also run by `sync-to-xcode.sh` and the Tauri sidecar staging), and tree-sitter WASM grammars into `packages/swift-gui/Mokun/Resources/runtime/`.
2. Stages the on-device models — EmbeddingGemma, the Qwen3 reranker and PP-OCRv5 — through `scripts/stage-model-assets.mjs` (pinned in `scripts/*-model-pin.json`; a digest mismatch always fails). The Design tab's content pack follows through `scripts/stage-design-pack.mjs`: Mokun-authored skills from `packages/runtime/design-pack/` plus curated upstream templates, neutral design systems and craft notes pinned in `scripts/design-pack-pin.json` (edit the selection, then `npm run design-pack:update-pin`; the staged `NOTICE.md` carries the attribution). `scripts/stage-design-pack-previews.mjs` then draws the catalog pictures once (every template example, every pack-system specimen in each UI language, about 11 MB) into `design-pack/previews/` with the runtime's raster owner; `.cache/design-pack-previews` keeps them between runs, and without a browser the app draws them on first use.
3. Stages the Node the app ships into `Resources/node` (`scripts/stage-node.mjs`: the release archive pinned with its sha256 in the `node` block of `scripts/bundle-dep-pin.json`, replaced on every run — bump it with `node scripts/update-node-pin.mjs v<version>`; `npm run release:bundle:freshness` fails when nodejs.org lists a newer security release of that major), then installs **production** `node_modules` with that Node from the committed `scripts/bundle-package-lock.json` (refuses a lock that drifted from the manifests — regenerate with `npm run bundle:update-deps -- --lock-only`), writes dependency digests, bundles the backend entry points in place and prunes non-arm64 native binaries. The bundle step (`scripts/bundle-backend-js.mjs`, also run by `sync-to-xcode.sh` and the Tauri sidecar staging) replaces `host-dist/bin.js`, the runtime package's exports and every worker entry with esbuild bundles at the same paths (split chunks keep a dynamic `import()` lazy, third-party packages stay external, comments go and non-ASCII is escaped); the rest of the dist tree stays for assets and scripts run by path. A start then reads about a hundred files instead of ~3,500.
4. Installs Playwright Chromium into `Resources/ms-playwright` and writes the `wikipedia-mcp` and `context7-mcp` wrapper scripts.
5. Bundles native tools into `Resources/tools` (`scripts/bundle-native-tools.sh`: `rg`, `ast-grep` from Homebrew, plus the `mokun-platform` helper built from `packages/platform-helper`), whisper.cpp (`scripts/stage-whisper.mjs`), the llama.cpp engine for local chat models (`scripts/stage-llama-cpp.mjs`, `scripts/llama-cpp-pin.json` → `Resources/llama-cpp`), the speech models (`scripts/stage-speech-models.mjs`, pins in `scripts/speech-model-pin.json`, ~280 MB into `runtime/models/speech/`), the pinned CPython + wheels for `run_analysis` (`scripts/stage-python-runtime.mjs`) and the offline Mermaid / KaTeX preview assets (`scripts/bundle-web-preview-assets.sh`). donsetch is not bundled: only `scripts/donsetch-pin.json` is copied next to the runtime, and the app downloads the pinned release on first use (see `docs/Web-Engines.md`).

**Do not interrupt `npm ci` inside the bundler** — an interrupted install leaves a half-extracted `node_modules` without `.bin/tsc`. Fix with `rm -rf node_modules && npm ci` if that happens.

No Xcode build phase runs the bundler: skipping it ships stale JS. Install and verification steps are in [packages/swift-gui/AGENTS.md](../packages/swift-gui/AGENTS.md) (“Bundling & deploying the macOS app”).

### Standalone runtime (no app)

```bash
npx mokun gui run --workspace /path/to/project [--port 18789]
```

Prints `{port, pid, token, buildHash}` on stdout and serves the IPC API on `127.0.0.1` (header `x-mokun-token`). Without `--port` the port is random. A folder has one runtime per mode: a second `gui run` for a folder that is already served prints `{"refused":{code, incumbent}}` and exits with status 75.

`mokun runtime ensure --workspace <folder> [--mode code|chat]` attaches to the runtime of a folder or starts a shared one that ends when no client, request, chat or background work needs it, and prints one JSON line (`port`, `pid`, `token`, `buildHash`, `attached`, `instanceId`, `lifetime`, `features`, `protocolVersion`, `sandboxFloor`, `modelCredential`), or `{"error":{code, message}}` with exit status 1. Agent schedules and folder triggers do not keep a shared runtime: they fire while one runs, and a run that has started keeps it until it ends. `modelCredential: "missing"` means this runtime has no key for the provider new chats run on. The Mac app and the desktop client attach to a runtime that already serves a folder; a runtime another client started, or one that became shared, logs to its own file under `~/.mokun/run/`.

### Profiling session load/switch latency

Both halves of the IPC boundary log `[session-timing] <op> <ms>ms` (runtime lines also carry `start=` and `session=`, behind the stamp `<ISO ts> pid=<pid> gui-server:<mode>`; `MOKUN_LOG_FORMAT=jsonl` writes JSONL records the summary script reads too) when `MOKUN_SESSION_TIMING=1` is set: the runtime (`utils/session-timing.ts`, stderr) and the Mac app (`SessionTiming`, `NSLog`). The gui-server logs `boot_ms=` once when the runtime is ready. Turn the flag on, reproduce a cold launch and a few switches, then summarize:

```bash
launchctl setenv MOKUN_SESSION_TIMING 1   # relaunch the app after this
```

On Windows and Linux the Tauri shell writes the same file (runtime stderr plus its own `[sidecar]` spawn/ready/failure lines) to `%APPDATA%\mokun\logs\runtime.log` (Windows) or `~/.config/mokun/logs/runtime.log` (Linux), rotated like the Mac one (10 MiB, `.1`–`.3`).

Capture the two streams into files — the runtime writes stderr to a log file, the app's Swift marks go to the unified log (start the runtime capture, then quit and relaunch the app for a cold `boot_ms`):

```bash
: > ~/Library/Application\ Support/mokun/logs/runtime.log                                   # reset the runtime half
log stream --style compact --predicate 'eventMessage CONTAINS "[session-timing]"' > /tmp/mokun-swift.log &
# … do a cold launch and a few chat switches …
```

Summarize each capture — it prints count / min / p50 / p95 / max / total per op plus every `boot_ms`:

```bash
node scripts/session-timing-summary.mjs ~/Library/Application\ Support/mokun/logs/runtime.log   # runtime marks + boot_ms
node scripts/session-timing-summary.mjs /tmp/mokun-swift.log                                     # Swift marks
```

Turn the flag back off with `launchctl unsetenv MOKUN_SESSION_TIMING` (and relaunch).

Which mark points at which cost:

| Mark                                               | Where                                | Reading                                             |
| -------------------------------------------------- | ------------------------------------ | --------------------------------------------------- |
| `boot_ms`                                          | gui-server ready line                | Node spawn + module load (cold start)               |
| `list.scan` / `list.rpc`                           | runtime list scan / Swift round trip | sidebar list path                                   |
| `open.scope`, `switch.total`, `switch.savePrev`    | `session-focus.ts`                   | chat switch — transcript load and the previous save |
| `load.read`, `load.migrateRewrite`                 | `session-persist.ts`                 | restoring one session's transcript                  |
| `state.broadcast` / `state.decode` / `state.apply` | runtime → Swift over the WS frame    | frame build, decode (off main) and apply (on main)  |
| `timeline.build`, `list.recompute`                 | Swift view models                    | client-side derivation                              |

#### Event-loop blocking

Wall time of an op does not say how long it blocked the runtime's event loop, and SQLite (`node:sqlite`) runs synchronously on that loop. With the same flag the runtime also logs, in the same `<op> <ms>ms` format (so `session-timing-summary.mjs` aggregates them unchanged; extra `key=value` text follows the `ms`):

| Line                                                                                 | Meaning                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `loop.block <ms>ms cause=<label> cause_ms=<ms> cause_n=<count> unattributed_ms=<ms>` | One 20 ms timer tick fired `<ms>` late (threshold 50 ms). `cause` is the label whose synchronous sections summed the most time in that window (`cause_n` sections): a sync `timeSessionOp` mark (e.g. `memory.consolidate`) or `sqlite.<label>`; else `unknown`. |
| `loop.delay.p99 <ms>ms max=<ms> p50=<ms>`                                            | Every 30 s: event-loop delay distribution of that period (`monitorEventLoopDelay`, timer period subtracted). A high `max` with a low p99 means rare long blocks; a high p50 means constant load.                                                                 |
| `sqlite.<label> <ms>ms sql="<first ~80 chars of the SQL>"`                           | A single statement of the `knowledge`, `memory` or `sessions` database took 20 ms or more; `iterate` is timed per row step.                                                                                                                                      |

Read a `loop.block` together with its `cause`: `cause_ms` close to the block means that label was the whole stall (one long statement when `cause_n=1`, a loop of short ones when it is large); `cause=unknown` or a large `unattributed_ms` (the lag the cause does not explain) means plain JS, native work, GC or an uninstrumented synchronous section around it (an async op's wall time is never a cause). Only `timeSessionOp` and the three SQLite handles feed the attribution.

The Tauri client (Linux / Windows) reads the runtime's `[session-timing]` stream from the sidecar's stderr. The SPA adds its own `rpc` (action round trip) and `state.apply` (renderer merge) marks, logged to the webview console under the same prefix — enable them with `?sessionTiming=1` or `localStorage.mokunSessionTiming = "1"` (set it in the devtools, then reload). The native transport decodes frames in Rust, so there is no JS `state.decode`.

Measure a **p95** over several switches of a fixed workspace (N chats), not a single run; a before/after comparison of a code change belongs in a **separate git worktree** — this tree is shared by concurrent sessions.

---

## TypeScript development

```bash
npm run build        # compile all packages (core → runtime → cli)
npm run typecheck    # type check without emitting output (incl. the whiteboard editor and the design-preview agent)
npm run lint         # ESLint across packages/, apps/tauri-gui and apps/browser-extension
npm run format       # Prettier (writes files)
npm run format:check # Prettier (check only, for CI)
npm test             # Vitest (all packages)
npm run check        # lint + format:check + typecheck + test
```

### Package build order

The packages use TypeScript project references and must be built in dependency order:

```
packages/core → packages/runtime → packages/host
```

`npm run build` at the root handles this automatically via `tsc -b`. After editing `packages/runtime/src/whiteboard-editor/`, run `npm run whiteboard:bundle` (a test fails on a stale bundle).

### Adding a new tool

Do **not** grow `builtin-tool-executor.ts` with business logic. Follow the checklist in [packages/runtime/src/tools/AGENTS.md](../packages/runtime/src/tools/AGENTS.md) (section “New agent tool”). In short:

1. **Definition** — schema in `packages/runtime/src/tools/definitions/` (or extend an existing definitions file).
2. **Handler** — focused module under `definitions/handlers/<domain>-tool-handlers.ts`.
3. **Dispatch** — thin delegation line in `builtin-tool-executor.ts` (`tools/builtin-dispatch.inventory.test.ts` fails without one).
4. **Effects + risk** — a `TOOL_EFFECTS` row in `tools/tool-effects.ts` and a `DEFAULT_TOOL_RISK_MAP` entry in `agent/turn/tool-call/tool-risk-map.ts`.
5. **Chat catalog** — a chat tool joins a group in `tools/chat-tool-groups.ts`. The chat surface is fixed (`tools/chat-tool-surface.ts`) — there is no intent router; update the `chat-surface-final.test.ts` fingerprints.
6. **Presentation** — `agent/presentation/formatters/tool-labels.ts` + `agent/presentation/build-tool-presentation.ts` (`resolveToolPresentationIcon`).
7. **Prompt / verification** — prompt section only when needed; post-write checks hook into the post-write plane, not a new gate.
8. **Tests** — colocated `*.test.ts` for pure policy/handler logic.

Skipping steps 5–6 ships a tool that exists but never loads or is invisible in the GUI.

### Adding a new IPC action

1. Declare the method's params/result in `IpcMethodMap` (`packages/runtime/src/ipc/protocol.ts`) and add it to its domain set (`IPC_*_METHODS`).
2. Handle it in the domain processor under `packages/runtime/src/ipc/processors/` (routed by `ipc/action-router.ts`).
3. A new method is local-only: the Companion tier is an allowlist (`IPC_COMPANION_METHODS` in `ipc/method-risk-map.ts`), so add it there only if the phone needs it and it reaches no Mac path, process or consent. A code runtime's phone listener serves `companionMethodsFor("code")` (the same set minus chat-project and agent methods); an "always allow" style method must validate its params against the parked ask (`ipc/companion-remember.ts`). If it acts on one chat, list it in `contracts/ipc-session-scoped-methods.json`.
4. Check every client: Mac (`packages/swift-gui/Mokun/Services/MokunAPIService+<Domain>.swift`, models in `Mokun/Models/`), Companion (`packages/ios-gui`), Tauri (`apps/tauri-gui/src/infrastructure/runtime/`).

### Speech stream framing

`GET /api/speech/stream/<streamId>` (the `streamId` comes from `speechSynthesize` or `talkStart`; the route is authenticated like every other) answers `Content-Type: application/x-mokun-speech`, chunked, and stays open until an `end` frame. The body is a sequence of frames, defined in `packages/runtime/src/speech/speech-wire.ts` (encoder and test decoder):

```
[u32 LE headerLen][UTF-8 JSON header][u32 LE payloadLen][payload]
```

Every header has `kind` and a stream-wide `seq` (0, 1, 2 …).

| `kind`      | Header fields                                                                                                                                                                                                               | Payload                               |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `audio`     | `chunkId`, `sampleRate`, `format: "s16le"`, `channels: 1`, `textStart`, `textEnd`, `messageId?`, `rate?` (playback pace; the client stretches time, never pitch; absent = 1), `endOfChunk?` (the chunk's last, empty frame) | PCM, little-endian signed 16-bit mono |
| `chunk`     | `chunkId`, `text`, `lang`, `engine`, `textStart`, `textEnd`, `messageId?` (text output: the client synthesizes the words itself)                                                                                            | empty                                 |
| `interrupt` | `reason`: the runtime stopped the turn (barge-in); drop everything buffered                                                                                                                                                 | empty                                 |
| `end`       | `reason`: `done`, `stopped`, `cancelled`, `client_disconnected`, `idle`, `overflow`, `unavailable`, `failed`                                                                                                                | empty                                 |

`textStart` / `textEnd` are UTF-16 offsets into the text the chunk was cut from (the streamed answer of one model call in talk mode). A client tells the runtime what it played with `talkPlayback { chunkId }`; the stored answer is cut at the end of the last chunk reported. One reader per stream (a second gets 409); a talk stream survives a dropped connection for a grace period, a read-aloud stream does not. A client without on-device recognition sends the microphone as `POST /api/speech/talk/<sessionId>/audio` (body: PCM s16le, 16 kHz, mono, 100–300 ms per request; loopback and local clients only).

A phone that synthesizes on-device downloads the model files once from the Mac runtime. `GET /api/speech/models` answers `{ engines: [{ id: "supertonic" | "kokoro-zh", version, files: [{ name, size, sha256 }] }] }` for every complete engine folder (empty list when nothing is staged; the VAD model is not listed). `version` changes whenever the staged files change; `name` is the `/`-separated path inside the engine folder. `GET /api/speech/models/<engineId>/<name>` streams one listed file as `application/octet-stream` with `Content-Length`, and a single `Range: bytes=N-` or `N-M` answers 206 with `Content-Range` so a download resumes; any name the manifest does not list (traversal, encoded separators, symlinks out of the folder, the staging marker) is 404. Digests are computed once per file by streaming and cached by path, size and mtime. Both routes serve local and companion clients (`speech/speech-model-files.ts`, `ipc/speech-model-route.ts`).

---

## Swift development

### Project structure

```
packages/swift-gui/
├── Mokun.xcodeproj/          # Xcode project (hand-maintained pbxproj — the source of truth)
├── MokunTests/               # unit tests for pure Swift logic
└── Mokun/
    ├── App/                  # MokunApp (@main), MokunShellModal (CustomizePane), MokunControls, MokunFonts (MokunTheme, MokunRadius), menus, hot keys
    ├── Models/               # MokunModels(+…).swift — Swift mirror of the IPC wire (AgentState, settings, MCP, permissions)
    ├── ViewModels/           # @MainActor @Observable state + actions
    ├── Services/             # MokunAPIService(+Domain).swift IPC client, KeychainService, voice
    ├── Views/                # ContentView, MainShellLayout, ChatView, Settings/, Inspector/, Editor/, Chat/ …
    ├── Fixtures/, PreviewSupport/   # real IPC JSON for #Preview
    ├── RuntimeManager*.swift # spawns / pools / reaps the Node runtime
    └── Resources/            # Fonts; runtime/, tools/, python/, node … generated by bundle-runtime.sh
```

Shared presentation helpers for Mac + Companion live in `packages/MokunGUIKit` (a local Swift package referenced by the Xcode project). The Companion app is `packages/ios-gui` — see its [README](../packages/ios-gui/README.md).

### Adding a new view

1. Create the Swift file under `packages/swift-gui/Mokun/Views/`.
2. Register it in `project.pbxproj` (Xcode registers files explicitly): a `PBXBuildFile` entry, a `PBXFileReference` entry, the file in its `PBXGroup`, and the `PBXSourcesBuildPhase` — or add it through Xcode, which writes all four.
3. If it's a new page of the project settings, add a `CustomizePane` case (`App/MokunShellModal.swift`, plus `codePanes` / `chatPanes`) and route it in `projectResourceView` (`Views/Settings/SettingsView+ProjectGroup.swift`) and on the project's home (`Views/CodeProjectHomeTabs.swift`). The chat is the only detail view; Settings is a dialog over it (`ShellModalHost` in `Views/ShellModal.swift`).
4. A new setting is either app-wide or per project. App-wide: add the key to `GLOBAL_PROVIDER_SETTING_KEYS` (`packages/runtime/src/settings/global-setting-keys.ts`) and show it in a `SettingsCategory` (`Views/SettingsCategories.swift`). Per project (stored in `<workspace>/.mokun/settings.json`): show it in the matching project settings page (`Views/Settings/SettingsView+Project.swift`). Every key is classified once in `global-setting-keys.ts` (app-wide seedable / not seedable, project-safe, user-consent); `settings-layers.inventory.test.ts` fails an unclassified key. A user-consent key (anything that weakens a security plane or widens reach) applies from the tracked project file only when Mokun itself wrote it (per-key seal in the config dir, `settings-persistence.ts`), so a repo cannot ship it.

Use the shared controls and tokens (`MokunControls.swift`, `MokunTheme`) — `swift-client-boundary.inventory.test.ts` and [GUI-Design-Rules.md](GUI-Design-Rules.md) enforce them.

### Swift tests

```bash
npm run release:swift:ci   # macOS app, MokunGUIKit and Companion tests (needs full Xcode + an iPhone simulator)
```

---

## Linux / Windows client (Tauri)

`apps/tauri-gui` is a React SPA plus a thin Rust shell over the same runtime IPC; read its [PROJECT_MAP.md](../apps/tauri-gui/PROJECT_MAP.md) and [CONTRACTS.md](../apps/tauri-gui/CONTRACTS.md) first.

```bash
npm run tauri:sidecar:stage   # build TS and stage the runtime into src-tauri/resources/runtime (dev: workspace node_modules)
npm run tauri:native:dev      # run the desktop app (starts the Vite dev server on :1420)
npm run tauri:dev             # frontend only (Vite)
```

Checks: `npm run tauri:typecheck`, `npm run tauri:test`, `npm run tauri:build` (production web build of the frontend), and for `src-tauri/` `npm run tauri:native:check` / `tauri:native:lint` / `tauri:native:test` / `tauri:native:fmt:check`. End-to-end: `npm run tauri:e2e`.

Installers (.deb and .rpm on Linux, Mokun Setup on Windows, each for amd64 and arm64) are built on the target OS and architecture: `npm run tauri:sidecar:stage -- --release` (the pinned Node for the target via `scripts/stage-node.mjs`, production deps, models, design pack, Python, whisper.cpp — built on the host, so it needs cmake and a C++ compiler; portable baseline x86-64-v3 / armv8-a, no OpenMP, static MSVC runtime, see `whisperCmakeArgs` in `scripts/stage-whisper.mjs` — and the pinned LGPL ffmpeg for MP4 video export — `scripts/stage-ffmpeg.mjs` + `scripts/ffmpeg-pin.json`, Linux/Windows only, bump with `npm run ffmpeg:update-pin -- <autobuild-tag>` when the BtbN release disappears; strict — the pinned llama.cpp engine for local chat models — `scripts/stage-llama-cpp.mjs` + `scripts/llama-cpp-pin.json` → `llama-cpp/`, every target; Vulkan on Linux and Windows, falling back to the processor without a Vulkan driver; the arm64 Linux build needs glibc 2.38 (Ubuntu 24.04, Debian 13, Fedora 39) — on Windows the C++ runtime beside every binary that imports it, from the build host's Visual Studio — `scripts/stage-vc-runtime.mjs` — and the pinned Playwright Chromium for exports, the browser pane and browser verify — `scripts/stage-chromium.mjs` + `scripts/chromium-pin.json` → `ms-playwright/`, every target, ~320 MB of archives; re-pin with `node scripts/update-chromium-pin.mjs` after a Playwright upgrade), `npm run tauri:sidecar:verify`, then `npm --prefix apps/tauri-gui run native:build:release -- --bundles deb,rpm` on Linux or `node apps/tauri-gui/scripts/build-windows-installer.mjs` on Windows (the offline installer and its update feed from the install engine in `apps/tauri-gui/installer/` — updates in place, downloads only changed components; Windows on ARM also needs LLVM for `ring` and the VS ClangCL toolset for whisper.cpp; see its README). The manual **Desktop Apps Build** workflow (`.github/workflows/desktop-apps.yml`) does exactly this for each ticked target (Windows amd64/arm64 with the feed as a second artifact, Linux deb/rpm amd64/arm64 — deb and rpm of one architecture share one build — and the macOS app), uploads one artifact per target and can draft a GitHub release.

---

## Evals

Evals run against the installed app, never a separate harness: a script drives the running app's runtime over its authenticated IPC (`createSession` / `sendMessage`) and reads the session's trace (`traces/<sessionId>/*.jsonl`) and `sessions.db` afterwards. For an A/B, install each build in turn and swap the installed app between blocks.

```bash
npm run kv:truth -- <session.db> [sinceEpochMs] [untilEpochMs]   # measured KV-cache reuse from a Cache-Hunter capture
mokun hardening design-moments [--since-hours <n>]               # p50 / p90 per design moment from the app's traces
```

---

## Scripts

| Script                                       | Description                                                                                                                                                                                 |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `./scripts/bundle-runtime.sh`                | Builds TypeScript and bundles runtime, models, tools and Python into the app's Resources                                                                                                    |
| `./scripts/bundle-runtime.sh --skip-install` | Same but skips the root `npm ci` (the production `node_modules` are always rebuilt)                                                                                                         |
| `./scripts/sync-to-xcode.sh`                 | Builds TypeScript incrementally, copies only the dists, without test files, into `Resources/runtime` and its installed `@mokun` packages (no deps), then bundles the entry points           |
| `./scripts/bundle-native-tools.sh`           | Re-bundles `rg`, `ast-grep` and `mokun-platform` into `Resources/tools`                                                                                                                     |
| `node scripts/generate-app-icons.mjs`        | Renders every app icon — macOS, iPhone, Windows / Linux (`tauri icon`) and the browser extension — from `marketing/mokun_website/assets/img/hand/app-icon.svg`                              |
| `npm run bundle:update-deps`                 | Updates bundled dependency versions (`-- --lock-only [--refresh a,b]` regenerates `scripts/bundle-package-lock.json`, re-resolving the named transitives; the root `overrides` apply to it) |
| `npm run bundle:sync-pin`                    | Regenerates `scripts/bundle-dep-pin.json`                                                                                                                                                   |
| `node scripts/dialog-approval-summary.mjs`   | Approval rate of the permission dialogs a person answered, per forcing guard, from the session traces; flags a guard allowed almost every time as a calibration bug                         |

---

## Environment variables

The ones a contributor sets most often; every `MOKUN_*` variable the product reads, with where it is read, is in [Environment.md](Environment.md).

| Variable                      | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MOKUN_BASE_URL`              | Provider URL for CLI commands (`models …`) and the GUI runtime's fallback when persisted provider settings fail (default `http://localhost:1234/v1`)                                                                                                                                                                                                                                                                                                            |
| `MOKUN_API_KEY`               | API key for the same (default `lm-studio`)                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `MOKUN_DEFAULT_MODEL`         | Default model ID when none is selected                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `MOKUN_REQUEST_TIMEOUT_MS`    | Provider request timeout for that gateway (default `1200000`)                                                                                                                                                                                                                                                                                                                                                                                                   |
| `MOKUN_GUI_MODE`              | `code` (default) or `chat` — which surface `gui run` starts in (set by the Mac app and the Tauri shell)                                                                                                                                                                                                                                                                                                                                                         |
| `MOKUN_LOG_FORMAT`            | `jsonl` writes the GUI server's stderr (`runtime.log`) as one JSON object per line (`ts`, `pid`, `role`, `tag`, `msg`, fields); default is text lines stamped `<ISO ts> pid=<pid> gui-server:<mode> <line>`                                                                                                                                                                                                                                                     |
| `MOKUN_SESSION_TIMING`        | `1` logs `[session-timing] <op> <ms>ms` for the session load/switch/list pipeline on both halves of the IPC boundary, plus runtime event-loop `loop.*` / `sqlite.*` lines (see [Profiling session load/switch latency](#profiling-session-loadswitch-latency))                                                                                                                                                                                                  |
| `MOKUN_KNOWLEDGE_HOST`        | Where the project knowledge index runs: `worker` (default wherever the built `dist/` entry exists: its own `worker_thread`, so its SQLite, extraction and scoring never hold the runtime's event loop; asked for without a built entry it runs as `loopback`), `direct` (in the runtime process; the default for source runs such as tests) or `loopback` (the worker protocol in-process, for tests). Logged once per open as `[project-knowledge] index host` |
| `MOKUN_RESOURCES`             | Path to the app's Resources directory (set by the Mac app / Tauri sidecar)                                                                                                                                                                                                                                                                                                                                                                                      |
| `MOKUN_DEV_RUNTIME`           | `1` lets a Release-configuration Mac build use the repo's `packages/host/dist`                                                                                                                                                                                                                                                                                                                                                                                  |
| `MOKUN_EMBEDDING_MODEL_DIR`   | Override the bundled embedding-model parent dir (else derived from `MOKUN_RESOURCES`)                                                                                                                                                                                                                                                                                                                                                                           |
| `MOKUN_EMBEDDING_MODEL_REPO`  | Dev only: HF repo to fetch the embedding model from when not bundled                                                                                                                                                                                                                                                                                                                                                                                            |
| `MOKUN_EMBEDDING_DTYPE`       | Embedding quantization (default `q4`; falls back to `q8` if only quantized weights are bundled)                                                                                                                                                                                                                                                                                                                                                                 |
| `MOKUN_EMBEDDING_CACHE_DIR`   | Dev only: where the auto-downloaded embedding model is cached                                                                                                                                                                                                                                                                                                                                                                                                   |
| `MOKUN_NPM_IGNORE_SCRIPTS`    | Set to `1` by the runtime when `npmIgnoreScripts` is enabled in project settings                                                                                                                                                                                                                                                                                                                                                                                |
| `MOKUN_ANALYSIS_PYTHON`       | Interpreter for `run_analysis` (else the bundled CPython, else the JS fallback)                                                                                                                                                                                                                                                                                                                                                                                 |
| `MOKUN_FFMPEG`                | ffmpeg for MP4 video export (else the bundled `$MOKUN_RESOURCES/ffmpeg` on Linux/Windows, else PATH); macOS encodes through the platform helper first                                                                                                                                                                                                                                                                                                           |
| `PLAYWRIGHT_BROWSERS_PATH`    | Browser dir for `workspace_browser_verify` (else `Resources/ms-playwright` beside the bundled node)                                                                                                                                                                                                                                                                                                                                                             |
| `MOKUN_COMPANION_BIND`        | Companion listen mode (`gui run --companion`): bind address (default `127.0.0.1`); the token is the persisted companion token                                                                                                                                                                                                                                                                                                                                   |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Export the harness trace stream as OpenTelemetry (OTLP/HTTP JSON to `/v1/traces` + `/v1/metrics`); unset = off, no network. Also honors `OTEL_EXPORTER_OTLP_{TRACES,METRICS}_ENDPOINT`, `OTEL_{TRACES,METRICS}_EXPORTER=none`, `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES`, `OTEL_SDK_DISABLED`                                                                                                                                                             |
| `OTEL_EXPORTER_OTLP_HEADERS`  | `key=value,…` request headers for the exporter (e.g. an API key)                                                                                                                                                                                                                                                                                                                                                                                                |
| `OTEL_LOG_USER_PROMPTS`       | `1` also exports tool arguments/output (secret-redacted, truncated); default exports names, timings, tokens and cost only                                                                                                                                                                                                                                                                                                                                       |

---

## Documentation

User-facing guides live in [`docs/`](../docs/). Start at [Home.md](Home.md). Key references for harness work:

- [Verification Harness](Verification-Harness.md) — auto-verify, scan tools, done gates, regressions
- [Agent Loop](Agent-Loop.md) — orchestrator turn cycle and completion gates
- [Guardrails](Guardrails.md) — permissions, supply-chain shell policy
- [AGENTS.md](../AGENTS.md) — contributor conventions (planes, KV cache, tool checklist); [Code map](Code-Map.md) — concern → owner module

Dated audits and adoption plans are internal working papers under `docs/tracker/` (gitignored) — not product documentation, and not proof of current behavior.

---

## Release checklist

The **CI** workflow (`.github/workflows/ci.yml`, `ubuntu-24.04`) runs on every pull request and every push to `main`: typecheck, format, lint, the type-aware lint and open-range ratchets, the runtime / cli / core tests and the Tauri web client's typecheck, tests and production build. Two workflows run only when their files change: **Swift apps** (`swift-apps.yml`, `macos-26`) builds and tests the Mac app, the Companion and MokunGUIKit, **Tauri native** (`tauri-native.yml`) formats, lints and tests the Rust shell on Linux and Windows and the Windows installer. GitHub has few free Macs: a Swift run that ends with "The job was not acquired by Runner" found none and says nothing about the code, so re-run it. The **Release** workflow (`.github/workflows/release.yml`) runs on a `v*` tag: it builds every download, signs and notarizes the Mac app, signs the update feeds of Mac and Windows and ends in a draft release ([docs/Releasing.md](Releasing.md)). Build macOS App and Desktop Apps Build below are started by hand (`workflow_dispatch`); what they build is unsigned. `npm run release:signing:check` only validates the signing environment variables when `MOKUN_ENABLE_MACOS_SIGNING=true` / `MOKUN_ENABLE_WINDOWS_SIGNING=true`.

The **Security Audit** workflow (`.github/workflows/security-audit.yml`) runs every night and on every change to a dependency manifest or lockfile: the bundle freshness gate (shipped runtime tree, stale accepted advisories in `scripts/bundle-audit-baseline.json`, missed Node security releases for the pinned Node, and a llama.cpp engine that misses a published security fix or is older than one monthly update round), `npm audit` of each workspace's production deps through `scripts/release/npm-audit-gate.mjs` (fails on high / critical advisories the same baseline does not accept) and `cargo audit` of the Tauri shell (accepted advisories, each with its reason: `apps/tauri-gui/src-tauri/.cargo/audit.toml`). Advisory databases change daily, so these checks stay out of the build scripts. Dependabot (`.github/dependabot.yml`) opens the update PRs, with packages that must move together in one PR; its `ignore` list names every package we hold back and what it waits for (security updates still come). The llama.cpp engine is updated in the same round with `npm run llama-cpp:update-pin`: it takes the newest release that has been out for three days (`-- <tag>` for a certain one), records the digests of all five targets and moves the pin only when the new server starts and still knows every option Mokun passes. A PR that changes a runtime dependency also needs `npm run bundle:update-deps -- --lock-only` on its branch, or the gate reports a stale staging lock.

The **Secret Scan** workflow (`.github/workflows/secret-scan.yml`) runs gitleaks over the full history with `.gitleaks.toml`; an allowlist entry names a fixture or digest file and its reason. The **CodeQL** workflow (`.github/workflows/codeql.yml`) scans the workflows, TypeScript, Python and Rust on every push and pull request to `main` and once a week. Swift is not scanned: GitHub's hosted Macs do not get through a build of the Mac app under CodeQL. GitHub's default setup must stay off (Settings → Code security), because GitHub rejects the workflow's results while it is on.

1. **Gates** — CI, Swift apps and Tauri native are green for the commit. The full local run adds what no workflow covers, the coverage ratchet and the evidence files:

   ```bash
   brew install ripgrep ast-grep cmake
   npm ci
   npm run release:prepare            # check, type-aware lint + open-range + coverage ratchets, build,
                                      # release manifest, signing check, bundle freshness, quality artifact
   ./scripts/bundle-runtime.sh --skip-install
   npm run release:swift:ci           # macOS app, MokunGUIKit, Companion tests
   npm run release:bundle:freshness && npm run release:manifest
   npm run release:readiness:artifact # quality evidence + checklist from the gate receipts → artifacts/
   ```

   Wrap a producer in `node scripts/release/ci-gates.mjs run <gate-ids> <command…>` and it records a receipt (exit status, command, candidate hash over HEAD + tracked/untracked changes) in `artifacts/ci-gate-results.json`; `npm run release:ci:gates` composes `artifacts/ci-gates.json`. A gate passes only on a receipt for the current source candidate — an environment flag such as `MOKUN_CHECK_PASSED=true` does not count.

2. **Version** — one release version for the Mac app, the Tauri apps, the Companion and the bundled runtime: the root `package.json` `version`. `node scripts/release/version.mjs set <minor | patch | major | x.y.z>` writes it into every workspace manifest and lockfile, `tauri.conf.json`, the Tauri and installer crates and `MARKETING_VERSION` of both Xcode projects; `scripts/release/version.inventory.test.mjs` fails when one of them disagrees (never edit them by hand). The browser extension keeps its own version for its store. Semantic versioning without pre-release suffixes (Apple refuses `1.2.0-beta.1`):
   - **minor** — the regular release from `main`, every one to two weeks once the gates are green and the build was used live; what is not done waits for the next one.
   - **patch** — only a fix for a bug people hit in the current release.
   - **major** — a break for people: a data or settings migration without a way back, a dropped OS version, a Companion that can no longer talk to an older Mac.

   The **build number** (`CFBundleVersion`, the Windows update feed's `build`) is the commit count of HEAD from `scripts/release/build-number.mjs`: it only grows, the updaters compare it, and a beta of the same version is told apart by it. It refuses a shallow clone; workflows check out with `fetch-depth: 0` (`filter: blob:none`). Local release builds pass `CURRENT_PROJECT_VERSION=$(node scripts/release/build-number.mjs) MOKUN_BUILD_HASH=$(git rev-parse HEAD)` to `xcodebuild`. The release itself (bump, notes in `docs/releases/`, tag, draft, publish): [docs/Releasing.md](Releasing.md).

3. **Build** — locally: `xcodebuild -project Mokun.xcodeproj -scheme Mokun -configuration Release -skipPackagePluginValidation build` after the bundler (see [packages/swift-gui/AGENTS.md](../packages/swift-gui/AGENTS.md)). In CI: the **Build macOS App** workflow (`.github/workflows/build-macos-app.yml`) bundles the runtime and uploads one artifact with an unsigned `Mokun-<version>-<build>-<sha>.dmg` (step 4), the same app as `.app.zip` and their `checksums.txt` (`CODE_SIGNING_ALLOWED=NO`, version and build number from step 2). The Release workflow calls it with `release: true`, which signs, notarizes and staples the image and writes the Sparkle appcast.
4. **Disk image** — Build macOS App runs it; by hand, `./scripts/build-dmg.sh --app path/to/Mokun.app` writes `dist/<name>-<version>.dmg`: the drag-to-install window (app left, an Applications link right, the branded background from `packages/swift-gui/dmg/`, the app icon as volume icon). Names and version come from the app's `Info.plist`. Finder lays the window out, so it runs in a logged-in session, and from a terminal the first run asks for permission to control Finder. With a Developer ID certificate add `--sign "Developer ID Application: … (TEAMID)"` and `--notarize <notarytool keychain profile>` (sign, submit, wait, staple). The background master is `packages/swift-gui/dmg/background.svg`; after editing it run `node scripts/render-dmg-background.mjs` and commit the two PNGs. Icon positions in the script and the drawing must stay in step.
5. **Linux / Windows** — the **Desktop Apps Build** workflow (see above); its macOS target runs Build macOS App.

Ratchet details: the type-aware lint baseline is a multiset of finding identities (path, rule, statement token hash), so line drift creates no new findings and a removed finding cannot pay for a new one in the same category. The empty-catch inventory (`error-observability.inventory.test.ts`) allows no empty catch block in productive runtime/cli code; comments such as `ignore` or `best effort` do not approve one. Code that continues past an error on purpose calls `noteSuppressedError(site, error, kind)` (`utils/unknown-error.ts`): `best-effort` (something did not happen) is written once per site and error kind to stderr / `runtime.log`, `probe` (the throw is the answer) only with `MOKUN_DEBUG_SUPPRESSED=1`.
