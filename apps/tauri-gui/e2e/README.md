# Tauri Desktop E2E

Status: specifications and runner configuration typecheck; shipping-target
execution is not yet accepted

These tests drive a real packaged application through `tauri-driver` and
WebdriverIO. They are the native evidence plane for sidecar startup,
authentication, streaming, reconnect, desktop capabilities, process cleanup and
visual capture. Browser or mocked Tauri tests do not replace them.

Open work and release gates are tracked in
`apps/tauri-gui/TAURI_COMPLETION_TRACKER.md`.

## Supported runners

`tauri-driver` does not support macOS. Run the suite on:

- Linux with WebKitWebDriver and a real or virtual display;
- Windows with a matching WebView2/msedgedriver installation.

Tests used for release acceptance must run against an installed or package-shaped
artifact produced on the same target OS, not only `tauri dev`.

## Existing specifications

| Spec                       | Intended flow                                                                                   | Current evidence                                                                                 |
| -------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `chat.e2e.ts`              | Launch, sidecar ready, session selection/creation, send, stream and cancel                      | Written; no accepted Linux/Windows packaged run recorded                                         |
| `runtime-reconnect.e2e.ts` | Kill runtime, surface reconnect, recover fresh snapshot, preserve transcript, clean descendants | Written; native lifecycle is implemented, but no accepted packaged Linux/Windows run is recorded |
| `visual-parity.e2e.ts`     | Capture deterministic application states                                                        | Creates its artifact directory; accepted target-native diff matrix remains open                  |

The local `scripts/parity-captures/diff-pixels.mjs` diagnostic compares every
RGB pixel, rejects dimension mismatch, writes per-screen heatmaps and a JSON
report, and exits non-zero for unmatched paired screens. It is not a release
acceptance gate until icon masks and target-specific tolerances exist.

The specs are executable intent, not proof that their expected behavior currently
works. The reconnect spec uses the runtime's authenticated lease files to scope
PID/PGID cleanup; it never sweeps unrelated `node.exe` processes.

## Runner prerequisites

Install the platform requirements and build the package on that platform:

```bash
cargo install tauri-driver --locked
npm ci
npm --prefix apps/tauri-gui run native:build:release
npm --prefix apps/tauri-gui run e2e
```

Required environment:

| Variable             | Meaning                                                                  |
| -------------------- | ------------------------------------------------------------------------ |
| `MOKUN_APP_BINARY`   | Absolute path to the target app executable                               |
| `MOKUN_E2E_PROVIDER` | Deterministic local provider fixture; tests must not call a hosted model |

Start `tauri-driver` on `127.0.0.1:4444` unless the runner configuration is
updated consistently. The provider fixture, app version, backend build hash,
protocol version, OS, WebView version, scale factor, theme, locale and fixture
hash must be written to the test artifact metadata.

## Required functional matrix

Before beta, packaged E2E must cover:

- first launch, sidecar startup and incompatible/missing sidecar errors;
- initial snapshot before any patch and high-rate ordered stream delivery;
- late callbacks from an obsolete connection;
- runtime kill, WebSocket close, failed restart and successful reconnect;
- session create/select/rename/delete/fork and generating-session preservation;
- send, stream, cancel, queue, regenerate/edit if supported and prompt resolution;
- attachment/project-document picker grants, forged/reused grant denial and upload failure;
- provider credential update, including multiple `custom:<id>` slots;
- MCP trust/auth/error flows and reconnect;
- workspace list/read/save, files changed and checkpoint undo;
- artifact/static preview plus hostile interactive-preview denial;
- window controls, menus, keyboard shortcuts, open/reveal and save dialogs;
- explicit app quit and zero owned runtime descendants;
- updater flow (the signed feed exists, packaged evidence does not).

## Required security matrix

Run negative tests against the packaged binary:

- no runtime token in renderer state, URL, logs or preview content;
- preview/iframe cannot invoke Tauri commands;
- forged, expired, reused and cross-webview grants fail;
- outside-workspace reads/writes and path-indirection escapes fail;
- required sandbox absence produces no untrusted process launch;
- protected credentials are absent from child environments and diagnostics;
- cancellation/crash/update leave no descendant, proxy listener or temporary grant.

## Visual matrix

The visual suite must compare, not just capture:

- Swift reference and Tauri results for light/dark themes;
- 1920×1003, 1440×900, 1280×820 and minimum-window layouts;
- Linux WebKitGTK and Windows WebView2 at supported 100–200% scale factors;
- resting, hover, focus, pressed, selected, disabled, loading, error and empty states;
- icon-only masks plus individually reviewed OS-native exceptions.

Store the input images, diff image, threshold, masked regions and approval result.
A global similarity number without region evidence is insufficient.

## Current CI status

`ci.yml` runs the web client's typecheck, tests and build on pull requests,
`tauri-native.yml` the Rust checks on Linux and Windows when that code changes, and
`release.yml` runs on a `v*` tag. None of them makes packaged E2E a gate.
No accepted Linux or Windows run is recorded in this repository snapshot.

Release readiness requires automated target runners, retained screenshots/logs,
and a hard failure when functional, security or visual assertions fail.
