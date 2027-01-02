# Harness Intentional Exceptions

> **Internal contributor note.** Tracks free-form harness text that is intentionally _not_ routed through structured recovery planes. Product overview: [Architecture.md](Architecture.md) · [Home.md](Home.md).

This note tracks the small set of harness outputs that are still intentionally free-form instead of routed through the shared structured recovery / advisory / arbitration planes.

The goal is not "zero text". The goal is:

- one dominant structured control voice for reusable recovery classes
- free-form prose only where the message is genuinely narrow, domain-specific, or user-facing
- no reintroduction of parallel old-world guidance paths

Section numbers are stable references from code comments and `AGENTS.md` (§9 cold utility forks, §13 sub-agent tools); retired sections leave gaps rather than renumbering.

## Current Intentional Exceptions

### 3. Session/context packs

Some request-assembly notices like session manifests, repo context maps, and related compact context aids remain textual.

Reason:

- they are context payloads, not recovery contracts
- their value is informational rather than corrective

Guardrail:

- **Derived blocks** (project map, contracts, repo context map) are append-only history via `addSystemNoticeOnce` — never re-served from the ephemeral tail (AGENTS.md ~2 kB tail budget)
- Session manifest + TOOL CONTEXT stay in the tail (volatile / inventory); capable/hosted use compact variants; TOOL CONTEXT is a named run-control inside the 2 kB clamp
- avoid adding imperative retry coaching to these packs

### 4. User-facing stop summaries

Assistant-visible stop/failure summaries remain human-readable prose in places like QA exhaustion, fidelity exhaustion, or graceful soft stops.

Reason:

- these are for the user, not the model
- structured internal state should feed them, but should not leak raw harness contracts into the UI

Guardrail:

- sanitize model-only controls out of the final user-facing text via the
  **control-audience plane** (`control-injection.ts` + `steering-echo-policy.ts`),
  not by growing paraphrase-doctrine regex lists
- do not reuse user stop copy as model guidance

### 5. Unregistered text controls default to "note"

Model-facing text that still goes through `sink.addSystemMessage` is classified
for arbitration by its `[MARKER]` prefix (`orchestrator/control-arbitration.ts`,
`MARKER_SIGNAL_KINDS`). An unregistered marker resolves to `informational_note`:
served as context, never dominant, never suppressing anything.

Reason:

- legacy `addSystemMessage` prose sites remain; a wrong guess is worse than a neutral default
- every marker that currently reaches the tail as a reusable _control_ family is registered; what defaults to `informational_note` today is context (`[PROJECT HOOK CONTEXT]`)
- notes are context payloads, so they are also exempt from family collapse

Guardrail:

- a **reusable** control family must either be emitted through
  `setStructuredRunControl` / `setRunControl(..., { family })`, or register its
  marker in `MARKER_SIGNAL_KINDS`
- never classify a control by scanning its prose: `[RECOVERY MODE:
verification_blocked]` contains the word "verification", and a content scan
  used that to demote the done-gate recovery into being dropped

Pinned by `orchestrator/control-marker-inventory.test.ts`.

### 6. Answer-channel remanifest backstop

`orchestrator/steering-echo-policy.ts` / `presentation/sanitize-user-visible-assistant.ts` decide by
**proof of origin**, not by what a text is called — as **defense-in-depth** after control injection + doctrine:

- tagged control injections (`<system-reminder>` blocks), the exact repair-packet block and the per-submit canary, removed outside code
- quoted control text, found by verbatim comparison against the control bodies of this request (`removeEchoedSpans`), and corpus echo scoring (`assessSteeringEcho`)
- baseline fingerprints: the echo heads of `NOTICE_HEAD_TRAITS` plus a short fixed list of control phrases

Reason:

- capable models remanifest control into answer/thinking; the answer channel
  must be enforced outside the model (OWASP LLM07-class)
- OpenCode-style tagging is primary; the stripper is the last mile for the GUI

Guardrail:

- **do not** add paraphrase/doctrine line regexes for new wordings
- a new control head is registered in `HARNESS_NOTICE_HEADS` / `NOTICE_HEAD_TRAITS` (§20, `echo` trait) — never a free-form "looks like todo-skip doctrine" matcher
- Swift `isHiddenSystemNotice` text heuristics are **legacy session fallback**
  only; new harness-only GUI rows use `StoreMessage.audience: "control"`

The same rule covers the QA-gate stop summary: `summarizeQaFailureForUser` (`qa-gate.ts`) salvages tagged verify blockers / FAIL lines, then delegates scrubbing to `stripHarnessControlProse`. Prefer the evidence ledger for verify branches and do not reintroduce a qa-gate doctrine regex list.

### 7. Imported-skill vocabulary + disclosure blocks

Two free-form blocks ride inside the skill injection
(`skills/skill-tool-vocabulary.ts`, `skills/skill-progressive-disclosure.ts`):

- the Claude→Mokun **tool-name card**, emitted only when an injected SKILL.md
  actually names ≥2 Claude tools
- the **clamped-router pointer** (`[SKILL.md TRUNCATED …]`) when a body exceeds
  the injection budget

Reason:

- these are doctrine/disclosure, not recovery states — nothing here reacts to
  the model stalling, looping, or retrying, so no `RecoveryMode` applies
- the pointer follows the disclosure idiom the same plane already uses
  (`[truncated — call read_skill_file again with offset_bytes=…]`), rather than
  introducing a second, parallel way to say "there is more to read"
- the card is a protocol adapter for a foreign ecosystem's vocabulary; the
  structured alternative (13 alias tools in the schema block) would cost the
  KV-cache prefix in every session, skill or not

Guardrail:

- both stay in the skills plane; do not clone either into tool handlers or
  retry/recovery modules
- the card stays a pure name→name table. The moment it starts explaining _when_
  to use a tool, it has become craft doctrine and belongs with the artifact
  packs instead

### 9. Post-turn / background utility LLM forks (not mid-loop warm-side-call)

These use `createChatCompletion` / `streamChatCompletion` **outside**
`buildWarmSideCall`. That is intentional — do not "fix" them by forcing the
live tool block onto JSON-extraction jobs.

| Site                                              | Why not warm-side-call                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `memory/memory-consolidator.ts`                   | Background / offline cluster rewrite with its own system prompt. No live `WarmTurnSurface`; may run when no conversation is active.                                                                                                                                                                                                                                                   |
| `import/import-sort.ts`, `import/import-learn.ts` | One-off passes over memories or chats imported from another assistant, each with its own system prompt (`memory/extraction-recipe.ts`). No live `WarmTurnSurface`: the user runs them from the import dialog, no conversation is involved, and a failed or timed-out call returns the input unsorted.                                                                                 |
| `agent/mcp-tool-sentence-pass.ts`                 | The approval sentence of an MCP tool (`presentation/mcp-tool-sentences.ts`) is shown to the user when they decide whether a call runs, so its brief holds only what the tool declares: on the chat's warm prefix, text the agent read could word it. Idle lane only, at most twice per tool and declaration (`McpToolSentenceStore`); a failure leaves the dialog without a sentence. |

Guardrail:

