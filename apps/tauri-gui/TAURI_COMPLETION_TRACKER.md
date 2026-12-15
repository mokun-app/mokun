# Tauri Desktop Completion, Parity and Release Tracker

> **Planning paper from September 2026, before the first release.** Mokun has shipped for Windows and Linux since
> 1.0.0. What exists today is in [`PROJECT_MAP.md`](PROJECT_MAP.md), how it is released in
> [docs/Releasing.md](../../docs/Releasing.md). Percentages, test counts and "alpha" below describe the state of that time.

Status: active implementation tracker

Last verified: 2026-09-28

Target: a production-quality Linux and Windows Mokun desktop client with the
same product behavior, layout, typography, spacing, motion, interaction quality,
and visual polish as the SwiftUI client. Icons may use platform-appropriate
equivalents; all other deliberate differences require an entry in the visual
exception ledger.

This is the single source of truth for unfinished Tauri work. Architecture and
invariants live in `CONTRACTS.md`; implemented owners live in `PROJECT_MAP.md`;
current visual evidence lives in `docs/SWIFT_PARITY_STATUS.md`. Do not maintain
competing backlog lists in those files.

Root `AGENTS.md` applies. In particular, extend the existing runtime, IPC,
presentation, sandbox, evidence, project, and quality planes. Do not solve a
Tauri symptom by creating a Tauri-only copy of backend policy or protocol logic.

## 1. Current baseline

The port is an advanced internal alpha, not a beta or release candidate.

| Area                  | Current evidence                                                                                                      | Honest status                                                                      |
| --------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| React product shell   | Chat, sessions, projects, providers, MCP, memory, skills, DocSync, settings, inspector, editor, dialogs, menu bridges | Broad surface exists; behavioral and visual parity remain incomplete               |
| Frontend verification | 112 Vitest files / 526 tests and production Vite build passed on 2026-09-14                                           | Good unit coverage; not native release evidence                                    |
| Native transport      | Identity, snapshot barrier, stale-event rejection and reconnect have deterministic tests                              | Packaged Linux/Windows lifecycle proof remains open                                |
| Packaging             | Release workflow builds Linux `.deb` / `.rpm` and the Windows installer; local Linux ARM artifacts exist              | No accepted clean-install Windows/Linux matrix                                     |
| Visual parity         | 58 Swift references, 50 Tauri captures and a strict full-frame RGB diagnostic exist                                   | All 23 available pairs close (8 below MAE 2), 1 unpaired; no strict match yet      |
| Security              | CSP, narrow custom command grants (inventory-pinned) and keyring adapter exist                                        | Picker denial fixtures, preview isolation and mandatory execution sandbox are open |
| Quality               | App typecheck and ESLint pass; structural-debt, error-observability, coverage and open-range ratchets pass            | Repo-wide root format pass still red from the prior dirty tree                     |

The working estimate is roughly 70–80% UI/feature coverage and 40–50% release
readiness. These percentages are planning estimates, not completion evidence.

### 1.1 Backend wiring audit

Verified from the indexed CodeGraph call paths and the current source on
2026-09-14. The main path is real, not a fixture-only shell:

```text
React feature / application command
  -> ChatStore / RuntimeClient
  -> Tauri invoke + ordered Channel
  -> Rust command / ConnectionManager
  -> authenticated loopback IPC
  -> existing runtime action router and processors
```

The renderer never receives the runtime port or `X-Mokun-Token`. Rust owns the
sidecar and authenticated HTTP/WebSocket connection; the shared runtime remains
the only owner of agent, tool, session, settings, project, memory and
presentation behavior.

| Wiring slice                    | Current implementation                                                                                                                                                                            | Status / residual                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime boot and ownership      | Staged Node/CLI bundle resolution, ready-line parsing, health check, owned process reuse/restart/stop and descendant cleanup adapters                                                             | Implemented in code; external-runtime attach discovery and packaged crash/update lifecycle proof remain open                                                                                                                                                                                                                                                                    |
| Ordered transport               | Native connection identity, monotonic delivery index, first-state barrier, stale-event rejection, structured loss, bounded reconnect and cancellation                                             | Implemented and deterministically tested; packaged kill/loss/restart/clean-shutdown E2E remains open                                                                                                                                                                                                                                                                            |
| Canonical action tunnel         | `execute_runtime_action` forwards typed request envelopes to the existing IPC router; secret-bearing settings calls are augmented only in Rust                                                    | Implemented; feature gaps below are mostly missing Tauri consumers, not a missing second backend                                                                                                                                                                                                                                                                                |
| Core chat                       | Send/queue/cancel, session catalog and CRUD, search, switch, regenerate, edit, rewind, fork, attachment attach/detach, deferred detail and older-message fetches                                  | Broadly wired; working-folder pick/clear chips and session tool/MCP pins are end-to-end; queue clear matches Swift (no edit UI in Swift either). `clearMessages` IPC exists but is not menu-exposed in either client                                                                                                                                                            |
| Projects and workspaces         | Native picker grants, durable recent-workspace leases, project CRUD, document attach/remove, read-only-path attach, workspace file read/write and Git discard actions                             | Broadly wired; runtime-issued authority for backend-relayed chat-project roots, file refresh/watch behavior and packaged path-race/junction denial evidence remain open                                                                                                                                                                                                         |
| Providers, settings and secrets | Provider/settings reads and writes, connection test, role/thinking settings, OS keyring bridge, sync, LSP, allowed-command and DocSync actions                                                    | Broadly wired; per-slot `custom:<id>` credentials are mapped/injected through the canonical contract; provider-scoped model refresh/loading/failure state is implemented in the Tauri UI/action adapter, while native/package proof remains open. **Settings reset, Advanced JSON backup import/export, Sync zip backup (native dialog/grant), and Project Hooks UI are wired** |
| MCP, memory and skills          | MCP full lifecycle (see §5), memory list/search/edit/delete/clear, **skills full lifecycle: installed list/toggle/delete + registry Browse/install + package import**                             | Partial: per-file checkpoint restore remains open; skill export is wired                                                                                                                                                                                                                                                                                                        |
| Inspector/editor                | Git/files, interactive HTML preview, streaming+PTY terminal with resize/cancel                                                                                                                    | Partial: packaged PTY/preview denial E2E + file watcher; **checkpoint undo** wired                                                                                                                                                                                                                                                                                              |
| Artifact security               | Bounded native preview registry, path containment, inert static HTML iframe and managed-path open/reveal                                                                                          | Safe static fallback implemented; isolated interactive preview origin/webview, scoped subresources and packaged hostile-content denial tests remain open                                                                                                                                                                                                                        |
| Updates and release services    | `autoUpdate` is true for installs made by `mokun-setup`: the shell checks the signed feed (`app_update.rs`), stages the update and shows what is new before the restart. Linux has no self-update | Packaged update, restart and recovery evidence is open; the Windows installer has no Authenticode certificate yet                                                                                                                                                                                                                                                               |

### 1.2 Remaining backend work, in build order

These are the backend/native tasks that block the current alpha from becoming a
connected beta. UI-only visual work is tracked separately in TPAR-1 through
TPAR-4.

1. **Ship the cross-platform sandbox enforcement plane (P0).** Implement the
   selected Linux and Windows adapter in the existing
   `packages/runtime/src/tools/shell-sandbox/` owner, then route JS/Python
   analysis, local MCP, LSP and hooks through the same lease. The current
   `require` floor correctly fails closed, so local execution is intentionally
   unavailable on those platforms until this exists.
   **2026-09-30 progress:** measured readiness plane
   (`shell-sandbox/os-sandbox-readiness.ts`: Linux bwrap probe through the
   real profile argv, Windows provisioning + session state) with actionable
   fail-closed copy and the `getOsSandboxStatus` / `setupOsSandbox` IPC
   (Customize › Security status row, Recheck, Windows one-time setup). The
   Windows adapter was rewritten onto `@anthropic-ai/sandbox-runtime` 0.0.78
   (exact pin): session ACL grants + secret DENY ACEs, per-spawn network via
   proxy env/token under the WFP fence; the old hand-rolled `srt-win exec
--offline` argv (flags srt-win does not have, no workspace grants) is gone.
   Windows agent shell resolves to machine-wide Git Bash, else `cmd.exe`
   (it was `/bin/zsh`). `.deb`/`.rpm` depend on `bubblewrap`. Python
   analysis and skill hooks already route through `resolveShellSpawnPlan`;
   stdio MCP stays host-spawned by AGENTS.md design; language servers get the
   filtered shell-tool env. Open: Windows hardware verification, OS
   containment for language servers, packaged negative tests.
2. **Close native authority residuals (P0).** Replace the backend-relayed raw
   chat-project root with runtime-issued opaque authority; add symlink,
   replacement, case-folding and Windows-junction tests; prove hostile/non-main
   webviews cannot invoke native commands.
3. **Prove lifecycle and transport in packaged apps (P0).** Run the written E2E
   flows for sidecar kill, socket loss, failed/successful restart, workspace and
   surface switch, duplicate-window/reload behavior, and descendant cleanup on
   shipping Linux and Windows targets.
4. **Finish secrets and provider wiring (P1).** ✅ Canonical browser-safe
   secret-key contract defined in the runtime `settings-redaction` owner
   (`providerCredentialKey` / `customSlotCredentialKey`, exported through
   `@mokun/runtime/ipc/browser`), used by the native keyring injection path
   (Rust `inject_settings_secrets` now fills blank `customProviders[].apiKey`
   from the contract keys — a renderer-typed key is never overwritten) and the
   frontend (the mirrored Tauri table was retired into a thin re-export).
   Remaining: record native/package evidence for the provider refresh/failure state now implemented.
5. **Connect existing IPC capabilities before adding new backend APIs (P1).**
   ✅ MCP edit/scope/disabled-tools wired (see §5); ✅ skill lifecycle fully
   wired (Installed/Delete/Export + Smithery Registry Browse/Install with the
   Swift security flow + package import through the native grant plane + zip
   export through the native save dialog). ✅ Settings reset (`resetSettings`),
   Advanced preferences JSON export/import, Project Hooks
   (`getProjectHooks` / `updateProjectHooks`), and Sync local zip backup
   (`export_mokun_backup_to_save_dialog` / `import_mokun_backup_from_grant`)
   are wired through existing IPC owners. ✅ Per-file checkpoint undo is wired
   (Swift Files Changed Review → `revertCheckpointFile`, Open in Editor).
   ✅ Working-folder pick + clear chips; ✅ queue chip matches Swift (clear only —
   `updateComposerQueue` is API-only in Swift too). Remaining P1 is mostly
   interactive lanes (PTY) and packaged proof. Most of these methods already exist in
   `packages/runtime/src/ipc/protocol.ts` and its processors.
