# Architecture

Mokun is a monorepo with a strict separation between the agentic reasoning engine (Node.js runtime) and its clients: the native macOS app (SwiftUI), the iOS companion, the Tauri desktop client for Linux/Windows (`apps/tauri-gui`), and the terminal client (`apps/tui`). The core logic is provider-agnostic and UI-agnostic; every client is presentation plus an IPC client.

## Harness 2.0 architecture

Harness 2.0 is the completed runtime architecture. The orchestrator spine (`agent/orchestrator/phases/`) owns typed turn phases, context assembly, and bounded recovery; these planes own cross-cutting guarantees:

| Plane                  | Responsibility                                                                                                                                                                                                                                                        |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Contract / airlock** | Normalize and validate model arguments, classify fidelity, and produce canonical outcomes.                                                                                                                                                                            |
| **Policy**             | Apply safety denials, authorization, recoverable blocks, and bounded steering from one verdict model.                                                                                                                                                                 |
| **Evidence**           | Separate requirements, checks, and fresh results; completion gates query evidence rather than mutable “ran” flags.                                                                                                                                                    |
| **World**              | Own tool lifecycle, checkpoints, storage, liveness, and durable projections.                                                                                                                                                                                          |
| **Control audience**   | Tag model-facing harness injections (`<system-reminder>` + canary); keep them off the chat answer channel (OpenCode-style). Remanifest backstop is corpus echo / canary, not paraphrase regex. See [Agent Loop](Agent-Loop.md#control-audience-plane-opencode-style). |

`ToolEffectSpec` rows in `TOOL_EFFECTS` (`tools/tool-effects.ts`) declare each tool's write, checkpoint, diagnostics, shell, and evidence effects once. Production and unspecified orchestrator construction enforce all planes; only explicit tests or emergency debugging may opt out. Contribution rules and the loop's stage table are in [`AGENTS.md`](../AGENTS.md).

---

## Package structure

### `packages/runtime`

The core engine — the "brain" of Mokun.

| Directory                                        | Contents                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agent/`                                         | `AgentController`, `AgentOrchestrator` (loop spine in `orchestrator/phases/`), `HistoryManager`, sub-agents, event bridge, presentation plane, loop guards, run-goal / recovery policy, the task-budget meter (telemetry only), permission middleware, project instructions (AGENTS.md), **verification harness** (auto-verify, QA/done gates, workplan slice acceptance, behavioral recipes, regression ledger) |
| `provider/`                                      | Provider gateways: OpenAI-compatible streaming (incl. Azure OpenAI and the OpenAI Responses adapter), native Anthropic and Gemini; one hosted retry loop (`gateway-retry.ts`) , circuit breaker, usage normalization and KV-cache telemetry capture                                                                                                                                                              |
| `tools/`                                         | All built-in agent tools: workspace read/write/edit, shell (+ OS sandbox), git, web, memory, docs, Office/artifact renderers, **workspace scan/verify tools**, `TOOL_EFFECTS`                                                                                                                                                                                                                                    |
| `checkpoints/`                                   | `CheckpointManager` — per-run file pre-image snapshots plus shell ghost snapshots, powering Files Changed / Undo and restore from a user message (IPC `rewindTo`)                                                                                                                                                                                                                                                |
| `diagnostics/`                                   | Post-edit file checks (JSON, TS transpile, `node --check`, Python `ast.parse`, plus LSP diagnostics) appended to write-tool results; code-repair session                                                                                                                                                                                                                                                         |
| `docsync/`                                       | Version-pinned framework docs: llms.txt-first fetcher, HTML→markdown, heading-aware chunking, FTS5 index, `search_docs`                                                                                                                                                                                                                                                                                          |
| `image/`                                         | Vision pipeline: ingestion, budget enforcement, payload builder (base64 data URIs)                                                                                                                                                                                                                                                                                                                               |
| `attachments/`                                   | `AttachmentRegistry` — one admission path for every client's attachments                                                                                                                                                                                                                                                                                                                                         |
| `skills/`                                        | SKILL.md discovery, loading, prompt injection, Claude plugin import                                                                                                                                                                                                                                                                                                                                              |
| `hooks/`                                         | User / project lifecycle hooks (`PreToolUse`, `Stop`, `SubagentStop`, …)                                                                                                                                                                                                                                                                                                                                         |
| `memory/`                                        | SQLite memory: FTS5/BM25 search, embedding service, hybrid (RRF) retrieval, query-aware context injection                                                                                                                                                                                                                                                                                                        |
| `project-knowledge/`                             | Local document indexing with embeddings and optional reranker                                                                                                                                                                                                                                                                                                                                                    |
| `mcp/`                                           | Model Context Protocol client: transports, OAuth, tool bridge, MCP Apps, health                                                                                                                                                                                                                                                                                                                                  |
| `models/`                                        | Model runtime profiles and catalog, role-based routing, token-estimate calibration, context-window discovery                                                                                                                                                                                                                                                                                                     |
| `ipc/`                                           | HTTP + WebSocket IPC server consumed by every client                                                                                                                                                                                                                                                                                                                                                             |
| `permissions/`                                   | `PermissionPolicyEngine`, permission rules and layers, approval modes                                                                                                                                                                                                                                                                                                                                            |
| `embeddings/`                                    | Local embedding models and the contrastive-match overlay (calibrated similarity views)                                                                                                                                                                                                                                                                                                                           |
| `design/`                                        | Design plane: artifact pages, decks, design systems, code components, exports (`design-preview-agent/` is the in-page agent)                                                                                                                                                                                                                                                                                     |
| `speech/`                                        | Text to speech and dictation (sherpa), talk mode and read-aloud host                                                                                                                                                                                                                                                                                                                                             |
| `lsp/`                                           | Language-server catalog, detection, client and managed install for code diagnostics and navigation                                                                                                                                                                                                                                                                                                               |
| `import/`                                        | Assistant import: chat-export parsers (ChatGPT, Claude, …), preview, commit, undo                                                                                                                                                                                                                                                                                                                                |
| `backup/`                                        | Mokun backup / restore (encrypted bundle, integrity, restore journal) and setup-bundle export / import                                                                                                                                                                                                                                                                                                           |
| `whiteboard-editor/`                             | The whiteboard editor engine and its bundled page                                                                                                                                                                                                                                                                                                                                                                |
| `chat/`                                          | Chat-mode project layout, artifacts and agent-run library                                                                                                                                                                                                                                                                                                                                                        |
| `mokun-mcp-server/`                              | Backend of the Mokun MCP server (see [Mokun MCP Server](Mokun-MCP-Server.md))                                                                                                                                                                                                                                                                                                                                    |
| `symbols/`, `scip/`, `navigation/`, `retrieval/` | Symbol index, SCIP indexing, symbol-site resolution and hybrid retrieval fusion                                                                                                                                                                                                                                                                                                                                  |
| `replay/`, `support/`                            | Replay fixtures and incident corpus; diagnostics export and redaction                                                                                                                                                                                                                                                                                                                                            |

### `packages/host`

Entry point for the `mokun` command (`bin.ts`: `gui run`, headless `exec`, `mcp`, `agent run`, `doctor`, `models`, `docs`, `replay`, …). `gui-server.ts` is the composition root (`bootRuntime`) for the GUI runtime:

- Loads app-wide settings (`<configDir>/provider-settings.json`) and project settings (`.mokun/settings.json`)
- Wires the runtime services (`SkillService`, `MemoryService`, `DocSyncController`, `McpServerManager`, `ProjectKnowledgeIndex`, …) and a `SessionHost` that owns one `SessionScope` (store, controller, executor, checkpoints) per live chat
- Starts the IPC server on a random `127.0.0.1` port
- Prints `{"port":N,"pid":N,"token":"...","buildHash":"..."}` to stdout so the client can connect
- Optional `--companion` mode (`MOKUN_COMPANION=1`) runs a separate chat-surface runtime for the iOS phone client (port 8790, stable companion token)

### `packages/swift-gui`

The native macOS application (SwiftUI, macOS Tahoe 26+, Apple Silicon / arm64 only).

| Directory                  | Contents                                                                                                                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `App/`                     | `MokunApp` entry point; `RuntimeManager` launches the Node.js child process and reads the IPC port and auth token                                                                                                         |
| `Services/MokunAPIService` | `@Observable` WebSocket subscriber + HTTP client; applies `statePatch` / `state` frames to `AgentState`; sends `X-Mokun-Token` on every request                                                                           |
| `Services/KeychainService` | Stores API keys in the macOS Keychain with `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`                                                                                                                                 |
| `ViewModels/`              | `@MainActor` + `@Observable` state owners (chat input, timeline, sessions, settings, MCP, skills, explorer, …)                                                                                                            |
| `Views/`                   | Layout only: `ContentView`, `ChatView`, `SettingsView`, `MemoryView`, `SkillsView`, `MCPView`, `SessionListView`, `ShellSecurityPage`, editor / inspector panes; permission asks render in the composer (`ChatInputView`) |
| `Models/MokunModels*`      | Swift mirror of the TypeScript `AgentState`, `StoreMessage`, `AppSettings`, `PendingPermission`; `AgentStatePatchPlane` applies patches                                                                                   |

### `packages/ios-gui`

Optional **Mokun Companion** iPhone client (iOS 26). Talks to a companion-mode runtime on the Mac; reaching it from the phone (LAN, Tailscale) is a network path the user sets up. See [Companion app setup](ios-companion-setup.md).

### `apps/tauri-gui`

Tauri desktop client for Linux and Windows: a React SPA over the same IPC, with a thin Rust shell that owns native lifecycle, credentials and transport (see `apps/tauri-gui/CONTRACTS.md`).

### `packages/core`

Shared TypeScript types and utilities used by both runtime and CLI.

---

## Communication

```
macOS App (Swift)  — Tauri and the iOS companion use the same IPC
    │
    │  RuntimeManager.launch(workspace:)
    ▼
Node.js child process  ←  packages/host/src/gui-server.ts
    │
    │  IPC Server (HTTP + WebSocket on random 127.0.0.1 port)
    │  Auth: X-Mokun-Token header (HTTP and WS upgrade; ?token= on WS only
    │        when MOKUN_WS_QUERY_TOKEN=1); repeated failures lock the peer out
    │
    ├── WebSocket: patch-first AgentState transport — `statePatch` for
    │              lightweight fields (messagesDelta, liveTurnPresentation,
    │              streamingReasoningAppend, streamingTextAppend,
    │              activeSubAgents, todos, pendingPermission, agentsStatus,
    │              toolDiagnostics, providerCatalogStatus, connectedProviders, mcpConnected, workspaceSummary, …); appends diff
    │              the uncapped streaming bodies, full frames carry only the
    │              capped tail;
    │              replace/clear uses the full field; falls back to a full `state`
    │              snapshot when an unpatchable field changes; congested
    │              sockets skip patches and get one full `state` once drained
    │              (see `state-broadcaster.ts`, `state-patch.ts`,
    │              `state-frame-backpressure.ts` + `contracts/agent-state-patchable-keys.json`)
    │
    └── HTTP POST /api/action: all commands
        sendMessage | cancel | resume | setModel |
        listSessions | createSession | switchSession | loadSession |
        renameSession | deleteSession | setSessionArchived | setSessionPinned |
        getSettings | getThinkingVariants | updateSettings |
        patchSessionPins | setChatWorkingFolder |
        listSkills | listMcpServers | addMcpServer |
        toggleMcpServer | updateMcpServer | removeMcpServer |
        listProviders | testConnection | exportMokunBackup | importMokunBackup |
        listMemories | deleteMemory | getMemoryStats |
        resolvePermission | addAllowedCommands |
        listAgents | saveAgent | moveAgent | deleteAgent | runAgent | listAgentRuns |
        addAgentGrant | getAgentsStatus | listAgentInbox | setAgentPaused |
        setAgentsPaused | checkAgent | listAgentTemplates | getChatAgentSeed |
        draftAgent | describeAgentGrants | editAgentGrants |
        previewAgentTrigger | listScheduledWorkspaces | getModelServingSlots | suggestAgentName |
        refreshWorkspaceSummary | attach | detach | …
```

**Action robustness** (`ipc/ipc-http.ts`, `ipc/ipc-action-deadline.ts`): every action runs under an AbortSignal that fires when the client disconnects or the method's server deadline passes (110 s, under the clients' 120 s transport timeout; 10 s for control-lane methods) — the answer is then a structured 504 "outcome unknown", and the router never dispatches an action whose caller already gave up (`throwIfIpcActionAborted` at a long action's point of no return). Control-lane methods (`contracts/ipc-control-lane-methods.json`: cancel, resolvePermission, resolveUserInput, steerComposerQueue, clearComposerQueue) ride a separate `URLSession` connection pool on the Mac and the iOS companion, so a Stop or an approval never queues behind slow actions; Tauri's reqwest pool has no per-host cap. `sendMessage` carries a client-minted `clientMessageId` (UUID); the conversation's `ComposerAdmissionLedger` (on its `AgentController`, bounded) answers a repeated id with the first admission (`duplicate: true`), so a client retry after a timeout never sends twice.

The IPC port and auth token are printed to stdout by the CLI process. `RuntimeManager` reads them and passes them to `MokunAPIService`. **Mac GUI traffic stays on `127.0.0.1`.** The iOS companion runs as its own runtime process (`gui run --companion`, default port 8790) that binds `MOKUN_COMPANION_BIND` (default `127.0.0.1`) and authenticates with a stable companion token (`MOKUN_COMPANION_TOKEN` override) — see [Companion app setup](ios-companion-setup.md).

---

## Shared runtime

One runtime serves each folder and mode (`code` or `chat`), so several clients work on the same chats instead of each starting its own.

- **Attach or start.** `mokun runtime ensure --workspace <folder>` answers with the live runtime of the folder or starts one that outlives its caller ([`runtime-ensure.ts`](../packages/host/src/gui/runtime-ensure.ts)). A second start of a served folder is refused ([`runtime-claim.ts`](../packages/host/src/gui/runtime-claim.ts)); the desktop apps then join the one that runs.
- **Lifetime.** A runtime is `owned` (ends with its starter) or `clients` (ends once no socket, request or work needs it). An `owned` one that its app releases (`releaseRuntime`) or that loses its starter stays as `clients` while others are connected ([`runtime-lifetime.ts`](../packages/host/src/gui/runtime-lifetime.ts)).
- **Views.** A local client that names itself in `x-mokun-view` shows its own chat with its own state stream; without the header it shares the default view ([`ipc-views.ts`](../packages/runtime/src/ipc/ipc-views.ts)).
- **Settings.** `patchSettings` writes only the keys it names, so clients do not overwrite each other ([`settings-patch.ts`](../packages/runtime/src/settings/settings-patch.ts)).
- **Activity.** `GET /api/activity` says whether stopping the runtime now would lose something, without counting as use of it, and names what runs to clients on this computer ([`health-route.ts`](../packages/runtime/src/ipc/health-route.ts)).

The full rules are in [`packages/runtime/AGENTS.md`](../packages/runtime/AGENTS.md).

---

## State flow

```
User types message
    │
    ▼
ChatInputView.sendMessage()
    │  HTTP POST /api/action { method: "sendMessage", params: { text, attachments: [ids], clientMessageId } }
    ▼
IpcServer.executeAction("sendMessage")
    │  ComposerAdmissionLedger: a repeated clientMessageId returns the first admission
    │  AttachmentRegistry.resolve(ids) → images + documents (kind-agnostic; unknown id → loud failure)
    │  admits inline #path.png references through the same registry
    │  replies at once — never waits for MCP / workspace readiness
    ▼
AgentController.sendComposer(text, { imageAttachments, documentAttachments })
    │  prepareTurnAttachments: vision plan, page previews, water-filled DOC_CONTEXT budgets,
    │  [ATTACHMENT_EVIDENCE] manifest (offered tools only)
    │  store.applyUserMessage(text, attachmentPaths, documentAttachments)  → broadcasts state
    │  awaitSubmitReadiness: MCP / CodeGraph spawn + workspace boundary, bounded
    │  (SUBMIT_READINESS_BUDGET_MS = 20 s, fail open; phase "working" meanwhile)
    ▼
AgentOrchestrator.execute(text, imageAttachments, role)
    │  history.addAttachments(imageAttachments)
    │  history.addMessage({ role: "user", content: text })
    │  history.buildRequestMessages()  → injects multimodal payload
    │  gateway.streamChatCompletion()  → LLM API call
    │  tool calls → permission check → tool executor → store updates → broadcasts state
    ▼
Final response → store.applyAssistantMessage()  → broadcasts state
    │
    ▼
MokunAPIService (Swift) receives WebSocket update
    │  decodes AgentState
    ▼
ChatView re-renders with new messages
```

---

## Design patterns

### Event-driven orchestration

`AgentOrchestrator` emits granular events (`turn_started`, `content`, `tool_call`, `tool_progress`, `tool_result`, `turn_ended`, `stream_telemetry`, etc. — `agent/events.ts`) through `AgentEventBridge`, which writes them into `AgentStore`. The macOS app subscribes over WebSocket to **patch-first** state updates (`statePatch`) with a full `state` snapshot fallback when an unpatchable field changes — the UI remains a pure rendering of the latest `AgentState`. Every `state` frame carries a `rev`; a `statePatch` carries its `rev`, the `baseRev` it applies to and its `sessionId`. A client that does not hold `baseRev` (or sees another chat) drops the patch and sends `{"type":"resync"}`, which the runtime answers with a full `state` at the current `rev`; HTTP `/api/state` returns the matching `X-Mokun-State-Rev` header. Fields are additive: a client or runtime without them behaves as unversioned.

### Harness tool lifecycle

Every tool call crosses the same lifecycle rather than relying on handler-specific conventions:

1. **Canonical arguments** — tolerant wire parsing and normalization repair common small-model emissions before any execution plane consumes them.
2. **Contract / airlock** — schema and semantic validation classify fidelity; partial delivery remains explicit.
3. **Policy and authorization** — the policy plane produces a tiered verdict, then permission middleware resolves user-controlled operations.
4. **Execution** — builtin, MCP, and sub-agent calls run behind the shared boundary.
5. **Declared effects** — `ToolEffectSpec` drives checkpoints, shell-write accounting, post-edit diagnostics, Workplan/evidence updates, and workspace notifications.
6. **Evidence and presentation** — canonical outcomes feed completion gates and structured turn presentation (`agent/presentation/`, `LiveTurnTracker`); the GUI renders `StoreMessage.presentation` / `liveTurnPresentation` and does not infer primary labels from prose glyphs.

The orchestrator defaults every Harness plane to `enforce`. Unit tests that need isolated legacy behavior must opt out explicitly.

### Warm-side utility calls

Utility inferences that are not the user-facing turn (context bridge, loop-recovery analyst, web digest and research planner, stack inference) go through `agent/side-call/warm-side-call.ts` as **append-turns** on the live prompt prefix — not as isolated side requests. On a single-slot local server that keeps the KV cache hot (measured ~93–99% reuse vs 0% for cold side calls). See [Local-LLM Optimizations](Local-LLM-Optimizations.md#warm-side-utility-calls).

### Run goal

Each submit is classified as `investigate` (findings/answer) or `change` (edit then verify). When bootstrap detection is wrong, the model calls `request_run_goal` once and the override applies directly. Policy: `agent/policy/run-goal-policy.ts`.

### Attachment and vision pipeline

Every client (Mac path, Tauri path/base64, iOS base64, `#path.png` references, resume / regenerate / edit re-admission) goes through one runtime owner:

1. **Admission** — `AttachmentRegistry.admit` (`runtime/src/attachments/`): regular-file / size gate (`ATTACHMENT_LIMITS`), **content-sniffed** kind and media class (image, document, tabular, archive, audio, video, binary), a **content-addressed durable copy** (chat `chats/<sessionId>/uploads/`, code `.mokun/attachments/<sessionId>/`; files already in the workspace are referenced in place), then decoding — pixels via `ImageIngestionService` (HEIC/AVIF/GIF/TIFF/BMP converted), documents via the document plane (cached by hash). Invisible Unicode is stripped and hidden-content / executable-looking (shell, tool-call) / credential signals become a structured limitation.
2. **Registration** — pending records are the active session's `state.attachments` (all kinds); sent records are released after the run. Tool-attached images (workspace_read vision, browser screenshots, page previews) live in `MediaService`'s capped tool lane.
3. **Per-turn plan** — `prepareTurnAttachments`: images go to the chat's own model (there is no separate vision model); page previews ride along only for a pixel-capable model; a model that cannot see pixels gets the attachment through the manifest; document text is disclosed within a water-filled share of one window-scaled pool (outline + as many leading units as fit).
4. **Model-facing** — `[DOC_CONTEXT]` (content only, escaped, user role, committed once to history) plus the one `[ATTACHMENT_EVIDENCE]` manifest (status rows, failures, affordances naming only offered tools). Each attachment carries a `source=A<n>` label; the model cites `[A1 p. 3]` and the event bridge rewrites those markers into numbered sources on the committed answer (after the turn's tool sources), so every client renders them with its existing source chips.
5. **Payload building / history injection** — `buildMultimodalPayload` + `HistoryManager.buildRequestMessages` splice pixels into the last user message; the served body is frozen for KV reuse.

### Prompt-injection containment

Untrusted content is tracked by `UntrustedContentLedger` (`agent/provenance/`). What counts as untrusted is decided from structured facts of the call, never from the tool name alone (`result-origin.ts`): web / MCP / research results, shell output that prints a remote response, git history and fetches, reads in dependency trees, files under a cloned or downloaded root, attachments, sub-agent reports and messages from other sessions. The ledger matches copies by shingles at any offset and paraphrases by embedding windows over the whole text (`semantic-provenance.ts`, calibrated on page-shaped content). Deterministic, out-of-model checks act on it: the high-risk shell / write guard, a forced ask before untrusted text reaches a standing-instruction sink (memory, project instructions, skills, AGENTS.md-style files — `persistent-instruction-sinks.ts`), control-marker neutralization of every tool result and other foreign text so it cannot pose as `<system-reminder>` or a harness notice (`control-marker-neutralizer.ts`, heads in `control-notice-heads.ts`), the **egress destination policy** (while exposed, network tools may only reach user-given or verbatim-seen destinations), invisible-text stripping of untrusted tool output, bridge seeds that never promote attachment text, foreign tool output or another session's message to goals, presentation-side neutralization of remote markdown images, and one artifact network policy (`tools/artifact/artifact-network-policy.ts`, mirrored in `contracts/artifact-network-policy.json`): rendered artifacts load scripts/styles/fonts only from library CDNs and never remote images, media or fetch targets — enforced by the `/api/artifacts` CSP header, the Mac `WKContentRuleList` and the Tauri preview CSP (no zero-click exfil in any client).

Cross-client wire contracts live in `contracts/`: runtime tests generate or pin them, and each client decodes the same files in its own tests (`agent-state-patchable-keys.json`, `attachment-wire.json`, `artifact-network-policy.json`).

### Model role routing

`ModelSelectionStore` maps model roles (`main`, `subagent`) to model IDs; `models/role-provider-policy.ts` resolves each role's provider. `main` is the composer model picker (`defaultModel` + `provider`) and has no other owner; it also reads every image. `subagent` labels who asks and has no settings of its own: every role runs on the session's pick.

### History compaction

`HistoryManager` manages the LLM context window:

- Tracks calibrated token estimates for every message and compacts before the effective model budget is exceeded
- Builds a deterministic context-bridge seed from user constraints, exact paths/errors, changed files, Workplan state, evidence, and tool receipts
- Lets the local model add terse narrative only around that seed; a fidelity check reinserts missing identifiers or rejects an unsafe summary
- Preserves full tool output in `.mokun/tool-output/` when the model-facing result is reduced
- Commits the submit's memory snapshot append-only into history once per submit (`memory-history-commit.ts`), so memory writes do not churn the local provider's KV prefix

### Sub-agent hierarchy

Code mode has one agent; `spawn_subagent` and `subagent_task` are always on its tool surface. The main agent spawns sub-agents with `spawn_subagent` (`explore` read-only / `general` with the main agent's code tools minus the sub-agent tools) and talks to them with `subagent_task`. Both tools are executed by `SubAgentHandler` in the orchestrator (`agent/orchestrator/sub-agent-handler.ts`), which keeps each sub-agent as a resumable session (`agent/sub-agent/sub-agent-executor.ts`) with:

- Its own run loop, context window and abort controller (a parent stop cancels foreground and background runs), on the session's model
- The parent's tool registry (including MCP tools), reranked against its brief, executed through the parent's middleware chain
- A conversation that survives the run: a finished sub-agent resumes on `message`, a running one reads queued messages at its next turn; background reports arrive as a history notice
- A `general` sub-agent in a git workspace works in its own worktree (`sub-agent-worktree.ts`) and is merged back through the checkpoint plane (`sub-agent-worktree-merge.ts`); files the parent changed meanwhile come back as conflicts, and the worktree is kept with a record of why. Kept worktrees are never removed by the runtime: IPC `listKeptWorktrees` (with size and reasons) and `discardKeptWorktree` (by the listed id, never a path) let the user decide, host only (`agent/sub-agent/sub-agent-kept-worktrees.ts`)
- Write-conflict guard on paths the parent itself modified (files from earlier spawns stay repairable); sub-agent writes are booked like the parent's own and trigger verification
- Named agents from `.mokun/agents/*.md` (plus read-only `.claude/agents` and plugin agents) extend `agent_type`; the same definition files are the user-started agents below, whose `title`, `model`, `thinking`, `triggers`, `grants` and `notify` fields a spawned helper ignores
- Concurrent execution per serving endpoint (hosted: 4, a local server: the slots it reports; extra spawns queue)

### Agents and triggers

A user-started agent is the named-definition file above (`agent/sub-agent/agent-definitions.ts`; frontmatter in `agent-definition-fields.ts`, `agent-definition-writer.ts` for the `project` and `user` sources) started by `@name`, a schedule, a folder or, in a code workspace, a pull request. The runtime plans and the clients only display: in chat mode the GUI server (`packages/host/src/gui/agent-runs/`) owns the scheduler (one timer to the earliest next occurrence, re-armed on a catalog change or wall-clock jump; a lock file keyed by the config dir lets only one of the app's runtimes fire), the folder triggers (through `workspaceChangeFeed`), the run ledger and run retention. Timing and run-list decisions are pure functions in `agent/agent-runs/` (`schedule.ts`, `run-policy.ts`, `folder-pattern.ts`). A definition's `thinking` is a per-chat thinking level: `AgentState.chatThinkingMode`, saved with the chat record, read once per turn by `resolveTurnThinkingMode` before the app's level for the chat's model (`appThinkingModeForModel`: the `chatThinkingModeByModel` entry, else `chatThinkingMode`; in a design project the `designThinkingModeByModel` entry, else `low`) and cleared by an explicit `setChatThinkingMode` from the composer, which also records the pick for the active model.

- A runtime serves several screens at once: the desktop window (default view), each local client that names its own view, and the phone listener. Views share the live sessions and differ only in which one they show; asks keep first-answer-wins, and a view header is not a security boundary.
- A run is a background session in the agent's chat project (app-wide agents: the shared chat project) started through `agent-run-launcher.ts`; its origin (`agent`, trigger, `scheduledFor`, and the trigger facts `newFiles` / `pullRequest` / `extraText` that clients show instead of reading the prompt) is stored on the chat (`sessions/session-run-origin.ts`), and the ledger status follows the chat's session activity.
- Unattended runs (schedule, folder, pull request) get the agent's `grants` as allow rules held per session id in `PermissionPolicyEngine` (`setSessionRules`); everything else asks and the ask waits, surfacing in `agentsStatus.waiting`. A folder trigger's folder is also added to that session's read-only path grants.
- Agent trust (`agent/agent-runs/agent-trust.ts`): project and imported definitions with grants, script mode or unattended triggers carry `trust` (`trusted` / `untrusted` / `changed`) and `trustDigest` on `listAgents`; consent is a digest over prompt, tools, grants, script, mode, triggers, model, notify, deliver and session in `agent-trust.json` (keyed by canonical root; existing trust became `changed` once) outside the workspace, recorded by Mokun's own save or `trustAgentDefinition`. The launcher gates on it: untrusted starts record `needs_trust`, grants are not applied, scripts never run, and `keepAlive` ignores untrusted and paused agents. Agent definition folders are protected write targets (`utils/path-identity.ts`), an allow path rule needs every path of a call to match, as spelled and as resolved, undeclared path-like args make it not match, and a move's source counts as a delete (`permissions/permission-rules.ts`, matching in `tools/approval/permission-path-match.ts`). The OS shell sandbox denies writes to the project agent folders (`project-protected-paths.ts`). Pause is user state, not the repo file; the companion tier gets argument-free labels and no prompt or tools. Dry runs execute only the side-effect-free list in `tools/tool-effects-read-only.ts`, and an MCP call asks the person once per tool (`agent-runs/dry-run-mcp.ts`); suggestions and drafts (`grant-suggestions.ts`, `agent-draft.ts`) emit scoped rules only. Waiting entries carry `askId` and `resolvePermission` for an agent run rejects a stale one; `ipc/agent-param-limits.ts` caps agent IPC params; the companion tier (results, pushed state) carries no scripts, rule paths or commands (`ipc/localized-state.ts`, `method-risk-map.ts`).
- Ledger: `agent-run-ledger.ts` keeps its state in the SQLite file `agent-runs/ledger.db` (`agent-run-ledger-store.ts`), so runtimes do not lose each other's records and a schedule slot is claimed by one statement, skipped records collapse (`skipCount`, own cap), stuck runs (dead process via `process-liveness.ts`, deleted chat) settle, maps are pruned (`agent-ledger-prune.ts`), the scheduler lock is an exclusive claim and cursors advance before a start.
- Grant editing is runtime-owned: `describeAgentGrants` returns `sections` (connections as allowed tools or the server-wide rule, folders, web, commands, other) and `unused` verdicts; `editAgentGrants {grants, change}` is the only rules writer (`grant-edit.ts`) and returns the new list unsaved. Clients hold no rule grammar. Trust applies to every agent with grants, a script or unattended triggers, whatever its source; settle policy lives in `agent-run-settle.ts`.
- `agentsStatus` (waiting runs, next runs, `keepAlive`, trigger diagnostics) is a cached state field pushed to clients, never recomputed per snapshot. Clients keep the runtime alive after the last window closes (tray / menu bar) while `keepAlive` holds.
- Run inbox, quiet runs and pause live in the ledger and `agent-pause.ts`; `runAgent` takes `dryRun` (one outermost tool middleware, simulated writes recorded as `wouldDo` / `neededGrants`), `attachments` (attachment-plane ids), `fromSessionId` (persisted display-only started notice) and `external` (CLI, deep link). An unattended start passes `preflight.ts` first (`blocked` ledger entry with `problems`); `script` mode runs through `agent-script-run.ts` with no model. A paused agent skips schedule slots and drops folder events (not replayed); resume never catches up.
- A code runtime serves its own workspace's agents under a per-workspace scheduler lock (`agentsStatus.workspace`; `listScheduledWorkspaces` tells a client which workspaces need one kept alive and returns the keep-alive `plan` (`keep` / `dropped` for a pool size `slots`), so clients start and stop only what it names). The scheduler lock is a thin user of the named-lease primitive `runtime/src/platform/named-lease.ts` beside `lockfile.ts`. `mokun agent run|list` (`packages/host/src/commands/agent-external.ts`) reaches the chat runtime's IPC through its lease; the Mac and Tauri shells register the `mokun://agent/run` URL scheme.
- State additions: `agentsStatus` also carries `unreadCount`, `paused`, `agents[]` (name, nextRunAt, `paused`, preflight `diagnostics`, `pending` — triggers that fired and wait to start: due since, attempts, next attempt, last reason), `tray` (waiting runs and agents with next-run text, localized per connection from `X-Mokun-Ui-Locale`; `agent/agent-runs/tray-summary.ts`; schedules are read in the zone local clients send as `X-Mokun-Time-Zone`, `agent/agent-runs/host-time-zone.ts`) and `workspace`; each run on the wire adds `quiet`, `problems`, `deliveredFile`, `usedGrants`, `dryRun`, `wouldDo`, `neededGrants`.
- The automation never runs in a companion runtime or a headless run; the iPhone only displays agents and notifies locally while connected (no push service).

### Verification harness

Between tool execution and the final response, Mokun enforces completion through layered verification (see [Verification Harness](Verification-Harness.md)):

| Component                                       | Role                                                                                                                                                                         |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `harness-auto-verify.ts`                        | Runs workspace checks in-process after every write batch (`post_write`), at changed-file milestones 2 and 5, and at Done (`final`, for the `major` evidence tier by default) |
| `verification-router.ts`                        | Sniffs project type and builds outstanding verification requirements                                                                                                         |
| `qa-gate.ts` / `change-magnitude.ts`            | QA state, stop copy, and which check failures may hold Done (`checkBlocksDone`)                                                                                              |
| `phases/finalize-turn-done-checks.ts`           | Compile floor + affected tests at Done; only failures this run caused hold it                                                                                                |
| `behavioral-verify-recipes.ts`                  | `dom_interactive` / `form_interactive` / `spa_shell` / `static_page` Playwright recipes (report-only)                                                                        |
| `regression-ledger.ts`                          | Replays `.mokun/regressions.json`                                                                                                                                            |
| `slice-orchestrator.ts` / `slice-acceptance.ts` | Acceptance for model-authored `workplan` slices (the harness authors no slices)                                                                                              |
| `workspace-*-check.ts` / `project-verifier.ts`  | Scan and verify checks behind the `workspace_verify_project` frontdoor                                                                                                       |

---

## Security model

| Layer              | Mechanism                                                                                                                                                                                                               |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trust boundary     | The human operating the app. The agent can edit the opened workspace and run approved shell — not a sealed VM                                                                                                           |
| IPC authentication | Per-launch `randomUUID()` token (companion: stable token), required as `X-Mokun-Token` on HTTP and the WebSocket upgrade; failed attempts lock the peer out                                                             |
| CORS               | No `Access-Control-Allow-Origin` header — cross-origin browser calls are denied by omission                                                                                                                             |
| Network binding    | Mac GUI: `127.0.0.1` only. iOS companion (opt-in): `MOKUN_COMPANION_BIND`, default `127.0.0.1`, port 8790                                                                                                               |
| Shell permissions  | Approval modes (`ask` / `accept-edits` / `full-auto` / `plan`), Claude-style permission rules (deny > ask > allow), the `allowedCommands` prefix allowlist, and an approval dialog for everything else (`permissions/`) |
| Shell sandbox      | OS sandbox for agent shells (macOS Seatbelt, Linux bwrap, Windows sandbox-runtime), offline by default with a registry proxy; `escalate` runs unsandboxed only after an ask                                             |
| Shell safety       | Destructive / secret-exposure commands get an extra warning in the permission dialog; secret writes are denied (`shell-safety-policy.ts`)                                                                               |
| Path safety        | `validateSandbox()` prevents workspace tools from escaping the workspace root                                                                                                                                           |
| Chat artifacts     | A chat's workspace root is its own folder (`chats/<sessionId>/`); deliverable writes are scoped by the chat deliverable policy                                                                                          |
| URL validation     | `validateFetchUrl()` blocks SSRF: private IPs, loopback, link-local, cloud metadata endpoints                                                                                                                           |
| API keys           | Mac: macOS Keychain with `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`; MCP OAuth tokens sealed via the OS secret store; never written to disk in plaintext                                                            |
| Process isolation  | Stdio MCP servers run as child processes with an allowlisted environment (`mcp-child-env.ts`); shell commands run in detached process groups                                                                            |

Companion threat notes: [Companion app setup](ios-companion-setup.md). User-facing summary: [README Trust model](../README.md#trust-model).