- Mid-loop utilities (digest, planner, bridge, loop-recovery, stack-infer) **must**
  keep using `buildWarmSideCall` — see AGENTS.md and `--forbid-cold-utility`.
- A new post-turn / background utility may stay cold **only** if listed here with
  a reason; otherwise route through `buildWarmSideCall` or extend this table in
  the same change set.
- Do not invent a second "warm lite" helper — either the plane or this ledger.

**Exit:** if a site gains a reliable live `WarmTurnSurface` _and_ benefits from
the tool-block prefix without harming the extract format, migrate it and delete
the row.

### 10. Greenfield bootstrap

Greenfield strictness is resolved in one place (`harness-strictness.ts`): serving class × occupancy. The scaffold plane (bootstrap recovery) softens for capable/hosted; the harness imposes no install convention on the user's project.

**Intentional exceptions (not bugs):**

- **Reactive-first scaffold:** there is no call-time scaffold guard; a hand-written manifest or `npm install` is an ordinary action. `bootstrapRecovery` is `off` / `steer` only. Occupancy alone never forces a tool call or arms a RecoveryMode at submit start. The stack catalog is a menu — out-of-catalog stacks are model-owned scaffolds.
- **Model-owned scaffold is a legal default**; `workspace_bootstrap_stack` is an opt-in fast path, never the only legal start. Either path resolves the mode through evidence (`isScaffoldEstablished`).
- **Sub-agents** inherit the parent harness (`SubAgentParentHarness`) and guard classification via `resolveSubAgentGuardBlocksExecution` — not a second guard plane (`sub-agent-per-call-guards.ts` over the ordered list `agent/turn/tool-call/per-call-guards.ts`, which the parent loop runs too).
- **Build-phase budget reset** applies to model-owned manifest writes via `establishBuildPhaseScaffold` in `tool-call-post-effects-writes.ts` (same mechanism as bootstrap-tool success).

**Not intentional exceptions:** serving-class forks via model-name strings; growing the stack catalog as the boundary for out-of-catalog requests; free-form bootstrap prose in the system-prompt prefix.

Owners: `agent/policy/harness-strictness.ts`, `agent/orchestrator/loop-turn/loop-turn-bootstrap.ts`, `tools/stack-bootstrap/` (`stack-selection.ts`, `scaffold-guard.ts`).

### 11. Remaining prefix switches

**Not exceptions — deleted:**

- Whole-file / precision-edit **schema shrink**. `preferredEditFormat: "whole"` and edit-recovery may steer or block a call; they must not remove precision-edit definitions or clear `runFrozenToolSpecs` for that reason.
- Built-in code-family growth as the normal path. There is no code tool-family loader; a code surface that still lacks the write-gated verifier frontdoor after the first write (`WRITE_GATED_VERIFIER_WIRE_TOOLS` in `harness-check-plan.ts`, i.e. `workspace_verify_project`) gets one demand-driven `narrated_missing_verifier` refresh (`execute-tools-post-batch.ts`). The internal auto-check ids (`WRITE_GATED_AUTO_CHECKS`) are never probed against the wire — several are legacy frontdoors excluded from code mode.
- Memory in the ephemeral tail. Submit-stable memory is `prepareSubmit` + append-only `commitPreparedMemoryInjectionToHistory`.

**Still documented one-time `CONFIG-SWITCH` / executable exceptions:**

- Explicit `enable_mcp_server` (or session/task MCP pin) may append MCP schemas once and pays one re-prefill.
- Disconnected / circuit-open MCP may drop unexecutable servers immediately.
- History compaction may prune MCP servers the model loaded on that same request (`COMPACTION_SURFACE_PRUNE_REASON`); the builtin chat and code blocks never shrink.
- Recovery dialect flips remain the R4/R5 documented costs.

Unregistered `[MARKER]` prefixes stay `informational_note` unless registered in `MARKER_SIGNAL_KINDS` or emitted with a structured family (`control-marker-inventory.test.ts`). Attachment identity/evidence is mandatory context, never a command, and `isMandatoryRunControl` keeps it under tail pressure along with the one dominant safety/recovery/verification voice.

### 12. Request-time image drop notice

`orchestrator/history/history-attachment-injection.ts` inserts a free-form `[ATTACHMENT ERROR]` system message when `buildMultimodalPayload` drops an image **at request-build time** (file vanished from the pixel temp dir, provider size cap, sensitive path). The planned delivery set is already in the manifest (`pixels=yes/no` rows); this notice covers only runtime I/O / budget failures after planning and is deterministic per run (KV-safe). If it reappears for a reusable class, lift it into a structured run control instead of widening the prose.

### 13. Sub-agent tools are always offered; the description owns the policy

`spawn_subagent` + `subagent_task` have no setting. They sit on the wire from the first prepare on both surfaces (on chat the pair follows the fixed builtin block, whose bytes never change; the generic per-tool switch-off under Active tools still applies), so the schemas never change inside a session. `explore` agents keep the read/search/compute tools (`run_analysis` without output_file/plots) but no writer. The KV rules hold:

- No system-prompt text mentions sub-agents: when to delegate (the user asks, a skill says so, a listed project agent fits, or a large read-only investigation) lives in the `spawn_subagent` description (`spawn-sub-agent-tool.ts`); the code surface contract never names the tools. The folder ladder's fan-out rung (`context-epoch/sources/folder.ts`) is history-notice text that renders only when `spawn_subagent` is offered.
- A sub-agent runs on the session's pick; run slots are per serving endpoint: hosted endpoints get `HOSTED_SUB_AGENT_WIDTH`, a local server at most the slots it reports (one when it does not say).

Background sub-agent reports reuse the background-shell settle channel: one append-only history notice at turn assembly (`deliverBackgroundSubAgentReports`), and the pending set feeds the existing `background-shell-pending` final gate (`subagent_task` wait is the exit move).

### 14. Project agent catalog in the `spawn_subagent` schema

Named agents (`.mokun/agents`, `<configDir>/agents`, read-only `.claude/agents` and plugin agents) extend `spawn_subagent`'s `agent_type` enum and append one catalog line each to its description. The schema therefore differs between workspaces, but it is read **once per conversation** (`packages/host/src/gui/wire-agent-controller.ts` → `loadSubAgentDefinitions`) and never changes inside a session — an agent file added mid-session appears with the next conversation. Same rule as §13: no prompt text names the agents.

### 15. User-hook feedback to a sub-agent

A blocking `SubagentStop` hook sends its reason back to the sub-agent as a parent message (`[SubagentStop hook] <reason>`, `orchestrator/sub-agent-run-drive.ts`), at most three times per run (`RECOVERY_BUDGETS.subAgentStopHook`, which every hook round of the run spends). The text is the user's hook output, not harness steering; the parent's own Stop hook uses the structured `verification_blocked` RecoveryMode instead. If a second user-hook voice to the model appears, lift both into a structured control.

### 17. Sub-agents skip parent budget guards

**Decision.** A sub-agent turn does not run the parent's explore, read-loop,
or RecoveryMode pre-guard budgets. It retains its per-run turn cap
(`SUB_AGENT_DEFAULT_MAX_TURNS`), sub-agent per-call invariants, and loop nudges. Executable calls do run through
the parent's middleware chain, so permission ask/deny and lifecycle hooks are
not exceptions.

