# Reliability & Loop Guards

Local LLMs are powerful but prone to specific failure modes — infinite tool loops, repeated failed commands, runaway reasoning, and empty responses. Mokun implements a multi-layer defense system to handle these gracefully.

---

## Loop guard

The `LoopGuard` (`agent/orchestrator/loop-guards.ts`) and the stream/finalize gates around it monitor every turn for patterns of failure or stagnation. Every retry they cause spends a finite `recordRecovery` budget; an exhausted budget ends in a `blocked` soft-stop that keeps the model's answer.

### What it catches

| Condition                                                 | Response                                                                                                                                                                                          |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Empty response** (no text, no reasoning, no tool calls) | Discards the turn and retries (2 retries, refunded by a tool batch); then delivers the last substantial answer or stops                                                                           |
| **Thinking-only turn** (reasoning but no visible output)  | Persists reasoning and continues without an act-nudge; continuations spend a finite budget (`resolveReasoningOnlyRetryLimits`), then the turn goes to the ordinary final gates                    |
| **Repeated tool call** (same tool + same canonical args)  | 2 in a row: not run, previous result handed back with a `RecoveryMode`; 3 in a row: tool-surface refresh or the loop-recovery analyst (`MAX_LOOP_RECOVERIES` = 3 per submit), then a harness stop |
| **Repeated reasoning/tool cycle**                         | 2: structured loop-warning advisory; 3: loop-recovery analyst + `RecoveryMode` (same budget); skipped while the model shows momentum                                                              |
| **Consecutive failing tool batches**                      | 2: failure `RecoveryMode`; 3: loop-recovery analyst, then a harness stop                                                                                                                          |
| **Tool name not on the frozen block**                     | Capability-pool tools are restored via the `tool_failure` refresh; anything else gets a "not available" tool result                                                                               |
| **Truncated file write** (arguments cut off mid-JSON)     | Write-completion plane (`write-completion-policy.ts`): path-aware create/append or read-then-replace recovery                                                                                     |
| **XML tool-call remnant** in a code-mode answer           | Discards the answer and retries with a `text_only_plan` `RecoveryMode`                                                                                                                            |
| **Stream repetition**                                     | Cuts the stream and retries with the anti-repetition sampling row (3 in a row, 6 per submit), then stops                                                                                          |
| **Unrepairable tool-call JSON**                           | In-band tool dialect first, then grammar-constrained structured output (`response_format`) after 2–3 strikes when the server supports it (`phases/stream-turn-gates-recovery.ts`)                 |

A workspace write clears the repetition and cycle history (`notchWorkspaceMutation`): re-running `npm test` after a fix is verification, not a loop.

### Signature detection