6. **Add the missing interactive lanes (P1).** ✅ Shell-task streaming + optional
   real PTY (`node-pty`) with resize (`resizeInspectorShellTask`); `TerminalPanel` is
   xterm.js on the user's login shell (one shell per tab). Remaining: packaged E2E + workspace file-watcher lane.
7. **Finish preview and update services (P1/release).** Add an unprivileged
   interactive preview origin/webview with scoped subresources and hostile
   packaged tests; then add the signed updater with runtime quiescence,
   install/restart and forward-recovery behavior.

## 2. Completion rules

A checkbox may be closed only with code, tests and recorded evidence. A TSX
surface, mocked transport test, successful `cargo check`, screenshot capture or
installer artifact alone is not completion.

Every item must satisfy the applicable gates:

- shared backend behavior is implemented at the existing runtime/IPC owner;
- the Tauri shell remains a thin native adapter;
- frontend state consumes canonical snapshot, patch and presentation data;
- unit/component tests cover pure behavior;
- native integration or packaged E2E proves cross-process behavior;
- Linux and Windows evidence is recorded separately;
- light and dark visual captures pass the approved comparison;
- keyboard, focus, screen-reader names and reduced-motion behavior are checked;
- root typecheck, tests, formatting and quality ratchets are green;
- documentation is updated in the same change.

Priority meanings:

- **P0:** correctness or security blocker; do before visual expansion.
- **P1:** required for beta parity.
- **P2:** required for release polish and maintainability.

## 3. P0 — Runtime connection fidelity

Owner plane: existing IPC wire types, Rust `runtime_connection.rs`, the Tauri
transport adapter, and one application connection lifecycle. Do not add a
second reconnect controller.

### TCON-1 — Preserve native event identity end to end

- [x] Change the frontend transport event contract to carry the Rust-provided
      `connectionId` and `deliveryIndex` unchanged.
- [x] Remove restamping from `runtime-client.ts`.
- [x] Reject events whose connection ID is not the adopted active connection.
- [x] Test a delayed callback from connection A after connection B becomes
      active; it must not mutate B.

Primary files:

- `apps/tauri-gui/src-tauri/src/runtime_connection.rs`
- `apps/tauri-gui/src/infrastructure/tauri/tauri-transport.ts`
- `apps/tauri-gui/src/infrastructure/runtime/runtime-client.ts`
- colocated Rust and TypeScript tests

### TCON-2 — Make the initial snapshot an explicit barrier

- [x] Buffer channel frames until `RuntimeConnectionInfo` is adopted, or return
      a connection object whose identity exists before delivery begins.
- [x] Deliver exactly one validated initial `state` before patches are applied.
- [x] Replace the current test that accepts a dropped early event with tests for
      both channel-before-invoke and invoke-before-channel ordering.
- [x] Treat patch-before-state, queue overflow and malformed state as stream
      invalidation followed by a fresh connection.

Acceptance: 1,000 deterministic connection-order permutations produce an
identical initialized store with no dropped or duplicated frame.

### TCON-3 — One reconnect lifecycle

- [x] Rust reports socket close, decode failure, runtime exit and queue overflow
      as structured transport-loss reasons.
- [x] Wire `runtime-connection-store.ts` into production or retire it in favor
      of the established application owner; do not leave an unused parallel state
      machine.
- [x] Implement bounded exponential backoff with cancellation on explicit
      disconnect, workspace change and window shutdown.
- [x] Reconnect through a new snapshot barrier and preserve valid transcript
      state until replacement succeeds.
- [x] Expose honest `connecting`, `ready`, `reconnecting`, `failed`,
      `incompatible` and `stopped` UI states.
- [ ] Add packaged E2E for sidecar kill, WebSocket loss, failed restart,
      successful restart and clean shutdown.

### TCON-4 — Remove the protocol mirror

- [x] Publish browser-safe wire types and decoders from the existing runtime IPC
      owner without importing the Node runtime barrel into Vite.
- [x] Migrate `apps/tauri-gui/src/domain/ipc.ts` consumers to that export.
- [x] Keep Rust DTOs limited to the native boundary and add fixture compatibility
      tests against the canonical TypeScript schema.
- [ ] Verify Swift compatibility for every changed snapshot, patch or action
      contract.

## 4. P0 — Native authority and security

### TSEC-1 — Enforce opaque, single-use file grants

- [ ] Do not expose an authoritative filesystem path to the renderer.
- [x] Bind each grant to operation, file/directory kind, canonical path, webview,
      creation time and expiry.
- [x] Consume the grant once in Rust and perform the authorized operation there,
      or exchange it for a narrowly scoped runtime action.
- [x] Reject forged, expired, reused, wrong-webview and wrong-operation grants.
- [x] Route workspace selection through the native grant/lease plane: the
      durable lease (recent-workspaces record) authorizes boot and reconnect;
      native boots fail closed when only a display path is persisted; raw-root
      connects are rejected outside the owned-runtime reuse and the
      backend-relayed chat-project root (runtime-issued chat lease is the
      residual). Project document attach/remove consume the native picker grant
      in Rust.
- [x] Route project read-only-path grant consumption end-to-end: the native
      picker grant is consumed in Rust (`attach_project_read_only_path_from_grant`)
      and forwarded to the new canonical runtime action
      `attachChatProjectReadOnlyPath`, which appends the resolved path to the
      project manifest — the renderer never learns the path, and the runtime
      read-only resolver now receives real paths. Removals stay manifest edits
      through `updateChatProject`.
- [ ] Add symlink, junction, case-folding and path-replacement tests on Linux and
      Windows.

### TSEC-2 — Isolate artifact previews

- [x] Static HTML remains sanitized and script-free: the preview iframe now
      ships the contract's static fallback — empty sandbox (no `allow-scripts`,
      no forms, no downloads, no popups, no navigation), opaque origin, inert
      source default. Hostile-fixture component tests pin the flags.
- [x] Interactive HTML runs in the Design preview's frame on the
      `mokun-design:` scheme (runtime route + viewer CSP, opaque sandbox, no
      Tauri command capability, no runtime token, no main DOM) — 2026-10-10
      replaced the `preview-*` WebviewWindow and its cache staging.