**Why.** The turn budgets exist to stop _one_ agent from browsing forever inside
_one_ context window. A sub-agent has its own short window, its own goal, and a
hard turn cap — the failure mode the budgets guard against cannot run long enough
to matter, and the caps that would apply are paid for twice (the parent already
spent a turn to spawn it). Consistently with that, `spawnCallCount > 0` zeroes
the parent's explore streak (`nextExploreOnlyTurns`): delegating IS acting.

**What this costs, stated plainly.** `spawn_subagent` remains a way around the
parent's exploration/read-loop budgets. Those are cost controls, not
permission. Invariants such as path boundary, secret-write denial, skill/slice
scope, and permission middleware remain enforced on the child execution path.
The scope guards read their facts from the parent brief; if the brief cannot be
built, the child's file writes fail closed (`guardFactsUnavailable`) rather than
running without those guards.

**What must NOT be asymmetric.** Accounting. A sub-agent write arms the parent's
done gates, so it must also set `filesChangedSinceLastAutoVerify` (S2), and a
verification a sub-agent ran must produce an `EvidenceRecord` under its own
`agentId` (S3). Its provider usage is booked like the parent's — usage ledger
under its `agentId`, submit meter (`observeSubAgentCost`) — and its turns are
trace rows (`type: "subagent"`). All of it is wired through the per-batch
`SubAgentRunObserver` in `execute-tools-subagents.ts`. Guards may be
asymmetric; the ledger may not.

Owners: `agent/turn/tool-call/per-call-guards.ts`, `agent/sub-agent/sub-agent-per-call-guards.ts`, `agent/orchestrator/phases/execute-tools-subagents.ts`.

### 18. Browser Developer mode shapes the `browser` schema, latched per session

The `browser` tool's `console`, `network` and `evaluate` actions (and the `expression` key) work only while the user's Developer mode setting is on. The controller reads the setting at the session's first prepare (`ControllerToolSurface.sessionBrowserDeveloperMode`, cleared with the profile on session switch) and `prepareControllerTools` swaps in `browserPaneToolDefinition(false)` when it is off, so schema and card never offer an action that would be refused. The block is not edited mid-session: turning the setting on later reaches the model with the next conversation, turning it off leaves the offered actions and the handler refuses them (`DEVELOPER_MODE_OFF`, which reads the live setting).

### 19. Fixed-language text the harness reads on purpose

One harness for every language (`AGENTS.md`) bans natural-language word tables in decision paths. The word-table ratchet (`agent/generalist-harness.inventory.test.ts`, snapshot `agent/fixtures/word-table-inventory.json`) lists every remaining lexical match by kind; these kinds are kept on purpose because the text they read is never the user's or the model's language:

- **`harness-vocabulary`** — Mokun's own English control and display text read back by Mokun: stop lines and their decoder (`harness-stop.ts`, exact inverse of the renderers), the bridge section format (`context-bridge*.ts`), echoes of its own controls (`steering-echo-policy.ts`), its own tool descriptions, legacy placeholders of restored sessions, template copy surviving into an artifact.
- **`tool-output`** — fixed strings other software emits whatever the user's language: provider error bodies and context-overflow messages (`provider-error-classes.ts`, `prompt-compaction-policy.ts`), provider field names.
- **`language-id`** — `detectTextLanguage` (`chat-language-quality.ts`, words in `language-signals-*.ts`) uses function words to pick the _output_ locale of rendered artifacts only; it never decides an action.
- **`code-or-enum`** — tool names, step ids, file names, enum values, POSIX error tokens: language-free identifiers. This includes the conventional planning-file names (`spec.md`, `requirements.md`, `blueprint.md`, `plan.md`, `readme.md`, `design-document.md`, `*-spec.md`) that `greenfield-task-detection.ts` reads to tell a folder holding only its brief from an existing tree: a structural "only prose files" rule would treat a notes folder as a build brief, so the short name list stays.

Model-facing harness text (system prompt, tool cards, run controls) stays English and byte-stable for the KV prefix; the model answers in the user's language (`prompts/sections/communication.ts`). Display text reaches clients through the runtime catalog in the UI language (`display-catalog/`), with codes beside it (`noticeKind`, `stopCode`, `generationFailureKind`, `phrases`) so no client classifies by words.

A `debt` row is not an exception: it names a table still to retire, and the list only shrinks.

### 20. Registered control heads

Every bracketed head the runtime writes is in `HARNESS_NOTICE_HEADS` (`utils/control-notice-heads.ts`): foreign text that opens one is defanged, and the row's traits (`NOTICE_HEAD_TRAITS`) tell arbitration, tail order and the echo corpus what it is. `control-markers.inventory.test.ts` pins registry and source to each other and requires a mention here. Three classes (the _Structured form_ entries are proposals, not existing kinds, unless a row says _Already_):

- **Notice** — text that tells the model what to do next (steering, recovery, gate voice) or hands it derived context. Free-form today; the _Structured form_ column names what replaces it. New steering uses the structured form, not a new head.
- **Data head** — a label inside tool output or a stored record that the tool formats itself, or a sentinel the runtime reads back. It carries no instruction and stays registered only so a forged copy is defanged.
- **Not a notice** — regex source, grammar and UI strings that merely look like a head (`[A-Z]`, `XYZ`) sit in `NOT_NOTICE_SOURCES` (`scripts/release/product-source-rules.mjs`), file by file.

The heads `[AUTO VERIFY]`, `[RECOVERY MODE: …]`, `[ATTACHMENT ERROR]`, `[PROJECT HOOK]` and `[PROJECT HOOK CONTEXT]` are described in the sections above and in the retired-families table.

#### Refusals and tool-result notes

