# Contributing to Mokun

Thanks for taking an interest. Mokun is a **local-LLM-first** coding harness: a Node.js runtime with a native macOS SwiftUI app, an iPhone Companion, and a Tauri client for Linux/Windows. Product docs start at [`docs/Home.md`](docs/Home.md). Design rules for agents and humans live in [`AGENTS.md`](AGENTS.md) — read that before growing the orchestrator or adding tools.

## Prerequisites

- macOS Tahoe 26+ / Apple Silicon and Xcode 26+ (Swift 6) for the Mac app and Companion
- Node.js — exactly the release the app bundles (see [`.nvmrc`](.nvmrc); `nvm install` picks it up, npm warns on any other version)
- Ripgrep (`brew install ripgrep`); for a full app bundle also `ast-grep` — `bundle-runtime.sh` fails without them (`cmake` optional, for the bundled whisper.cpp)
- For the Tauri client: a Rust toolchain (and the WebKitGTK build dependencies on Linux)

## Build & test

```bash
npm install
npm run build
npm run typecheck
npm test
```

Release-readiness equivalents:

```bash
npm run check                    # canonical Node gate (lint, format, typecheck, vitest)
npm run release:prepare          # full Node release pipeline + quality artifact
npm run release:swift:ci         # macOS Mokun + MokunGUIKit + Companion tests (requires Xcode)
npm run release:ci:gates         # required vs observe-only gate report → artifacts/ci-gates.json
npm run lint:type-aware:ratchet  # type-aware ESLint; fails only on growth of ratcheted rules
npm run test:coverage:ratchet    # critical policy coverage no-regression
npm run deps:open-range:ratchet  # no newly added direct dep may use ^/~ open ranges
```

`npm run release:prepare` also runs the type-aware lint, open-range and critical-coverage ratchets before the quality evidence artifact.

Public contract, setting, or schema changes should update the matching public docs, or note `docs: n/a` with a one-line rationale in the PR/commit body.

macOS app:

```bash
npm run build                             # a Debug build runs the repo's packages/cli/dist
open packages/swift-gui/Mokun.xcodeproj   # Cmd+R
./scripts/bundle-runtime.sh               # Release builds: bundle first (--skip-install after deps exist)
```

Do **not** interrupt `npm ci` inside the bundler.

Tauri client (Linux/Windows):

```bash
npm run tauri:sidecar:stage && npm run tauri:native:dev
npm run tauri:typecheck && npm run tauri:test
```

Details: [`docs/Development.md`](docs/Development.md).

## Where code goes

| Area                                                   | Package                                                                     |
| ------------------------------------------------------ | --------------------------------------------------------------------------- |
| Agent loop, tools, IPC, memory                         | `packages/runtime`                                                          |
| CLI / GUI server composition                           | `packages/cli`                                                              |
| Shared config/paths                                    | `packages/core`                                                             |
| macOS UI                                               | `packages/swift-gui`                                                        |
| iPhone Companion                                       | `packages/ios-gui`                                                          |
| Shared Swift presentation helpers                      | `packages/MokunGUIKit`                                                      |
| macOS platform helper (OCR, PDF, transcription)        | `packages/platform-helper`                                                  |
| Linux/Windows client (React + Rust shell)              | `apps/tauri-gui`                                                            |
| Chrome / Edge / Brave extension for the `browser` tool | `apps/browser-extension` (`npm run ext:typecheck`, `ext:test`, `ext:build`) |

Business logic stays in **runtime**. Every client (Swift, iOS, Tauri) is presentation + API client only. Inside runtime use **relative** imports — never `@mokun/runtime` from within runtime.

## Harness rules (short)

- Prefer **mechanisms over patches** (planes in `agent/airlock/`, `agent/policy/`, `agent/evidence/`, …) — see AGENTS.md.
- New tools need definition, handler, dispatch, effects/risk rows, a chat catalog group for chat tools (the chat surface is fixed — no intent router), plus presentation labels/icons. Full checklist: `packages/runtime/src/tools/AGENTS.md` (“New agent tool”).
- Keep modules small (target ≤400 lines; 650+ is a refactor trigger).
- Do not commit secrets, `.env` files, or live API keys. Keys belong in the OS keychain via the app.

## Pull requests

- One concern per PR when possible.
- Include tests for pure policy / formatters.
- Do not mix unrelated WIP (Settings UI + harness policy in one PR).

## Public launch / internal plans

Maintainer engineering trackers live under local `docs/tracker/` (gitignored). They record intent and history, not current behavior — the code is the source of truth. They are not required reading to use the product.

## License

Apache-2.0 — see [`LICENSE`](LICENSE).
