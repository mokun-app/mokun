# AGENTS.md — Contributing to Mokun

Rules for humans and coding agents in the Mokun monorepo. Keep the codebase scalable as features grow.

## Read before editing

Nested files are subordinate to this one and load when you touch that subtree (Mokun admits the nearest one); other agent tools do not, so read the matching file before editing:

- `packages/runtime/src/agent/orchestrator/**`, prompt construction, history / compaction, provider wire → `packages/runtime/src/agent/orchestrator/AGENTS.md` (KV/prefix-cache + local-model rules)
- the loop spine, guards, recovery, run controls, final-turn gates, serving-class strictness, act-vs-interrupt doctrine → `packages/runtime/src/agent/orchestrator/phases/AGENTS.md` (loop stages, harness doctrine, text detectors, multimodal)
- agent tools, scans / verifiers, tool arguments, tool file writes → `packages/runtime/src/tools/AGENTS.md`
- a similarity threshold, contrastive view or calibration pack → `packages/runtime/src/embeddings/AGENTS.md`
- IPC routes / payloads, the chat presentation plane, SQLite schemas, debugging a chat → `packages/runtime/AGENTS.md`
- Swift GUI, bundling / installing the macOS app → `packages/swift-gui/AGENTS.md`
- any visible UI in a client (Swift, iOS, Tauri: labels, subtitles, empty states, tooltips, dialogs) → `docs/GUI-Design-Rules.md`, above all P1/P2 and C7 _Say it once_: no empty value beside its own button, no subtitle restating its heading, no fact shown twice on a screen
- any UI translation (String Catalogs, Tauri sections, runtime display catalog) → `docs/Localization.md` + the language's `contracts/l10n-glossary/<locale>.json`
- "which module owns this?" → `docs/Code-Map.md` (Where to look)
- a quality gate, ratchet or baseline → `docs/Quality-Ratchets.md`

## Design for scale — mechanisms, not patches

Mokun's hardest bugs are **classes, not instances**; a harness accretes a guard, boolean or regex per symptom. Before a fix ask: one incident, or one instance of a class? If the same _shape_ has bitten before, build or extend the **mechanism** that makes the class impossible.