| Head                                         | Writer                                                                                                  | Fires when                                                                                                             | Why prose                                                                    | Structured form                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `[BLOCKED: <code>] <body>`                   | `steering-render.ts` `renderRefusal` (the only writer); callers hand a `PolicyRefusal` `{ code, body }` | A pre-guard refuses a call: path boundary, egress, shell, tabular read, create-on-existing, sub-agent write overlap    | Reason and next step of each refusal are authored per guard; the head is not | Already: `PolicyRefusal` `{ code, body, steer?, answer? }` through `renderRefusal`; the verdict (deny, recoverable block, await authorization) picks the head, `answer` renders a call the harness answered itself as a `not_run` TOOL OUTCOME, `steer` is the only text a steer verdict reads. The one tolerant reader of result text is `looksLikePolicyBlockContent` (stored history, plain-string results, the `not_run` head) |
| `[GUIDANCE: <code>] <body>`                  | `policy/policy-engine.ts` through `renderRefusalForVerdict`                                             | A steer or nudge verdict carries the same `PolicyRefusal` as the block would                                           | The same code and body, told as advice for a call that ran                   | Already: no head rewriting; the verdict kind picks `[GUIDANCE: …]` and `renderSteerNote` takes the typed body                                                                                                                                                                                                                                                                                                                      |
| `[TOOL OUTCOME] status=not_run`              | `phases/execute-tools-repetition-guard.ts`                                                              | An identical or repeated call is replaced by a stub result                                                             | Result text of a call that did not execute                                   | Already: `renderHarnessAnswer` (`airlock/outcome-renderer.ts`), codes `repeated_call`, `repeated_call_rejected`; no reader of the text                                                                                                                                                                                                                                                                                             |
| `[BLOCKED: verify_repeat_cached]`            | `verify-repeat-pre-guard.ts`                                                                            | The same static-page browser check repeats and the evidence ledger holds its pass on this tree (nothing written since) | Result of a skipped run                                                      | Already: `PolicyRefusal` code `verify_repeat_cached` with `answer` fields `path`, `passes`: rendered by `renderHarnessAnswer` as `[TOOL OUTCOME] status=not_run code=verify_repeat_cached`; the guard tier is unchanged; no reader of the text                                                                                                                                                                                     |
| `[TOOL OUTCOME] status=ok note=host_upgrade` | `tools/definitions/handlers/workspace-write-tool-handlers.ts`                                           | `workspace_create` hit an existing path and the host overwrote                                                         | Narrow one-line note on a tool result                                        | Already: the result declares `host_upgrade`, `adaptLegacyToolOutcome` carries an `OutcomeNote`, `renderModelContent` writes the line                                                                                                                                                                                                                                                                                               |
| `[STEER]`                                    | `recovery-mode.ts`                                                                                      | A recovery mode is rendered after the call it governs ran                                                              | Render of a `RecoveryMode`; the head is its tool-result form                 | Already `RecoveryMode`. Skill steers on a ran call (`SKILL PROGRESSIVE DISCLOSURE`, `SKILL SCRIPT RECOVERY` copy) use `renderSteerTraceFromRemedy`                                                                                                                                                                                                                                                                                 |
| `[POLICY STEER]`                             | `phases/execute-tools-record-results.ts`                                                                | Policy notes are appended to a tool result                                                                             | Concatenation of guard notes                                                 | Already: notes are rendered steer text (`renderSteerNote` / `renderSteerTraceFromMode`) from typed refusals; the suffix tests no head; the diagnostic envelope list stays the open target                                                                                                                                                                                                                                          |
| `[WARNING: Cross-session file conflict …]`   | `session-write-conflict.ts`                                                                             | A write touched paths another live session already changed                                                             | Names the conflicting paths                                                  | Already: one writer fed by typed `SessionWriteConflict[]`; no reader of the text                                                                                                                                                                                                                                                                                                                                                   |
| rejection text without a head                | `tools/structural-pattern-craft.ts`                                                                     | An AST pattern tool is called with a path, route or phrase                                                             | Teaches the pattern shape with examples                                      | Already: the result declares `error_code=pattern_shape`; `isDiscoveryCraftRejectionContent` reads it; the stored-session reader is `looksLikePolicyBlockContent`                                                                                                                                                                                                                                                                   |
| `[MCP UNAVAILABLE]`                          | `tool-call-post-effects-loop-failure.ts` `mcpUnavailableAdvisory`                                       | Every tool of a batch failed because MCP servers are down                                                              | Names the servers                                                            | Already: one-shot advisory run-control `mcp-unavailable` (family `recovery`), no head; the system-prompt line `MCP UNAVAILABLE: <servers>.` is prompt content (a fact list written by `system-prompts.ts`), not a control                                                                                                                                                                                                          |

#### Verify, slice and todo gates

| Head                                             | Writer                                  | Fires when                                                                        | Why prose                                             | Structured form                                                                                                                                                  |
| ------------------------------------------------ | --------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `[SLICE ACCEPTANCE — <title>]` (retired head)    | `slice-acceptance.ts`                   | `workspace_verify_project` passed but the slice still lacks other required checks | Lists open acceptance lines                           | Already: advisory run-control `slice-acceptance` (`verification_follow_up`), open checks in `evidenceScope`; no arming of `verification_blocked`                 |
| `[SLICE SCOPE]` (retired head)                   | `slice-write-policy.ts`                 | Shell effects touch paths outside the active slice globs (a note, never a block)  | Names path and slice                                  | Already: advisory run-control `slice-scope` (`optimization_nudge`), globs in `evidenceScope`                                                                     |
| `[PLAN COMPLETE]` (retired head)                 | `plan-completion.ts`                    | The last slice has fresh acceptance evidence                                      | Tells the model to finish                             | Already: advisory run-control `plan-complete`, family `task_follow_up`                                                                                           |
| `[OPEN WORK]` (retired head)                     | `finalize-turn-open-work.ts`            | A final answer arrives while todos or the slice check are open                    | Three fixed sentences                                 | Already: `RecoveryMode` `open_work` is the only voice (`buildOpenWorkRecoveryMode`); no prose evidence                                                           |
| display phrase `result.todo_update_ignored`      | `todo-completion-gate.ts`               | A todo update is empty or has no usable payload                                   | Tool result of a rejected update                      | Already: the note is transcript text only (the model reads `{success, todos}`), now a catalog phrase; the stored-session reader is `looksLikePolicyBlockContent` |
| `[TASK TRACKER]`                                 | `todo-tail-reminder.ts`                 | A todo list is open at the end of a tool batch                                    | Rendered live list; changes every turn (volatility 2) | Already: one tail control (`tail:todos`), one writer (`buildTodoTailReminder`); the list is data, the head only a trait key                                      |
| `[RUN GOAL → investigate\|change]`               | `run-goal-policy.ts`                    | The model switched its run goal via `request_run_goal`                            | Acknowledgement of a model declaration                | Already: field `posture` on the `request_run_goal` result (`describeRunGoalPosture`); the head and the duplicate `advisory` / `message` are gone                 |
| `[SKILL BUILD RECOVERY REQUIRED]` (retired head) | `tool-call-post-effects-qa-evidence.ts` | A skill build script reported blocking issues                                     | Heading in front of the skill's own report            | Already: advisory run-control `skill-build-recovery` (`verification_follow_up`) carrying the skill's report as `evidenceScope`                                   |

#### Write recovery and ledgers

