# Verification Harness

Mokun does not rely on the model to _decide_ when a task is done. A layered **verification harness** runs static checks, compile and test checks, runtime smoke tests, behavioral browser assertions, supply-chain guardrails, and regression replay — automatically after writes and again when the agent tries to finish.

This matters most for **local LLMs**, which often pass syntax checks but ship broken wiring, unwired assets, or wrong npm installs.

The doctrine is **proportional and fact-based**: verification depth scales with the size and risk of the change, and only _fact_ checks (the tree does not compile, tests this run broke, a failing smoke run) can hold Done. Heuristic scans report; they never block an answer.

---

## How it fits together

```mermaid
flowchart TD
  subgraph session [Submit start]
    FA[File acquisition playbook]
  end

  subgraph writes [After file writes]
    PD[Post-edit diagnostics]
    PW[Auto-verify post_write]
    M2[Auto-verify milestones 2 and 5]
  end

  subgraph finish [Done attempt]
    SY[Structural yield: open todos / slices]
    DC[Done checks: compile + affected tests]
    FT[Final auto-verify tier: major changes]
  end

  session --> writes
  writes --> finish
  SY --> DC
  SY --> FT
```

| Layer                     | When it runs                                      | What it does                                                                                                  |
| ------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **Shell guardrails**      | Every `shell_exec` / `shell_start`                | Only the opt-in `npmIgnoreScripts` rule (see below); the OS sandbox is the boundary                           |
| **Post-edit diagnostics** | Every successful write                            | File-local syntax/type errors appended to the tool result ([Guardrails](Guardrails.md#post-edit-diagnostics)) |
| **Auto-verify**           | After every write batch, at 2 and 5 changed files | Mokun runs applicable checks in-process (`[AUTO VERIFY — …]`)                                                 |
| **Agent tools**           | When the model calls them                         | `workspace_verify_project`, `workspace_browser_verify` with structured JSON results                           |
| **Structural yield**      | Done attempt (code mode)                          | Open todos / unfinished slices get one reminder, then the answer ships with a "still open" note               |
| **Done checks**           | Done attempt, `trivial` / `standard` changes      | Project compile floor + affected tests; only failures this run caused hold Done                               |
| **Final tier**            | Done attempt, `standard` / `major` changes        | Auto-verify of the outstanding plan; only fact checks hold Done                                               |

---

## Verification tools

In code mode the model sees two verification tools; the individual scans are internal checks behind them (and behind auto-verify). The legacy scan tool names stay executable but are not on the code tool surface.

| Tool                       | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `workspace_verify_project` | Deterministic project verify with the tools the project has: typecheck, eslint, Python lint (ruff), Node syntax, dependency audit, package tests — plus optional static QA `checks`. A check whose tool is not installed is skipped, never installed                                                                                                                                                                                                                                                                   |
| `workspace_browser_verify` | Built-in Playwright: verify vs inspect modes, clicks/fill/keyboard, `evaluate` / `seed_evaluate` / `post_click_evaluate`, screenshot (auto-vision), optional a11y snapshot, `device` (`phone` 390px touch / `tablet` 820px / `desktop` 1280px — the Design preview presets, `design/design-devices.ts`), `storage_state` — blank profile by default; `"session"` opts in to this conversation's browser-pane state for localhost pages; a non-local page asks the user per call and then shares only that site's state |

`workspace_verify_project` arguments: `paths?`, `profile?: default | full` (`default` = project checks, `full` = project checks plus every applicable static QA check; a call still sending the retired `static` is read as `full` by the airlock, `TOOL_RETIRED_VALUES`), `checks?` from:

| `checks` entry      | Internal check                      | What it finds                                                                                               |
| ------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `consistency`       | `workspace_consistency_check`       | Import/export drift, naming inconsistencies across changed code files                                       |
| `contract`          | `workspace_contract_check`          | Contract drift between changed modules                                                                      |
| `integration`       | `workspace_integration_check`       | Vanilla HTML + multi-script wiring: IIFE exports vs `Foo.bar()` calls, missing `init`/`register` boot calls |
| `asset_integration` | `workspace_asset_integration_check` | Downloaded assets actually wired (`drawImage`, `new Image`, CSS `url()`) — not placeholders                 |
| `web_smoke`         | `workspace_web_smoke`               | Integration + `node --check` + one-shot HTTP server smoke                                                   |
| `quality`           | `workspace_quality_scan`            | God files, duplicated logic, repeated literals, security smells                                             |
| `perf`              | `workspace_perf_scan`               | Canvas/rAF/WebGL perf smells                                                                                |
| `package_security`  | `workspace_package_security_check`  | Lockfile presence, suspicious lifecycle scripts, typosquat hints, lifecycle-script diff                     |

It runs in discovered project roots, including nested package manifests and Xcode projects, and does not bootstrap development tooling. A run with no executed checks, unavailable applicable build tools, or project roots beyond the bounded discovery limit returns `partial: true` and `success: false`; inspect the skipped checks before treating verification as complete.

---

## Auto-verify milestones

Mokun runs checks **for the agent** (no tool call needed) and adds a history notice:

```
[AUTO VERIFY — post_write] Mokun ran verification in-process (no tool call needed).
```

Milestones (`AutoVerifyMilestone`): `post_write` | `2` | `5` | `final`. Each check runs only when it applies to the change shape (e.g. consistency/contract need ≥ 2 changed code files, integration checks need vanilla web files, package security needs a manifest change) and only when no fresh passing evidence already covers the same files.

| Milestone      | Trigger                                       | Checks (when applicable)                                                              |
| -------------- | --------------------------------------------- | ------------------------------------------------------------------------------------- |
| **post_write** | Every write batch (code mode)                 | Static checks, web smoke; behavioral verify as "eyes" after HTML writes               |
| **2**          | 2nd distinct file changed this session        | Static checks, web smoke, whole-project compile (`stack_runnable_preflight`)          |
| **5**          | 5th distinct file changed                     | Static checks, web smoke, behavioral verify, quality scan, `workspace_verify_project` |
| **final**      | Done attempt on a `standard` / `major` change | Outstanding plan, tier-filtered; perf scan and regression ledger run only here        |

On failure the agent is told to fix the cited issues — not to re-run checks that already passed.

Implementation: `packages/runtime/src/agent/harness-auto-verify.ts`, `agent/harness-check-plan.ts`, `agent/verification-router.ts`, post-write hook `agent/orchestrator/tool-call-post-effects-write-verify.ts`

---

## Behavioral verify recipes

For vanilla web projects, auto-verify uses **thin structural recipes** only. Genre checks (canvas pixel content, keyboard physics, game state) are **not** auto-injected — the model or `.mokun/regressions.json` must supply those explicitly via `workspace_browser_verify`.

| Recipe             | Sniff signal (HTML structure)     | Assertions                                             |
| ------------------ | --------------------------------- | ------------------------------------------------------ |
| `form_interactive` | `<form>`, submit controls         | Form control present; submit click                     |
| `spa_shell`        | `#root` / `#app` / `createRoot`   | Mount node + body rendered                             |
| `dom_interactive`  | `<button>` / role=button / `.btn` | Visible text; primary click; page still rendered after |
| `static_page`      | Default fallback                  | Visible text, scripts loaded                           |

Recipes run as internal `behavioral_verify` after HTML writes. Their results are **reported, never enforced**; the evidence ladder (`behavioral-verify-ladder.ts`) decides when browser evidence counts as satisfied. Explicit `workspace_browser_verify` calls with clicks + evaluate also record evidence.

Repeated verify runs without progress install the `verify_thrash` RecoveryMode. For empty initial states use `seed_evaluate`, or put content asserts in `post_click_evaluate`.

Implementation: `packages/runtime/src/agent/behavioral-verify-recipes.ts`, `behavioral-verify-ladder.ts`, `behavioral-bug-policy.ts`

---

## Evidence, proportionality, and Done

Harness 2.0 separates three concepts: a **Requirement** says what must be true, a **CheckSpec** says how to test it, and an **EvidenceRecord** captures one execution. Evidence is keyed on subject hashes, check arguments, and task epoch, so a pass is reused only while the files it covered are unchanged. A check having merely run never counts as success; an infrastructure skip (e.g. no browser) is not a product failure.

### Evidence tiers

Each Done attempt derives an evidence tier from the session's change (`resolveEvidenceRequirementTier` in `agent/harness-check-plan.ts`). Tiers are model-independent — the serving class changes who runs checks, not what proof is required.

| Tier       | When                                                                                                 |
| ---------- | ---------------------------------------------------------------------------------------------------- |
| `major`    | Greenfield build, active slice plan, quality pass requested, package manifest changed, or ≥ 12 files |
| `trivial`  | One file, ≤ 20 lines changed                                                                         |
| `standard` | Any other change                                                                                     |
| `none`     | No files changed                                                                                     |

### Done path (code mode)

`finalQaGateMode` defaults to `"proportional"` (`"off"` — prompt eval, transcript replay — skips the Done checks and the final tier).

1. **Structural yield** — open work todos or unfinished slices get **one** reminder; after that the answer is delivered with a "still open" note. Done is never a `blocked` stop on bookkeeping.
2. **Done checks** (`trivial` / `standard`, `phases/finalize-turn-done-checks.ts`):
   - **Project compile floor** — the stack's whole-project check (`tsc --noEmit`, `cargo check`, `go vet`, …) when a code file changed and a manifest exists.
   - **Affected tests** — `vitest related`, `jest --findRelatedTests`, matching pytest files, touched Go packages; else the project's full test command, but only while it finishes within 90 s.
   - Passes are recorded as evidence, so an unchanged tree never re-runs. Each failing check gets up to 3 repair attempts; exhaustion is a harness stop that keeps the answer. Anything that cannot run fails open.
3. **Final tier** (`standard` / `major`, `phases/finalize-turn-qa-gate.ts`) — `buildOutstandingVerificationPlan()` lists the checks the harness can still run; final auto-verify executes them, filtered by tier (`workspace_verify_project` and the perf scan only for `major`).

### What holds Done

Only **fact checks** hold Done (`checkBlocksDone` in `agent/harness-check-plan.ts`): integration, runnable preflight (compile), web smoke, project verify, package security, regression ledger — plus the Done-check compile floor and affected tests. A blocking failure gets a bounded, outcome-aware repair nudge (refunded on progress); when the budget is spent the run ends as a `blocked` soft-stop that states the verification status and keeps the model's answer.

Contract, consistency, asset integration, quality and perf scans, the standalone-HTML policy, and harness-authored behavioral asserts are **reported, never enforced**.

### Only this run's failures

A project that was already red is reported, not held hostage. When the compile floor, affected tests, runnable preflight, or project verify fail at Done, Mokun rebuilds the tree as it stood before the submit — a git worktree mirroring the current state with this submit's checkpoint pre-images written back (`checkpoints/checkpoint-materialize.ts`) — and runs the same check there once. Only failure lines absent from that baseline hold Done. Without a baseline (no git, no checkpoint run), only failures that name a changed file count; a failure naming none fails open. There is no cost when checks are green.

Implementation: `packages/runtime/src/agent/orchestrator/phases/done-check-baseline.ts`, `finalize-turn-done-checks.ts`, `finalize-turn-qa-gate.ts`, `packages/runtime/src/agent/qa-gate.ts`

---

## Slice plans & machine-checkable acceptance

The harness does not author slice plans. The model can create and change them through the `workplan` tool (`replan`, `insert_slice`, `set_active`):

- Each slice has optional `allowed_patterns` (path hints), `acceptance_checks` (human-readable), and `required_harness_checks` (machine-checkable)
- Writes outside the active slice's patterns are noted in a slice-scope advisory, not blocked
- A slice advances when fresh passing evidence covers its required harness checks (from auto-verify or from verification tools the model calls)

An active slice plan raises the change to the `major` evidence tier.

Implementation: `packages/runtime/src/agent/slice-orchestrator.ts`, `agent/slice-acceptance.ts`, `agent/orchestrator/slice-advance.ts`, `agent/workplan/`

---

## Regression ledger

Persist checks that must keep passing across sessions:

**`.mokun/regressions.json`**

```json
{
  "version": 1,
  "entries": [
    {
      "id": "app-boots",
      "label": "Canvas app renders",
      "check": "browser_evaluate",
      "expression": "document.querySelector('canvas') !== null",
      "addedAt": "2026-06-16"
    },
    {
      "id": "js-wiring",
      "label": "Integration check clean",
      "check": "integration",
      "paths": ["index.html", "js/"]
    }
  ]
}
```

| `check` kind          | Behavior                                                                                                                          |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `browser_evaluate`    | Runs `workspace_browser_verify` with the `expression` (no console errors allowed)                                                 |
| `browser_interaction` | Runs `workspace_browser_verify` with `htmlPath?`, `evaluate`, `clicks`, `keyboard`, `postInteractionEvaluate`, `waitAfterLoadMs?` |
| `integration`         | Runs `workspace_integration_check` on `paths`                                                                                     |

Replayed at final auto-verify (`standard` / `major` changes with at least one changed file). A failing entry holds Done; an entry with any other `check` kind or missing fields is reported as `SKIP` and never blocks. There is deliberately no shell kind — a repo file must not run commands outside the sandbox and permission flow.

Implementation: `packages/runtime/src/agent/regression-ledger.ts`

---

## File acquisition playbook

When the user message or open todos mention downloads, archives, fonts, datasets, or asset packs, Mokun adds a **`[FILE ACQUISITION PLAYBOOK]`** block to the submit context (lexical fast path plus a multilingual semantic refinement), until the asset/integration checks have passed:

1. Find an official URL (`web_search` / `web_fetch`)
2. `download_file` into the project
3. Verify size / not an HTML error page
4. Extract archives (`unzip`, `tar`)
5. Wire into code (imports, `drawImage`, CSS `url()`, etc.)
6. Run `workspace_verify_project` with `checks: ["asset_integration", "integration"]`

Broad by design — works for game assets, fonts, CSV datasets, WASM binaries, icon packs, etc.

Implementation: `packages/runtime/src/agent/file-acquisition-playbook.ts`

---

## Supply-chain & shell guardrails

### Greenfield stack bootstrap

`workspace_bootstrap_stack` is an **opt-in catalog**, never a mandate: an unbootstrapped greenfield run may call it as a fast path, or write its own manifests and run the toolchain install — both establish the scaffold, and no call-time guard intercepts a manifest write or a shell scaffold command. The tool is in **`TOOL_EFFECTS`** as a file writer, so a scaffold counts as a workspace mutation. The `greenfield_bootstrap` RecoveryMode resolves once the scaffold is established by either path. The model names the stack id; without one the tool answers with the catalog and scaffolds nothing. Curated pins live in `tools/stack-bootstrap/node-manifest.ts`.

### `npmIgnoreScripts` mode (opt-in)

Setting `npmIgnoreScripts: true` in project settings (or env `MOKUN_NPM_IGNORE_SCRIPTS=1`) requires `--ignore-scripts` on `npm` / `pnpm` / `yarn` / `bun` `ci` / `install` / `add` commands (decided on the parsed command word and verb in `shell-policies.ts`). Safer against lifecycle-script supply-chain attacks (e.g. Shai-Hulud family).

```json
// .mokun/settings.json
{
  "npmIgnoreScripts": true
}
```

### Package security check

The `package_security` check (auto-run when a manifest changes) scans `package.json`, direct `node_modules` lifecycle scripts, and diffs against the lifecycle record in Mokun's project state (`<config dir>/projects/<id>/npm-lifecycle-baseline.json`, first taken on a run with `node_modules`; a record left in `.mokun/` by an older build is moved there once). A difference is reported once, then recorded. Its failure holds Done.

Implementation: `packages/runtime/src/tools/definitions/handlers/shell/shell-policies.ts`, `workspace-package-security-check.ts`, `npm-lifecycle-baseline.ts`

---

## Context budget advisor

When estimated prompt tokens cross **60% / 75% / 85%** of the effective budget, Mokun adds escalating guidance (each tier once):

```
[CONTEXT BUDGET — 78% of ~N tokens] Prefer targeted reads/edits on changed files only…
```

Helps local models avoid re-reading the whole tree when context is nearly full.

Implementation: `packages/runtime/src/agent/context-budget-advisor.ts`

---

## Workspace artifacts

| Path                         | Purpose                                                |
| ---------------------------- | ------------------------------------------------------ |
| `.mokun/regressions.json`    | Saved regression checks                                |
| `.mokun/settings.json`       | Project settings (`npmIgnoreScripts`, …)               |
| `.mokun/search-cache/*.json` | Web search cache (read by the asset integration check) |

---

## For local LLM users

1. **Trust auto-verify, not the model's "done" claim** — read the `[AUTO VERIFY]` notices and any "still open" note on the answer.
2. **Seed regressions** after you fix a bug once — prevents the same breakage next session.
3. **Use `workspace_browser_verify`** with `evaluate` for gameplay/UI assertions, not just "page loads".
4. Enable `npmIgnoreScripts` when installing from unfamiliar packages.
5. **Watch context budget nudges** — start a new session if compaction isn't enough.

See also: [Local-LLM Optimizations](Local-LLM-Optimizations.md), [Agent Loop](Agent-Loop.md), [Guardrails](Guardrails.md#supply-chain-guardrails)