- **The code is the source of truth.** Trackers under `docs/tracker/` record intent and history and are not always current. When a tracker, comment or this file disagrees with the code, trust the code, then fix the document — never bend code to a stale claim, never treat a tracker `[x]` as evidence. Verify with `grep`, CodeGraph (`npx codegraph query|callers|callees|impact <Symbol>`) and tests.
- **Extend-first.** Before a new `*-policy.ts`, guard family, recovery voice, JSON/repair helper, label table or utility LLM path, search `docs/Code-Map.md`, neighboring `agent/<concern>/` / `tools/` modules and `docs/tracker/`. If an owner exists for that _class_, extend it; a second parallel mechanism is a regression even when cleaner. Named twins that must never exist: an intervention plane beside `guard-registry`; a second task shape beside `TaskHarnessContext`; `intent-policy.ts` beside contrastive-match; `product-policy.ts` beside stack-selection / project-map / mode-reminder; `tail-policy.ts` beside `session-manifest.ts` / `run-controls.ts`; `kv-policy.ts` beside `history-prefix-guard.ts` / `prefix-reuse.ts`. A change that adds a field to `LoopTurnContext` / `OrchestratorHost`, a `*-policy.ts` or a guard / recovery voice names the existing owner it checked in the commit body.
- **A plane owns a concern end-to-end** (`agent/airlock/`, `agent/policy/`, `agent/evidence/`, `agent/workplan/`): new tools inherit fidelity, policy, evidence and workplan behavior for free. The Nth tool getting the same kind of check is the signal to lift it into the plane.
- **Subtraction is the tell of real design.** A redesign that only adds is a patch with ambition: the old path must die (behind a replay of recorded traces, `packages/runtime/src/replay/`, when the risk is real). Cleanup commits are net-negative in lines; a split may add signatures, never logic — a refactor that adds logic is a redesign and needs the same justification.
- **General, never project-specific.** A mechanism teaches a _skill_ (find the root cause, don't narrow input, gate done on evidence). A `runtime` file that names a specific project, library or error string as **logic** is a hotfix in disguise — lift it out.
- **One harness for every language — no natural-language word tables**, on user text and model text alike, not even an EN/DE fast path. Decide from structure (disk, tool calls and results, workplan state, punctuation), model declaration (`request_run_goal`, spec fields) or the contrastive overlay; handle text only through `utils/text-segmentation.ts` and `utils/text-utils.ts` `numericCore` — never `\w`, `.length` budgets or `[.!?]` on human text. Detail: `phases/AGENTS.md`.
- **Harness doctrine** — structured steering, act-by-default, strictness by serving class, the harness never choosing the product: `packages/runtime/src/agent/orchestrator/phases/AGENTS.md`.

A new `if` in `orchestrator.ts` or the Nth boolean in `qa-gate.ts` is a smell: design the mechanism that makes the special cases unnecessary, or merge into the existing owner.

## Repository layout

`packages/runtime` (agent loop, tools, IPC, memory, providers — **core backend**), `packages/host` (GUI server, CLI, bundles runtime), `packages/core` (config, paths, utilities), `packages/MokunGUIKit` (shared native client core for Mac + Companion: wire types, pure presentation helpers and a named set of transport / state pieces), `packages/swift-gui` (macOS 26+ SwiftUI client), `packages/ios-gui` (iOS Companion, see its `README.md`), `apps/tauri-gui` (Linux/Windows React + Rust shell; its `PROJECT_MAP.md` / `CONTRACTS.md` are subordinate to this file), `apps/tui` (terminal client prototype, see its `README.md`), `apps/browser-extension` (MV3 extension behind `engine: "chrome"`; `design.md` is the protocol spec), `apps/report-worker` (Cloudflare Worker that mails a reported answer; no npm workspace).

npm workspaces: core, runtime, cli, `apps/tauri-gui`, `apps/tui`, `apps/browser-extension`; Swift/iOS build with Xcode. The Node release is pinned once (`scripts/bundle-dep-pin.json`, `.nvmrc`), moved only by `node scripts/update-node-pin.mjs v<version>`.

**Rule of thumb:** business logic lives in `runtime`; `cli` wires dependencies and hosts HTTP/WS. Every client (Swift, iOS, Tauri React + Rust) is presentation + API client only — Rust owns native lifecycle, credentials and transport, never agent decisions.

## Module boundaries

- **Keep files small:** ≤ 400 lines per module (650+ is a refactor trigger, flagged as god file); ≤ 80 lines per function (150+ is a refactor trigger). Moving a long function intact does not count — extract named functions with explicit parameters, not more closures over a shared context or fields on a host interface. Extract by **domain**: tools → `packages/runtime/src/tools/definitions/handlers/<domain>-tool-handlers.ts`; policy → `packages/runtime/src/agent/<concern>.ts`; scans → standalone modules + shared utils.
- **DRY:** never copy the shared helpers listed under _Shared helpers_ in `docs/Code-Map.md` (git/file discovery, session restore, error / record / text utils; `type-hygiene.inventory.test.ts` catches local copies by shape).
- **Layers:** the folders of `packages/runtime/src` have one import direction (`RUNTIME_LAYERS` in `scripts/release/runtime-layering.mjs`, described in `docs/Code-Map.md`): a folder imports its own layer or a lower one. Something a lower layer needs from a higher one moves down or is passed in; the frozen exceptions in `layering.baseline.json` only shrink.
- **Imports:** inside `packages/runtime` use **relative** paths, never `@mokun/runtime` (circular barrels). `packages/host` and external consumers import `@mokun/runtime` public exports from `packages/runtime/src/index.ts`; something used by both is implemented in runtime, exported from `index.ts`, imported in CLI via `@mokun/runtime`. Swift gets bundled JS from `scripts/bundle-runtime.sh`.

## Code quality conventions

Mokun enforces quality for user projects via `workspace_verify_project`; apply the same standards here.

- **Minimize diff scope** — one concern per change; match neighboring style; extract when duplication appears twice+, not preemptively.
- **Comments** — only the _why_ that is true today: a non-obvious rule, invariant or constraint. No history in source: no dates, incident or finding ids, tracker sections or phase names, no "used to / retired / shipped" narration — that belongs in the commit body. Exception: a calibrated constant keeps its measured distribution (_Calibrating thresholds_ in `packages/runtime/src/embeddings/AGENTS.md`). Say a thing once.
- **Vocabulary** — house terms (plane, airlock, voice, latch, bridge, …) are in `docs/Glossary.md`; new identifiers use one or a plain domain word; a new coinage gets a glossary entry in the same change.
- **Tests** — required for pure functions and policy modules; skip trivial getters. Call the real code with realistic inputs and assert on its output. Reading source is for structural rules (imports, boundaries, one owner per helper), matched on the TypeScript AST — never to assert a comment or sentence exists. A `new Response(...)` is single-use: return a fresh one per mocked call. `vi.stubGlobal` needs `vi.unstubAllGlobals()` in `afterEach`.
- **Temp dirs in tests** — only `makeTempDir` / `makeTempDirSync` from `@mokun/core/test-support`, never `mkdtemp` (cleanup is automatic).
- **Fixtures use invented data, never real chats.** Test fixtures, replay traces, `#Preview` samples, calibration packs and docs examples use made-up names, paths, e-mails, documents and conversations. Never copy from stored sessions, traces, logs, the memory DB, uploads or a user's files — not even "anonymized". Reproduce the _shape_ of a bug with fabricated text; personal data that reaches git stays in its history. A ratchet scans for off-placeholder e-mails, home folders and valid IBANs — fix a finding by inventing the value, never by widening its lists; names, companies and prose stay your job.
- **Diagnostics never carry personal content** — anything exported for support is built from an allowlist (`packages/runtime/AGENTS.md`); free text is dropped, never regex-cleaned.
- **Ratchets** — do not mint a parallel quality plane; extend the owners in `docs/Quality-Ratchets.md`. Most often hit: no empty `catch` in runtime/cli (`noteSuppressedError(site, error, "probe" | "best-effort")`), no inline `e instanceof Error ? e.message : String(e)` (`unknownErrorMessage`); a function of 81+ lines is shrink-only against `function-length.baseline.json` (`npm run lint:function-length:baseline`); a file of 400+ lines is shrink-only against `file-length.baseline.json` (`npm run lint:file-length:baseline`); a new UPPER_SNAKE numeric constant needs `@provenance measured|calibrated|derived|external|cap|prior|contract|design` (`npm run lint:numeric-provenance:baseline`); comments carry no history (`HISTORY_COMMENT_BASELINE`). New direct dependencies: `npm install --save-exact`. Public contract/schema changes need a docs delta or `docs: n/a` in the commit body.
- **Other anti-patterns:** committing secrets, `.env` or personal data; a quality check on a skill deliverable that refuses the write or cuts the stream (it reports evidence after the write); reading one skill's vocabulary (log headings, banners, `_src_*` naming, markup tokens, skill name) as harness logic — skills talk to Mokun through declared contracts (frontmatter, the `--- MOKUN LLM RECOVERY ---` block).

## Pre-commit verification

From repo root run `npm run verify:ci` (CI's typecheck / lint / format job, Tauri typecheck, every repo-wide ratchet and the tests related to the change since the upstream). `.githooks/pre-push` runs it again on every push (`npm install` points the clone there); a red check is fixed before a push, not pushed past. It checks the working tree: if it names uncommitted paths of other sessions, say the failure is theirs rather than editing their files; a failure that is not yours is still reported, never committed past as "unrelated". `npm test` stays CI's job.

Format what you changed with `npx prettier --write <files>`. Per-client build and test commands (Swift, Tauri, extension, release-shaped checks): `docs/Quality-Ratchets.md`.

In the Kiro/agent sandbox `npm test` can fail with `listen EPERM` / `EMFILE` / `sandbox-exec` errors that are environmental — re-run outside the sandbox before calling them product failures, and never the reverse. Several sessions share this working tree: a test that fails once and then passes is not flaky until a concurrent edit is ruled out (compare failure time with mtime / `git diff`). Mutation checks and debug instrumentation run on a copy (worktree or scratch `--config`), never as `sed -i` on a shared file.

## Commits

Commit every finished, self-contained change right away, no need to ask — unless the user said not to.

- **When:** the change is complete and the covering checks are green (typecheck, lint, affected tests, Prettier; Swift/Tauri builds for client changes). Never commit half-done refactors, red checks, exploration or debug instrumentation.
- **Only your own files.** Stage explicit paths (`git add <paths>` or `git commit -- <paths>`), never `git add -A` / `.` / `git commit -a`; check `git diff --cached --stat` first. A file another session also changed is committed only with your hunks (`git add -p` is unavailable — leave it out and say so). Ownerless exception: a `*.xcstrings` that `node scripts/release/xcstrings-sync-check.mjs` reports as `sync` is committed on its own by whoever finds it (`docs/Localization.md`).
- **Message:** subject ≤ 72 characters naming the area and what changed, English, imperative (e.g. `kv: write steer notes append-only into history`), then a short English body: why, the mechanism, which checks ran. No vague subjects (`fixes`, `wip`, `update`).
- **Public repository:** everything pushed is read by strangers — commit messages, tags, release notes, PR and issue text, branch names. No session names, no process talk (`instead of …`, `fix my mistake`); a release commit's subject is exactly `release: X.Y.Z`. Reread subjects before a push; main is never rewritten afterwards.
- **Never** push, amend or rebase existing commits, or skip hooks (`--no-verify`) unless the user asks.
