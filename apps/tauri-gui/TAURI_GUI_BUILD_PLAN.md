# Mokun Tauri GUI — Build and Delivery Plan

> **Planning paper from September 2026, before the first release.** Mokun has shipped for Windows and Linux since
> 1.0.0. What exists today is in [`PROJECT_MAP.md`](PROJECT_MAP.md), how it is released in
> [docs/Releasing.md](../../docs/Releasing.md). Percentages, test counts and "alpha" below describe the state of that time.

Status: architecture implemented in part; delivery program active

Last verified: 2026-09-14

The Tauri application is no longer a planning-only scaffold. It is a substantial
internal-alpha implementation with a React frontend, Rust native shell, shared
Mokun backend sidecar, unit/component tests, visual reference captures and manual
Linux/Windows build workflows.

This document describes the target architecture and delivery sequence. The only
active task list is `apps/tauri-gui/TAURI_COMPLETION_TRACKER.md`.
See [`CONTRACTS.md`](CONTRACTS.md) for invariants,
[`PROJECT_MAP.md`](PROJECT_MAP.md) for current owners and
`apps/tauri-gui/docs/SWIFT_PARITY_STATUS.md` for evidence.

## 1. Product goal

Ship Mokun as a first-class Windows and Linux desktop application using the same
runtime, IPC behavior, data and product semantics as the SwiftUI application.

The target is 1:1 visual and interaction parity with Swift for:

- information hierarchy and layout;
- typography, wrapping, density and spacing;
- colors, borders, radii, shadows and elevation;
- control states, dialogs, popovers and navigation;
- motion, streaming reveal, scroll anchoring and focus behavior;
- loading, empty, error, offline and reconnect states;
- keyboard and accessibility behavior.

Icons may use equivalent platform-neutral glyphs. Platform-native rasterization,
window shadows and unavailable macOS vibrancy may use narrow documented
tolerances. They do not permit changed geometry or weaker polish.

First production targets:

- Windows 11 x86_64 with WebView2 and NSIS;
- an explicitly documented Linux x86_64 baseline with WebKitGTK, shipped as `.deb` and `.rpm`;
- additional Linux package formats after the primary matrix is stable.

ARM packaging remains possible but does not substitute for x86_64 release
evidence. Existing local Linux ARM artifacts are development evidence only.

## 2. Current state

Implemented today:

- React 19 + TypeScript + Vite application;
- chat/code shell, sessions, projects, providers, MCP, memory, skills, DocSync,
  settings, inspector, file/editor and interaction surfaces;
- canonical backend reuse through the existing Mokun GUI server;
- Rust sidecar lifecycle, ready-line parsing, authenticated HTTP/WebSocket bridge,
  Tauri channel and OS credential adapter;
- manual target-native sidecar staging and manifest verification;
- the release workflow (`.github/workflows/release.yml`) with Linux `.deb` / `.rpm` and the Windows installer;
- 483 passing frontend tests across 110 files at the 2026-09-14 verification;
- 58 Swift baseline images and 20 deterministic Tauri captures;
- a full-frame RGB diagnostic that currently reports all 16 valid pairs close,
  0 different and 1 explicitly unpaired state; no full screen has reached the
  deliberately stricter match threshold yet.
- bundled Geist Sans 1.7.2 for SF-style chrome, bundled TeX Gyre Pagella for
  Palatino-style prose, and a compact Swift-equivalent empty-chat composer.

Not yet established:

- packaged Linux/Windows proof of initial synchronization and reconnect;
- native Rust test/clippy execution in the current environment;
- secure opaque file-grant enforcement;
- interactive preview isolation;
- mandatory Linux/Windows execution sandbox;
- complete Swift action-to-IPC-to-Tauri feature parity;
- accepted automated pixel comparison across targets and scale factors;
- packaged Linux/Windows E2E and clean-install proof;
- signed updater, release signing and publication gates;
- green repository quality ratchets.

Therefore the current classification is **advanced internal alpha**.

## 3. Architecture

```text
React features
  -> application stores and command hooks
  -> RuntimeClient
  -> Tauri invoke/channel
  -> Rust native transport and sidecar lifecycle
  -> authenticated loopback Mokun GUI server
  -> packages/runtime agent, tools, IPC and persistence
```

Principles:

- `packages/runtime` owns business logic and policy.
- `packages/host` composes and serves the backend.
- Rust owns only native lifecycle, transport, credentials, capabilities, safe
  dialogs/opening, preview boundaries and updater integration.