| Head                                                                     | Writer                                                             | Fires when                                                                              | Why prose                                 | Structured form                                                                                                                                                                                               |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `[WORKSPACE WRITE LEDGER]`                                               | `write-ledger-message.ts`, `sub-agent/sub-agent-write-tracking.ts` | After successful writes, to keep the model from rebuilding saved work                   | Derived context plus a next-step sentence | Already: one renderer `renderWriteLedger(writes, scope)` in `write-ledger-message.ts` for parent and sub-agent (no twin)                                                                                      |
| `[CHAT ARTIFACT WRITE LEDGER]`                                           | `write-ledger-message.ts`                                          | Same, for a chat (non-code) session                                                     | Twin of the above                         | Already: same renderer, scope `chat`                                                                                                                                                                          |
| `[CHAT DELIVERABLE REDIRECT]`                                            | `workspace/chat-deliverable-path-policy.ts`                        | A chat write outside `artifacts/` was redirected                                        | Names `from` / `to`                       | Already: typed `path_redirected` `{from, to, via}` on the write result, an `OutcomeNote` rendered by `outcome-renderer.ts` (like `host_upgrade`); `via` is `artifacts`, `working-folder` or `project-library` |
| `[WORKING FOLDER]` (redirect)                                            | `workspace/chat-deliverable-path-policy.ts`                        | A chat write landed in the attached working folder instead                              | Same as above                             | Already: same `path_redirected` note, `via=working-folder`                                                                                                                                                    |
| `[HARNESS SCRATCH]`                                                      | `policy/harness-owned-path-messages.ts`                            | A tool wrote inside Mokun's scratch directory                                           | Explains the area is not deliverable      | Already: `PolicyRefusal` code `scratch_write` on the allowed path-boundary verdict (`guidance`), rendered `[GUIDANCE: scratch_write]` inside the policy steer block                                           |
| `[WRITE STRUCTURE]`                                                      | `tools/workspace-write/write-structure.ts`                         | A written file has structural issues                                                    | Lists the issues of that file             | Already: one writer fed by typed `issues` (`assessToWarning`); no reader of the text                                                                                                                          |
| `[MOKUN ARTIFACT ROUTING]`                                               | `task-harness-deliverable-view.ts`                                 | A deliverable-family task starts and the artifact routing is stated                     | Per-submit context block                  | Part of the `TaskHarnessContext` render                                                                                                                                                                       |
| `[DIAGNOSTICS]`, `[DIAGNOSTICS DELTA]`                                   | `diagnostics/code-repair-session.ts`                               | An edit leaves compiler errors, or changes their count                                  | Error lines of this file                  | Already: typed `RepairReport` (`errors`, `delta`) rendered by `renderRepairReport` in `diagnostics/repair-report.ts`                                                                                          |
| `[REPAIR HINT]`, `[REPAIR STALL]`                                        | `diagnostics/code-repair-session.ts`                               | Same errors persisted, or an earlier saved version had fewer                            | Names attempts and the better version     | Already: `RepairReport.stall { attempts, best }`, same renderer; rides the write result, no `RecoveryMode`                                                                                                    |
| `[REPAIR ROLLBACK]`, `[REPAIR ROLLBACK FAILED]`, `[REPAIR ROLLBACK OFF]` | `diagnostics/code-repair-session.ts`                               | An edit that increased errors was restored, the restore failed, or rollback is disabled | State report of the restore               | Already: `RepairReport.rollback` `restored\|failed\|off`, same renderer                                                                                                                                       |

#### Exploration, budget and mode

| Head                          | Writer                                                           | Fires when                                                         | Why prose                               | Structured form                                                                                                                             |
| ----------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `[TURN EFFICIENCY: …]`        | `turn-efficiency-advisor.ts`                                     | Serial single reads                                                | Two fixed sentences of an advisory      | Already `TurnEfficiencyAdvisory`                                                                                                            |
| `[CONTEXT BUDGET — n%]`       | `context-budget-advisor.ts`                                      | The window passes a pressure threshold                             | Percentage plus guidance                | Already: `ContextBudgetNudge` carries `pct` / `budgetTokens`; `renderContextBudget` is the one writer (locale-free digits)                  |
| `[WEB COLLECTION MODE]`       | `web-collection-policy.ts`, `web-collection-redirect.ts`         | A collection task or a screenshot loop wants `web_fetch` collect   | Three fixed instructions                | Not a `RecoveryMode`: `web-collection-redirect.ts` records a `loop_recovery` with a budget, the text is fixed                               |
| `[RESEARCH MODE]`             | `phases/assemble-request-tails.ts`                               | A research answer is requested; the tail drops todo planning       | Per-submit mode line (volatility 1)     | Mode field of `TaskHarnessContext`                                                                                                          |
| `[PLAN MODE]`                 | `permissions/approval-mode.ts`                                   | The user chose plan-first approval                                 | Describes the permission mode           | Permission-mode run-control                                                                                                                 |
| `[PLAN STEPS]`                | `permissions/approval-mode.ts`                                   | A plan-mode message meets a task list with open steps              | Says which steps the card can offer     | Permission-mode run-control, once per message                                                                                               |
| `[TALK MODE]`                 | `speech/talk/talk-mode-notice.ts` (`phases/assemble-request.ts`) | The conversation's talk session is on (`AgentState.talk`)          | Describes the reply medium (read aloud) | Run control `talk-mode`, informational note, written append-only into history; the plan-mode note is the precedent. Never the system prompt |
| `[THINKING MODE: Off\|Deep]`  | `thinking-mode-config.ts`                                        | A thinking mode is set for the turn                                | Soft switch the model reads             | Provider `thinking` parameter where the provider has one                                                                                    |
| `[STRUCTURED TOOL MODE]`      | `structured-tool-mode.ts`                                        | A model that cannot call tools natively gets the envelope protocol | Defines the protocol itself             | Part of the tool surface description                                                                                                        |
| `[FILE ACQUISITION PLAYBOOK]` | `file-acquisition-playbook.ts`                                   | A request to fetch or download a file                              | Domain recipe                           | A skill; not steering                                                                                                                       |
| `[FOLDER INDEX]`              | `code-localization.ts`                                           | The folder index matched the request against workspace files       | Candidate file list                     | Data block with `paths[]` and scores                                                                                                        |
| `[PROJECT MAP GUIDANCE]`      | `project-map/project-map-guards.ts`                              | A write disagrees with the recorded project map                    | Names the disagreement                  | Advisory run-control with `mismatch`                                                                                                        |

#### Attachments, input and skills

| Head                                                         | Writer                                         | Fires when                                                                                                 | Why prose                                                                 | Structured form                                                                                                                                                                                                                                              |
| ------------------------------------------------------------ | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `[ATTACHMENT EVIDENCE]`                                      | `attachment-evidence-directive.ts`             | An attachment manifest is rendered for the submit                                                          | Heading of the manifest (rows are structured)                             | The manifest is the structured form; heading stays                                                                                                                                                                                                           |
| `[USER INPUT MID-RUN]`, `[INPUT MID-RUN]`                    | `phases/assemble-request-steer.ts`             | The user (or another session) added messages while the run was working                                     | Names count and latest item                                               | Advisory with `count` / `latest`                                                                                                                                                                                                                             |
| `[USER COMMIT]`                                              | `ipc/workspace-git-commit.ts`                  | The user committed files, or merged or discarded the chat's worktree, from the app beside the conversation | A fact for the history, not steering                                      | Stays a note: hash, subject and file count                                                                                                                                                                                                                   |
| `[MOKUN COMPOSER COMMAND]`                                   | `commands.ts`                                  | The user invoked a composer command; sentinel opens its context                                            | User evidence, not steering                                               | Stays a sentinel read back from history                                                                                                                                                                                                                      |
| `[SKILL ARGUMENTS]`                                          | `skills/skill-arguments.ts`                    | A skill is invoked with arguments                                                                          | Content: user evidence, not steering                                      | Stays a sentinel (`SKILL_ARGUMENTS_SENTINEL`, one writer `formatSkillArgumentBinding`; the run entry reads the constant)                                                                                                                                     |
| `[SKILL BUILD RECOVERY]` (gate tag), skill script path steer | `skills/skill-build-recovery.ts`, `qa-gate.ts` | A skill script reported blocking items; a failed package script printed no report                          | Skills talk to Mokun through the `--- MOKUN LLM RECOVERY ---` report (§7) | Already: the report renders as evidence lines only (`buildSkillRecoverySummary`, no head) inside the `skill-build-recovery` advisory and the gate blocker (`formatVerificationFixRequirement` writes the tag); the path hint is `renderSteerTraceFromRemedy` |
| `[SKILL OUTPUT RECOVERY]` (retired head)                     | `skills/skill-output-write-recovery.ts`        | A full HTML deliverable was written under `skill_output/tmp/`                                              | Names the output path                                                     | Already: the result declares `skill_output_recovery { path, target }`, `adaptLegacyToolOutcome` carries note `skill_output_tmp_write`, `renderModelContent` writes it                                                                                        |
| `[SKILL PROGRESSIVE DISCLOSURE]` (retired head)              | `skills/skill-progressive-disclosure.ts`       | More reference files were read than the soft cap before the deliverable                                    | Tells how to proceed                                                      | Already: `[STEER] This call ran. From here: …` from `renderSteerTraceFromRemedy`; the clamped-router pointer `[SKILL.md TRUNCATED …]` stays disclosure (§7)                                                                                                  |

