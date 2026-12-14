# AGENTS.md — Contributing to Mokun

This guide is for humans and coding agents working in the Mokun monorepo. Follow it to keep the codebase scalable as features grow.

## Read before editing

Nested files are subordinate to this one and load when you touch that subtree (Mokun admits the nearest one); other agent tools do not, so read the matching file before editing:

- `packages/runtime/src/agent/orchestrator/**`, prompt construction, history / compaction, provider wire → `packages/runtime/src/agent/orchestrator/AGENTS.md` (KV/prefix-cache + local-model rules)
- the loop spine, guards, recovery, run controls, final-turn gates → `packages/runtime/src/agent/orchestrator/phases/AGENTS.md` (loop stages, text detectors, multimodal)
- agent tools, scans / verifiers, tool arguments → `packages/runtime/src/tools/AGENTS.md`
- a similarity threshold, contrastive view or calibration pack → `packages/runtime/src/embeddings/AGENTS.md`
- IPC routes / payloads, the chat presentation plane, SQLite schemas, debugging a chat → `packages/runtime/AGENTS.md`
- Swift GUI, bundling / installing the macOS app → `packages/swift-gui/AGENTS.md`
- any visible UI in a client (Swift, iOS, Tauri: labels, subtitles, empty states, tooltips, dialogs) → `docs/GUI-Design-Rules.md`, above all P1/P2 and C7 *Say it once*: no empty value beside its own button, no subtitle restating its heading, no fact shown twice on a screen
- any UI translation (String Catalogs, Tauri sections, runtime display catalog) → `docs/Localization.md` + the language's `contracts/l10n-glossary/<locale>.json`
- "which module owns this?" → `docs/Code-Map.md` (Where to look)

## Design for scale — mechanisms, not patches

Mokun's hardest bugs are **classes, not instances**. The default failure mode of an agent harness is accretion: every new symptom earns its own guard, boolean, or regex, and before long the loop is thousands of lines of special cases that all have to stay in sync. That is patching with momentum — not design. Read this before "just fixing" anything.

Before you write a fix, ask: **is this one incident, or one instance of a class?** If a bug of the same *shape* has bitten before under a different name, do not add another branch — build or extend the **mechanism** that makes the whole class impossible.

