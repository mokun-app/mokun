# Glossary

House terms used in the code, comments and docs of this repo, in alphabetical order. Paths are relative to `packages/runtime/src/` unless they start with `packages/`, `apps/` or `docs/`. The code is the source of truth; for "which module owns this concern?" see [Code map](Code-Map.md).

New identifiers use a term from this list or a plain domain word. A new coinage gets an entry here in the same change.

Three words come up in every entry:

- **Submit** — one user message and the whole agent run it starts (see [Submit](#submit)).
- **Turn** — one model call plus the tool calls it asks for; a submit is a loop of turns.
- **Wire** — the bytes actually sent to the model provider (the request), as opposed to what the GUI shows.

## Ablauf

- **Meaning:** the user-facing name (de "Ablauf", en "flow"; the term `browser_flow` in `contracts/l10n-glossary/`) of a stored browser workflow: a named, replayable sequence of pane actions, one JSON file per name under `<workspace>/.mokun/workflows/`. It comes from a recording, from the chat's browser step card ("Als Ablauf speichern", IPC `browserPaneSaveWorkflow`, built from the transcript's calls with the recorder's own step rules) or from the agent. Typed text is never stored and a replay stops at password fields. An agent definition may name one (`workflow:`): its run is told to replay it first through the `browser` tool's `run_workflow`, under the run's grants. Names on the wire (`browser` actions `run_workflow` / `list_workflows`, IPC `browserPane*Workflow*`, the file format) keep "workflow"; only words shown to people say Ablauf.
- **Owners:** `tools/browser-pane/browser-pane-workflows.ts` (store, step format, recorder), `tools/definitions/handlers/browser-pane-workflow-handlers.ts` (record / replay), `ipc/processors/browser-pane-workflow-save.ts` (card to Ablauf), `agent/agent-runs/workflow-step.ts` (the run's first step).
- **Not to be confused with:** an [automation](#agent-run) (the saved recipe that starts runs; it can run an Ablauf as its first step, it is not one); code workflows (slash commands).

## Act class

- **Meaning:** what the user asked this submit to do: `ask`, `bounded_act`, `until_done`, `bug_report` or `greenfield_build`. Decided from disk facts and pasted failure output, with the [contrastive overlay](#contrastive-overlay) as a hint, never from keyword lists.
- **Owners:** `agent/task-harness/task-harness-act-class.ts`, `embeddings/task-harness-semantic.ts`, `agent/task-harness/task-harness-types.ts` (`UserActClass`).
- **Not to be confused with:** the _run goal_ (`change` or `investigate`, `agent/policy/run-goal-policy.ts`), which says what the request ends in (a workspace change or an answer); a [serving class](#serving-class), which describes the model, not the request.

## Agent base, loop, drive

- **Meaning:** the three layers of the agent folder, lowest first. The _base_ is what both loops (the main one and the sub-agent runner) share: turn rules, tool registry, sub-agents, sessions, prompts. The _loop_ runs one model turn after another on that base. The _drive_ starts and steers a run of the loop: composer, controller, event bridge, unattended runs, replay. Each imports only downward.
- **Owners:** `agent/` (base, shared turn rules in `agent/turn/`), `agent/orchestrator/` (loop), `agent/composer/`, `agent/controller/`, `agent/event-bridge/`, `agent/agent-runs/`, `replay/` (drive); the order is `RUNTIME_LAYERS` in `scripts/release/runtime-layering.mjs`.

## Agent run

- **Meaning:** one chat started by an agent definition (`.mokun/agents/<name>.md`) rather than typed by the user. The chat carries an _origin_ (`agent`, `trigger`: `mention` / `schedule` / `folder` / `manual` / `test` / `external`, `scheduledFor`, `dryRun` for a preview whose writes were only listed) and an `openedAt` once the user first looks at it; the run ledger records its status (`running`, `waiting`, `completed`, `failed`, `cancelled`, `skipped`, `blocked`; a run that answered nothing new carries the `quiet` flag) and the occurrences that were skipped. Runs live in the agent's run history and join the normal chat list only while they wait, have failed, were started with `@`, or were opened by the user; the last 50 per agent stay, older never-opened ones are archived. See [Trigger](#trigger) and [Grant](#grant).
- **Owners:** `sessions/session-run-origin.ts` (origin on the chat), `agent/agent-runs/run-policy.ts` (skip-while-waiting, list relevance, retention pick), `packages/runtime/src/agent/agent-runs/agent-run-launcher.ts` (start), `agent-run-ledger.ts` (state).
- **Not to be confused with:** a [submit](#submit) (one user message and its loop) or a run goal; a _sub-agent_ run (`agent/sub-agent/`), which is a helper the code agent spawns inside its own turn and has no chat of its own — both read the same definition files, but an agent run is a chat the user can open.

## Agent trust

- **Meaning:** the user's consent for what a repository-shipped [agent run](#agent-run) definition may do on its own. A project agent (`<project>/.mokun/agents`) or an imported one (Claude folders, plugins) arrives with a clone or is written by a model, so one that holds [grants](#grant), a script or an unattended [trigger](#trigger) acts only after trust. Consent is stored outside the workspace (`agent-trust.json` in the config dir) and pinned to a digest over prompt, tools, grants, script, mode, triggers (folder pattern, recursive), model, notify, deliver and session; any change needs consent again. States on `listAgents`: `trust` = `trusted` / `untrusted` / `changed`, plus `trustDigest`. Until trusted, unattended starts are blocked (preflight diagnostic `needs_trust`), grants are not applied and scripts never run. Only a user action records trust: saving from Mokun's own editor, or `trustAgentDefinition`. Every agent with grants, a script or unattended triggers needs it whatever its source; app-wide agents that predate the rule ask once.
- **Owners:** `agent/agent-runs/agent-trust.ts`, `packages/runtime/src/agent/agent-runs/agent-consent.ts` (state on the catalog), `agent-run-launcher.ts` (gate).
- **Not to be confused with:** project hooks trust (`hooks/project-hooks-trust.ts`, the model it follows) and MCP project trust; the provenance plane (`agent/provenance/`), which tracks where untrusted _content_ came from.

## Airlock

- **Meaning:** the single boundary every tool call crosses. It normalizes and validates the model's arguments, refuses to silently narrow them, reports [fidelity](#fidelity), and renders the result for the model and the GUI ([dual channel](#dual-channel)).
- **Owners:** `agent/airlock/tool-airlock.ts` (entry), `wire-normalizer.ts`, `grammar-key-order.ts`, `airlock-rejection.ts`, `semantic-normalizer.ts`, `schema-validator.ts`, `truncated-quote.ts`, `outcome-renderer.ts`.
- **Not to be confused with:** the OS shell sandbox (`tools/shell-sandbox/`), which isolates processes; the airlock only handles tool arguments and results.

## Asleep workspace

- **Meaning:** a code workspace in the Code sidebar's tree that has no runtime in the warm pool. Its chats and its home's lists that need no runtime (the instruction file, "General") still show; panes that act on the workspace offer "Start". "Put to sleep" stops an idle workspace's runtime; it is refused while a chat there is generating or waiting on the person. A window holds one connection, so another workspace is reached by _attaching_ to its pooled runtime (instant) or starting it, never by calling it from the current one.
- **Owners:** `packages/swift-gui/Mokun/ViewModels/CodeWorkspaceModel.swift` (`CodeChatRoute`, `CodeSleepVerdict`), `CodeWorkspaceActions.swift`, `RuntimeManager.swift` (`sleepRuntime`).
- **Not to be confused with:** a crashed or stopped runtime (`RuntimeManager.RuntimeState`), which is a failure, not a state a row offers.

## Bridge

- **Meaning:** the context bridge: the structured summary (goals, done, decisions, next steps, files, errors, config key names) that replaces old history when a conversation is compacted. Built mostly by deterministic extraction; the model fills narrative gaps.
- **Owners:** `agent/orchestrator/context-bridge.ts` (seed extraction), `agent/orchestrator/context-bridge-render.ts` (bridge format, fidelity, compaction prompt), `agent/orchestrator/history/history-compaction.ts`, `agent/orchestrator/compaction-facts.ts`, `agent/turn/history/prompt-compaction-policy.ts`.
- **Not to be confused with:** `AgentEventBridge` (`agent/event-bridge/agent-event-bridge.ts`, turns agent events into store messages for the GUI); `McpToolBridge` (`mcp/mcp-tool-bridge.ts`, exposes MCP server tools as agent tools); `symbols/symbol-bridge.ts` (symbol-level read and edit over tree-sitter).
- **Stored form:** the [compaction checkpoint](#compaction-checkpoint) — what a cold start needs to rebuild the bridge at the head of the history.

## Checkpoint

- **Meaning:** a shadow copy of every file the agent touched in one submit, so the run can be undone without git (GUI "Restore checkpoint", Files Changed, rewind).
- **Owners:** `checkpoints/checkpoint-manager.ts`, `checkpoints/checkpoint-restore.ts`, `checkpoints/shell-ghost-snapshot.ts` (changes made through the shell).
- **Not to be confused with:** llama.cpp's fixed prefill checkpoints, which are server-side cache states (see [Served prefix](#served-prefix)).

## Compaction checkpoint

- **Meaning:** the stored side of a committed [bridge](#bridge): one `context_compacted` transcript row whose `compaction` record carries the bridge text, the `order` of the first stored message the bridge did not replace, the trigger (auto / manual / overflow) and a status (running / completed / failed). It is saved with the transcript, so a rewind that removes the row removes the checkpoint; a cold start seeds `[bridge] + stored messages from the boundary`. The row is also the "Context compacted" divider the clients draw.
- **Owners:** `sessions/compaction-checkpoint.ts` (boundary alignment, restore), `agent/store/agent-store-compaction-reducers.ts` (row transitions), `agent/history-utils.ts` (`toProviderHistoryMessages`, `resolveHistoryAfterConversationTruncate`), `agent/event-bridge/event-bridge-run-events.ts`.
- **Not to be confused with:** the file checkpoints of `/rewind` (`checkpointRunId`, `checkpoint_restored`), which snapshot workspace files.

## Components draft

- **Meaning:** the folder a design-system import writes beside the source when a codebase holds React, Svelte or Vue components: `components.json` + per-component snippet and picture, `bundle.js` / `bundle.css` (which ends with Tailwind CSS compiled by Mokun's own `tailwindcss` from the codebase's entry sheet, `design/code-components/tailwind.ts`), `tokens.json`. The model copies it into the system unchanged; a page then mounts the real components instead of look-alikes. A **described component** is one whose snippet was transcribed from its source markup because it could not be rendered.
- **Owners:** `design/design-system-code-components.ts`, `design/code-components/`, `design/design-sources-setup.ts`.
- **Not to be confused with:** an Office template's slide components (`design/design-system-office-components.ts`), which are exact slide snippets, not code.

## Contrastive overlay

- **Meaning:** an embedding-similarity hint that compares a user text with labeled examples and plain-chat counter-examples. It is language-independent, fails open, and only promotes a reading on a clear lead; it never classifies the job.
- **Owners:** `embeddings/contrastive-match.ts`, `embeddings/task-harness-semantic.ts`, `agent/task-harness/task-harness-deliverable-view.ts`; calibration rules in `packages/runtime/src/embeddings/AGENTS.md`.

## Design folder

- **Meaning:** a group of designs (Design tab; UI name "Project" / "Projekt") that owns what its designs share: one design system (`DESIGN.md` + `design-system/`, copied into every member that did not pick its own) and read-only sources every member reads. A design belongs through `design.folderId`; a design without one is loose. Deleting a folder makes its designs loose and never deletes a design.
- **Owners:** `packages/runtime/src/projects/design-folders.ts` (operations behind the IPC methods), `design-folder-system.ts` (which system a design has: materialization), `chat-project-index.ts` (the only writer: `designFolders` in `Chat Projects/index.json`, manifest `.mokun-design-folder.json` in `Chat Projects/Design Folders/<id>/`), `chat-project-sources.ts` (folder sources folded into a member's workspace summary).
- **Not to be confused with:** a chat project (a design is one; a folder is not and has no chats), or the chat `library/` of promoted artifacts.

## Display card

- **Meaning:** a tool's declaration of how its result is drawn in the expanded row: `none` (the row says it all), `owned` (a builder in `agent/airlock` writes the body), `program` (the output block is what a program printed), `text` (plain text read as it is) or `fields` (facts, items, text named by result key, labelled only with `detail.*` catalog phrases). Declared in the `<stem>.display.ts` beside the tool's definition file (`<FAMILY>_DISPLAY`, merged by `tools/builtin-tool-display.ts`), with one invented result per tool in `<stem>.display-examples.ts`. Every detail then leaves through one exit gate (`sealStepDetail`) that turns structured data into readable text or puts it behind the raw control.
- **Owners:** `tools/definitions/tool-display-card.ts` (types), `tools/builtin-tool-display.ts` (registry), `agent/presentation/display-detail-card.ts` (interpreter), `agent/presentation/display-detail-gate.ts` (exit gate), `contracts/step-detail.json` (what clients draw).
- **Not to be confused with:** a chat card (`show_places`-style presentation cards in the transcript) or the browser step card.

## Row outcome

- **Meaning:** the one short counted phrase a finished tool row shows at its right edge ("8 results", "2 errors · 1 warning", "5 of 6 passed", "exit 1"): `MessagePresentation.outcome` / `TurnStepSnapshot.outcome`, with its `outcome.*` catalog keys in `phrases.outcome`. A `fields` display card declares what is counted (`outcome`); owned builders and a program's exit code count by their own rules. Set when the result arrives, never while the step runs, and sealed by `sealStepOutcome` (one line, never structured text, at most 40 characters).
- **Owners:** `agent/presentation/display-outcome.ts` (`deriveStepOutcome`), `agent/presentation/display-detail-gate.ts` (`sealStepOutcome`), `display-catalog/outcome-prose-*.ts` (words), `tools/definitions/tool-display-card.ts` (`DisplayOutcomeSpec`).
- **Not to be confused with:** a tool outcome (`ToolOutcome`: ok / error / ok_partial in the airlock) or the rail's `railOutcome` (completed / failed / cancelled).

## Done gate

- **Meaning:** the checks a final answer must pass before the run may end: the final-turn gates (pure checks on a text-only turn), then the completion gates (deliverable fidelity, open todos and unfinished slices, final verification). Only fact checks (`checkBlocksDone`) hold the answer back; heuristics report.
- **Owners:** `agent/orchestrator/final-turn-gates.ts`, `agent/orchestrator/phases/finalize-turn.ts`, `agent/orchestrator/phases/finalize-turn-qa-gate.ts`, `agent/qa-gate.ts`, `agent/harness-check-plan.ts`, `agent/orchestrator/phases/complete-turn.ts` (`completeTurn`, the only exit).
- **Not to be confused with:** a [guard](#guard), which checks a tool call before it runs, not the answer.

## Dry run

- **Meaning:** a watched [agent run](#agent-run) whose built-in writes are only listed: read-class tools run for real, every built-in tool not on a strict side-effect-free list (`tools/tool-effects-read-only.ts`; unknown tools count as write; memory extraction, process kill and verify / index / smoke scans are simulated too) is not executed, while a tool of a connected app (MCP) pauses and asks "Run for real / Skip" and only runs for real on "Run for real"; the model gets a marked simulated result and the calls are listed as `wouldDo` with the grant rules that would cover them (`neededGrants`), each naming exact files or a single domain, never a directory glob or a bare tool.
- **Naming:** en "Dry run", de "Simulation"; the real run is en "Test run", de "Testlauf (echt)" (`contracts/l10n-glossary`).
- **Owners:** `agent/agent-runs/dry-run.ts`, `packages/runtime/src/agent/agent-runs/agent-dry-run.ts`, `runAgent` param `dryRun`.
- **Not to be confused with:** a _test run_ (`test: true`), which really executes with the user's normal approvals.

## Dual channel

- **Meaning:** a tool result carries two renderings: `modelContent` for the model's history and `displaySummary` for the GUI. History is never rebuilt from the display text. The summary's `displayPhrase` carries Mokun's own words in it as display-catalog keys, so the wire shows the summary in each client's language (`StepPhrases.body`, `display-catalog/result-prose-*.ts`).
- **Owners:** `agent/airlock/dual-channel.ts`, `agent/airlock/default-dual-channel.ts` (defaults for every tool).

## Elevation level

- **Meaning:** a named drop shadow (`raised`, `float`, `overlay`, `popover`, `modal`): one or two `shadowInk` layers with a y offset, a blur and an alpha per mode. A surface names its level instead of choosing the numbers.
- **Owners:** `contracts/palette.json` (`elevation`), generated into Tauri `--mokun-elevation-<level>` / `elevation()` in `ui/theme/tokens.ts` and Mac `MokunElevation` / `.mokunElevation(_:)`; how to change one: `docs/Theming.md`.
- **Not to be confused with:** the z-order of a surface (`zIndex`).

## Envelope

- **Meaning:** a structured wrapper around a payload. In harness control it is the tool diagnostic envelope: machine-readable status attached to a tool result instead of free-form prose.
- **Owners:** `tools/tool-result/tool-diagnostic-envelope.ts`, `tools/tool-result/tool-result-envelope.ts`.
- **Not to be confused with:** the `<!--mokun-channel{...}-->` trailer of a [dual-channel](#dual-channel) result; the IPC request envelope whose `sessionId` selects the chat (`ipc/action-router.ts`).

## Drift

- **Meaning:** a design page written before its system's source changed — a component it carries by `data-component` or a token it reads by `var(--name)` — so it shows the earlier version. Report only: listed as `drift` on the page's preview entry and named once in the design-system notice; the page is never rewritten.
- **Owners:** `design/design-system-drift.ts`, `projects/design-source-sync.ts`.

## Epoch

- **Meaning:** a span during which something is held stable, then changed once. Three unrelated uses:
  - _Context epoch_: the baseline of ambient facts (environment, date, mode) with notices for later changes (`agent/context-epoch/`).
  - _Optimization / model-bridge epoch_: the interval between history optimizations or bridge compactions (`HISTORY_OPTIMIZATION_EPOCH_TURNS`, `MODEL_BRIDGE_EPOCH_TURNS` in `agent/turn/history/history-manager-types.ts`).
  - _Workplan epoch_: one planning generation inside the persisted workplan (`agent/workplan/store.ts`).

## Eyebrow

- **Meaning:** the small uppercase caption above a group of rows. Its siblings are the section title (sentence case, 15 semibold, ink) and the chip (the bordered pill that names a thing or a state: compact 24 / regular 28, five tones, optional glyph, remove button, selected state). One of each per client, identical across clients.
- **Owners:** Mac `mokunSectionLabel()` / `mokunSectionTitle()` in `App/MokunControls.swift`, `MokunChip` in `App/MokunChip.swift`; Tauri `ui/primitives/Eyebrow.tsx`, `SectionTitle.tsx`, `Chip.tsx` (`chipStyle` for a chip that must be an `<li>` or `<button>`). Spec values `MokunLabelSpec` / `MokunChipSpec` ↔ `labelSpec` / `chipSpec`, pinned in `tokens.test.ts`; ratchets in `swift-client-boundary.inventory.test.ts` and `tokens.test.ts`.
- **Not to be confused with:** `Badge` (a count or origin tag, not a pill with a state).

## Fidelity

- **Meaning:** whether a tool processed everything the model asked for. A fidelity report compares requested and applied input (dropped blocks, narrowed slice lists); silent narrowing fails closed.
- **Owners:** `agent/airlock/fidelity-registry.ts` (`measureToolFidelity`), `agent/airlock/types.ts` (`FidelityReport`).
- **Not to be confused with:** the identifier check on a [bridge](#bridge), which verifies exact names survive a summary.

## Frontdoor

- **Meaning:** one canonical umbrella tool that replaces several legacy tools on the code wire (`shell_task`, `workplan`, `git`, `workspace_navigate`, `workspace_verify_project`, `web_fetch` with `mode:"collect"`). The legacy names remain for auto-verify and compatibility but are not offered on the code wire.
- **Owners:** `agent/code-surface-policy.ts` (`CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS`), `tools/agent-tools.ts`.

## Git control fingerprint

- **Meaning:** the content digests of the files git itself reads to decide what to run — repository and per-worktree config, included config files, the effective hooks directory, `info/attributes`, a linked worktree's `.git` pointer. Compared lazily with the fingerprint the user accepted; a difference means the agent (or anything else) changed what git will run.
- **Owners:** `workspace/git-control-fingerprint.ts` (reading), `workspace/git-control-tripwire.ts` (accepted state, approvals), bound to the real git in `workspace/host-git.ts`; the question to the user is `agent/permission/permission-owed-asks.ts`.
- **Tripwire:** the comparison itself (`createGitControlTripwire`): per repository it holds the accepted fingerprint, gates the git tool on it and switches filter drivers off for inspect calls while it differs (the agent's git reads run none at any time). The accepted fingerprint is persisted per git dir by `workspace/git-control-store.ts`.
- **Not to be confused with:** the post-write fingerprints of `checkpoints/checkpoint-fingerprint.ts`, which guard a model revert against unseen user edits.

## Grant

- **Meaning:** an allow rule (permission-rule syntax, e.g. `mcp__linear__list_issues`, `mcp__notion__create_page(*)`) that holds only in the session of one _unattended_ [agent run](#agent-run) (trigger `schedule` or `folder`). The rules come from the agent's `grants` frontmatter, are applied when the run starts and end with the session; deny and ask rules of every other layer still win. Anything not granted asks as usual and the run waits; "Always allow" in the Agents UI appends the rule to `grants` (`addAgentGrant`). Runs the user starts (`@`, run now, test) use the user's normal approvals and get no grants.
- **Delete level:** an allow rule named `Edit` / `Write` does not cover deletion; `Delete(<path>)` is its own level (`permissions/permission-rules.ts`), while deny and ask rules keep the whole family. A path allow rule needs every path of a call to match (all chats), and a move's source counts as a delete. Grants and suggestions are scoped (exact files, one domain, per-tool MCP rules), never a bare `WebFetch` / `browser` or `$HOME`; a definition from a repo applies its grants only once it is trusted ([agent trust](#agent-trust)).
- **Owners:** `permissions/policy-engine.ts` (`setSessionRules` / `clearSessionRules`, per session id), `packages/host/src/gui/permission-settings-wiring.ts` (`setSessionPermissionGrants`), `packages/runtime/src/agent/agent-runs/agent-run-grants.ts`, `agent/sub-agent/agent-definition-fields.ts` (`grants`).
- **Not to be confused with:** permission settings rules (user / project / managed files, workspace-wide and persistent); the path grants of a session (`sessionWorkspaceGrants`, the folders it may read or write — a folder trigger's folder is also added there as a read-only grant, `agent-run-read-folders.ts`); shell prefix grants (`session-shell-grants.ts`). A grant is a permission rule scoped to one run's session, never a path. Grants are edited only through `editAgentGrants` (`agent-runs/grant-edit.ts`), which owns the mapping between rules and the editor's levels; `describeAgentGrants.sections` is its read side.

## Guard

- **Meaning:** a check that runs on a tool call before it executes. Each guard is registered with a tier (`steer`, `recoverable_block`, `await_authorization`, `deny`) and a strictness class; safety guards fail closed, heuristic ones fail open.
- **Owners:** `agent/policy/guard-registry.ts`, `agent/policy/pre-guard-policy.ts`, `agent/orchestrator/tool-call/tool-call-pre-guards.ts` (`PRE_GUARD_SEQUENCE`), `agent/policy/harness-strictness.ts`.
- **Not to be confused with:** a [done gate](#done-gate) (checks the answer); a user `PreToolUse` hook (`agent/hooks/project-hooks.ts`), which runs first in the same sequence.

## Harness

- **Meaning:** all the code around the model: the agent loop, tools, guards, verification and recovery. The model proposes; the harness decides what runs, checks it and steers.
- **Owners:** `agent/orchestrator/` (the loop), `agent/policy/`, `agent/evidence/`.

## High rung

- **Meaning:** the efficient locate tools: project knowledge search, structural search, references, symbol and skeleton reads, navigation.
- **Owners:** `agent/orchestrator/discovery-craft-policy.ts` (`HIGH_RUNG_DISCOVERY_TOOL_NAMES`, the one definition).

## Inventory test

- **Meaning:** a test named `*.inventory.test.ts` that scans the source tree (usually by TypeScript AST) to pin a structural rule: one owner per helper, allowed imports, tool names a prompt may mention.
- **Owners:** the `*.inventory.test.ts` files; the list of gates is in the _Permanent quality ratchets_ table of `AGENTS.md`.

## Latch

- **Meaning:** state that is set once and stays until a defined release, so the loop does not repeat a one-time decision: a learned provider omission, the in-band tool dialect, an exploration voice that speaks once per streak. Scope is either one submit or the whole session.
- **Owners:** `agent/orchestrator/reset-submit-scoped-state.ts` (submit-scoped reset), `provider/wire-support-evidence.ts` (learned omissions), `agent/turn/run/recovery-budgets.ts` (the finite budgets of the one-time voices).

## Local engine

- **Meaning:** the chat engine Mokun brings along and runs itself (today llama.cpp), as opposed to a local server the user installed (LM Studio, Ollama, a llama-server of their own). One engine per user with one loaded model; a runtime borrows the model for each request with a _lease_ and gives it back. The user-facing name of its provider is "Mokun".
- **Owners:** `local-engine/engine-host.ts` (who gets the model, swap, end), `local-engine/engine-client.ts` (leases), `local-engine/llama-cpp.ts` (start options).
- **Not to be confused with:** the shared model host (`embeddings/model-host.ts`), which runs the small embedding and reranking models; the browser tools' `engine` option, which picks a browser.

## Nested call

- **Meaning:** a tool call a running tool makes on its own behalf — today each `mcp.call` of a `run_mcp_script` program. It runs through the batch's middleware chain (permission plane, PreToolUse hooks, plan mode, dry run) as a one-call batch of its own under its real tool name (`mcp_<server>_<tool>`), and its result is noted on the provenance ledger, so a later call that reuses it is judged like one the model wrote after reading it. Outside a loop there is no chain to judge it, and the outer tool answers `unavailable`.
- **Owners:** `utils/tool-call-context.ts` (`NestedToolCalls`, `runWithNestedToolCalls`), `agent/nested-tool-calls.ts` (`bindNestedToolCalls`), bound per batch in `agent/orchestrator/phases/execute-tools-guard-and-run.ts` and `agent/sub-agent/sub-agent-tool-call-runner.ts`.
- **Not to be confused with:** an admitted capability call (`agent/orchestrator/capability-call-admission.ts`), where the model's own `call_mcp_tool` call is rewritten into its inner tool before the guard spine; a nested call never appears in model history, only the outer tool's result does.

## Occupancy

- **Meaning:** a disk fact about the working folder: `empty`, `sparse` or `existing`. It may suppress invented obligations on an existing tree; it never shrinks the tool surface.
- **Owners:** `agent/task-harness/task-harness-types.ts` (`WorkspaceOccupancy`), `agent/workspace-occupancy.ts` (`isSparseWorkspace`).

## Opened skill

- **Meaning:** a skill a tool result delivered (the design medium entry of `get_artifact_craft`): its files are readable with `read_skill_file`, but it is never active, so its body never joins the system prefix and policy / shell wrapping ignore it. Session-scoped, in memory.
- **Owners:** `skills/service.ts` (`openSkill`, `getReadableSkillPaths`), `design/design-medium-entry.ts`.
- **Not to be confused with:** an active skill (`load_skill`, sticky, body in the prefix) or a structural skill (a Design project's output type, always active).

## Page medium

- **Meaning:** the output type an HTML page is judged as (a deck, a document, a website, …), one of `DESIGN_OUTPUT_TYPES`. It comes from the Design project's output type, else the medium the page's artifact manifest recorded, else the page's `<html data-mokun-medium>` marker; the manifest keeps a recorded medium when a later write drops the marker. A page with a medium gets design-page treatment (no app-page rubric, contrast and per-type render findings); a page without one is an app page.
- **Owners:** `design/design-project-fact.ts` (`pageMedium`, `resolvePageMedium`), `tools/artifact/artifact-manifest.ts` (`medium`, `readRecordedMedium`), `tools/artifact/artifact-save.ts` (records it).
- **Not to be confused with:** `auto`, a Design project's choice to let the model pick the medium — never a page medium.

## Palette knob

- **Meaning:** one of the few OKLCH numbers in `contracts/palette.json` (`paperHue`, `darkShift`, `warmth`, `inkHue`, `accentHue`, `accentChroma`, `contrast`) from which the generator computes every palette color of every client; a role table keeps each color's lightness, chroma and hue offset. A theme is a set of knob values.
- **Owners:** `contracts/palette.json`, `scripts/design/generate-palette.mjs`; how to use: `docs/Theming.md`.

## Plane

- **Meaning:** a module family that owns one cross-cutting concern end to end, so tools inherit its behavior instead of each adding a check. Examples: the [airlock](#airlock) (argument fidelity), the policy plane (guards), the evidence plane (verification facts), the presentation plane (GUI step metadata), the workplan plane. A second module for the same concern is a defect; extend the existing plane.
- **Owners:** `agent/airlock/`, `agent/policy/`, `agent/evidence/`, `agent/workplan/`, `agent/presentation/`.

## Preflight

- **Meaning:** the check before every unattended [agent run](#agent-run) starts: model reachable, MCP servers the agent names connected, trigger folder readable. A failure starts nothing: the ledger records a `blocked` run with its `problems`, notifies once per agent until the configuration changes, and the agent row shows the diagnostics. `checkAgent` ("Check now") runs it on demand.
- **Expiry:** a passing problem (model unreachable, MCP server not connected, trigger folder missing) on a scheduled start is retried and records nothing; if it still blocks when the slot expires, the slot becomes a `blocked` run, told once per unchanged reason, and repeats are counted as missed.
- **Owners:** `agent/agent-runs/preflight.ts`, `packages/runtime/src/agent/agent-runs/agent-preflight.ts`.
- **Not to be confused with:** the Office edit preflight in `tools/office-edit/`.

## Project home

- **Meaning:** the page of one chat project in the Mac client's main area (`ChatDestination.projectHome`), opened from the project's name in the Chat sidebar. Four tabs: Chats (start a chat, the project's chats, an overview), Files (the project's Library), Knowledge (instructions, sources, memory) and Settings (details, connectors, skills, memory & search, design system, storage, removal). Everything on it saves as it is edited. While it is open, `apiService.projectScopeRoot` is its project's root, so the panes it reuses read and write that project. The shared Mokun Chat space (the general chats) has no home: its skills and connectors are the Skills and Connectors pages in the sidebar (they speak for the app whatever project is open), its memory the Settings window's Memory & search page, which speaks for the shared space whatever is open behind the window.
- **Owners:** `swift-gui/Mokun/ViewModels/ProjectHomeModel.swift` (drafts and saves), `ProjectHomeNavigation.swift` (opening), `Views/ProjectHomePage.swift` and the `ProjectHome*Tab.swift` views; `ProjectHomeModel`'s `settingsRoot` (from `ChatProject.settingsRoot`) decides the scope.
- **Not to be confused with:** a Design tab project page, or the Library page (all projects' files).

## Project tree

- **Meaning:** the sidebar list of projects with their chats, one component for both tabs: chat projects in Chat, code workspaces in Code. `ProjectTreeList` draws the rows, folds and "Show N more" cut-offs; the kind supplies its nodes (`ChatProjectTree`, `CodeWorkspaceTree`), its row menu and what opening a row does. A project home (`ProjectHomeScaffold`) is the matching page, parameterised the same way (`ProjectKind`).
- **Owners:** `packages/swift-gui/Mokun/ViewModels/ProjectTree.swift`, `Views/ProjectTreeList.swift`, `Views/ProjectTreeRow.swift`, `Views/ProjectHomeScaffold.swift`.
- **Not to be confused with:** the Design tab's folder tree (`DesignSidebarTree`), which lists designs.

## Provenance tag

- **Meaning:** an `@provenance <kind>` line in the JSDoc (or a `// @provenance <kind>` line above, or a trailing same-line comment) of a named numeric constant, saying where its value comes from. The kinds: `measured` (the comment states the measured numbers), `calibrated` (a committed calibration pack backs it), `derived` (computed from other values, units or the live window), `external` (a named outside source), `cap` (a safety cap: the exact value only bounds a runaway), `prior` (the starting value of a learned mechanism), `contract` (stated to the model or a client, so it must not change silently), `design` (a deliberate choice explained in the comment, not tuned). The ratchet requires it on every new UPPER_SNAKE_CASE numeric constant (values -1, 0, 1, 2 alone are exempt).
- **Owners:** `scripts/release/product-source-scan.mjs` (`numericConstants`), `structural-debt.inventory.test.ts` with `numeric-provenance.baseline.json` (untagged constants today; `npm run lint:numeric-provenance:baseline`).
- **Not to be confused with:** the `agent/provenance/` plane, which tracks where untrusted _content_ came from.

## Quick edit

- **Meaning:** a small change asked on a selection in a design viewer, answered by one warm side call on the live conversation (no agent loop turn): exact replacements inside the selected markup, validated, written as one undoable `quick` change and noted once in history. Anything ambiguous, oversized or refused falls back to an ordinary turn.
- **Owners:** `design/design-quick-edit.ts`, `ipc/processors/design-quick-edit.ts`, `agent/side-call/warm-side-call.ts` (`runWarmSideCall`), `agent/controller/warm-side-call-host.ts`.
- **Not to be confused with:** a [warm side call](#warm-side-call) in general (the mechanism), or a direct edit (a gesture the user makes, no model call).

## Quiet run

- **Meaning:** an unattended [agent run](#agent-run) whose final answer is exactly the token `[NOTHING_NEW]` (notify mode `when_result`): no notification, not unread, listed under All only. A model declaration, never a matched wording.
- **Owners:** `agent/sub-agent/quiet-run.ts`.

## Ratchet

- **Meaning:** a check whose allowance may only shrink: a baseline file or constant lists today's violations, a new or grown violation fails, and fixing one lets you lower the ceiling.
- **Owners:** `structural-debt.inventory.test.ts` with `function-length.baseline.json` and `HISTORY_COMMENT_BASELINE`; the other ratchets are listed in `AGENTS.md`.
- **Not to be confused with:** a [waiver](#waiver), which is a named, expiring exception rather than a counted baseline.

## Recovery mode

- **Meaning:** the structured message the harness sends when a run is off track: a `kind` (for example `explore_exhausted`, `write_recovery`, `verification_blocked`), a required next action and evidence. Every retry spends a finite recovery budget.
- **Owners:** `agent/policy/recovery/recovery-mode.ts`, `agent/policy/recovery/recovery-mode-builders.ts`, `agent/orchestrator/recovery/recovery-facade.ts` (`recordRecovery`, budgets), `agent/policy/harness-strictness-recovery-modes.ts`.
- **Related:** a recovery mode is delivered as a [run control](#run-control); a [guard](#guard) or [done gate](#done-gate) decides whether to arm it.

## Resting breath

- **Meaning:** the slow, even easing of a working chat's status dot between a softer and a fuller state (`MokunPulseDot` style `.breathing`, cycle `MokunMotion.restingBreathCycle`), started on a shared wall-clock boundary so several rows breathe together. A chat waiting on the person keeps the apricot ripple, which is meant to draw the eye.
- **Owners:** `packages/swift-gui/Mokun/App/MokunToggleStyles.swift`, `App/MokunFonts.swift` (`MokunMotion`).
- **Not to be confused with:** `MokunMotion.breathe`, the 1.5 s pulse of other chrome.

## Run control

- **Meaning:** a model-facing steering item for one submit (a recovery mode, a todo reminder, a research note). Controls are selected each turn (expiry, one dominant [voice](#voice), a byte budget) and then written append-only into history where they were served, once per content, so the next request still starts with the previous one.
- **Owners:** `agent/orchestrator/run-controls.ts`, `agent/orchestrator/run-control-keys.ts` (every key, one list), `agent/orchestrator/control-arbitration.ts`, `agent/orchestrator/run-control-delivery.ts`, `agent/orchestrator/run-control-pressure.ts`.

## Served prefix

- **Meaning:** the leading part of the request the provider has already received and cached (the KV cache). If the next request keeps those bytes unchanged, the server only processes the new part. Mid-conversation rewrites of served bytes force a full re-read, so history and steering are written append-only.
- **Owners:** `agent/orchestrator/history/history-prefix-guard.ts` (pins served history), `agent/orchestrator/prefix-reuse.ts` (measures reuse), `agent/turn/history/history-aging-policy.ts`, `agent/orchestrator/request-prefix-stability.inventory.test.ts`.

## Serving class

- **Meaning:** how the live model is served: `local_fragile`, `local_capable` or `hosted`, resolved from the provider URL and reliability tier, never from a model name. It sizes grammar, contracts, steering verbosity and the _scaffold tier_ (how early bootstrap guidance and recovery arm); it never changes the tool set or the job.
- **Owners:** `agent/policy/harness-strictness.ts`, `contracts/task-shape.ts` (`ServingClass`), `models/model-adaptivity.ts`, `models/model-runtime-profile.ts`, `agent/policy/steering-render.ts`.
- **Not to be confused with:** a guard's `strictnessClass` (`universal`, `evidence_gated`, `fragile_baseline`), which says how that guard reacts to a serving class.

## Sink

- **Meaning:** a file that takes effect without the user starting it: one a later run loads as instructions (`AGENTS.md` and its siblings, skill folders, agent definitions) or one that runs on its own (a CI workflow, a Git hook, a package manifest's scripts). Also the tool fields that outlive the chat (a saved memory, project instructions). The **sink watch** holds every sink file under the watched folders against its **anchor** — its content when the run began or when the user last confirmed a change — and names what a file gained since. The **sink guard** judges that gain against untrusted content after each step, puts the file back on a hit and asks the user where a dialog exists.
- **Owners:** `agent/provenance/persistent-instruction-sinks.ts` (the list), `agent/provenance/sink-census.ts` + `sink-watch.ts` (files on disk, anchors), `agent/provenance/sink-judge.ts` + `sink-guard.ts` (verdict, undo, question), `agent/permission/sink-watch-middleware.ts` (on the tool chain).
- **Not to be confused with:** a [guard](#guard), which runs on a tool call before it executes and reads its arguments — the sink guard runs after the step and reads the disk; a [checkpoint](#checkpoint), which keeps pre-images for `/rewind` and judges nothing.

## Slice

- **Meaning:** one model-authored unit of work in a plan, with allowed path patterns and acceptance checks; slices live in the workplan and out-of-scope writes steer rather than block.
- **Owners:** `agent/workplan/slice-orchestrator.ts` (`WorkSlice`, `SlicePlanState`), `agent/workplan/slice-view.ts`.
- **Not to be confused with:** `Array.prototype.slice`, which appears in most TypeScript files and has nothing to do with plans.

## Slide

- **Meaning:** the motion for a line of text replaced in place, above all a tool rail's live line, its glyph and its clock. The words equal at both ends stay put (the _text morph_ split); the changed part lifts, blurs and fades out, and after a short wait the new part settles in from below. Numbers and curves are the `slide` block of `contracts/motion.json`; the split cases are `contracts/text-morph.json`.
- **Owners:** `scripts/design/generate-motion.mjs` (tokens for all clients), `packages/MokunGUIKit/Sources/MokunGUIKit/TextMorphSplit.swift` and `SlideMorphText.swift` / `SlideSwap.swift` (Mac and Companion), `apps/tauri-gui/src/features/chat/text-morph.ts` and `CrossFade.tsx` (`slide`, `slide-text`).
- **Not to be confused with:** swap in place (`swap` in the contract), the short cross-fade without movement that other replaced content keeps.

## Speech plane

- **Meaning:** the runtime module `speech/` that turns assistant text into audio: model resolution (`speech-model-paths.ts`), engine routing by script (`speech-routing.ts`), one serialized synthesizer per engine (`speech-synthesizer.ts` over `sherpa-native.ts`), the streaming sentence chunker (`speech-chunker.ts`), the speakable projection of Markdown (`speakable-text.ts`) and the voice catalog (`speech-voices.ts`). Clients play the PCM it produces; the plane owns nothing about capture or turn taking.
- **Owners:** `speech/index.ts` (the public surface), `utils/markdown-plain-text.ts` (the Markdown projection it extends).
- **Not to be confused with:** a [voice](#voice) (a steering text for the model, never audio); the document plane's media transcription (`tools/document/media-transcription.ts`, speech to text).

## Steer

- **Meaning:** advisory guidance that does not stop work. Two uses: a `steer` [guard](#guard) tier (a note on a tool call that still runs), and a steered message, which the user sends while the agent is running and which is delivered at the next turn boundary.
- **Owners:** `agent/policy/steering-render.ts` (note rendering and verbosity), `agent/composer/composer-queue-steer.ts`, `agent/orchestrator/phases/assemble-request-steer.ts`.
- **Not to be confused with:** a `recoverable_block` or `deny`, which stop the call.

## Submit

- **Meaning:** one user message and the whole run it triggers (typically about ten turns). Submit-scoped state (budgets, latches, the [task harness context](#task-harness-context)) is created at its start and reset for the next one.
- **Owners:** `agent/orchestrator/phases/run-loop.ts`, `agent/orchestrator/reset-submit-scoped-state.ts`, `agent/composer/send-composer-orchestrator.ts`.

## Surface

- **Meaning:** the set of tool schemas sent to the model in a mode. Code mode cold-pins its complete surface from the first turn so the tool block never changes mid-conversation; chat has a fixed surface per client profile. "Cold-pinned" means present from turn zero, not added on demand.
- **Owners:** `agent/prepare-tools.ts`, `agent/code-surface-policy.ts`, `tools/chat-tool-surface.ts`, `tools/chat-tool-profiles.ts`.
- **Not to be confused with:** the intervention surface (the pinned list of guard ids and recovery kinds in `agent/intervention-surface.inventory.test.ts`).

## Tail

- **Meaning:** the end of a request, where per-turn controls ride. Run controls are ordered by how often they change so volatile text sits last.
- **Owners:** `provider/tail-volatility.ts`, `agent/orchestrator/run-control-delivery.ts`.

## Talk mode

- **Meaning:** the spoken conversation with the normal agent: the user's turn arrives as text (recognized on the device, or by the runtime's VAD and whisper), goes in through the composer's send path, and the run's streamed answer is spoken through the [speech plane](#speech-plane) while the conversation's `talk` state (phase, caption, status) tells clients how the being looks; speaking over the answer cancels playback and the run and cuts the stored answer to what was heard. The chat transcript keeps every message. Plan: `docs/tracker/Speech-Talk-Mode-Plan.md`.
- **Owners:** `speech/talk/talk-session.ts` (one session per conversation, held by `speech/speech-host.ts`); capture and playback live in the clients.
- **Not to be confused with:** dictation (speech into the composer, no spoken answer) and read aloud (one finished message spoken, no conversation).

## Model terms

- **Meaning:** the use restrictions of the speech models that ship with the app (the Supertonic 3 licence's Attachment A in plain words), accepted once per terms version before read-aloud or talk mode. The runtime owns the text and the version (`speech/speech-terms.ts`, display catalog tables); `speechStatus` reports them, `speechAcceptTerms` stores the answer in `AppSettings.speechTermsAcceptedVersion`.
- **Owners:** `speech/speech-terms.ts`, `display-catalog/speech-terms-<locale>.ts`.
- **Not to be confused with:** the open-source licence notices (About), which list licences and are not accepted.

## Task harness context

- **Meaning:** the one per-submit snapshot of the task shape: [occupancy](#occupancy), [act class](#act-class), [serving class](#serving-class), research and deliverable views. Consumers read it; they never re-read the raw user text.
- **Owners:** `agent/task-harness/task-harness-types.ts` (`TaskHarnessContext`), `agent/greenfield-task-detection.ts` (`detectTaskHarnessContext`).

## Trigger

- **Meaning:** what starts an [agent run](#agent-run). there are four kinds: `@name` in a chat composer (implicit for every agent, the rest of the message is extra input), a **schedule** (`every: hour|day|weekday|week|once|cron`, local wall-clock `at` or `cron`, `hours`, `days`) a **folder** (new files matching `pattern` in `path`, `recursive`; one run per settled batch) and an **external start** (`mokun agent run`, `mokun://agent/run`). A paused agent skips schedule slots and drops folder events without replaying them; resume never catches up. Schedule and folder triggers fire in the GUI server of the runtime that serves the agent (chat projects and app-wide agents; a code runtime for its own workspace); on start or wake only the most recent missed schedule occurrence runs, once, and only if it lies at most one interval back (older ones are recorded as skipped). While a run of an agent runs or waits, further unattended starts are skipped (schedule) or deferred (folder).
- **Owners:** `agent/sub-agent/agent-definition-fields.ts` (`triggers` frontmatter), `agent/sub-agent/schedule.ts`, `agent/agent-runs/folder-pattern.ts`, `agent/agent-runs/run-policy.ts`, `packages/runtime/src/agent/agent-runs/agent-scheduler.ts`, `agent-folder-triggers.ts`.
- **Not to be confused with:** a hook (`hooks/`, runs a command on a harness event); a [latch](#latch) or a guard's firing condition.

## Voice

- **Meaning:** one source of model-facing steering text: a recovery mode, a guard note, a run control. The rule is one dominant voice per turn, so competing instructions never reach the model together.
- **Owners:** `agent/orchestrator/control-arbitration.ts`.

## Waiver

- **Meaning:** a named exception to a [ratchet](#ratchet) with an owner, a plan and an expiry date, for example a file allowed to stay above the line limit.
- **Owners:** `GOD_FILE_WAIVERS` in `structural-debt.inventory.test.ts`.

## Warm side call

- **Meaning:** a utility inference (context bridge, loop-recovery analysis, web digest, memory extraction) sent as an extra turn on the live conversation: same system prompt, tool block and template settings, with the brief in the last user message. The cached prefix survives, so only the brief is processed.
- **Owners:** `agent/side-call/warm-side-call.ts`, `agent/orchestrator/phases/stream-turn-provider.ts` (`getWarmTurnSurface`).
- **Not to be confused with:** an isolated side request with its own prompt, which evicts the main conversation's cache.

## Workplan

- **Meaning:** the durable, per-conversation plan of steps and [slices](#slice), plus the todo queue and project layout ledger, exposed through one `workplan` tool. The model writes it; the harness projects progress from evidence.
- **Owners:** `agent/workplan/`, `tools/definitions/workplan-tools.ts`.