#### Design

| Head                  | Writer                                                                          | Fires when                                                        | Why prose                                    | Structured form                                       |
| --------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------- |
| `[DESIGN QUICK EDIT]` | `design/design-quick-edit.ts`                                                   | The user edits a selection in the design canvas                   | Context payload of the edit                  | Structured selection block                            |
| `[DESIGN SYSTEM]`     | `context-epoch/sources/design-system.ts`, `design/design-medium-entry.ts`       | A design system appears, changes or disappears                    | Context source with precedence sentence      | Context-epoch source value; prose only for precedence |
| `[PAGE CHECK]`        | `design/design-selection-write-scope.ts`, `design/design-starter-copy-check.ts` | A page write drifts from the selection or leaves a starter copy   | Names the page and the finding               | Post-write diagnostic envelope                        |
| `[RENDER CHECK]`      | `chat-html-render-check.ts`, `design/design-system-page-assets.ts`              | A rendered page fails a viewer check or ignores the design system | Findings list; says the check does not block | Post-write diagnostic envelope with `findings[]`      |

#### Sub-agents, sessions and hooks

| Head                                  | Writer                              | Fires when                                              | Why prose                  | Structured form                                                            |
| ------------------------------------- | ----------------------------------- | ------------------------------------------------------- | -------------------------- | -------------------------------------------------------------------------- |
| `[BACKGROUND SUB-AGENT FINISHED]`     | `phases/execute-tools-subagents.ts` | A background sub-agent's report is delivered            | Heading of the report body | `subagent_batch_complete` envelope (§17)                                   |
| `[PARALLEL SESSION]`                  | `session-manifest.ts`               | Another live session works in the same checkout         | Session manifest line (§3) | Manifest field                                                             |
| `[PROJECT HOOK BLOCKED CONTINUATION]` | `tool-call-post-effects-hooks.ts`   | A `PostToolBatch` hook blocks continuation              | The hook's own reason text | Not a `RecoveryMode`: a system message with the head and the hook's reason |
| `[BEHAVIORAL BUG REPORT]`             | `behavioral-bug-policy.ts`          | The task context classifies the request as a bug report | Task-shape context block   | `TaskHarnessContext` field                                                 |

#### Context packs

Informational payloads (§3). They carry facts, not corrections.

| Head                           | Writer                                               | Content                                               |
| ------------------------------ | ---------------------------------------------------- | ----------------------------------------------------- |
| `[CURRENT DATE]`               | `context-epoch/sources/date.ts`                      | The day, with its UTC offset                          |
| `[CHAT STORAGE]`               | `context-epoch/sources/env.ts`                       | The chat project, its purpose and storage             |
| `[WORKSPACE FACTS]`            | `context-epoch/sources/env.ts`                       | The code workspace: root, git, toolchain, tree        |
| `[CHAT FOLDER]`                | `context-epoch/sources/chat-folder.ts`               | The chat's own folder and what it kept in the project |
| `[WORKING FOLDER]`             | `context-epoch/sources/folder.ts`                    | Attached, updated or detached working folder          |
| `[EMAIL DRAFTS]`               | `context-epoch/sources/email-drafts.ts`              | E-mail cards as the user edited them                  |
| `[WORKSPACE OCCUPANCY]`        | `workspace-occupancy.ts`                             | Disk fact: an existing project is present             |
| `[PROJECT CONTRACTS]`          | `loop-turn-bootstrap-layer.ts`                       | Naming drift found in the contracts scan              |
| `[WORKPLAN — HOST NORMALIZED]` | `workplan/render.ts`                                 | Rendered plan state                                   |
| `[TOOL CONTEXT]`               | `prompts/system-prompts.ts`                          | Tool inventory block of the tail                      |
| `[TURN CONTROL CONTEXT]`       | `send-composer-orchestrator.ts`                      | Several system messages collapsed into one            |
| `[CONTEXT BRIDGE TURN]`        | `context-bridge-render.ts`                           | The turn that writes the compaction bridge            |
| `[COMMIT MESSAGE — INTERNAL]`  | `ipc/workspace-git-commit.ts`                        | Utility fork that drafts a commit message             |
| `[SESSION TITLE — INTERNAL]`   | `session-request-titles.ts`, `session-title-fork.ts` | Utility fork for naming the session (§9)              |
| `[MOKUN TOOL RESULT FOLD]`     | `orchestrator/tool-result-slim.ts`                   | Provider-view header of a folded tool result          |

#### Data heads

Registered so a forged copy is defanged; none instructs the model.

| Head                                                                                                                                       | Writer                                                      | What it labels                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | ------------------------------------------------------------------- |
| `[DOC_CONTEXT]`                                                                                                                            | `document-attachment-context.ts`, `agent/history-utils.ts`  | Block carrying a user document or its identity (attachment payload) |
| `[MCP: <server>]`                                                                                                                          | `contracts/mcp-types.ts`                                    | Prefix of an MCP tool description                                   |
| `[OCR — scanned page …]`                                                                                                                   | `tools/document/formats/pdf.ts`                             | Quality label in the text of a scanned PDF page                     |
| `[USER]`                                                                                                                                   | `memory/memory-record-format.ts`                            | Source tag of a stored memory                                       |
| `[TOOL_CALLS]`                                                                                                                             | `dialect/foreign-markup.ts`                                 | Token another model family emits; the runtime only matches it       |
| `[MOKUN_TOOL_VISION:…]`                                                                                                                    | `tools/tool-result-vision.ts`                               | Image reference appended to a tool result for the next vision turn  |
| `[MOKUN_CHAT_MODE]`, `[MOKUN_CHAT_PROJECT …]`, `[MOKUN_CHAT_PROJECT_HISTORY]`, `[MOKUN_CHAT_PROJECT_MANIFEST]`, `[MOKUN_DESIGN_PROJECT …]` | `chat/chat-workspace-summary.ts`, `prepare-tools-shared.ts` | Surface sentinels the runtime reads back from history               |
| `[TOOL OUTCOME] status=…`                                                                                                                  | `airlock/outcome-renderer.ts`                               | The structured outcome envelope itself (the target form above)      |

## Enablement rules