- **The code is the source of truth.** Trackers under `docs/tracker/` record intent and history, and they are not always kept current. When a tracker (or a comment, or this file) disagrees with what the code does, trust the code, then fix the document — never bend code to match a stale tracker claim, and never treat a tracker `[x]` as evidence. Verify with `grep`, CodeGraph (`codegraph node|callers|impact <Symbol>`), and tests.
- **Extend-first — look up the plane before minting one.** Before adding a new `*-policy.ts`, guard family, recovery voice, JSON/repair helper, label table, or utility LLM path, search `docs/Code-Map.md` (*Where to look*), neighboring `agent/<concern>/` / `tools/` modules, and `docs/tracker/` for prior intent. If an owner already exists for that *class* of concern, **extend it**. A second parallel mechanism for the same job is a regression, even when the new code is “cleaner.” Named twins that must never exist: an intervention plane beside `guard-registry`; a second task shape beside `TaskHarnessContext`; `intent-policy.ts` beside contrastive-match; `product-policy.ts` beside stack-selection / project-map / mode-reminder; `tail-policy.ts` beside `session-manifest.ts` / `run-controls.ts`; `kv-policy.ts` beside `history-prefix-guard.ts` / `prefix-reuse.ts`.
- **Name the owner you checked.** A change that adds a field to `LoopTurnContext` or `OrchestratorHost`, a new `*-policy.ts`, or a new guard / recovery voice states in its commit body which existing owner it checked and why that owner could not be extended.
- **The canonical example — Harness 2.0.** Hollow docx tables, slice-plan prose, and role poisoning were three incidents; the patch instinct is three handlers. The fix was one **airlock/fidelity plane** — no tool may silently narrow its input, enforced in one place — which also retired future incidents of that shape.
- **A plane owns a concern end-to-end.** New tools inherit fidelity, policy, evidence, and workplan behavior for free. Adding the same *kind* of check to the Nth tool is the signal to lift it into the plane (`agent/airlock/`, `agent/policy/`, `agent/evidence/`, `agent/workplan/`).
- **Subtraction is the tell of real design.** A redesign that only *adds* is a patch with ambition. If the new path is better, the old path must die — behind a CI-diff soak when the risk is real (`agent/evidence/diff-recorder.ts`), but it must die.
- **Cleanup commits are net-negative in lines; a split may add signatures, never logic.** Removing comments, copies or dead code deletes more than it adds. Splitting a long function or module may add the lines its named parts cost (signatures, parameter types, imports, one doc line each), but no new branch, state or behavior. A refactor that adds logic is a redesign and needs the same justification.
- **General, never project-specific.** A mechanism teaches a *skill* (find the root cause, don't narrow input, gate done on evidence). It must never encode one project's bug. If a `runtime` file names a specific project, library, or error string as **logic** (not an illustrative comment), it's a hotfix in disguise — grep for it and lift it out.
- **Structured harness control by default.** Harness-side steering flows through `RecoveryMode`, run-controls, and diagnostic envelopes — not fresh free-form `[SYSTEM: …]` prose. Free-form guidance is allowed only for exceptions documented in `docs/Harness-Intentional-Exceptions.md`; when one repeats, lift it into a shared plane.
- **Default is act; interrupt on evidence.** Safety, sandbox, secrets, permissions, and airlock fidelity fail **closed**. Slice invention, reproduce-before-edit, quality Done-deny, yield-to-user, and bootstrap-forcing fail **open** unless that *class* is true this submit (existing tree + “polish this” is not greenfield; “fix and enhance” is not a bug report). A heuristic interception that runs out of budget accepts the turn; it never blocks the run.
- **Strictness adapts in one place.** `ModelRuntimeProfile` + serving class from the live provider URL, resolved through `harness-strictness.ts` — never `if (model.includes("gpt"))`. Serving class sizes **grammar / contracts / scaffold tier / steering verbosity**, not the code schema set and not the job. `actClass` must not withhold tools or invent slices. Occupancy (`empty` / `sparse` / `existing`) is a disk fact: it may suppress invented obligations on an existing tree; it must not shrink the tool surface. Run snapshot owner: `TaskHarnessContext` in `greenfield-task-detection.ts` — consumers read it; they do not re-classify raw user text.
- **The harness does not choose the product.** The user states a brief, the model interprets it (stack, layout, files). Occupancy/map/prompt may record disk facts and offer tools; they must not seed a stack, plan `index.html`, or inject a vanilla-web manual on an empty folder. `workplan` / `project_map` tool cards stay stack-free; `workspace_bootstrap_stack` is an **opt-in catalog**, never a mandate to skip hand-written manifests. Extend `stack-selection` / `project-map-bootstrap` / `mode-reminder` / `workplan-tools.ts`.
- **One harness for every language — no natural-language word tables.** Not as owner, not as an EN/DE fast path, on user text and on model text alike: a table that only speeds up German and English already makes Mokun behave differently per language. Decisions come from (1) **structure** — disk occupancy, pasted failure output, tool calls and results, todo / workplan state, `pendingUserInput`, trailing punctuation; (2) **model declaration** — `request_run_goal`, workplan fields, spec fields such as dashboard `tones`; (3) the **contrastive overlay** (`embeddings/contrastive-match.ts` → `task-harness-semantic.ts`, `task-harness-deliverable-view.ts`) for commit/verify and routing views (`until_done` / `ask` / `bug_report`, research / deliverable family) — a hint, not a job classifier, calibrated per view, floor in Latin-equivalent length, promotion only on a clear lead. Language-free tokens stay fine: paths, URLs, identifiers, tool names, numbers, units, punctuation, slash commands. Text handling goes through the primitives in `utils/text-segmentation.ts` (ICU words, sentences, grapheme-safe cuts, Latin-equivalent length) and `utils/text-utils.ts` `numericCore` — never `\w`, `.length` budgets or `[.!?]` on human text. Chat tool activation has no intent owner at all: the chat builtin surface is fixed.

Concretely: a new `if` in `orchestrator.ts` or the Nth boolean in `qa-gate.ts` for "one more case" is a smell. When a fix would take three special cases, design the mechanism that makes all three unnecessary; when that "design" would be a second plane beside an existing owner, merge instead.

## Repository layout

| Package | Role |
|---------|------|
| `packages/runtime` | Agent loop, tools, IPC, memory, provider gateways — **core backend** |
| `packages/cli` | GUI server, CLI entry points, bundles runtime for distribution |
| `packages/core` | Shared config, paths, utilities |
| `packages/MokunGUIKit` | Shared pure Swift presentation helpers (collapse / diff-stats) for Mac + Companion |
| `packages/swift-gui` | macOS Tahoe 26+ SwiftUI client (Observation / ViewModels; talks to runtime via IPC) |
| `packages/ios-gui` | iOS 26 Companion app (iPhone) — remote client for a Mac running the runtime; see its `README.md` |
| `apps/tauri-gui` | Tauri desktop client for Linux/Windows — React SPA (`src/`) + thin Rust shell (`src-tauri/`) over the same runtime IPC. Its own `PROJECT_MAP.md` / `CONTRACTS.md` are subordinate to this file |
| `apps/browser-extension` | Chrome / Edge / Brave extension (Manifest V3, fork of Playwright's extension) that lets the `browser` tool drive the user's own tabs (`engine: "chrome"`) over a loopback relay in the runtime. Its `design.md` is the protocol spec; store texts and assets in `store/` |

npm workspaces (root `package.json`): `packages/core`, `packages/runtime`, `packages/cli`, `apps/tauri-gui`, `apps/browser-extension`. The Swift/iOS projects build with Xcode. Node: development (`devEngines`), CI (`.nvmrc`) and the app (`scripts/bundle-dep-pin.json`) run one exact Node release, moved together by `node scripts/update-node-pin.mjs v<version>`; `engines` keeps the floor at 22.

**Rule of thumb:** business logic lives in `runtime`. `cli` wires dependencies and hosts HTTP/WS for the GUIs. Every client (Swift, iOS, Tauri React + Rust) is presentation + API client only — Rust owns native lifecycle, credentials and transport, never agent decisions.

## Module boundaries

### Keep files small

- Target **≤ 400 lines** per module; treat **650+ lines** as a refactor trigger (the quality scan flags these as god files).
- The same holds per **function**: target **≤ 80 lines**, treat **150+** as a refactor trigger. Splitting a file does not count when the long function moves over intact — extract named functions with explicit parameters, not more closures over a shared context or another field on a host interface.
- When a file grows, extract by **domain**, not by arbitrary chunk size:
  - Tools → `packages/runtime/src/tools/definitions/handlers/<domain>-tool-handlers.ts`
  - Agent policy → `packages/runtime/src/agent/<concern>.ts` (e.g. `qa-gate.ts`, `session-restore.ts`)
  - Scans → standalone modules + shared utils

### Shared utilities (DRY)

Before adding git/file-discovery logic, check:

- `packages/runtime/src/tools/workspace-scan-utils.ts` — `gitChangedFiles`, `findWorkspaceFiles`, `resolveCandidateScanPaths`, path normalization
- `packages/runtime/src/agent/session-restore.ts` — session message/todo restoration (used by IPC + CLI)
- `packages/runtime/src/utils/unknown-error.ts` (`unknownErrorMessage`, `noteSuppressedError`), `utils/unknown-record.ts` (`isRecord` / `asRecord` / `asRecordOrEmpty`) and `utils/text-utils.ts` (`truncate` with optional suffix, `truncateTrimmed`); Tauri `apps/tauri-gui/src/domain/is-record.ts` (`isRecord` / `asRecord`) + `domain/unknown-error.ts` — `type-hygiene.inventory.test.ts` catches local copies by shape, whatever their name

Do **not** copy-paste these helpers into new files.

### Import rules

| From | Import style |
|------|----------------|
| Inside `packages/runtime` | **Relative** paths (`../agent/foo.js`). Never `@mokun/runtime` from within runtime — it creates circular barrel dependencies. (All internal barrel imports have been removed.) |
| `packages/cli`, external consumers | `@mokun/runtime` public exports from `packages/runtime/src/index.ts` |
| `packages/swift-gui` | Swift only; bundled JS comes from `scripts/bundle-runtime.sh` |

When adding something used by CLI **and** runtime internals, implement in `runtime`, export from `index.ts`, import via `@mokun/runtime` in CLI.

## Adding a feature — checklist

The step lists live next to the code they govern:

- New agent tool (definition, handler, dispatch, effects + risk, surfaces, presentation) and new scan / verifier → `packages/runtime/src/tools/AGENTS.md`
- Orchestrator / agent-loop behavior → `packages/runtime/src/agent/orchestrator/phases/AGENTS.md`
- IPC / GUI API and the chat presentation plane → `packages/runtime/AGENTS.md`
- Swift GUI feature → `packages/swift-gui/AGENTS.md`

## Code quality conventions

Mokun enforces quality for **user projects** via `workspace_verify_project` (the code-mode frontdoor; the individual scans such as `workspace_quality_scan` run behind it and in auto-verify). Apply the same standards here:

- **Minimize diff scope** — one concern per change.
- **Match existing style** — naming, error handling, test patterns in neighboring files.
- **No over-abstraction** — extract when duplication appears twice+, not preemptively.
- **Comments** — only the *why* that is true today: a non-obvious business rule, invariant or constraint. History stays out of the source — no dates, incident or finding ids (`n15`, `R7`, upstream issue numbers), tracker sections or phase names, no "used to / retired / shipped" narration; that belongs in the commit body. The one exception is a calibrated constant, which keeps its measured distribution (see *Calibrating thresholds* in `packages/runtime/src/embeddings/AGENTS.md`). Say a thing once — never paste the same explanation at two sites.
- **Vocabulary** — house terms (plane, airlock, voice, latch, bridge, …) are defined in `docs/Glossary.md`. New identifiers use a glossary term or a plain domain word; a new coinage needs a glossary entry in the same change.
- **Tests** — required for pure functions and policy modules; skip trivial getters. A test calls the real code with realistic inputs and asserts on its output. Reading source files is reserved for structural rules (imports, boundaries, one owner per helper), matched on the TypeScript AST rather than on names a rename evades — never to assert that a comment or a sentence exists in the source.
- **Fixtures use invented data, never real chats.** Test fixtures, replay traces, `#Preview` samples, calibration packs and docs examples are built from made-up content: fictional names, paths, e-mail addresses, documents and conversations. Never copy from stored sessions, traces, runtime logs, the memory DB, uploads or a user's own files — not even "anonymized" excerpts. Reproduce the *shape* of a bug (message order, tool-call structure, sizes, scripts) with fabricated text. Personal data that reaches git stays in its history. A ratchet scans every tracked file for e-mail addresses off placeholder domains, home folders of non-placeholder users and checksum-valid IBANs; fix a finding by inventing the value, never by widening its lists. It cannot see names, companies or prose — those stay your job.
- **Temp dirs in tests** — only `makeTempDir` / `makeTempDirSync` from `@mokun/core/test-support` (never `mkdtemp`): the root setup file removes each dir when its test (or, for `beforeAll`/module scope, its file) finishes, and the global setup runs the whole suite under a per-run `TMPDIR` it deletes at teardown.

### Permanent quality ratchets (this monorepo)

Do not mint a parallel quality plane. Extend these owners:

| Gate | Owner |
|------|--------|
| Package/CLI/Swift boundaries | `package-boundary.inventory.test.ts`, `cli-runtime-import.inventory.test.ts`, `swift-client-boundary.inventory.test.ts` |
| ≥650 handwritten growth | `structural-debt.inventory.test.ts` + dated `GOD_FILE_WAIVERS` |
| Productive `any` / catch hygiene | `type-hygiene.inventory.test.ts`, `error-observability.inventory.test.ts` (no empty catch in runtime/cli — continue past an error only via `noteSuppressedError(site, error, "probe" | "best-effort")` in `utils/unknown-error.ts`; no inline `e instanceof Error ? e.message : String(e)` — `unknownErrorMessage`) |
| KV prefix on the wire | `agent/orchestrator/request-prefix-stability.inventory.test.ts`, `agent/orchestrator/prefix-reuse.test.ts` |
| Brands / surfaces / planes | `agent/orchestrator/phases/outcome-brand.test.ts` (`CompletedTurn` only via `completeTurn`), `agent/intervention-surface.inventory.test.ts` (guard ids + RecoveryMode kinds), `agent/orchestrator/phases/finalize-turn-qa-gate.test.ts` (only fact checks hold Done), `agent/assistant-self-intent.inventory.test.ts`, `agent/chat-wire-vocabulary.inventory.test.ts`, `agent/serving-class-remainder.inventory.test.ts`, `agent/policy/guard-registry.test.ts`, `tools/builtin-dispatch.inventory.test.ts`, `tools/tool-effects.test.ts` |
| Type-aware promise rules | `npm run lint:type-aware:ratchet` |
| Critical coverage no-regression | `npm run test:coverage:ratchet` |
| One release version in every manifest, lockfile, crate and Xcode project | `scripts/release/version.inventory.test.mjs` (change it only with `node scripts/release/version.mjs set …`) |
| Docs links + platform/protocol claims | `scripts/release/docs-truth.inventory.test.mjs` |
| No new open direct dep ranges | `npm run deps:open-range:ratchet` (exact-pin conversion: Bundle Freshness tracker) |
| Parallel-plane twins | `agent/parallel-plane-inventory.test.ts` |
| Test temp-dir hygiene | `packages/core/src/test-support/temp-dir.inventory.test.ts` (no direct `mkdtemp` in tests) |
| No personal data in tracked files | `test-quality.inventory.test.ts` "personal data inventory" (placeholder e-mail domains, placeholder home users, no valid IBAN) |
| Function length (≥150 lines) | `structural-debt.inventory.test.ts` "product source AST ratchets" + `packages/runtime/src/function-length.baseline.json` (shrink-only: a new, grown or stale row fails; regenerate with `npm run lint:function-length:baseline` after a refactor) |
| Numeric provenance | `structural-debt.inventory.test.ts` "product source AST ratchets" + `packages/runtime/src/numeric-provenance.baseline.json` (shrink-only: a new UPPER_SNAKE numeric constant needs `@provenance measured\|calibrated\|derived\|external\|cap\|prior\|contract\|design` in its comment — see `docs/Glossary.md`; regenerate with `npm run lint:numeric-provenance:baseline` after tagging). Timeouts of variable external latency are learned (`utils/learned-deadline.ts`), model-facing tool sizes scale with the window (`scaleToolBudget`) |
| History in comments | `structural-debt.inventory.test.ts` `HISTORY_COMMENT_BASELINE` (dates, §, phase names, `docs/tracker/`, finding ids in comments; calibration lines exempt; lower the ceiling when you remove some) — scanner `scripts/release/product-source-scan.mjs` |
| GUI design tokens / shared controls | `swift-client-boundary.inventory.test.ts` (Mac: no semantic system colors, stock control styles, non-continuous radii or retired control twins), `apps/tauri-gui/src/ui/theme/tokens.test.ts` "design-token hygiene" (no hard-coded colors outside art files, no `<select>`) |

New direct dependencies: prefer `npm install --save-exact`. Public contract/schema changes need a docs delta or `docs: n/a` in the PR/commit body.

### Pre-commit verification

From repo root:

```bash
npm run verify:ci      # what CI fails on: typecheck, format, lint, ratchets, related tests
```

`verify:ci` (`scripts/verify-ci.mjs`) runs CI's typecheck / lint / format job, the Tauri typecheck, every repo-wide ratchet test (`inventory` / `ratchet` — they judge files your change did not touch, so the tests beside it never run them) and the tests related to the change since the upstream. No git hook runs it: run it by hand before a push; a red check is fixed before the push, not pushed past. It checks the working tree: when it names uncommitted paths of other sessions, a failure there is theirs — say so rather than editing their files. A failure that is not yours is still reported, never committed past as "unrelated". The whole suite (`npm test`) stays CI's job and the release gate's.

Format what you changed with `npx prettier --write <your files>` (config `prettier.config.mjs`). The tree is formatted as a whole, so this never pulls foreign hunks into your diff.

For release-shaped local verification also run `npm run deps:open-range:ratchet` and `npm run test:coverage:ratchet` (wired into `npm run release:prepare`).

For Swift changes, build via Xcode or `xcodebuild` in `packages/swift-gui` (Companion: `packages/ios-gui`, see its README). For Tauri changes: `npm run tauri:typecheck`, `npm run tauri:test`, and for `src-tauri/` also `npm run tauri:native:check` / `tauri:native:lint` / `tauri:native:test`. For the browser extension: `npm run ext:typecheck`, `npm run ext:test`, `npm run ext:build` (the runtime's `extension-engine.chromium.test.ts` loads that build).

In the Kiro/agent sandbox, `npm test` can fail with `listen EPERM` / `EMFILE` / `sandbox-exec` errors that are environmental — re-run outside the sandbox before calling them product failures, and never the reverse.

Several agent sessions share this working tree. A test that fails once and then passes is not flaky until a concurrent edit is ruled out: compare the failure time with the mtime / `git diff` of the test and the sources it imports. Mutation checks and debug instrumentation run on a copy (a worktree, or a scratch copy under its own `--config`), never as `sed -i` / `perl -pi` on the shared file — on 2026-10-06 three such in-place edits of `request-prefix-stability.inventory.test.ts` passed for a flaky KV ratchet in another session's runs.

### Commit after each change

Commit every finished, self-contained change right away — no need to ask first. One concern per commit (see *Minimize diff scope*); several unrelated fixes in one session are several commits.

- **When:** the change is complete and the checks that cover it are green (typecheck + lint + affected tests + your files Prettier-formatted; Swift/Tauri builds for client changes). Do not commit half-done refactors, red checks, exploration or debug instrumentation; if the user asked you not to commit, don't.
- **Only your own files.** Other sessions edit this working tree at the same time: stage explicit paths (`git add <paths>` or `git commit -- <paths>`), never `git add -A` / `git add .` / `git commit -a`, and check `git diff --cached --stat` before committing. A file another session also changed is committed only with the hunks you wrote (`git add -p` is unavailable to agents — leave such a file out and say so). The one ownerless file: a String Catalog (`*.xcstrings`) whose diff `node scripts/release/xcstrings-sync-check.mjs` reports as `sync` is what an Xcode build wrote from committed source — whoever finds it commits it on its own (see `docs/Localization.md`).
- **Message:** a subject line ≤ 72 characters that names the area and what changed, always in English, imperative mood (e.g. `kv: write steer notes append-only into history`), then a short English body: why, what the mechanism is, which checks ran. Public contract/schema changes carry a docs delta or `docs: n/a` in the body. No vague subjects (`fixes`, `wip`, `update`).
- **Never** push, amend or rebase existing commits, or skip hooks (`--no-verify`) unless the user asks. Never commit secrets or `.env` files.

## Project conventions file (user workspaces)

AGENTS.md is the instruction owner. `.mokun/conventions.md` is optional: Mokun loads it when present and does **not** auto-create it on send. For **this repo**, follow this AGENTS.md and existing patterns in neighboring code.

## Anti-patterns to avoid

Rules stated above are not repeated here; these are the recurring ones:

- Patching a symptom when the bug is a class; minting a plane/policy/recovery voice beside an existing owner; redesigns that only add and leave the old path alive
- God files that mix dispatch, business logic, and formatting; growing `builtin-tool-executor.ts` or `orchestrator.ts` without extraction; duplicating `gitChangedFiles` / session restore / QA gate logic
- A non-progress `retry_turn` outside `retryAfterRecovery`, progress continuation outside `continueAfterProgress`, an unbounded recovery limit, or a budget that throws instead of returning a `blocked` `completeTurn`
- Arming a `RecoveryMode` before the guard's policy verdict says it acts, or steer-tier copy that tells the model its call was "blocked"
- Re-classifying raw user text outside `TaskHarnessContext` (e.g. a second `classifyUserActClass(text)` call)
- Model-facing text or tool descriptions that name a tool not offered in that mode
- Tool file writes that skip `resolveArtifactPath`/sandbox validation, the chat `deliverableScope`, or `checkpointManager.recordBeforeWrite` (breaks /rewind and lets models write outside `artifacts/`)
- Treating a tracker checkbox or comment as proof of behavior — verify in code
- Reading one skill's vocabulary as harness logic — its log headings, banners, file-naming scheme (`_src_*`), markup tokens or skill name. Skills talk to Mokun through declared contracts (frontmatter, the `--- MOKUN LLM RECOVERY ---` block); a quality check on a skill deliverable reports evidence after the write, it never refuses the write or cuts the stream
- Committing secrets or `.env` files, or personal data: excerpts of real chats, traces, logs, memories or user documents in fixtures, tests, docs or screenshots
- In tests: one `new Response(...)` shared across mocked calls (bodies are single-use — return a fresh one per call); `vi.stubGlobal` without `vi.unstubAllGlobals()` in `afterEach`

## Where to look

The concern → owner table is in `docs/Code-Map.md` (pinned by `scripts/release/docs-truth.inventory.test.mjs`). Look the owner up there before adding a module.


