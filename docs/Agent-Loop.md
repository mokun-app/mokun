# Agent Loop & Orchestration

The heart of Mokun is the **Agent Loop**, managed by `AgentOrchestrator`. It transforms user requests into a series of autonomous actions, tool calls, and reasoned responses.

---

## Execution cycle

A single task execution follows this state machine:

1. **Prompt initialization** — inline `#path` references are admitted through the attachment registry like any other attachment, and the user message is committed to history; a **checkpoint run** begins (file pre-images snapshot before the agent's first write — see [Guardrails](Guardrails.md))
2. **Skill restore** — `SkillService` restores skills loaded earlier in the session (via `load_skill` or a `/skill` command); there is no keyword auto-activation — the model picks from the AVAILABLE SKILLS catalog; [AGENTS.md project rules](Guardrails.md#project-rules-agentsmd) are loaded (mtime-cached) and the **memory snapshot** is prepared query-aware against the user's message (hybrid FTS + embedding retrieval) and committed once into history for the submit — see [Knowledge Systems](Knowledge-Systems.md)
3. **Turn generation** (`phases/assemble-request.ts` → `phases/stream-turn.ts`)
   - The orchestrator calls the LLM gateway
   - Results are streamed back and accumulated in `StreamAccumulator`
   - Thinking/reasoning content is tracked separately from visible content
4. **Tool detection**
   - Native tool calls are extracted; after malformed tool JSON a local model may switch to an in-band tool dialect, and later to grammar-constrained structured output
   - Malformed JSON is repaired by `StreamAccumulator` where possible
5. **Guards and permission check** (`phases/execute-tools.ts`)
   - Pre-guards run in `PRE_GUARD_SEQUENCE` order; each produces a tiered policy verdict (`policy/guard-registry.ts`)
   - Permission middleware then applies, in order: an active OS sandbox for an unflagged shell command, `shellAutoApprove`, the `allowedCommands` prefix allowlist, permission rules (deny > ask > allow), and the chat's approval mode (`ask` / `accept-edits` / `full-auto` / `plan`)
   - An ask sets `AgentStore.setPendingPermission()`; the orchestrator waits until a client resolves it
6. **Tool execution**
   - The tool runs with validated arguments
   - Workspace writes are checkpointed first; after a successful write, **post-edit diagnostics** (JSON / TS transpile / `node --check` / Python `ast.parse`, plus LSP diagnostics) run and any errors are appended to the tool result so the model fixes breakage on the next turn
   - Results are truncated and formatted for LLM consumption (full output archived under `.mokun/tool-output/`)
7. **Continuation**
   - Tool results are appended to the history
   - After writes: **auto-verify** checks each written file (syntax / LSP) after every write batch; the whole-project runnable check runs at changed-file milestone 2 and at the final turn
   - The **task budget** meters active time and tokens for the GUI only (no halt — stuck work is owned by loop detection)
   - The loop restarts until the LLM generates a final response, a harness stop fires, or the turn limit (`maxTurns`, default 2000) is reached
8. **Completion gates** (`phases/finalize-turn.ts` → `phases/finalize-turn-qa-gate.ts` → `phases/complete-turn.ts`; sub-agent writes count as the main agent's own, and an outstanding background sub-agent report holds the final answer)
   - **Final-turn gates** (`FINAL_TURN_GATES`) — pending background work, XML tool-call remnants, unverified figures, and similar checks on a text-only answer
   - **Structural yield** — open todos or unfinished workplan slices get one reminder, then the answer is delivered with a "still open" note
   - **Final auto-verify** — for the `major` evidence tier (proportional default), Mokun runs the outstanding checks in-process (`[AUTO VERIFY — final]`)
   - **Done checks** — compile floor plus affected tests; only fact checks whose failures this run caused hold Done (`checkBlocksDone`); heuristic scans report

**Run goal.** Each submit starts as `investigate` or `change` (on `TaskHarnessContext`). When that bootstrap guess is wrong (e.g. the user asked for a review but the harness demands edits), the model calls `request_run_goal` once; the override applies directly, without asking the user. See `orchestrator/run-goal-policy.ts`.

See [Verification Harness](Verification-Harness.md) for the full tool and policy reference.

---

## Loop guards

The orchestrator monitors every turn for failure patterns:

| Condition                                                                                             | Action                                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Empty response (no text, no reasoning, no tool calls)                                                 | Discards the turn and retries with a tool-or-answer instruction (2 retries, refunded by a tool batch); then delivers the last substantial answer or stops                                                                                           |
| Thinking-only turn (reasoning but no output)                                                          | Persists reasoning and continues; each continuation spends a finite budget (`resolveReasoningOnlyRetryLimits`), after which the turn goes to the ordinary final gates. If the reasoning named an unloaded tool, the tool surface is refreshed first |
| Repeated tool call (same tool + same canonical args)                                                  | 2 in a row: the call is not run, the previous result is handed back with a `RecoveryMode`; 3 in a row: tool-surface refresh or the loop-recovery analyst (up to 3 per submit), then a harness stop                                                  |
| Repeated reasoning/tool cycle (same call shape, bigram Jaccard ≥ 0.8)                                 | 2: a structured loop-warning advisory; 3: loop-recovery analyst + `RecoveryMode` (shared budget with the row above). Skipped while the model shows momentum                                                                                         |
| Consecutive failing tool batches                                                                      | 2: failure `RecoveryMode`; 3: loop-recovery analyst, then a harness stop when the budget is spent                                                                                                                                                   |
| Tool name not on the frozen block                                                                     | A capability-pool tool is restored through the `tool_failure` refresh and the turn retries; anything else gets a "not available" tool result                                                                                                        |
| Truncated file write                                                                                  | **Write-completion plane** (`write-completion-policy.ts`): path-aware `write_recovery` — create/append only for new paths; read-then-replace when the file already exists (never contradicts CREATE TARGET EXISTS)                                  |
| XML tool-call remnant in the answer (code mode)                                                       | Discards the answer and retries with a `text_only_plan` `RecoveryMode` naming the registered tool mechanism                                                                                                                                         |
| Stream repetition detected                                                                            | Cuts the stream, discards the turn and retries with the anti-repetition sampling row (3 in a row, 6 per submit), then stops                                                                                                                         |
| Unrepairable tool-call JSON                                                                           | First strike: in-band tool dialect (not for GPT-5-class models); after 2–3 strikes, grammar-constrained structured output (`response_format`) when the server supports it                                                                           |
| Native channel loses arguments (a declared key arrives mangled or absent behind a later-declared one) | Climbs one rung per response, learned per serving identity: tools go without `strict`, then the in-band dialect (`adoptTextToolTransportOnArgumentOrderEvidence`)                                                                                   |
| Loop/failure recovery triggered                                                                       | The loop-recovery analyst runs on the live model as an append-turn (no separate model)                                                                                                                                                              |

Thresholds live in `orchestrator/loop-guards.ts`, `phases/loop-guard-budgets.ts` and `orchestrator-facade-helpers.ts`; every retry spends a `recordRecovery` budget.

### Small-model scaffolding

Per-model profiles (`models/model-runtime-profile.ts`) adapt the loop for weak hardware:

- **Forced tool mode** (uncatalogued model names with a parsed dense size ≤14B; catalog rows never force it): `tool_choice: "required"` plus a synthetic `final_answer` tool — the model never chooses between text and tool output. A solo `final_answer` call converts back into the final text response.
- **Per-model edit formats** (`preferredEditFormat`: `replace` / `whole` / `hashline`; `hashline` is set on the Qwen3 small-active MoE rows of `models/model-runtime-catalog.ts`, while Qwen3.6-35B-A3B uses `replace`) select the FILE EDITING guidance and edit-recovery behavior. They never remove edit tools from the schema.
- **Calibrated token budgets**: prompt estimates are multiplied by a per-model EMA learned from provider-reported `usage.prompt_tokens`.

See [Local-LLM Optimizations](Local-LLM-Optimizations.md) for the full reference.

---

## Thinking

The code agent (and its sub-agents) enable extended thinking when the model supports it. The selected level maps to `enable_thinking` / `reasoning_effort` per model (`models/thinking-variants.ts`), and `resolveSessionReasoningEffort` (`thinking-mode-config.ts`) is the one owner of the effort a session sends — on live turns and warm side calls alike. The harness does not cap thinking tokens or retry with thinking disabled — small models need long chain-of-thought, and flipping `enable_thinking` mid-run busts the KV prefix.

A thinking-only turn (reasoning with no tool or answer) is preserved and the loop continues — no act-nudge and no mid-run thinking disable. Outer `maxTurns` still bounds the run. Truly empty responses (no reasoning) still retry.

---

## Sub-agents

Sub-agents are a user opt-in (project settings → Sub-Agents, `subAgentsEnabled`, default off; `maxConcurrentSubAgents`, default 2). Only when enabled does the agent (code, and chat through the fixed builtin block) see two tools, executed by the orchestrator's `SubAgentHandler` (`orchestrator/sub-agent-handler.ts`):

- **`spawn_subagent`** `{prompt, description?, agent_type: "explore"|"general"|<named agent>, background?, ctx_files?}` — `explore` is read-only (locate, trace, review, plan); `general` has the main agent's code tools minus the sub-agent tools (no recursion). The sub-agent explores the repo itself, works up to 50 turns per run, and returns a report — the main agent sees only the report. `background: true` returns immediately; the report arrives later as a history notice, and the main agent cannot finish its answer while a background report is outstanding.
- **`subagent_task`** `{action: "message"|"wait"|"stop"|"list", agent_id?, message?, background?}` — `message` resumes a finished sub-agent with its conversation intact or queues a message into a running one (read at its next turn); `wait` collects background reports; `stop` cancels; `list` shows the roster.

Several `spawn_subagent` calls in one response run in parallel up to `maxConcurrentSubAgents`; extra spawns queue. Turning the setting off mid-session keeps the tools on the wire (prompt-cache stability) but calls are refused — see [Intentional exceptions §13](Harness-Intentional-Exceptions.md).

**Sub-agent properties:**

- Each sub-agent is a resumable session with its own run loop and context window, on the `subagent` role model
- Draws on the parent's tool registry (including MCP tools), reranked against its own brief
- Receives `ctx_files` — contents embedded in the brief within a share of its context window, the rest listed for it to open (`sub-agent-context-files.ts`)
- A `general` sub-agent in a git workspace works in its own worktree and is merged back through the checkpoint plane; named agents (`.mokun/agents/*.md`, read-only `.claude/agents`, plugin agents) extend `agent_type`; the same definition files are the user-started [agents](Features.md#agents-mac-and-tauri) (extra frontmatter `title`, `model`, `thinking`, `triggers`, `grants`, `notify` is ignored by a spawned helper, and an agent run is a chat of its own, not a sub-agent)
- Writes are booked like the main agent's own and trigger post-write verification
- Write-conflict guard: writes to a path the parent itself modified this session are blocked with a re-read remedy; files an earlier spawn wrote stay writable, so a follow-up sub-agent can repair them
- Recursive cancellation: cancelling the parent cancels foreground and background runs
- `general` sub-agents maintain a write ledger and block repeated whole-file rewrites of the same path, including duplicate full rewrites in one tool batch
- A structured `sub_agent_result` capsule ends the report

---

## History management

`HistoryManager` keeps the LLM context within the model's token budget:

- Tracks calibrated token estimates for every message
- When the prompt pressure exceeds the effective prompt budget (the discovered window minus Settings → Safety Buffer), request assembly compacts before the call (`phases/assemble-request-context-budget.ts`); a provider overflow is retried in `phases/stream-turn-context-pressure.ts`: a "prompt + max_tokens > window" 400 whose prompt fits on its own retries the same history with a smaller `max_tokens`, anything else compacts reactively (`phases/stream-turn-overflow-compaction.ts`, with post-compaction re-hydration counted against the compaction target)
- Compaction asks the model for a context bridge as an append-turn, keeps a token-budgeted recent window, and re-seats the last user message
- Compaction runs synchronously before a request is built, not in the background after a tool turn, so it cannot race with newly appended tool results or UI state
- Submit-stable memory from `MemoryContextInjector` is committed append-only into history once per submit (`memory-history-commit.ts`)
- Image attachments are tracked with a budget policy (`maxImageSizeBytes`, `maxLongEdgePixels`; no limit on the number of images — `image/image-budget-manager.ts`)

**Single-slot memory rule:** memory writes happen in the normal tool flow and
do not refresh the active submit's frozen memory snapshot. `MemoryContextInjector`
reads once at submit start; a new read is admitted only at the next user submit,
after a completed structural compaction, or after a provider/model/context
identity boundary. Memory is saved in-turn through the model's `extract_memory`
tool; the idle fork lane (titles only) is serialized after the user-facing turn
and never competes with the main provider request on a single-slot local
server. See [Knowledge Systems](Knowledge-Systems.md#single-slot-memory-protocol).

## Control-audience plane (OpenCode-style)

Harness steering (run-controls, TOOL CONTEXT / todo tails, durable system notices) is **model-facing control**, not chat UI content. This matches industry practice for prompt leakage (OWASP LLM07 / AWS): assume control text may be remanifested, keep secrets out of prompts, and enforce the answer channel **outside** the model.

| Layer         | Mechanism                                                        | Role                                                                                                                                                                                      |
| ------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Injection** | `orchestrator/control-injection.ts`                              | Wrap control in `<system-reminder>`; plant a per-submit canary on ephemeral / run-control blocks. History notices wrap **without** canary so exact-match dedup and KV prefix stay stable. |
| **Doctrine**  | `prompts/sections/communication.ts`                              | Non-tool assistant text is user-visible; never remanifest reminders / chrome / canaries — act on them.                                                                                    |
| **Backstop**  | `steering-echo-policy.ts` + `sanitize-user-visible-assistant.ts` | Tagged control blocks and repair packets stripped by structure, quoted control text matched verbatim against the request's control bodies, corpus echo scoring, canary tripwire.          |
| **Store**     | `StoreMessage.audience: "control"`                               | Optional; Swift `shouldDisplayMessage` hides control-audience rows.                                                                                                                       |

Most control never enters `AgentStore`. Remanifest into assistant `text` / thinking is what the backstop catches under `answerChannelDiscipline: "strict"` (discard/retry) or via cleaned text on the presentation path.

**Do not** grow paraphrase-doctrine regex lists to chase new wordings — that is the arms race this plane retires. New control text must go through `prepareControlInjection` / `setRunControl` / `formatSteeringGuidance`.

## UI completion contract

Every generated model turn emits `turn_ended` after stream content, reasoning, telemetry, and tool-call extraction are finalized. Interceptors such as repetition cuts, malformed tool-call repair, and loop nudges run after that event. A repetition cut retries with the anti-repetition sampling row; its budget counts cuts in a row (a tool batch refunds it) under a per-submit ceiling, and the `turn_discarded` trace row names the detector, the channel and the repeating text. The Swift UI uses `turn_ended` as the commit point for visible content and reasoning blocks, so guards must not `continue` before it.

---

## Model role routing

`ModelSelectionStore` maps model roles to model IDs (provider per role: `models/role-provider-policy.ts`):

| Role       | Used by                                                                |
| ---------- | ---------------------------------------------------------------------- |
| `main`     | Every code and chat turn — the composer model picker is its only owner |
| `subagent` | Spawned sub-agents                                                     |

Images go to the main model itself — there is no vision role. `subagent` is an optional project settings → Sub-Agents override (provider + model); empty falls back to the chat's model. Setting a new default model keeps this override. Overrides are applied from `AppSettings` on startup and on every settings update.

---

## System prompt structure

The prompt is a byte-stable prefix plus Context Epoch history notices. There is no Capabilities / Modes / Objective block in the prefix, and there is no second “lean” constitution. Code mode cold-pins its complete tool pool (`prepare-tools.ts`); the chat builtin tool block is fixed per client profile (`tools/chat-tool-surface.ts`). Only MCP grows either block, via `enable_mcp_server` (small or pinned servers only — large servers stay behind the fixed `search_mcp_tools` / `call_mcp_tool` pair, see [MCP-Integration](MCP-Integration.md)).

**Stable prefix** (`buildSystemPrompt`, byte-stable for a session; varies only with surface, model edit profile, loaded skills and caveman level):

1. **Surface role** — one identity per surface (chat vs code), `mode-reminder.ts`
2. **Surface contract** — `HOW YOU WORK` (`mode-reminder.ts`): chat = choose the output, research, files/data, memory; code = understand → change → verify → keep going → git safety → finish, plus the model-profile **FILE EDITING** strategy (`edit-guidance.ts`). One mode per surface, so this has system-role authority instead of a history notice
3. **Judgment** — scope, evidence honesty, citation markers, when to ask, authority stack (`sections/judgment.ts`)
4. **Communication** — voice, length, markdown, harness-notice silence (`sections/communication.ts`)
5. **Tool use** — calling mechanics (`sections/tool-use.ts`)
6. **CHAT STORAGE / WORKSPACE** — skipped when Context Epoch env owns it (`omitWorkspaceSuffix`)
7. **Caveman** — optional compression override

Loaded skill bodies are not part of the prompt: a body is conversation content (`skills/skill-history.ts`), written once where the skill was loaded; the AVAILABLE SKILLS catalog is Epoch history.

Every doctrine has one home (`prompts/prompt-doctrine.inventory.test.ts` pins it and fails on a repeated line); the code/chat wire-vocabulary inventories render the full prefix against the offered tools.

**Context Epoch** (history notices; not a prefix rewrite):

- Env: chat occupancy facts (`buildChatWorkspaceSummary` — name, purpose, cwd, existing folders, memory flag) or the code workspace summary
- Instructions: `loadProjectInstructions` — `AGENTS.md` family + chat-project `instructions`; generic `default-chat` skips `~/.mokun/AGENTS.md`
- Date, skill catalog, chat working folder

**Ephemeral tail** (turn-volatile; keep small):

- No per-turn "no tools" class: the retired `[TURN CLASS]` smalltalk classifier was an English word list (it stripped tools from "ok" after a non-EN/DE question); every submit keeps the same tools in any language
- Tool-gated context packs — chat workspace contract when a chat-only renderer and a write/shell tool are on the wire
- Todo / run-controls / recovery nudges (`[TASK TRACKER]` is never in the prefix)

Ambient facts stay on the Epoch plane so baseline sections stay byte-stable within an Epoch; mutations admit as mid-conversation notices rather than rewriting msg0. Loaded skill bodies are append-only history (the `load_skill` result, or a `/` command's context message) and never touch the prompt-cache key. Submit memory is committed append-only into history, never at prompt position 2. See [Local-LLM Optimizations](Local-LLM-Optimizations.md) and [`AGENTS.md`](../AGENTS.md) (KV/prefix-cache discipline).

---

## Verification & completion gates

Mokun does not treat "the model stopped calling tools" as proof the task is done.

| Stage               | Mechanism                                                                                                     | User-visible signal                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Session start       | Dependency-budget policy and file-acquisition playbook in the submit-start layer block                        | Context in the thread                                                                                              |
| After every write   | `runHarnessAutoVerification` at `post_write`, again at changed-file milestones 2 and 5                        | `[AUTO VERIFY — post_write]`, `[AUTO VERIFY — 2]`, …                                                               |
| Before final answer | Final-turn gates → structural yield (one open-work reminder) → final auto-verify (`major` tier) → done checks | `[AUTO VERIFY — final]`, `[QA GATE]`; a failed `regression_ledger` check is reported inside the auto-verify report |
| Per workplan slice  | The slice's `requiredHarnessChecks` must pass before it advances                                              | slice-acceptance advisory                                                                                          |

**Browser loops:** repeated browser observation turns without code changes trip the loop-cycle guard's browser-only advisory (one decisive interaction, or switch to workspace tools / static verification).

**Context budget advisor:** at 60%, 75%, and 85% of the effective prompt budget, escalating system nudges encourage targeted edits instead of broad re-reads.

Full catalog: [Verification Harness](Verification-Harness.md)

---

## Cancellation

Every orchestrator run is linked to an `AbortController`. Cancellation:

- Triggered by the user pressing Stop in any client (`cancel` rides the IPC control lane)
- Propagates to all running sub-agents (foreground and background) and stops the shell tasks the run started — never the user's terminal or another chat's work
- Aborts the in-flight LLM stream via the fetch signal and cancels open permission / user-input asks
- Records the generation outcome `stopped`; the `resume` action continues an interrupted generation when `resolveGenerationResumePolicy` allows it

---

## Reliability features

| Feature                | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Loop guards            | Detect and break identical calls, reasoning/tool cycles, consecutive failures, empty turns, truncated writes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Write-completion plane | Path-aware recovery for truncated/oversized writes — create/append vs read-then-replace cannot contradict each other                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Greenfield bootstrap   | Unbootstrapped greenfield → the submit-start layer block offers `workspace_bootstrap_stack` as an optional catalog fast path; hand-written manifests plus a toolchain install are an equally legal scaffold. There is no call-time scaffold guard. **`isScaffoldEstablished`** (manifest + successful install, or the catalog marker) resolves the `greenfield_bootstrap` RecoveryMode through evidence liveness (`isRecoveryModeResolvedByEvidence`). `harnessStrictness.bootstrapRecovery` is `off` / `steer` only; a session **thrash bump** (`thrash-strictness-accumulator.ts`: repeated failing installs, repeated rewrites of a pre-existing manifest, `npm view` pin loops, an aborted `npm init`) arms the mode at the next submit start and forces one tool call. Without a stack id the tool lists its catalog and scaffolds nothing. |
| Context compaction     | Summarises old history to stay within the model's context window (calibrated token estimates)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Post-edit diagnostics  | Syntax/type errors from every write fed straight back into the tool result — deterministic self-correction                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Checkpoints            | File pre-images per run plus shell ghost snapshots; Files Changed / Undo and restore from a user message undo any agent run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Grammar fallback       | Repeated malformed tool JSON escalates to server-enforced `response_format` structured output                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Forced tool mode       | Small uncatalogued models stay in tool-calling mode with a synthetic `final_answer` exit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Write ledger           | Records successful writes and steers local models away from rebuilding the same file from scratch after verification reads                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Cache telemetry        | llama.cpp `prompt_n`/`cache_n` captured per request on `stream_telemetry` (`AgentState.cacheHitRatio`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Retry logic            | Configurable `maxRetries` (default 2) for transient provider failures, one retry loop in `provider/hosted-transport-policy.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Request timeout        | Configurable `requestTimeoutMs` (default 1,200,000 ms)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Auto-verify milestones | Mokun runs workspace checks in-process after every write batch, at the 2nd and 5th changed file, and at Done for `major` work                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Fact-check Done gate   | Holds the final response only on failing fact checks this run caused (compile, affected tests, integration, smoke, project verify, package security, regressions); heuristic scans report                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Behavioral verify      | Thin structural Playwright recipes + model-owned asserts — reports "syntax OK, app broken"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Regression ledger      | Replays `.mokun/regressions.json` before the agent can finish                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Opt-in install rule    | `npmIgnoreScripts` (user setting) requires `--ignore-scripts` on `npm`/`pnpm`/`yarn`/`bun` installs at `shell_exec` time; the harness imposes no other dependency convention                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Context budget advisor | `[CONTEXT BUDGET]` nudges at 60/75/85% prompt usage                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

## Future refinements

Mokun should keep moving toward a Claude-style extension model with clear context-cost boundaries:

- Project rules stay always-on and small
- Skills stay visible as lightweight metadata and load full instructions only when the model loads one or the user invokes it
- Hooks stay outside the prompt unless they return actionable context
- The UI should expose where context is spent: system prompt, tools, MCP schemas, skills, memory, project knowledge, artifacts, and compaction

Local-model-first ideas worth adapting carefully (not copying): two-stage tool routing, explicit model profiles, validation-driven retry/decompose loops, tool-success scoring, and failure escalation (e.g. `Doorman11991/smallcode`). Small models do best when the agent constrains them to typed, validated workflows; the loop shape — observe, plan one narrow step, act, verify, summarize state — matters as much as the model. Prioritize productized reliability, UX, and measured outcomes over chasing every new orchestration pattern.