Seven rules, each paid for by a real defect. All of them describe the same class:
the harness produced the state it then punished.

**These are enforced, not just written down:**
`agent/orchestrator/harness-rules.test.ts` fails the build when one is broken.
Rule 1 in particular enumerates the `build*RecoveryMode` exports, so a NEW
builder that advertises an unreachable exit fails on the day it is added — the
test names the missing builder in its failure message. Extend that file when you
add a rule; prose alone did not stop any of these bugs the first time.

Rule 7 is enforced by three enumerating contracts rather than one:
`policy/guard-registry.test.ts` (guard ids ↔ their users, both directions),
`tools/definitions/handlers/shell/shell-policies.test.ts` (every shell refusal
carries a marker `looksLikePolicyBlockContent` recognises) and
`orchestrator/recovery/recovery-budget-consumed.test.ts` (every `recordRecovery` call
site reads its verdict). All three read the sources, so each carries a floor
assertion — a scanner whose regex rots goes green, not red. If you add a fourth,
copy that floor.

- **A tool a `RecoveryMode` names in `exitCondition` / `suggestedTools` must
  satisfy the gate that enforces that mode.** The predicates are pure, so a
  property test over all `build*RecoveryMode` functions is cheap — one exists in
  `orchestrator/discovery-craft-policy.test.ts`. Build the exit list from
  `resolveHighRungExitTools(registryToolNames)` rather than hard-coding names.
  _(G1, G12)_
- **A guard that rejects a turn must leave the model a `tool` message for every
  call it refused.** Otherwise `history-message-sanitizer.ts` drops the assistant
  `tool_calls` message as an orphan and the guard steers against a state the
  model cannot see. `applyPolicyGuard` and `recordGuardRejectionInHistory`
  (`phases/execute-tools-repetition-guard.ts`) do it;
  copy them. _(G4, G5)_
- **A gate whose message names a tool must first check that the tool is on the
  surface.** `isHarnessCheckApplicable`, `registryToolNames.includes(...)` and
  the final-turn gates' `offeredToolNames` are the existing spellings — pick one,
  do not add another, and never demand evidence that cannot be produced. _(D4, T4)_
- **A harness stop ADDS to the model's answer; it never replaces it.** The user
  must learn that verification failed _and_ still read what was built. See
  `stopWithAnswer` (`phases/complete-turn.ts`): the canonical stop comes first and
  the model's draft is kept below it under an explicit "unverified" label.
  Corollary: any predicate that detects such a stop must not be anchored to the
  start of the text. _(D1, D5)_
- **Whoever removes context resets the counters that punish getting it back.**
  Compaction and retention tell the model to re-read, so they pay for it:
  `HistoryManager.onContextRemoved` → `LoopTurnContext.noteContextRemoved`. A new
  mechanism that shrinks the model's view wires into that callback. _(H1, G11,
  R1)_
- **A guard whose policy verdict is non-blocking must EXECUTE the call.** The
  twin of rule 2 and the more expensive half: there the model is missing the
  trace of a refusal, here a call the policy let through is removed — with no `tool` message,
  so the same sanitizer erases the same turn, except the harness had just given
  permission. `applyPolicyGuard` returns `false` for `steer`/`pass`/`nudge` and
  deliberately writes nothing; gate your `blockedIds` on that boolean, the way
  the per-call pipeline does (`if (state.guard(...)) continue;`). A batch-level
  step that ignored it turned a steer verdict into a dropped call, strictly worse
  than the block it replaced. Enforced in
  `non-blocking-verdict-guards.test.ts`. _(G17)_
- **A list two places must keep in sync belongs in a machine-checked contract,
  not in a comment — and the contract runs in BOTH directions.** The IPC patch
  plane is the only layer where audit patterns 7/8 find nothing, and the only one
  with such a contract: `contracts/agent-state-patchable-keys.json`, asserted by
  BOTH sides. Nearly every P0/P1 in this audit had the opposite shape — two lists
  with a comment between them: guard-registry ids ↔ their users, stop texts ↔ the
  predicate that recognises them, refusal markers ↔ `looksLikePolicyBlockContent`. Within one
  language the robust contract is enumerating the module's exports (see the
  Rule-1 property test in `harness-rules.test.ts`); across a language boundary,
  a file in `contracts/`.

  **Check the direction in which a missing entry hits a DEFAULT, first.** That one
  is silent; the other one merely leaves something unused. Measured: the guard
  registry was green forward (every registered id has a user) and red backward —
  three `guardId` literals with no registry row. `getGuardDefinition` resolves an
  unknown id to `tier: "steer"`, and a steer verdict makes `applyPolicyGuard`
  return `false`, so the call runs: `skill_deliverable_scope` was a deny-tier
  airlock that blocked nothing at all. Enforced in `policy/guard-registry.test.ts`
  (both directions, with named exceptions) and `shell-policies.test.ts`.
  _(B1, B3, B4, B7, D8, G20, G22, G26)_

  Corollary: **a finding can be right about the symptom and wrong about the
  mechanism.** One audit finding counted four refusal vocabularies correctly but
  named a marker predicate that structurally never sees three of them;
  implementing it would have produced a green test over a dead path. Prove
  reachability for findings that came from a measurement too, not just for the
  ones that came from reading.

## Red Flags

Treat any new change as regression-prone if it introduces:

- any raw `[SYSTEM: ...]` / `[SYSTEM WARNING: ...]` model-facing prose — pinned at
  zero by `agent/parallel-plane-inventory.test.ts`
- the same guidance family authored in more than one file
- a second parallel plane for a concern that already has an owner (extend-first — see [`AGENTS.md`](../AGENTS.md); pinned by `agent/parallel-plane-inventory.test.ts`)
- model-facing retry text persisted into durable history when ephemeral control would do
- imperative tool prescriptions layered on top of an existing `RecoveryMode`
- project-shaped file/tool recipes in generic runtime policy
- stacking `[AUTO VERIFY]` + `[REPAIR PACKET]` + `RecoveryMode` on the same done-gate turn
- deciding which control wins at _set_ time (order-dependent, and it deletes on
  behalf of a control that may itself be suppressed) instead of at serve time
- inferring a control family from its wording rather than declaring it
- wrapping an already-rendered `RecoveryMode` in an `advisory` that restates
  `requiredNextAction` / `exitCondition` — one control, one contract. Extra
  observation goes in `RunControlState.evidence`, which renders as
  `Evidence: …` after the contract, never as a second imperative
- nesting one rendered `[RECOVERY MODE: …]` inside another control's summary
  (two markers, two contradictory required actions in one message)
- reusing a recovery _kind_ whose fields describe a different incident — a chat
  continuation is not a `stream_retry`, so it does not inherit "retry with
  valid JSON" or "avoid the same malformed output shape"