- [x] Scope subresources to the selected session/artifact (relative `src`/`href`
      resolve on the scheme inside the page's own folder only).
- [x] Unit isolation tests: hostile path ids are sanitized; the page frame's
      folder confinement, main-webview-only scheme and sandbox are pinned in
      `design_preview_test.rs` (the `preview-*` label tests retired with the
      window).
- [ ] Packaged hostile fixtures for `window.opener`, navigation, fetch/WS egress
      and Tauri invoke attempts on Linux/Windows binaries.
- [x] The isolation fallback is shipped: static preview plus the explicit
      native `open_managed_path` action (containment-validated in Rust against
      the app's managed roots).

### TSEC-3 — Integrate the mandatory execution sandbox

Owner plane: `packages/runtime/src/tools/shell-sandbox/` and every existing
untrusted subprocess owner. Rust process lifecycle controls are not a sandbox.

- [x] Integrate Linux bubblewrap and Windows `srt-win` adapters at
      `resolveShellSpawnPlan` (macOS Seatbelt unchanged). Windows still needs
      Sandbox Runtime `windows-install` session ACLs for full FS/net policy.
- [x] Make `require` non-downgradable for Tauri local execution: the sandbox
      config owner applies an immutable `MOKUN_OS_SHELL_SANDBOX_FLOOR` (set to
      `require` by the Rust sidecar spawn) — persisted settings and later env
      changes cannot fall below it, while products that never set the floor
      keep their `off | prefer | require` behavior.
- [x] Route verification/build commands through the same policy lease:
      `runUserCommand` now resolves its spawn through `resolveShellSpawnPlan`
      (`directArgv` keeps passthrough argv direct and shell-joins it inside the
      profile; shell exit 127 maps to "could not run at all"). Shell tools
      already route there. Python analysis and skill hooks route through the
      same planner (verified in code 2026-09-30); JS analysis is an in-process
      worker; stdio MCP is host-spawned with the env allowlist by AGENTS.md
      design (CONTRACTS §11 aligned 2026-09-30). Language servers now get the
      shell-tool child env (`buildUserToolEnv`: no IPC tokens / provider keys);
      OS containment for project-executing language servers remains open.
- [x] Filter provider, IPC, OAuth and product credentials from child environments:
      `buildUserToolEnv` (the one spawn-path owner for shell tools and
      verifiers) strips Mokun-namespaced secrets (`MOKUN_*_KEY/TOKEN/SECRET/
PASSWORD`), product IPC tokens, OAuth material and sync credentials —
      while the user's own login-shell exports (workflow tokens, provider keys
      for their projects) stay, matching the run-as-user shell design.
- [x] Report measured backend readiness and effective filesystem/network policy;
      never infer support from the requested setting: `get_desktop_capabilities`
      now reports `osShellSandboxRequired` (measured build fact — the sidecar
      pins the floor), the capability plane projects it fail-closed, and the
      Reliability pane renders the enforced mode read-only instead of a select
      that would silently no-op below `require`.
- [x] Disable local execution capabilities when required enforcement is
      unavailable: with the `require` floor, platforms without a helper
      (`bwrap` / `sandbox-exec` / `srt-win`) fail shell/verifier spawns closed
      instead of launching unsandboxed. Never retried unsandboxed.
- [ ] Run packaged negative tests for outside-workspace reads/writes, descendants,
      direct network paths, loopback, DNS, cancellation, crash and leaked grants.

### TSEC-4 — Minimize Tauri capabilities

- [x] Replace broad plugin defaults with the narrowest commands actually used.
      `permissions/desktop.toml` grants exactly the registered custom commands
      (threat-class families: transport / files / preview / credentials /
      desktop); plugin permissions stay `core:*` + opener/dialog/window-state
      defaults scoped to `main`.
- [x] Scope all privileged commands to the main webview
      (`capabilities/default.json` `windows: ["main"]`).
- [ ] Prove preview webviews and iframes cannot invoke native commands
      (packaged denial test still open).
- [x] Add an inventory test that fails when a new command lacks an explicit
      permission, threat classification and denial test
      (`command_permissions_test.rs`: registered ↔ granted ↔ build-manifest
      three-way agreement; the build manifest was stale at 13 commands, so
      seven commands — welcome workspaces, recent spaces, reveal and both
      grant bridges — were denied at runtime despite being granted).
- [ ] Packaged denial fixtures (hostile webview label, forged grants) on
      Windows/Linux.

## 5. P1 — Backend feature parity

Create one executable matrix from Swift action to IPC method to Tauri UI to
test. Extend existing IPC owners for missing methods; do not read product data
directly from Rust.

### Core chat and generation

- [ ] Send, queue, cancel, regenerate, edit/rewind and delete-from-here match Swift.
- [ ] Streaming answer, reasoning, tool steps, files changed, citations, todos,
      telemetry and completion transitions use canonical structured fields.
- [ ] Permission, user-input and MCP-trust prompts survive reconnect and resolve
      exactly once.
- [ ] Attachment add/remove/upload state, validation, failure and retry match Swift.
      **2026-09-29 progress:** client follows the runtime attachment-plane
      contract — kind-agnostic `attach` (unified `AttachResult`), `detach`,
      `sendMessage.attachments` (exact ids, attachment-only sends valid,
      `attachment_missing` restores the draft and flags the chip); native
      multi-file picker + OS file drop via one-shot `chatAttachment` grants
      (`src-tauri/src/chat_attachments.rs`, folders refused, renderer-chosen
      attach paths denied on `execute_runtime_action`); clipboard paste of
      files/screenshots; send blocked while uploads are in flight; drafts
      cleared + detached on session change; kind-aware chips with thumbnails,
      `limited` warning and error Retry/Remove; sent user rows show image
      attachments. Open: packaged Linux/Windows drop/picker evidence, sent-image
      thumbnails (chips open the file natively), Swift pixel parity of chips.
- [ ] In-thread search, chat search, pagination and scroll anchoring match Swift.
- [x] Export Markdown, HTML and PDF behavior is defined and tested; unavailable
      formats are hidden with an explicit capability reason. Native File menu
      offers all three; PDF uses `save_pdf_file` (HTML→text Helvetica PDF).
      Find-in-thread expands into older pages when the loaded window has no hits
      (Swift `expandFindIntoOlderPages`, capped at 20 pages).

### Wire audit — visible affordances without backend behavior (2026-09-14)

Full-pass audit of every interactive control (UI → handler → IPC chain).
Verified-wired: transcript actions (copy/regenerate/edit/rewind/fork/retry),
session rows (select/rename/delete), queued chip + clear, stop/cancel, terminal one-shot runs, inspector
files (open/discard/hunks), memory CRUD, skills toggle/refresh, MCP
toggle/add-json/remove/connector add, sync + docsync + allowed-commands,
project CRUD/switcher/pin/delete/memory/documents/paths, welcome Code/Chat/
Resume/Recents, window controls, native menu (new chat/open folder/settings/
exports), settings categories, per-provider save/test/remove-slot, model
selection, slash commands.

Correction (2026-09-29): attachments were listed here as verified-wired, but
the audit found the paperclip was document-only and single-file, images were
routed through `attachDocument`, drag & drop and paste did nothing, uploads
in flight were silently dropped from sends, attachment-only sends were
impossible and drafts leaked across sessions. Fixed against the runtime
attachment-plane contract (see Core chat progress note); packaged native
evidence is still open, so attachments are not verified-wired yet.

Dead or unreachable affordances (owners named; each uses the existing
IPC/plane, no new policy). Fix status as of 2026-09-14:

- [x] **Composer "Skills" ghost**: Swift's skills popover toggles GLOBAL skill
      enablement (`setSkillEnabled` plane) — implemented: feather ghost opens
      the Swift-shaped skills popover (name + description rows, checkmark,
      optimistic toggle via `skillsActions.setEnabled`).
- [x] **Composer tools ghost**: superseded 2026-09-29 — the runtime offers
      every chat tool on every turn (no groups, pins, auto-enable or
      `enable_tool_group`). The wrench ghost is now a read-only hint
      (`ComposerCapabilityHint`) listing `toolDiagnostics.chatToolCatalog`
      (label, summary, tool count); hidden when the catalog is absent.
      `patchSessionPins` carries `chatMcpServers` only; project default tool
      groups were removed.
- [x] **Composer "MCP" ghost**: now wired — server rows toggle the session
      `chatMcpServers` pins through `patchSessionPins` (bundled servers
      hidden, matching Swift's config-enabled filter).
- [x] **Composer "Until done" flag ghost**: now toggles and every chat-surface
      send carries the runtime-supported `untilDone` param (`chat-store
.sendMessage` passes it through).
- [x] **Composer "Think On" pill**: interactive with provider-declared
      variants (`loadThinkingVariants`), checkmark on the current mode, select
      persists via the existing `setChatThinkingMode` IPC.
- [x] **Composer "Work in a folder" ghost**: wired to the native picker grant
      consumed in Rust (`set_working_folder_from_grant` → canonical
      `setChatWorkingFolder`); the pill shows the live working-folder path
      from the snapshot (`workingFolder` field added to the stream state).
- [x] **Composer "Dictate" mic ghost**: removed until the voice plane exists
      (classified not-implemented — no muted dead button).
- [x] **Media inspector "Open fullscreen"**: wired to the existing native
      scoped-open owner (`open_managed_path` through the panel's `onOpen`).
- [x] **Citations**: now routed through the native
      `open_external_url` command (`opener::open_url` with an http(s)
      scheme gate); browser fallback retained.
- [x] **Export (Markdown/HTML/PDF)**: native `save_text_file` + `save_pdf_file`
      (dialog-picked destination, user-authored path). File menu offers
      Markdown, HTML, and PDF; PDF renders stripped HTML to Helvetica PDF
      (Swift uses WKWebView→PDF for richer layout — soak note, not a hole).
      `saveTextFile` prefers the native dialog in the desktop runtime.
- [x] **Composer context meter + agent mode**: Swift
      `inlineContextMeter` ring (gated by Appearance `showTokenCounts`) and
      code-surface `inlineModePicker` via canonical `setMode` IPC.
- [x] **Composer reliability tier**: Swift `inlineReliabilityTier` for
      lmstudio/ollama — Auto/Fragile/Capable via `modelReliabilityTierOverride`.
- [x] **Resume generation**: Swift resume chip implemented — renders when
      `canResumeGeneration` is true, calls the existing `resume` IPC through
      `chatStore.resumeGeneration()`.
- [x] **Older-transcript pagination**: "Load earlier messages" affordance
      above the transcript wired to the new `chatStore.loadOlderMessages()`
      (fetchOlderMessages page prepended into the transcript).
      Find-in-thread expands into older pages when the loaded window has no
      hits (Swift `expandFindIntoOlderPages`, capped at 20 pages).
- [x] **Provider "Add custom slot"**: Swift `AddCustomProviderButton` replica
      — 26px plus circle after the grid appends a `custom:<id>` slot into
      `settings.customProviders` (Swift `nextExtraDisplayName` naming rule:
      extras start at "Custom 2", skipping taken labels) through the canonical
      `updateSettings` owner, then selects the new slot. `listProviders`
      already projects extra slots.
- [x] **EditProjectDialog unreachable / Sidebar.onEditProject dead prop**:
      retired (subtraction — Swift edits name/instructions in the project
      detail panel, not in the switcher; the dialog was a parallel edit
      mechanism beside `ProjectDetailPanel` over the same `updateChatProject`
      owner). Dialog + test + dead prop + unused state removed.
- [x] **Cmd+` (toggle terminal)**: wired in the hotkey handler (Swift
      `MokunHotKeys` map), toggling the bottom terminal region.
- [x] **MCP connect/reconnect affordance**: closed at the shared owner — new
      canonical `reconnectMcpServer` IPC (protocol + `IPC_MCP_METHODS` +
      mcp-processor + `IpcServerDeps.reconnectMcpServer`), implemented on the
      existing `McpToolBridge.reconnectServer` runtime owner (disconnect →
      connect → health-circuit reset on success; failure records through the
      same plane). CLI dep re-attaches and refreshes the live tool surface
      immediately. Tauri server rows get a per-server reconnect action
      (non-bundled only, pending state, honest error reporting; Swift keeps
      parity on its existing edit affordance and can adopt the same IPC).

Verified by the full frontend suite and deterministic capture pass on 2026-09-14; native/package and cross-platform evidence remain open.

### Sessions, projects and workspace

- [ ] New, select, rename, delete, fork, archive/restore if supported, and active
      generation indicators match Swift.
- [ ] Project create/edit/delete, purpose/instructions/default tools, icon/color,
      read-only paths, documents and linked memory match Swift through secure
      grants. Cards, detail fields, create sheet and runtime-backed default-tool
      normalization are implemented. Linked-memory selection now matches Swift,
      persists through the canonical project manifest contract and feeds the
      existing read-only runtime resolver; read-only-path adds now consume the
      native picker grant end-to-end through the canonical
      `attachChatProjectReadOnlyPath` action.
- [ ] Workspace list/read/save, Git changes, per-file and per-hunk actions,
      checkpoint undo and open-in-editor are end-to-end verified.
- [ ] File watching or explicit refresh produces no stale inspector/editor state.
- [x] Project card context menu matches Swift: Open Project, Pin to Top/Unpin
      (immediate `pinned` persistence), and destructive "Delete Project…" gated
      by the Swift delete rules (shared chat space protected, one project must
      remain, confirm dialog with the "Delete Everything" copy). Deleting the
      active project opens the next project (pinned-then-recent). Read-only
      paths now persist add/remove immediately through the partial
      `updateChatProject` owner. Native grant consumption is implemented;
      packaged path-race/junction denial evidence remains open.

### Providers and models

- [x] Fix per-slot credentials for `custom:<id>` providers; never silently
      clear an entered key that was not persisted. Canonical browser-safe
      contract (`providerCredentialKey`: static field for the catalog, flat
      `customProvider:<id>:apiKey` for extra slots) lives in the runtime
      `settings-redaction` owner and is exported through
      `@mokun/runtime/ipc/browser`; the Tauri mirror table is retired into a
      re-export. Native `inject_settings_secrets` fills blank slot keys from
      the keyring under the same contract (Rust tests pin blank-only
      injection, the default-slot legacy ride, and never-overwrite-typed);
      the ProvidersView key row now saves per-slot keys and reports presence
      from the credential store. A failed keyring write surfaces as a save
      error — no silent clears.
- [x] Provider editing now follows Swift's selection boundary: a card click
      changes only the editing provider; the runtime live provider remains
      `settings.provider`. Provider-scoped `getModels` loading and refresh,
      visible model-load failures, test-result catalog adoption, pre-test save,
      exact provider+model enable/live identity, local
      `auto|fragile|capable` reliability selection, extra-slot rename, and
      remove cleanup/fallback are wired through the existing IPC/settings
      owners. Chat model selection now sends `{ model, provider }` and the
      composer projects enabled models by provider.
- [ ] Provider parity evidence: native Tauri↔Rust↔runtime round-trip, Swift
      XCTest parity, and packaged Linux/Windows model-refresh/failure flows are
      still required before this slice can be release-complete.
- [ ] Provider add/edit/remove, endpoint/model selection, test connection,
      credential clear/masked/unchanged semantics and role models match Swift.
- [ ] Provider failures and model availability changes are reflected without an
      app restart.

### MCP, memory, skills, DocSync and settings

- [x] MCP add/edit/remove/enable, **scope at add time (Swift `addGlobal`
      toggle)**, per-server edit (JSON through `updateMcpServer` keeping the
      server's scope), **per-tool deny-list through `setMcpDisabledTools`**
      (bundled servers get the tools list without the JSON field, Swift
      parity), server health dot + per-server reconnect, connector catalog
      Connect, and trust prompts match Swift. OAuth credential flows ride the
      existing runtime OAuth plane on connect. (Per-chat server pins were
      already wired in the composer MCP picker.)
- [ ] Memory browse/search/filter/detail/delete and workspace/global scope match.
- [x] Skill enable/disable, **detail**, **delete** (canonical `deleteSkill`,
      two-step confirm; built-ins refuse in the runtime owner),
      **Smithery registry Browse tab** (search + category chips + pagination +
      cards, Swift `SkillRegistryBrowseView`), **registry install with the
      Swift 2-step security acknowledgement + install-scope picker and the
      honest dangerous-patterns warning** (canonical `installFromRegistry`),
      and **package import through the native grant plane** (new Rust
      `install_skill_from_grant` consumes the one-shot picker grant and
      forwards the resolved path to the canonical `installSkill` IPC — the
      renderer never learns the path; ACL inventory updated). **Export is
      wired** through a new Rust `export_skill_to_save_dialog` command
      (native save dialog, user-authored destination, zip written by the
      canonical `exportSkill` IPC; ACL inventory updated, 23 commands);
      built-in skills get no export affordance (the runtime owner refuses).
- [ ] DocSync status, connect/disconnect, indexing progress and errors match.
      **2026-09-30:** `DocSyncView` now mirrors `DocSyncView.swift` on the
      canonical `getDocSyncStatus` / `syncDocSync` IPC: per-library rows with
      fetched pages, Sync Now, detecting/fetching busy state polled at 1.5 s,
      runtime error line, off-state copy (the workspace-summary stand-in is
      gone). Open: packaged evidence and pixel parity.
- [x] Every Swift settings category is either implemented with identical behavior
      or listed as a deliberate platform capability difference:
      Web Search, Integrations and Privacy are now schema-driven panes
      (Swift `SettingsView+KnowledgeWeb` / `+IntegrationsSoul` / `SettingsPrivacyPane`).
      Deliberate platform differences: Voice (dictation is apple-only) and
      Keyboard (macOS shortcut pane). iOS Companion is portable and implemented
      (2026-09-28: native `companion.rs` + runtime `gui run --companion`). Deliberate content differences: search API keys stay in
      the credential plane (secret fields never enter the settings snapshot),
      and the generic pane deep links (Configure MCP / Manage Skills /
      Providers) render without cross-view links.
- [x] Merge the duplicate Tauri "Agent" settings categories into one Agent pane
      matching Swift's `agentSection` (mode, context messages, auto-detect,
      context cap, safety buffer, sub-agents, plus the thinking row), and move
      Allowed Commands into Shell & Hooks (Swift `shellCommandsSection`).
      writeReviewMode/maxTurns are deliberate extra controls in the Agent pane.
- [x] Generic scalar settings panes now render in the shared `SettingsPaneCard`
      chrome with Swift section subtitles (Agent/Reliability/Memory &
      Knowledge) instead of bare field lists.
- [x] Close or explicitly classify the currently missing Swift settings owners:
      Web Search, Integrations, Voice, iOS Companion, Privacy and Keyboard.
      Web Search / Integrations / Privacy are schema panes; Voice, iOS Companion
      and Keyboard are classified apple-residual / platform-difference panes
      (Voice ships honesty copy; Keyboard lists macOS shortcuts); iOS Companion
      is a working pane since 2026-09-28.
- [ ] Settings mutations persist through the canonical backend and survive restart.

### Inspector, editor and desktop integration

- [x] Surface-dependent inspector tab sets match Swift: Code uses Files,
      Run log, Overview and Media; Chat uses its capability-dependent set.
- [x] Terminal is owned by the bottom chat region instead of a parallel
      inspector tab.
- [x] Terminal streams via ShellTaskManager lane with cancel; optional real PTY
      (`node-pty`) + cols/rows resize when the native addon is present.
- [ ] Packaged PTY/resize E2E + workspace file-watcher lane;
      a one-shot command panel is not parity.
- [ ] Desktop menus, keyboard shortcuts, window controls, external links, reveal,
      open and save dialogs work on Linux and Windows.
- [ ] Signed updater lifecycle, quiescence, install, restart and failure recovery
      are implemented before release.

## 6. P1 — Pixel and interaction parity

Icons are the only blanket visual exception. Platform-native font rasterization,
window shadows and unavailable macOS vibrancy may use documented tolerances; they
are not permission to change geometry, hierarchy, colors, density or motion.

### TPAR-1 — Baseline and capture discipline

- [ ] Pin the Swift reference commit and capture state/fixture hash for every image.
- [ ] Pair every Swift reference surface with Tauri light and dark captures at
      1920×1003, 1440×900, 1280×820 and the minimum supported window.
      17 pairs are now closed at 1920×1003 including the new switcher-popover
      pair; the remaining Swift references still need Tauri captures.
- [ ] Add Windows WebView2 and Linux WebKitGTK captures at 100%, 125%, 150% and
      200% scale where supported.
- [ ] Use deterministic data, locale, timezone, fonts, animation clock and network.
- [ ] Store comparison output and approval metadata; capture-only tests do not pass.

### TPAR-2 — Measurable visual acceptance

- [ ] Exact token values for palette, radii, borders, shadows, typography,
      spacing and layout are shared by all surfaces.
- [ ] Component geometry differs from the Swift reference by at most 1 CSS pixel
      at 1× after platform scaling normalization.
- [ ] Text baselines and wrapping match at all reference widths using the pinned
      bundled Geist Sans 1.7.2 chrome face and TeX Gyre Pagella prose face with
      explicit metrics.
- [ ] Non-icon pixel diff stays within the reviewed anti-aliasing tolerance; no
      unmasked structural region may differ.
- [ ] Every mask is limited to icon glyph pixels or a named platform exception
      with owner, reason and screenshot.
- [ ] Focus, hover, pressed, selected, disabled, loading, error and empty states
      are captured, not only resting screens.

### TPAR-3 — Surface parity backlog

- [ ] Welcome launch surface matches the Swift hierarchy and responsive geometry:
      Code Mode, Chat Mode, Resume and Recent spaces are implemented; the shared
      chat workspace and recents use native opaque workspace grants. The
      deterministic 1920×1003 comparison improved from MAE 5.89 / 6.70% changed
      to MAE 2.39 / 3.87% changed, and the stacked compact layout was browser-
      checked. Close only after native Rust tests and packaged Windows/Linux
      Code/Chat/Resume flows pass.
- [ ] Shell widths, splitter bounds, top bar, frameless title bar, switcher,
      sidebar rows, utility shelf and compact-window behavior.
- [ ] Projects catalog/detail reaches accepted parity. The Swift-shaped two-column
      grid, 360px detail panel, purpose/instructions/default tools, appearance,
      context sections, project creation sheet and header switcher popover are
      implemented. Browser component tests and backend project-admin tests pass.
      The current full-frame diagnostic improved from MAE 8.73 / 17.70% changed
      to `CLOSE` at MAE 5.56 / 8.68% changed with a state-identical fixture:
      `fixture=projects` boots the Swift finance session list and the same
      332 KB CSV upload, the Media tab is now the Swift browser replica
      (chip + preview + details), the utility shelf exposes the selected view,
      shared checkboxes have deterministic Swift-like chrome, and the capture
      locale is pinned `de-DE`.
      Remaining product gaps are secure native grant consumption, packaged
      target proof and interaction-state captures.
- [x] Remove the Tauri-only top-bar identity/action strip. The 42px titlebar is
      now an empty drag surface like Swift; session selection/new chat returns to
      Chat, Files exposes `Open` into Workspace Editor, HTML preview exposes
      `Open in Canvas`, and Markdown/HTML export lives in the native File menu.
      Component/command tests and native `cargo check --lib` pass; packaged
      Linux/Windows menu behavior remains covered by the broader desktop-menu gate.
- [ ] Chat and code empty states, floating mode switcher and suggestion actions.
      Code at 1920×1003 now uses the Swift-equivalent compact bottom composer
      instead of the Tauri-only 364px expansion; chat mode and interaction-state
      coverage remain open.
- [x] Floating Chat/Code switcher uses the Swift-owned 34px capsule, 28px
      segments, 3px inter-segment gap, 11px semibold labels, neutral selected
      fill/stroke and mode glyphs. Browser evidence: x=880.89, y=8,
      158.22×34px at 1920×1003; both selections captured in light/dark. Icons
      remain the documented platform-equivalent exception.
- [x] Code-surface workspace switcher popover matches Swift
      `CodeWorkspaceSwitcherPopover`: Open Another Project…, Recent rows
      (parent-folder subtitle, "Active · …" + check on the current workspace),
      Copy Workspace Path, Reveal in Finder (new native `reveal_workspace`
      lease command), and Stop Runtime (owned sidecar stop + honest stopped
      state, no auto-reconnect). Recents open through the durable native
      lease. AGENTS.md / CLAUDE.md / `.cursorrules` / `mokun.md` instruction
      chip is probed natively in `recent_workspaces::list`/`record` and shown
      on switcher + welcome recent rows (Swift capsule chrome). Unit + Rust
      probe tests cover the path; switcher re-capture remains for MATCH.
- [x] Typography uses one bundled cross-platform owner per role: Geist Sans
      1.7.2 for SF-style chrome and TeX Gyre Pagella for Palatino-style prose.
      Both variable Geist faces and the Pagella regular/bold/italic faces ship
      locally with licenses; browser font checks pass on the deterministic
      capture host. Target-native rasterization acceptance remains in TPAR-1/2.
- [x] Phosphor glyphs retain the exact Swift token-sized layout boxes and use a
      shared 1.08 optical paint scale to compensate for Chromium's smaller
      small-size footprint; per-component icon inflation is prohibited.
- [ ] Transcript typography, list/table/code rendering, tool steps, hover chrome,
      citations, duration/timestamp footer and smooth/instant reveal.
      **2026-09-15 progress:** icon-only assistant footer + duration stamp;
      StreamingMarkdownReveal plane + Markdown streaming answer; live Appearance
      prefs (reveal/font); macOS read-aloud; user Show more truncation.
      Hover polish / re-capture remain.
- [ ] **2026-09-28 Swift-source pass (browser evidence only):** composer
      (card/toolbar/popovers/palette, placeholder alignment, code-mode Think/
      flag/skills/MCP, visible send well), transcript (prose metrics at the
      chat font size, tables, lists, footer, document + inline citation chips,
      turn-step rows, find bar, jump pill, resizable terminal drawer; web-tool
      citations now reach the answer), settings (Swift nav/panes/controls, no
      native selects), shell (inspector toggle, Windows/Linux window controls,
      in-window app menu, session context menu + delete alert), inspector
      (Explorer + git-only Changes tab, Explorer context menu, platform reveal
      label), utility-view spacing, theme/state plane (token audit, document
      theme, Swift button states, focus, scrollbars, reduced motion, forced
      colors). 23/23 pairs `CLOSE`; remaining residual is font rasterization and
      reference-state gaps. Close the individual rows below only after packaged
      WebView2/WebKitGTK captures and interaction-state approval.
- [ ] Composer rotating placeholders, attachment/folder/tool/skill/MCP actions,
      model selector, thinking, until-done, activity and send/cancel states.
      **2026-09-15 progress:** chat send forwards tool/MCP pins; tool picker has
      Swift subtitles + Auto badges; MCP picker shows Connected/tool counts from
      `toolDiagnostics`; `chatAutoEnabled` projected from snapshot; whimsical
      placeholders rotate; generation status line uses Swift idle/tool/prefill
      microcopy (tok/s retired from this chrome).
- [ ] Provider, MCP, memory, skills, DocSync, projects and every settings pane.
      All 17 valid 1920×1003 pairs are now `CLOSE`. The empty light Chat-mode
      capture is `UNPAIRED` because no same-state Swift reference exists.
- [x] Settings scroll canvas and shared card chrome use the exact Swift
      `windowBackground`/`panelBackground` ownership; Models and Appearance
      moved from `DIFF` to `CLOSE` at 1920×1003.
- [x] MCP server-list/connector boundary is within one CSS pixel at 1920×1003;
      connector columns, gutters, card spacing, typography and fill use the
      Swift owner values. Compact card rhythm and switch accent moved the whole
      MCP capture to `CLOSE` at MAE 6.78 / 9.88% changed. Edit-action,
      fixture/data and reviewed icon-mask parity remain open.
      **2026-09-15:** Parity fixture now ships `iconSvg` brand marks (12/12
      connectors), 6-enabled/8-total server list, `streamable-http` label, and
      a 4-column `minmax(280px, 1fr)` grid (CSS `auto-fill`+definite max was
      packing 2×400). Bounded server list (`maxHeight` + `flexShrink:0`) keeps
      the catalog on the Swift vertical band. Fresh capture `CLOSE` at MAE
      ~7.8 with icon Y aligned (brand SVG rasterization vs AppKit still open).
      **2026-09-15 update:** MCP full-frame `CLOSE` ~MAE 5.75 (69px rows / small
      switches / denser brand tiles; connectors Y-aligned at Swift Connect ~y696).
      Skills ~6.42; Projects 3-up grid ~6.17. No screen MATCH yet (gate mae≤2).
- [ ] Inspector Overview/Files/Artifacts/Media/Run log/Terminal and canvas/editor.
- [ ] Warm dark theme, light theme, high contrast, reduced motion, keyboard-only
      operation and screen-reader labeling.
- [ ] Motion timing/easing, row insertion, disclosure, dialogs, popovers, toasts,
      scroll pinning and focus restoration match Swift behavior.

### TPAR-4 — Performance and polish budgets

- [ ] Split the current approximately 894 KB main bundle; lazy-load Mermaid,
      KaTeX, editor and preview engines without visual flash or layout shift.
- [ ] Define and measure cold start, backend ready, first usable paint, composer
      latency, scroll frame time and memory on representative Windows/Linux hardware.
- [ ] No unbounded render loops, leaked object URLs, stale async results, console
      errors or React key warnings.
- [ ] Long transcripts, large file lists, slow providers and offline states remain
      responsive and visually stable.

## 7. P1 — Linux and Windows release matrix

### Linux

- [ ] Select and document supported distributions, desktop environments, display
      servers and minimum WebKitGTK version.
- [ ] Verify the `.deb` and `.rpm` from a clean machine.
- [ ] Test Wayland and X11, fractional scaling, font availability, file dialogs,
      clipboard, opener/reveal behavior, notifications and window controls.
- [ ] Verify sidecar, Node, native npm dependencies, Python/analysis assets and
      sandbox helpers are target-native and checksum-pinned.
      **2026-09-30:** release sidecars now stage EmbeddingGemma + the Qwen3
      reranker (`scripts/stage-model-assets.mjs`, revision + digest pins) and
      the per-target `run_analysis` CPython + wheels
      (`scripts/stage-python-runtime.mjs`; linux x64/arm64, windows x64/arm64
      pins from the release SHA256SUMS / PyPI) through the same owners as the
      macOS bundle, strict in `--release`. Open: packaged run on each target
      (the bundler's handling of the python tree is unverified).

### Windows

- [ ] Verify Windows 11 x64 Mokun Setup clean install, upgrade, uninstall and repair.
- [ ] Verify WebView2 bootstrap/detection and behavior under non-admin accounts.
- [ ] Test DPI changes across monitors, long/Unicode paths, junctions, Defender,
      roaming/local profiles, PowerShell 7 execution and descendant cleanup.
- [ ] Add MSI only after install/upgrade and signing behavior is stable.

### Shared release engineering

- [ ] Run the Tauri Rust checks on pull requests, not only by hand (the frontend checks run in `ci.yml`).
- [ ] Run packaged WebDriver E2E on both shipping operating systems.
- [ ] Sign Windows executables/installers and updater artifacts; document key
      custody and rotation.
- [ ] Produce checksums, SBOM, license notices and provenance for app, sidecar and
      bundled native dependencies.
- [x] Implement the signed updater feed.
- [ ] Add a forward-recovery test for the updater.
- [ ] Prevent release publication when any P0, native E2E, security or parity gate
      is red.

## 8. P2 — AGENTS.md conformance and maintainability

- [x] Split `App.tsx` and `ProvidersView.tsx` below the 650-line hard trigger
      (642 / 593 after extraction), and pull the other flagged modules below
      it too: `Composer` (625), `MemoryView` (398), `McpView` (559).
      Extractions follow domain, not chunk size: AppRoot + native shell
      wiring (`use-native-shell-wiring`), IPC action adapters
      (`use-ipc-actions`), composer app state + pin pickers + model pill +
      ghost buttons + leading cluster, provider catalog tables + grid +
      models card, memory rows (`MemoryViewRows`), MCP connector grid.
      Structural-debt inventory is green again (baseline 38, no growth, no
      new waivers).
- [x] Reduce other modules toward the 400-line target by domain, not arbitrary
      chunks: `MemoryView` (398), `McpView` (559), `FilesPanel`,
      `presentation.ts`, `ProjectDetailPanel`, `chat-store` and
      `inspector-store` remain open.
- [x] Remove or fix the empty document-removal `catch` in
      `packages/cli/src/gui/chat-project-admin.ts`: the manifest edit stays
      the primary operation, but a failed stored-file deletion now surfaces as
      an observable `fileCleanupError` (additive wire field), with a chmod
      test. Error-observability inventory is green again.
- [ ] Make root Prettier, type-hygiene, dependency and coverage ratchets green
      repo-wide (this batch formatted `apps/tauri-gui/src` + touched runtime/
      CLI files; the wider dirty tree from prior sessions still needs one
      format pass). Coverage and open-range ratchets pass.
- [ ] Keep exact direct dependency pins and no Tauri-internal runtime business logic.
- [ ] Add inventory checks for browser-safe IPC ownership, native capabilities,
      preview permissions and untrusted subprocess coverage.

## 9. Milestones

### M1 — Correct connected alpha

Requires TCON-1 through TCON-4, TSEC-1, custom-provider credentials and packaged
reconnect E2E. Result: the current feature set is connected reliably enough for
internal use; local untrusted execution remains disabled where G11 is unavailable.

### M2 — Feature-complete beta

Requires all P0 work, the backend feature matrix, sandbox enforcement and green
Windows/Linux packaged E2E. Result: no known functional gap against the Swift
client except explicitly approved platform capabilities.

### M3 — Pixel-parity release candidate

Requires the complete visual matrix, approved diffs, accessibility and
performance budgets, updater/signing and clean install/upgrade tests. Result:
icons and named OS-native exceptions are the only intentional visual differences.

### M4 — Production release

Requires every release gate green from a clean tag, signed artifacts, provenance,
rollback/forward-recovery evidence and no P0/P1 item open.

## 10. Evidence log

Append dated evidence here; do not change a checkbox from test intent alone.

| Date       | Evidence                                        | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-09-12 | `npm test --workspace=@mokun/tauri-gui`         | Pass: 109 files, 477 tests; existing React/KaTeX warnings remain                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 2026-09-12 | `npm run build --workspace=@mokun/tauri-gui`    | Pass; main JS about 880 KB, chunk-size warning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 2026-09-12 | Root TypeScript check                           | Pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2026-09-12 | Tauri app ESLint                                | Pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2026-09-12 | Sidecar manifest verification                   | Pass for local `aarch64-unknown-linux-gnu` staging                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2026-09-12 | Structural-debt inventory                       | Fail: current count exceeds baseline; `App.tsx` and `ProvidersView.tsx` unwaived                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 2026-09-12 | Error-observability inventory                   | Fail: silent document-removal catch                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2026-09-12 | Root formatting check                           | Fail: 91 files reported in the current dirty tree                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 2026-09-12 | Rust tests/clippy                               | Not run locally: `cargo` unavailable in the audit environment                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 2026-09-12 | Packaged Linux/Windows E2E and visual diff      | Not yet evidenced                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 2026-09-12 | Runtime connection fidelity unit/integration    | Pass: 1,000 connect-order permutations; identity, barrier, stale-event, loss, backoff and transcript-replacement tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 2026-09-12 | Browser-safe IPC export and Tauri build         | Pass: runtime/app typecheck, Tauri frontend build and ESLint; native Rust execution unavailable (`cargo` not installed)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-09-12 | Root dependency and coverage ratchets           | Pass: `deps:open-range:ratchet`; no coverage regressions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2026-09-12 | Root test/format gates                          | Root: 766 files, 5,824 passed, 15 pre-existing failures, 29 skipped; format check reports 87 dirty-tree files                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 2026-09-12 | Packaged E2E runner and lifecycle specs         | Pass: E2E TypeScript typecheck, lease-scoped PID/PGID cleanup and WebDriver config; target drivers/app artifact unavailable locally                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2026-09-13 | Tauri frontend full suite                       | Pass: 110 files, 483 tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 2026-09-13 | Tauri typecheck and production build            | Pass; main JS 892.84 KB, chunk-size warning remains                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2026-09-13 | Deterministic parity capture                    | Pass: 19 screens captured at 1920×1003 with no browser console/page/request failures in the focused shell probe                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-09-13 | Full-frame RGB diagnostic                       | All 15 valid pairs `CLOSE`, 0 `DIFF`, 0 `MATCH`; 1 Tauri state explicitly `UNPAIRED`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2026-09-13 | Capture-state audit                             | Shelf captures now explicitly select the Swift-equivalent Media inspector; Skills moved from `DIFF` to `CLOSE`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 2026-09-13 | MCP layout pass                                 | Boundary y=557.91 at the 558px target; compact cards + exact accent moved MCP MAE 13.03→6.95 / changed 16.06%→10.09% (`CLOSE`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 2026-09-13 | Settings chrome pass                            | Shared canvas/card tokens corrected; Models and Appearance both moved from `DIFF` to `CLOSE`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2026-09-13 | Chat pairing audit                              | Invalid empty-vs-populated pairs removed; dark empty Chat is now `CLOSE` at MAE 3.27 / 4.72% changed; light empty Chat is `UNPAIRED`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2026-09-13 | Chat/Code switcher                              | Swift geometry verified at x=880.89/y=8/158.22×34; 28px segments, 3px gap, 11px/600 labels; Code and Chat states captured                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 2026-09-13 | Light accent token                              | Central palette corrected from `#BE7A2D` to Swift/manifest `#BD7A2D`; all 15 paired full-frame metrics held or improved                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-09-13 | Code empty-state geometry                       | Hero geometry aligned; the 364px composer claim was invalidated and is superseded by the verified compact-composer row below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2026-09-13 | Duplicate top-bar removal                       | `CSS_LAYOUT`: removed session/model/status + Chat/Editor/Canvas/Export strip; empty drag surface retained; 4 actions → 0 in DOM                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-09-13 | Native-first type and icon pass                 | macOS computed stack begins `-apple-system`; token boxes retained, shared glyph paint scale 1.08; all 15 pairs remained `CLOSE`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-09-13 | Native Rust compile                             | `cargo check --lib` passes; `--all-targets` remains blocked by pre-existing private helper access in `runtime_connection_test.rs`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 2026-09-14 | Compact empty-chat composer                     | `CSS_LAYOUT`: removed the 364px empty-only expansion; card is now ~108px and aligned to the Swift bottom composer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 2026-09-14 | Geist/Pagella font ownership                    | Geist Sans 1.7.2 + TeX Gyre Pagella load from bundled assets; Inter removed; browser checks true with no console warnings/errors                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 2026-09-14 | Tauri frontend suite and build                  | Post-subtraction pass: 110 files / 486 tests; production main JS 903.27 KB; expected chunk-size warning remains                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-09-14 | Full-frame RGB diagnostic                       | Fresh post-fix capture: all 16 valid pairs `CLOSE`; `chat-empty` MAE 2.42 / 5.05%, dark chat MAE 2.51 / 4.58%; one honest `UNPAIRED`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2026-09-14 | Welcome hierarchy and geometry                  | Code/Chat/Resume/Recent spaces present; focused tests 9/9 + typecheck pass; welcome MAE 5.89→2.39 / changed 6.70%→3.87%                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-09-14 | Welcome native workspace paths                  | Shared chat + recent workspace grant owners implemented; Rust execution not available on this host because `cargo` is not installed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2026-09-14 | Projects grid/detail parity                     | Grid/card/detail coordinates aligned; duplicate sidebar list removed; full-frame MAE 8.73→6.48 / changed 17.70%→14.43% (`CLOSE`); Media fixture still non-equivalent                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2026-09-14 | Projects behavior/contracts                     | Create sheet, switcher popover, purpose/default-tool persistence and summary/count list fields implemented; focused frontend 19/19 and CLI 22/22 pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 2026-09-14 | Project scroll + linked memory                  | Shell owns tall-view scrolling (681px document / 1,794px internal project scroll in browser probe); linked-memory UI/wire/manifest path implemented; Tauri 110/489, focused runtime/CLI tests pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2026-09-14 | Media/upload data flow                          | `uploadArtifacts` in `inspector-store.ts` now derives Media entries from wire `attachmentPaths` / `documentAttachments` (`sourceBytes` added to `StoreDocumentAttachment` through `toStoreDocumentAttachment` + CLI `DocumentAttachmentStore`); `use-inspector-commands.ts` passes them; Tauri 111/495 + root typecheck + CLI 13/13 pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2026-09-14 | Media tab browser replica                       | `MediaPanel` rebuilt on the Swift `InspectorArtifactBrowserPanel` shape: chip row, preview card, details card (Type/Origin/Source/Size), 2-line path box, Open/Reveal/Copy pills; `info` Phosphor codepoint corrected (`0xe356`→`0xe2ce`, was rendering a digit)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 2026-09-14 | Projects state-identical fixture                | `fixture=projects` boot state: finance session list (Today/03.09.26/02.09.26 rows) + 332 KB CSV upload; capture locale pinned `de-DE`; session date label corrected to Swift `.short` numeric form; all 16 pairs stay `CLOSE`, projects MAE 6.48→5.75 / changed 14.43%→9.14%                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2026-09-14 | Projects residual gaps (recorded, open)         | Media path box now abbreviates home via `homeDir` + `abbreviateHomePath` (Swift `friendlyPath`); Projects read-only path rows stay absolute like Swift `entry.path`. Remaining: upload image preview bytes outside the scoped artifact bridge; window buttons/packaged flows unchanged                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 2026-09-14 | Project context menu + delete rules             | Card context menu (Open/Pin/Unpin/Delete…), Swift delete dialog copy + rules, immediate pin and read-only-path persistence, active-project delete opens next; focused tests 15/15, full Tauri suite 111 files / 498 tests, root typecheck pass; browser probe captured menu + dialog with no console errors                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 2026-09-14 | Full-frame diagnostic (post work)               | Fresh capture pass at pinned `de-DE` locale: all 16 pairs `CLOSE`; projects MAE 5.75 / 9.14% changed; chat pairs 2.42–2.86; one honest `UNPAIRED`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 2026-09-14 | Native Rust gates                               | `cargo` available via `~/.cargo/bin`: `cargo fmt --check` clean, `cargo check --all-targets` unblocked (`pub(crate)` frame constructors), `cargo clippy --all-targets` 0 warnings, `cargo test` 27/27                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 2026-09-14 | Channel frame field-name fix                    | Native test caught `RuntimeChannelMessage` serializing `connection_id`/`delivery_index`; `rename_all_fields = "camelCase"` restored the frontend transport contract — event identity would have been `undefined` in the packaged app                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2026-09-14 | Workspace lease owner                           | `connect_runtime` resolves authority from the one-shot grant or the durable native lease (recent-workspaces record); raw-root connects rejected outside reuse/relayed-chat-root; lease replays on reconnect instead of the consumed grant; native fail-closed without a lease; chat workspace also leases via `prepare_chat_workspace`; Rust 27/27 + TS 500 tests + typecheck + build pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 2026-09-14 | Code-surface switcher popover                   | Swift `CodeWorkspaceSwitcherPopover` replica with native lease recents, copy/reveal/stop actions; new `reveal_workspace` Rust command (lease-resolved); new pair `CLOSE` at MAE 3.21 / 6.33%; Rust gates + TS 504 tests + build pass; no console errors                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-09-14 | Settings Agent pane consolidation               | Swift 16/17 references proved pixel-identical (0.00% delta) — Agent pair withdrawn as invalid; duplicate Tauri Agent category merged onto Swift's `agentSection` shape, Allowed Commands moved to Shell & Hooks, generic panes wrapped in the shared `SettingsPaneCard` with Swift subtitles; TS 504 tests + typecheck + build pass; paired captures unchanged (17/17 CLOSE)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2026-09-14 | Read-only-path grant consumption                | New canonical action `attachChatProjectReadOnlyPath` (protocol/session-processor/ipc-server-deps/CLI admin with de-dup + asset cap); Rust consumes the picker grant and forwards it; renderer never receives the path; runtime read-only resolver now gets real manifest paths; CLI 5/5 + runtime ipc 196 + Tauri 504 tests + typecheck + build + Rust gates pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 2026-09-14 | ACL permission inventory (TSEC-4)               | Found the packaged-app blocker: `build.rs` AppManifest was stale at 13 commands — seven registered commands (prepare_chat_workspace, list/open/remove_recent_workspace, reveal_workspace, both project grant bridges) had no autogenerated ACL permission and were denied at runtime; manifest completed (20), stale updater grants removed, three-way inventory test added; `cargo test` 30/30 + fmt + clippy clean                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2026-09-14 | Static preview fallback (TSEC-2)                | HTML preview iframe moved from `allow-scripts` to the contract's inert static fallback (empty sandbox, opaque origin); hostile-fixture tests pin no-execution; `open_managed_path` Rust command (containment-validated against data root + owned workspace) wires the Media Open/Reveal actions — the previous UI-only placeholder buttons are real; Rust 30/30 + TS 505 tests + typecheck + build pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-09-14 | Sandbox floor + verifier routing (TSEC-3)       | Non-downgradable `MOKUN_OS_SHELL_SANDBOX_FLOOR=require` set by the Rust sidecar and enforced in the runtime sandbox config owner (settings cannot downgrade); `runUserCommand` (verification/build) now resolves through `resolveShellSpawnPlan` with `directArgv`; on non-macOS (no adapter) spawns fail closed instead of launching unsandboxed; runtime sandbox/platform tests 36/36 + root typecheck pass; Linux/Windows adapter, credential env filter and packaged negative tests remain open                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2026-09-14 | Credential env filter (TSEC-3)                  | `buildUserToolEnv` strips product-internal credential keys (Mokun-namespaced secrets, IPC tokens, OAuth material, sync credentials) from every child spawn; user login-shell exports deliberately stay (run-as-user shell design); platform tests 37/37 + typecheck pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2026-09-15 | MCP brand icons + row chrome + Media empty      | Connector tiles use base64 `McpBrandIcon` (Swift `McpBrandIcon`); grid `auto-fill` 280–400px; reconnect moved off the list row into the edit sheet (Swift has no row reconnect); status dot uses `enabled`; CODE/BUNDLED/GLOBAL capsules; Media empty restored to Swift `InspectorEmptyState`; Skills import panel matches “Import Claude Skill” + drop zone; search/list get 20px gutters                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 2026-09-14 | Settings parity panes                           | Web Search, Integrations and Privacy added as schema-driven panes (Swift source order + subtitles); search API keys classified into the credential plane (never the settings snapshot); Voice/iOS Companion/Keyboard classified apple-only platform differences; TS 506 tests (new enforced-mode + save/rollback fixtures) + typecheck + build pass; 17/17 pairs CLOSE                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 2026-09-14 | Wire audit (full pass)                          | Every interactive control audited (UI → handler → IPC); 16 dead affordances catalogued                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 2026-09-14 | Wire fixes batch 1                              | Composer cluster wired: skills popover (setSkillEnabled), NEW tools picker (chat tool group pins via patchSessionPins), MCP pins picker, until-done send param, interactive Think pill (variants + setChatThinkingMode), working-folder ghost → native grant (new `set_working_folder_from_grant` Rust command + `workingFolder` stream field), dictate ghost removed; Citations → native `open_external_url` (opener, http(s)-gated); resume chip + load-earlier affordance wired to existing IPCs; native `save_text_file` command added (frontend wiring open). New ACL commands inventoried (build.rs + desktop.toml + autogenerated). 8 of 16 items closed; remaining: Media fullscreen, export frontend wiring, provider add-custom-slot, unreachable EditProjectDialog/dead prop, Cmd+`, MCP connect affordance. Suite/capture run still pending after the batch — recorded honestly                                                                                                                                                                                                                                                                                                                                                                                               |
| 2026-09-14 | Sidebar selection + checkbox control plane      | Utility shelf now consumes the canonical shell view and renders Swift's selected fill/border/weight/accent state; one shared CSS checkbox owner replaces WebView-native geometry across Projects, Settings, trust and Markdown task controls; Projects improved MAE 5.75→5.56 / changed 9.14%→8.68%                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2026-09-14 | Settings category identity                      | Runtime/browser evidence found duplicate `web-search` / `integrations` keys and duplicate rows; the category-registry merger now preserves the Swift-first position and de-duplicates every appended catalog by id; fresh browser has one row each, no console/network errors; Settings MAE 4.50→4.47 and Appearance 4.35→4.31; 112/508 tests, typecheck, ESLint and 923.70 KB production build pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2026-09-14 | Backend wiring audit (CodeGraph + source)       | Confirmed the live React → `RuntimeClient` → Tauri channel/invoke → Rust `ConnectionManager` → canonical runtime IPC path; separated already-wired flows, existing-but-unconsumed IPC capabilities and genuinely missing shared/native mechanisms in §1.1–1.2                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 2026-09-14 | Current frontend and native gates               | Pass: Tauri 112 files / 508 tests, typecheck, production build (923.70 KB main chunk warning); Rust `cargo test` 30/30, `cargo check --all-targets`, `cargo clippy --all-targets -- -D warnings` and `cargo fmt --check`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2026-09-14 | Wire fixes batch 2                              | Export save wired natively (new Rust `save_text_file` dialog+write owner; `saveTextFile` prefers it, cancel-safe, webview fallback); Media "Open fullscreen" → native scoped-open; Provider add-custom-slot replica (Swift naming rule); Cmd+`hotkey wired; EditProjectDialog + dead`onEditProject` prop retired (detail panel owns editing). 5 of 6 remaining dead affordances closed; MCP reconnect stays open (needs an IPC method, §5). Rust 30/30 + fmt + clippy clean; ACL inventory updated (21 commands)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 2026-09-14 | God-file subtraction (P2)                       | Split App/Providers/Composer/Memory/Mcp below the 650 trigger by domain (AppRoot, use-native-shell-wiring, use-ipc-actions, use-composer-app-state, ComposerPinPickers, ComposerModelPill, ComposerGhostButton, ComposerLeadingCluster, ProviderModelsCard, ProviderGrid, provider-catalog, MemoryViewRows, McpConnectorGrid, project-grant-actions); structural-debt inventory green (baseline 38, no new waivers)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2026-09-14 | Document-removal catch made observable          | `removeChatProjectDocument` returns `fileCleanupError` on stored-file delete failure (manifest edit still primary); chmod test added; error-observability inventory green; CLI 6/6 pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-09-14 | Ratchets and gates after batch                  | Root typecheck pass; Tauri 111 files / 510 tests + typecheck + ESLint + production build pass; `deps:open-range:ratchet` pass; `test:coverage:ratchet` pass; error-observability + structural-debt inventories pass; root suite residual failures are the 11 pre-existing baseline cases (verified red on a clean stash too) + one offline-network bootstrap flake                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2026-09-14 | MCP reconnect IPC + affordance                  | Canonical `reconnectMcpServer` IPC added at the shared owner (`McpToolBridge.reconnectServer`: disconnect → connect → health reset; failure records through the shared plane), wired protocol/processor/deps/CLI (attach + immediate tool-surface refresh); Tauri per-row reconnect action (non-bundled, pending state, honest error); runtime bridge tests 3/3 incl. real stdio echo fixture, ipc-processors + McpView tests pass; Tauri 111 files / 512 tests + typecheck + ESLint + build pass; root suite residuals unchanged (pre-existing)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 2026-09-14 | Per-slot `custom:<id>` credential contract      | Browser-safe secret-key contract in the runtime `settings-redaction` owner (`providerCredentialKey`/`customSlotCredentialKey`, exported via `@mokun/runtime/ipc/browser`); Tauri mirror table retired into a re-export; Rust `inject_settings_secrets` fills blank `customProviders[].apiKey` from the contract keys (new settings-secret-injection test mod: mapping, blank-only, never-overwrite-typed, default-slot legacy ride, non-settings methods byte-stable); ProvidersView per-slot key save + presence from the credential store; runtime redaction tests 5/5, Rust 35/35 + fmt + clippy, Tauri 111 files / 514 tests, root typecheck + build pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 2026-09-14 | MCP edit/scope/deny-list parity                 | Swift-`McpServerEditorPanel` replica: per-server edit sheet (editable JSON prefilled, `updateMcpServer` with the server's scope), per-tool deny-list toggles through `setMcpDisabledTools` (bundled servers get the tools list without the JSON field), Swift `addGlobal` scope toggle on the add panel (project default; connectors stay global), editable-JSON helper, `McpServerEntry.tools` from the existing `attachMcpToolInventory` plane; modules extracted (`McpAddPanel`, `McpServerRows`, `McpServerEditorPanel`); McpView tests 15/15, Tauri 111 files / 518 tests + typecheck + ESLint + build pass; structural-debt inventory green                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 2026-09-14 | arm64 deb rebuild (Docker)                      | `build-deb-docker.sh` pass: npm ci → sidecar stage → manifest verify → `tauri build --bundles deb` in a native linux/arm64 container; `Mokun_0.1.0_arm64.deb` (288.9 MB) in `scripts/docker/artifacts/`, sha256 `35ac4d57…`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 2026-09-14 | Skill export via native save dialog             | Rust `export_skill_to_save_dialog` (Swift `SkillDetailView.exportSkill` parity): save dialog → canonical `exportSkill` IPC writes the zip; ACL three-way inventory updated (23 commands, Rust 35/35 + fmt + clippy); Tauri Export affordance on non-builtin rows (`skill.source`), Skills tests 7/7, Tauri 111 files / 523 tests + typecheck + ESLint + build pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2026-09-14 | Skill lifecycle parity                          | Swift-`SkillRegistryBrowseView` replica (search + category chips + pagination + cards + honest errors), `RegistrySkillDetailSheet` with the 2-step security acknowledgement + install-scope picker + dangerous-patterns warning (canonical `installFromRegistry`), SkillsPanelSwitcher (Installed/Browse), delete through canonical `deleteSkill` with two-step confirm, package import through the new Rust `install_skill_from_grant` (one-shot picker grant → canonical `installSkill`; ACL three-way inventory updated, 22 commands); Skills tests 6/6 incl. install flow, Tauri 111 files / 522 tests + typecheck + ESLint + build pass; structural-debt inventory green (App.tsx re-extracted via `skill-import-actions`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-09-14 | Current frontend validation                     | Pass: `npm --prefix apps/tauri-gui run test -- --run` completed with 112 files / 526 tests; focused Provider/Composer/App tests completed with 33/33; root `npm run typecheck` and the production Tauri build passed. The package has no `lint` script (`npm ... run lint` returns `Missing script: lint`), so no new lint result is claimed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 2026-09-14 | Current pixel capture/diff                      | Diagnostic pass: 21 Tauri screens captured; 17 valid Swift pairs are `CLOSE`, 0 are `DIFF`/`MATCH`, and `chat-surface-main` remains honestly `UNPAIRED`. Current provider pair: MAE 4.04 / 6.75% changed pixels. This is not final pixel-perfect acceptance.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2026-09-14 | Current native gates                            | Blocked in this host: `native:check` and `native:test` return `cargo: command not found`; `native:build` fails at `cargo metadata` for the same reason. No packaged Linux/WebKitGTK or Windows/WebView2 evidence is inferred.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 2026-09-14 | Current root test baseline                      | Existing dirty-tree failures remain outside this provider slice: 765 files passed, 5 failed; 5,857 tests passed, 15 failed, 29 skipped. Failures are in contracts, history-aging and workspace-bootstrap timeout paths; no provider test failure was observed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 2026-09-14 | CodeGraph verification                          | CodeGraph reports the index up to date with 2,579 files, 34,609 nodes and 111,232 edges. Existing provider callers/affected-file explorations were used; `codegraph sync .` was not completed because the command was classified as interactive by the execution guard.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-09-14 | Skills visual alignment pass                    | Existing `SkillsView` owner now places the Installed/Browse capsule in the Swift-equivalent header, keeps export/delete behavior on the shared hover-reveal CSS owner, and presents the resting row as toggle + chevron. Targeted Skills tests 7/7 and root typecheck pass; fresh `skills` capture improved to MAE 6.33 / 8.48% changed / 4.60% strongly changed pixels, still diagnostic `CLOSE`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2026-09-15 | Settings reset / hooks / backup wiring          | Advanced pane: `resetSettings` + preferences JSON export/import (`API_KEY_FIELDS` redaction via browser contract, native/`saveTextFile` export, file-input import → `updateSettings` with `replaceAllowedCommands`); Shell & Hooks: Project Hooks editor on `getProjectHooks`/`updateProjectHooks` with Swift template; Sync: local zip backup via new Rust `export_mokun_backup_to_save_dialog` + `import_mokun_backup_from_grant` (ACL three-way inventory 25 commands); focused settings tests 5/5, `cargo test` ACL 3/3, app typecheck pass. Packaged backup E2E and per-file checkpoint restore remain open.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 2026-09-15 | Per-file checkpoint undo (Diff-Apply)           | Swift `TurnFilesChangedCard` / Review sheet: always-visible Files Changed card, Review dialog with Undo (`revertCheckpointFile`) + Open in Editor; pure `diff-apply-plane` helpers; preceding-user `checkpointRunId` wiring; TurnSteps/MessageRows/App connected. Focused tests 8/8 + typecheck pass. **Hydration:** Review now fetches write-tool bodies via `fetchMessageDetails` (see 2026-09-15 hydration row). Pixel MATCH remain open.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2026-09-15 | MCP Connected + composer chips                  | Connector grid: Swift geometry + Connected vs Connect via name/URL install detect; composer queue chip + working-folder chip match Swift accent chip / × clear; `setChatWorkingFolder(null)` clear path. Focused MCP/composer tests + typecheck. Pixel MATCH still needs re-capture.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2026-09-15 | Memory disabled + info popover                  | Snapshot `memoryEnabled` → MemoryView: project-only empty state + “How memory works” info affordance (Swift header parity). Stream reducer + MemoryView tests green.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2026-09-15 | MCP brand SVG + Media `~` paths                 | Connector cards render catalog `iconSvg` (Swift `McpBrandIcon` 34×34 + 6px pad); `ClientCapabilities.homeDir` from native `dirs::home_dir`; Media details use `abbreviateHomePath` (Swift `friendlyPath`). Pure helper + capabilities + McpView tests; Rust lib 35/35; `tsc` clean. Pixel MATCH still needs re-capture.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-09-15 | Files Changed Review hydration                  | Diff-Apply: `collectDiffHydrationSources` + Review opens `fetchMessageDetails` for write-tool message ids; fixed chat-store validate to accept `{ message: { messageId } }` IPC shape; Review sheet paints hydrated unified diffs. Focused plane + card tests + typecheck.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 2026-09-15 | Chat transcript visual parity pass              | Swift Thought chrome (brain + preview + chevron rail); muted tool-rail verbs (`TurnCursorStepLine` rhythm / `ChatGutter`); HTML fence `HtmlSnippetBlock` (Copy + sandboxed Preview); Mermaid titled chrome; prose line-height 1.55; user bubble padding. Chat-focused tests 30/30 + typecheck. Pixel MATCH still needs re-capture of chat-populated / chat-surface-main.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2026-09-15 | Files git poll + empty/loading parity           | Inspector Files: Swift 4s silent `loadWorkspaceGitChanges` poll while active; header always `"N changed files"`; empty = Working tree clean / No local changes.; loading = Checking workspace changes; error uses warning glyph. Composer: Swift `whimsicalPlaceholders` pool + last-user context tags. Focused Files/Composer/placeholder tests. Goal incomplete (pixel MATCH + packaged E2E + remaining P1 still open).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 2026-09-15 | Privacy + Keyboard settings panes               | Privacy: Swift `SettingsPrivacyPane` notes + checklist + Soul deep-link over schema toggles. Keyboard: read-only `MokunHotKeyID` default map (⌘/Ctrl labels); remapping remains residual. Wired into Settings nav; focused tests green.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-09-15 | Overview surface sections + agentMode           | Overview mirrors Swift Session (Actions in chat) / Workspace (changed files, map, editor) / Integrations↔Provider swap; stream carries full-snapshot `agentMode`; todo summary `done / total`. Goal still open (pixel MATCH, packaged L/W E2E, Voice/Companion remapping, Usage honesty rows).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 2026-09-15 | Overview Usage honesty                          | `usage-honesty` plane mirrors Swift `UsageHonestyFormat`; Overview Usage card from `taskBudget`/`usageLedger` scalars. Focused domain + Overview tests. Pixel MATCH / packaged E2E / Voice+Companion remapping still open — goal incomplete.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2026-09-15 | Settings Voice + Companion nav                  | Settings nav includes Voice + iOS Companion residual panes (honest capability copy); Keyboard defaults list; Privacy Swift notes. Dictation/companion listener + hotkey remapping remain open. Goal incomplete.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-09-28 | iOS Companion listener (Linux/Windows)          | Native `companion.rs` owns the runtime `gui run --companion` process (shared chat workspace, own lockfile mode, sandbox floor `require`, bind/token env scrubbed); six granted `companion_*` commands; Swift parity pane (status, Rotate Token, endpoints, masked token, H-level pairing QR decoded by CoreImage, recent connections) plus an explicit off-by-default "Allow connections from other devices" opt-in (runtime binds loopback unless `MOKUN_COMPANION_BIND` opts in). Rust E2E: spawn -> 401/200 on /health, LAN unreachable on loopback, clean stop. Open: Swift Mac app still spawns loopback-only; companion runtime gets no keyring provider secrets on either client; packaged L/W evidence.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-09-29 | Chat attachment contract (client)               | Kind-agnostic `attach` / unified result (`attachment.id`, `success:false` reason/code), `detach`, `sendMessage.attachments`; `AttachmentController` (`application/attachment-controller.ts`) owns upload/retry/clear/missing; native `show_chat_attachment_picker` + `attach_chat_file_from_grant` + main-window drop grants (`chat_attachments.rs`, folders refused, 64-grant bound, expired-grant pruning); generic transport denies renderer attach paths; paste + HTML5 drop fallback; upload-in-flight send block; session-switch clear/detach; kind-aware chips + sent image chips. `tauri:typecheck`, `tauri:test`, `tauri:native:check`/`lint`/`test` pass. Packaged L/W drop/picker evidence open.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 2026-09-30 | Settings / Customize dialogs (Swift `cbe32b61`) | In-window utility views retired: `AppShellState.modal` (`application/shell-modal.ts`) opens Settings, Customize or Projects as one centered dialog over the mounted chat (`features/shell/ShellModal.tsx`, `ShellModalMetrics` 1180×880 / 244 sidebar / 32 inset, blur backdrop, Esc/✕/backdrop close, below HITL dialogs). Settings = 14 Swift app-wide panes with row-level search incl. Customize hits (`settings-search-index.ts`); Customize = per-project panes per surface (code 7, chat 4) with resource lists (Memory/MCP/Skills/DocSync); sidebar footer = Customize button + gear. Settings chrome restyled (flat sections, switch rows, toggle cards, info notes, +2 pt type); schema gained toggle cards, card grids, derived choices (search engine, reranker source), render-function slots. Removed: `SettingsNavigation`, `ThinkingSettings` (thinking lives in the composer), DocSync view switch + `DocSyncPage`, `loadDocSyncEnabled`/`setDocSyncEnabled`, `UTILITY_DETAIL_MINIMUM_WIDTH`. Added project index rebuild (`rebuildChatProjectIndex`). `tauri:typecheck`, `tauri:test` (1060), eslint, structural-debt inventory pass. Open: chat folder "Choose…" (no path grant for `sessionPath`), DocSync library list (`getDocSyncStatus`/`syncDocSync` not wired). |
| 2026-10-16 | Design folders (sidebar tree)                   | Wire (additive, runtime-owned): `listProjects.designFolders`, `design.folderId` / `ownDesignSystem` / `origin`, `createDesignFolder` / `updateDesignFolder` / `deleteDesignFolder` / `moveDesignToFolder` / `attachDesignFolderReadOnlyPath`, `createChatProject.design.folderId`; no Rust allowlist involved. Design tab sidebar = folders ("Projects") › designs › the open design's chats (Swift `DesignSidebarTree` reference): count capsule, hover "+" / "…", caret, hairline guides, cover thumbnails, status roll-up, arrow / Shift+F10 / F2 keys, drag onto a folder or the loose section (HTML5 drag; "Move to…" in the design menu is the keyboard path), "New design here" start-page chip, "Use project system". Open folders are client-only view state (`mokun.designFolderExpanded`). Start-page library tab "Projects" → "Designs". Open: folder-level design-system import/set-up UI beyond the system menu, read-only source attach UI (command exists), live E2E against a bundled runtime, Windows/Linux drag check.                                                                                                                                                                                                                                                 |
| 2026-10-16 | Design hand-off + Open in Design                | Wire (additive, runtime-owned): `handOffDesignToChatProject`, `openInDesign`, `listChatArtifactPreviews.canOpenInDesign`, `handedOffFrom` on library entries. One Hand off dialog (Chat project / Code project; origin preselected and marked; copy lands in `library/`, repeat replaces it; success offers Open project in the Chat tab); the code choice is the unchanged Continue in Code picker. Entries: design menu "Hand off…" and the preview bar's former Continue in Code slots. Canvas header primary "Open in Design" on every page the runtime flags `canOpenInDesign` (the one dialog for all entries: project or loose, an existing design offered instead of a duplicate, then the Design tab opens the design). Library page and inspector tile caption "From <Project> / <Design>". Open: preview-bar menu labels still read "Continue in Code", live E2E against a bundled runtime, the segmented code choice is not visible in the browser fixture (no desktop bridge).                                                                                                                                                                                                                                                                                               |