- React owns presentation and client interaction state.
- Runtime presentation metadata is rendered directly; the Tauri client does not
  derive labels or semantic steps from glyph strings.
- Product data remains in existing stores; there is no Tauri database.
- One owner handles connection/reconnect and one owner handles execution
  confinement.

The browser webview cannot authenticate directly because the server token must
not enter frontend state and browser WebSocket APIs cannot set the required
header. The Rust transport adapter is therefore intentional and remains narrow.

## 4. Delivery stages

### Stage A — Correct connected alpha

Goal: make the current feature set trustworthy during runtime startup, streaming,
loss and reconnect.

Required outcomes:

- native connection IDs and delivery indices survive unchanged;
- the initial snapshot is an explicit delivery barrier;
- stale events and stale requests are rejected;
- socket/runtime loss reaches one reconnect state machine;
- reconnect restores from a fresh snapshot without transcript corruption;
- packaged reconnect E2E passes on Linux and Windows;
- custom provider credentials persist correctly;
- privileged file flows consume native grants instead of renderer paths.

### Stage B — Secure feature-complete beta

Goal: every supported Swift product action works through canonical backend owners.

Required outcomes:

- complete executable feature matrix for chat, sessions, projects, providers,
  MCP, memory, skills, DocSync, settings, inspector, terminal and editor;
- required Sandbox Runtime integration for all untrusted subprocess paths;
- interactive previews isolated in an unprivileged origin/webview, or disabled in
  favor of safe static/source preview;
- minimum Tauri command permissions and denial tests;
- target-native dependencies and clean packaged startup on both operating systems;
- no silent fallback for unavailable native capability.

### Stage C — Pixel-parity release candidate

Goal: the Tauri application looks and feels like the Swift application, with
icons and reviewed OS-native differences as the only exceptions.

Required outcomes:

- deterministic Swift/Tauri fixture and screenshot matrix;
- light/dark, responsive, focused, hovered, selected, loading and error captures;
- Linux WebKitGTK and Windows WebView2 coverage at supported scale factors;
- normalized geometry within one CSS pixel;
- approved non-icon pixel tolerance with no broad masks;
- matching motion and interaction timing;
- accessibility and keyboard completion;
- performance budgets and split loading for rich renderers/editor.

### Stage D — Production release

Goal: reproducible, signed, supportable delivery.

Required outcomes:

- automatic pull-request quality checks;
- packaged WebDriver E2E and security tests on Linux and Windows;
- Windows code/installer signing and signed updater feed;
- checksums, SBOM, licenses and build provenance;
- clean install, upgrade, uninstall and forward-recovery evidence;
- all root AGENTS quality gates green;
- no open P0/P1 tracker item.

## 5. Functional parity program

Parity is measured by behavior, not the presence of a component.

For every Swift capability, record:

| Field                | Required evidence                                  |
| -------------------- | -------------------------------------------------- |
| Swift reference      | ViewModel/action/API owner and observable behavior |
| Backend authority    | Existing IPC method/event or required extension    |
| Tauri implementation | React/Rust owner without duplicated policy         |
| Unit evidence        | Reducer, decoder, formatter or component tests     |
| Native evidence      | Real sidecar/command/channel integration           |
| Packaged evidence    | Windows and Linux E2E from installed artifacts     |
| Visual evidence      | Paired state capture and approved diff             |
| Capability variance  | Explicit reason and user-facing unavailable state  |

The matrix covers:

- chat generation, streaming, tools, thinking, todos, citations and telemetry;
- composer actions, attachments, model/thinking/goal controls;
- session CRUD, search, focus (parallel chats with runtime `sessionActivity`), fork, export and generating state;
- projects, workspace selection, documents, read-only paths and appearance;
- providers, custom slots, credentials, role models and connection tests;
- MCP lifecycle, authentication, trust, resources and errors;
- memory, skills and DocSync;
- every settings category;
- inspector Overview, Files, Artifacts, Media, Run log and Terminal;
- workspace editor, Git changes, checkpoint undo and open/reveal;
- desktop menus, shortcuts, window chrome, dialogs and updater.

## 6. Visual parity program

### Reference control

- Pin the exact Swift commit, fixture state, locale, timezone, font files, theme,
  animation state, viewport and scale for each baseline.
- Recapture a baseline only when the Swift product intentionally changes.
- Store the old/new comparison and approval; never overwrite evidence silently.

### Capture matrix

At minimum capture:

- 1920×1003 reference viewport;
- 1440×900 and 1280×820 common windows;
- minimum supported width/height and compact-panel behavior;
- light and dark themes;
- Windows 100%, 125%, 150% and 200% display scaling where available;
- Linux 100%, 125%, 150% and 200% compositor scaling where supported.

Each major surface needs empty, populated, loading, error and interaction-state
captures. Popovers, dialogs, focus rings, selection, hover and pressed states are
part of parity.

### Acceptance model

- Normalize screenshots to CSS-pixel geometry before comparison.
- Require component bounds and split positions within one CSS pixel at 1×.
- Mask only icon glyph pixels and named platform-native exceptions.
- Keep icon container, alignment, padding and state styling inside comparison.
- Use a small reviewed anti-aliasing tolerance for text; structural differences
  cannot hide inside a global percentage.
- Fail CI on a new unapproved region or missing capture.

## 7. Platform plan

### Windows

- Build and test on Windows, not by cross-compiling from macOS.
- Bundle target-native Node, production dependencies and approved PowerShell 7.
- Test Unicode/long paths, junctions, non-admin use, Defender and profile paths.
- Test frameless window controls and DPI transitions across monitors.
- Verify Job Object cleanup, while treating it only as lifecycle management.
- Sign binaries/installers and validate Mokun Setup install, upgrade and uninstall.

### Linux

- Define supported distributions, WebKitGTK floor, X11/Wayland and desktop matrix.
- Bundle or declare every native dependency honestly.
- Test fractional scale, file dialogs, external open/reveal, clipboard and window chrome.
- Validate the `.deb` and `.rpm` on clean machines.
- Prove sandbox setup and denial behavior on the supported baseline.

## 8. Security plan

Release-blocking controls:

- runtime token never reaches renderer state, URL, logs or preview content;
- no renderer-selected arbitrary origin, executable, environment or privileged path;
- opaque, scoped, expiring file/preview grants are consumed natively;
- preview content has no Tauri/runtime/main-window authority;
- all untrusted subprocesses use the existing runtime sandbox owner with required
  enforcement or are unavailable;
- child environments exclude product/provider/IPC/OAuth secrets;
- updates are signed and installed only after runtime/data quiescence;
- capability and denial tests run against packaged artifacts.

See [`REUSE_AND_SANDBOX_DECISIONS.md`](REUSE_AND_SANDBOX_DECISIONS.md) for the
selected integration direction.

## 9. Build and CI plan

Workflows today:

- `ci.yml`: typecheck, component tests and production build of the web client on
  every pull request and every push to `main`;
- `tauri-native.yml`: Rust format, Clippy and tests of the shell on Linux and
  Windows and of the Windows installer, when their files change;
- `desktop-apps.yml`: unsigned test builds of single targets, started by hand;
- `release.yml`: the release from a `v*` tag, with Linux deb/rpm, Windows Mokun
  Setup and its signed update feed and the notarized Mac app, as a draft.

Before beta, pull requests must automatically run app checks and Rust tests on
both targets. Before release, the workflow must additionally run sidecar manifest
verification, installed/package smoke, WebDriver E2E, sandbox/security tests and
visual comparison. Release publication must depend on those results rather than
only successful compilation.

The sidecar bundle always comes from existing shared build/dependency owners. A
macOS `node_modules` tree must never be copied into Windows or Linux artifacts.

## 10. Performance, accessibility and quality

Required before release:

- split/lazy-load Mermaid, KaTeX, editor and preview code from the current large
  main bundle;
- define cold start, runtime-ready, first usable paint, interaction latency,
  scrolling and memory budgets;
- test large transcripts, files, artifacts and slow/offline providers;
- support keyboard-only navigation, screen-reader names, focus restoration,
  high contrast and reduced motion;
- remove console warnings and stale async rendering;
- split modules according to domains, especially files above the 650-line
  structural-debt trigger;
- pass root typecheck, tests, formatting, dependency, coverage, structural-debt,
  type-hygiene and error-observability gates.

## 11. Definition of done

Tauri v1 is done only when:

1. every supported Swift workflow has passed backend, native and packaged parity evidence;
2. no known snapshot, stale-event, reconnect or exactly-once defect remains;
3. untrusted execution and preview content fail closed under the documented threat model;
4. Windows and Linux installers pass clean install, normal use, update and removal;
5. every reference surface passes the approved pixel/interaction matrix;
6. icons and named OS-native constraints are the only intentional visual differences;
7. accessibility and performance budgets pass on representative hardware;
8. all repository quality gates are green;
9. release artifacts are signed, reproducible and accompanied by provenance;
10. the active tracker has no open P0 or P1 item.