- a new **answer-channel paraphrase/doctrine regex** for remanifested harness
  prose (todo-skip wordings, loader status lines, …). Remanifest defense is
  `<system-reminder>` + canary + corpus echo — see
  [Agent Loop — Control-audience plane](Agent-Loop.md#control-audience-plane-opencode-style)
- a utility inference (context bridge, loop-recovery, digest, planner) that
  hand-rolls append-turn messages instead of `buildWarmSideCall`

### Retired free-form families (do not reintroduce)

These used to ship as parallel `[SYSTEM: …]` prose beside RecoveryMode / advisories.
They now render through the structured planes — re-adding the free-form twin is a
regression:

| Old marker                                                                                           | Replacement                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `[SYSTEM: EXPLORATION LIMIT …]`                                                                      | `buildExploreRecoveryMode` → `setStructuredRunControl`                                                                                                                                                                                                               |
| `[SYSTEM: NO-MUTATE LIMIT …]`                                                                        | `buildNoMutateToolCycleRecoveryMode` (loop-cycle guard) / the explore-budget voice (`explore-budget-policy.ts`) → `setStructuredRunControl`                                                                                                                          |
| `[SYSTEM: ONE TOOL PER TURN …]`                                                                      | `observeTurnEfficiency` → `TurnEfficiencyAdvisory`                                                                                                                                                                                                                   |
| Blocking-decision retry `[SYSTEM: …]`                                                                | Final-turn gates (`final-turn-gates.ts`) → budgeted `text_only_plan` RecoveryMode (`buildTextOnlyPlanRecoveryMode`)                                                                                                                                                  |
| `[EDIT FALLBACK]` / `[ADAPTIVE MODE]` (precision-edit thrash)                                        | `buildPrecisionEditRecoveryMode` → structured run-control (`edit-recovery-policy`)                                                                                                                                                                                   |
| `[SYSTEM: Your previous … write did not complete]` (artifact/chunked write)                          | `buildArtifactWriteRecoveryMode` → `setStructuredRunControl` / write-completion plane                                                                                                                                                                                |
| Sub-agent all-failed / explore-only free-form `[SYSTEM:…]`                                           | `buildFailureRecoveryMode` / `buildExploreRecoveryMode` rendered via `buildRecoveryModeMessage` (injection stays system-message — §17 sub-agent asymmetry)                                                                                                           |
| Sub-agent malformed-JSON / narrated-implementation / empty-response `[SYSTEM:…]`                     | `buildStreamRetryRecoveryMode` / `buildTextOnlyPlanRecoveryMode` via `sub-agent-loop-guards.ts` (same system-message asymmetry)                                                                                                                                      |
| `[SYSTEM: VERIFICATION FAILED …]` / `[SYSTEM: Sub-agents completed …]` (spawn turn)                  | Tool diagnostic envelopes on the spawn result: `claimed_files_missing`, `subagent_batch_complete`, `overlapping_write` (`sub-agent-spawn-turn.ts`)                                                                                                                   |
| `[SYSTEM: STREAM WRITE-PATH ABORT]`                                                                  | `buildStreamWritePathRecoveryMode` → `setRecoveryControl`                                                                                                                                                                                                            |
| `[SYSTEM WARNING: …]` loop-cycle warn                                                                | `buildLoopWarningAdvisory` → `setStructuredRunControl` advisory (`optimization_nudge`)                                                                                                                                                                               |
| `[IMG_CONTEXT]` / resume `[ATTACHMENT ERROR] … could NOT be restored`                                | One `[ATTACHMENT_EVIDENCE]` manifest (`attachment-evidence-directive.ts`): image rows with `pixels=`, failure rows `(unavailable) … status=` from `AttachmentRegistry.readmitStored`                                                                                 |
| `[ARTIFACT PACK: …]` / `[CRAFT: …]` doctrine packs, `RESEARCH_COMPARISON_DASHBOARD_PACK` (former §1) | Craft doctrine on demand through `get_artifact_craft` (`design/artifact-craft-policy.ts`). Family derivation and its steers were removed with the deliverable word tables (`agent/presentation/renderer-owned-write-policy.ts` keeps the renderer-owned write guard) |
| Manual `http.server` / MCP-localhost-navigate refusals in `verification-pre-guards.ts` (former §2)   | `workspace_verify_project` / `workspace_browser_verify` own ephemeral verify servers; the module keeps only argument parsers                                                                                                                                         |
| Todo `in_progress` auto-complete on a visible final answer (former §16)                              | `settleTodosAtRunEnd` (`agent/store/agent-store-reducers.ts`): every run end returns `in_progress` items to pending; only the model marks an item completed                                                                                                          |

## Not exceptions

**Assistant-text keyword gates.** There are no intentional exceptions for
assistant **action** gates. Gates on assistant answer/turn text decide from
structure (snapshot views, writes, tool results, trailing punctuation, exact
tool identifiers, XML remnants); the text they read goes through
`assistant-self-intent.ts` `stripQuotedText` first. Phrase matching on
assistant text — the anti-pattern that built an unrequested deck from a
screenshot description, and decided differently per language — is retired,
first-person tables included. `assistant-self-intent.inventory.test.ts` fails
any phase under `orchestrator/phases/` that calls a `looksLike*` / `mentions*`
detector exported by the final-turn policy modules.

**Tool-result chrome.** Emitters use `withToolResultChrome` (`OK:` / `Failed:` /
`Warning:` / `Note:`) from `tool-result-outcome.ts`; control readers use
`classifyToolResultOutcome` (still recognizes legacy glyphs on restored
sessions). Do not reintroduce parallel glyph prefixes in formatters.

## Preferred Rule

When the harness notices that the model is stalling, looping, narrating instead of acting, or getting misled by prior retries:

1. extend an existing shared plane if one fits
2. otherwise add a new typed mechanism once
3. keep user-facing summaries separate from model-facing control
4. delete superseded prose paths instead of leaving parallel systems alive

## Audit Note

**Structured (not exceptions):**

- stream-turn retries and empty-response repair
- final-turn narrated-plan recovery
- provider retry / compaction recovery
- write / precision-edit recovery
- post-effect failure recovery
- QA / verification / open-work follow-up — done-gate failures use one `verification_blocked` RecoveryMode + compact evidence; repair-packet JSON is internal, not a second command layer
- optimization nudges (`observeTurnEfficiency`, `turn-efficiency-advisor.ts`) — outcome window: unique read subjects ≤1 (or unknown) → stagnant limit; expanding subjects → later limit
- tool class vocabulary — one plane (`orchestrator/tool-progress-classes.ts`) for read-only / momentum-productive (no parallel Sets)
- recovery `evidenceScope` — builder defaults from the `RECOVERY_EVIDENCE_SCOPE` catalog; unbounded lists via `dynamicEvidenceScope`; catalog membership enforced in `harness-rules.test.ts`
- verify-first control is `verify_before_edit` (there is no `inspect_before_edit`)

**Still intentional free-form (§§3–15, 17–19):** session/context packs, user-facing stop summaries, unregistered-marker → note default, remanifest backstop (tagged blocks, canary, corpus echo), imported-skill vocabulary/disclosure, post-turn consolidator utility fork, greenfield bootstrap steering, remaining prefix switches, the request-time image drop notice, the sub-agent tool latch and agent catalog, user-hook feedback to sub-agents, the sub-agent guard asymmetry, and (§19) the fixed-language text the harness reads on purpose.

Treat this document as a narrow exception ledger, not a license to add more prose. When a reusable recovery class reappears as `[SYSTEM:…]`, delete the twin and route through RecoveryMode / advisories.