The repetition guard hashes the tool name plus its **canonicalized** arguments (keys sorted, the model's prose intent field stripped), so a reordered or re-explained call still counts as the same call. Near-duplicates are the cycle guard's job: it compares the turn's call shape (path for file tools, the shell command with numbers normalized) and the word-bigram Jaccard similarity (≥ 0.8) of its reasoning, so restated plans with minor edits are caught while different paths or read windows count as real work.

---

## Thinking

The harness does not cap thinking tokens or retry with thinking disabled. User Off/Fast is frozen at submit start. A thinking-only turn is preserved and the loop continues without an act-nudge; thinking stays on.

---

## Context pressure

The composer's context ring opens the session overview (its number shows when `showTokenCounts` is on); it turns red at the runtime's `critical` usage level (85% of the window, `contextUsageLevel`) and takes a warning tint when the window size is assumed rather than discovered.

At **60%, 75%, and 85%** of the effective prompt budget, the orchestrator also injects **[CONTEXT BUDGET]** nudges with escalating guidance (avoid duplicate reads → targeted edits → stop exploring and finish). See [Local-LLM Optimizations](Local-LLM-Optimizations.md#context-budget-advisor).

When the prompt pressure exceeds the effective prompt budget (the discovered window minus Settings → Safety Buffer), request assembly compacts history before the call (`phases/assemble-request-context-budget.ts`). Compaction asks the model for a context bridge as an append-turn and keeps a token-budgeted recent window.

---

## Verification milestones

Local models often declare victory after syntax checks pass. Mokun runs **[AUTO VERIFY]** after every write batch, again at the 2nd and 5th changed file, and before the final response for `standard` and `major` work — static integration checks, web smoke, behavioral browser recipes, package security, and regression replay. Only fact checks hold Done; heuristic scans report.

If the agent loops on browser screenshots without fixing code, the cycle guard's browser-only advisory redirects it to one decisive interaction or to workspace tools.

See [Verification Harness](Verification-Harness.md).

---

## Design moments (speed)

"Schwuppsig" is a number: the Design-Everywhere plan's U1–U5 are timed as `design_moment` rows on the session trace (`traces/<sessionId>/*.jsonl`), through the same `ReplayTraceRecorder` as every other harness event. Each row carries `moment`, an optional `variant`, `outcome` (`ok` / `fallback` / `failed`), `durationMs`, the `servingClass` (`hosted` / `local_capable` / `local_fragile`, from the live provider URL via `resolveServingClass`, never a model name) and, while a submit runs, its `submitId`. Vocabulary and builder: `design/design-moments.ts`; recorder: `agent/design-moment-recorder.ts` (`AgentController.recordDesignMoment`).

| Moment                                                               | Measures                                                                                                                     | Variant                                              |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `first_draft` (U1, U3)                                               | submit reached the runtime → first renderable draft in the live draft plane (`DesignPageDraft`), including a streaming patch | `new_` / `existing_` + `replace` / `append` / `edit` |
| `quick_edit` (U3)                                                    | refine request → applied by the warm side call, or handed over to a turn                                                     | `ok`: none; `fallback`: the reason code              |
| `edit_saved` (U2)                                                    | `editDesignPage` (not a preview) received → written                                                                          | edit kind                                            |
| `history_step` (U5)                                                  | `undoDesignPage` / `redoDesignPage` received → written                                                                       | `undo` / `redo`                                      |
| `draft_painted`, `refine_painted`, `edit_painted`, `history_painted` | the client's preview painted the result; reported with the IPC method `reportDesignTiming`                                   | edit kind, `undo` / `redo`, `first` / `revision`     |

The painted moments come from one clock per client (Mac `DesignMomentClock.swift`, Tauri `app/design-moment-clock.ts`): a moment starts with the action and ends at the next `ready` of a page load opened after it, only for the displayed chat; one that gets no paint within the page-load wait is reported `failed`.

```bash
mokun hardening design-moments [--traces <dir>] [--since-hours <n>] [--json]
```

prints p50 / p90 per moment, variant and serving class over the `ok` rows (`replay/design-moment-report.ts`), with the fallback and failure counts beside them; the default folder is `<config>/traces`. There are no budgets yet: the U-targets in the plan are set from this baseline, and a number that becomes a constant in code carries `@provenance measured`.

## Task budget

Long runs are **not** wall-clock capped. `orchestrator/task-budget.ts` is a submit **meter** (active time + prompt/completion tokens) for the GUI:

- Tracks usage for the current submit; never warns or soft-stops the loop
- Stuck / runaway work is owned by **loop detection** (`LoopGuard` repetition and turn-cycle checks, consecutive tool-failure recovery, the explore budget — whose exhausted steer is itself finite, `EXPLORE_EXHAUSTED_STEER_LIMIT` — and the **write-completion** / edit-recovery planes). Write thrash is not a task-budget concern.
- Manual Stop still ends a run immediately

## IPC broadcast (GUI wire)

Live updates prefer lightweight patches (`messagesDelta`, live-turn deltas). Full `state` snapshots are a fallback when the delta is unsafe (reorder, id collision, or a true wholesale rewrite over the upsert cap).

**Turn-Fidelity** (`ipc/turn-fidelity-plane.ts`) projects light messages with **per-source-row identity** (`WeakMap`), so a create-streak append only upserts new rows — remapping the whole viewport into phantom upserts (and forcing `messages_delta_unsafe` full-resync storms) is a class failure, not an expected soak cost. The same projection bounds one row: a user / assistant body over `MAX_CHAT_TEXT_WIRE_BYTES` (1 MiB, a rendering limit, not a transport one) ships as a preview with `textDeferred` (full text via `fetchMessageDetails`), so no single message can approach the frame cap. That cap, `IPC_WEBSOCKET_MESSAGE_BYTE_BUDGET` (64 MiB), is the receive limit the Mac and iOS clients set explicitly (`maximumMessageSize`); the open payload aims lower (`WIRE_VIEWPORT_BYTE_BUDGET`, 640 kB, for first paint). A `statePatch` over the cap is never sent: it takes the full-state path and is counted as `patch_over_budget` in the Broadcast-Fallback Plane; the full state is halved only as a last-resort guard and always keeps the newest row (a frame still over the cap logs a warning, never ships an empty window).

Agent zsh uses `NO_NOMATCH` (`tools/shell-sandbox/agent-shell-path.ts`) so Next.js route dirs (`[slug]`) and unmatched globs stay literal instead of aborting `mkdir` mid-scaffold.

## Greenfield stack bootstrap

Greenfield detection (`greenfield-task-detection.ts`, read once into `TaskHarnessContext`) covers build-from-spec in **either word order** (a spec mentioned first, then “work through it until done / Plan.MD”). While the workspace is not scaffold-established, the submit-start layer block offers `workspace_bootstrap_stack` as an optional catalog fast path — hand-written manifests plus a toolchain install are equally legal, and no call-time guard steers them. The `greenfield_bootstrap` RecoveryMode is armed only at submit start after scaffold thrash from earlier submits and resolves as soon as the scaffold is established by either path (evidence liveness in `LoopTurnContext`). Empty `npm init -y` stubs are replaced when bootstrap runs (`executor-node.ts`).

`workspace_bootstrap_stack` is registered in **`TOOL_EFFECTS`** as a deliverable write so a successful scaffold counts as a workspace mutation. The model names the stack id; a call without one answers with the catalog (ids + one line each) and scaffolds nothing — the harness never reads a stack off the user's wording.

---

## Caveman mode

Caveman mode forces the model to respond with minimal filler, reducing the chance of rambling into a loop. Configure in Settings → Advanced → **Terse answers**. Owner: `CAVEMAN_RULES` / `getCavemanSystemPrompt` in `packages/runtime/src/agent/theme-settings.ts`, appended last to the stable prefix.

| Level     | Effect                                                                             |
| --------- | ---------------------------------------------------------------------------------- |
| **Off**   | Normal responses                                                                   |
| **Lite**  | Full sentences without filler, hedging or pleasantries.                            |
| **Full**  | Drops articles, filler and pleasantries. Uses fragments. Short synonyms.           |
| **Ultra** | Telegraph style: no articles or conjunctions, common abbreviations, `→` for cause. |

Every level carries the same scope: it compresses only conversational prose, in the reply language. Code, commands, paths, identifiers, quoted errors, tool-written file/document/artifact content, commit and PR text and app-requested formats (warm side-call summaries, extractions) stay uncompressed; security warnings, destructive confirmations, fragile multi-step instructions and a confused user get full sentences.

## TOON tool data

The **Compact tool data** setting (`toonOutput` + `toonDelimiter`) changes what the model reads: web search results go into model context as a TOON table instead of JSON (`packages/cli/src/gui/wire-builtin-tool-executor.ts`, rows padded to a uniform key set with `padToonRows`). One encoder and one table decoder live in `packages/runtime/src/agent/formatters/toon-formatters.ts` (TOON spec: `[N]{fields}:` tables, delimiter declared in the bracket, spec quoting). Citations, prefetch URLs and display actions decode through `parseToonTables`. GUI tool summaries always use the TOON `key: value` form, independent of the setting.

---

## Performance tuning

To optimize reliability for a specific local model:

- **Adjust loop guard thresholds** — `packages/runtime/src/agent/orchestrator/loop-guards.ts` and the recovery limits in `orchestrator/phases/loop-guard-budgets.ts` / `orchestrator-facade-helpers.ts`
- **Serving-class budgets** — `packages/runtime/src/agent/harness-strictness.ts` (one place for fragile vs capable/hosted limits)
- **Adjust context compaction threshold** — `compactionThreshold` in `AgentOrchestratorConfig`, or Settings → Safety Buffer
- **Tune corrective prompts** — `RecoveryMode` builders in `orchestrator/recovery-mode-builders.ts`; stop copy in `agent/harness-stop.ts`
- **Model runtime profiles** — catalog rows in `packages/runtime/src/models/model-runtime-catalog.ts`, resolved by `model-runtime-profile.ts` (context budgets, edit format, forced tool mode)
