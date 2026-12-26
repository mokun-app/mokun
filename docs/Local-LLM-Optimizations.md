# Local-LLM Optimizations

Mokun is engineered local-LLM-first: every layer of the harness assumes the model may be running on **your** hardware, where prefill speed, KV-cache reuse, and small-model reliability dominate the experience. This page documents what the harness does and why. The contributor rules behind it live in [`AGENTS.md`](../AGENTS.md) (_Local-model design rules_).

---

## KV-cache / prompt-prefix stability

llama.cpp and LM Studio reuse the KV cache only for the **unchanged prefix** of a request. If any early byte of the prompt changes, everything after it is re-prefilled — on local hardware that is the single largest latency cost. The unit that matters is the tool-loop **turn**: a submit runs many turns, and anything that is not byte-stable is re-prefilled every turn. Mokun keeps the prefix byte-stable:

| Mechanism                                  | What it prevents                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Stable tool block first**                | Code mode cold-pins its complete tool surface for every model; chat cold-pins its fixed builtin surface. The block never grows or shrinks per query — new tools (an MCP server the model loads) are only appended at the end, and only pruned at compaction.                                                                            |
| **Append-only steering**                   | Turn-volatile steering (run controls, todo reminder, research latch) is selected per turn under a ~2 kB soft cap and written into history where it was served, once per content (`run-control-delivery.ts`) — no request-only bytes at the end. Todo updates never rewrite the system prompt.                                           |
| **Append-only memory and derived context** | Recalled memories are prepared once per submit and committed **append-only into history**; repo map, conventions and contracts likewise go into history once and are updated by delta — never re-served from the tail or spliced in near the top.                                                                                       |
| **KV-safe history rewrites**               | Document aging, read deduplication and large-result pruning are forward-only (stub the _new_ duplicate), monotonic, and never touch the already-served prefix; new duplicates are stubbed as history grows, age-based aging recomputes every 8 semantic turns, and a structural rewrite (compaction / retention / restore) starts over. |
| **Context Epoch ambient baseline**         | Env + project instructions live in an immutable EpochBaseline; date, skill **catalog** and folder changes admit as history notices at the next submit. Loaded skill **bodies** are append-only conversation content (the `load_skill` result or a `/` command's context message), so a load never re-prefills. See below.               |
| **Session-wide thinking setting**          | Thinking follows the user's setting for the whole session (`resolveSessionReasoningEffort`) — no per-message demotion that would flip `chat_template_kwargs` or `reasoning_effort` mid-conversation.                                                                                                                                    |

`agent/orchestrator/request-prefix-stability.inventory.test.ts` drives the real loop through every steering channel and asserts that each request's head is a byte prefix of the next.

### Context Epoch (ambient facts)

Mutable ambient context is typed under `packages/runtime/src/agent/context-epoch/`. Within one **Context Epoch** the baseline string is byte-stable; source mutations reconcile once per composer submit (`admitAtBoundary`) into at most two durable notices via `HistoryManager.addSystemNoticeOnce`: the shared one, then the one that belongs to this chat. A structural compaction opens a new Epoch and tells the history values again in the request that follows it. The stored session keeps `{ epochId, baseline, snapshot, opening }`: the baseline with its values, and the notices the conversation opened with. A restored conversation begins with those again, word for word (`seedHistoryForNewOrchestrator`), and the next submit tells only what differs from them.

Nothing before the chat's own notice may differ between two chats of a project. llama.cpp resumes sliding-window and recurrent models only at a stored state, and it stores one right before the last user message: with the chat's folder named in the system prompt every new chat read the whole head again (Spark 4B Q8 on an M4 Pro: 30 s; with the folder in its own message, 0.5 s).

Distinct from history-compaction **model-bridge epochs**. Skill bodies are not part of it: compaction re-seats the bodies of skills that are still active behind the bridge (`history-aging-policy.ts` `reseatDroppedSkillBodies`).

### States on disk (Mokun's own engine)

llama.cpp keeps what it has read in memory, so a stopped engine would have to read everything again. Mokun's own engine keeps two kinds of state on disk (`local-engine/saved-states.ts`, written and read by llama-server through `--slot-save-path`):

- **The beginning every new chat shares** (instructions and tools). `provider/local-engine-warm-start.ts` finds where it ends by rendering the request with two different first messages, has the engine read it ahead of the first request and saves it.
- **The conversation the engine held last.** It is saved when the engine stops (idle time, Unload, another model, app closed) and loaded before that chat's next request. An incognito chat is never saved; a deleted chat or model takes its files along.

A state belongs to one engine build, one set of model files and the options that shape it; after any change it is read anew. All files together take at most a fifth of the free disk and never more than 20 GB; the beginning in use goes last. Hybrid models (Qwen 3.6, 35B-A3B) need no extra options: the engine's own checkpoints are part of the saved state.

Measured on an M4 Pro, first answer after an engine start: Spark 4B Q8 1.5 s instead of 25 s, Gemma 4 26B with images 0.7 s instead of 25 s, Qwen 3.6 35B-A3B Q8 (a chat of 16,000 tokens) under 2 s instead of 31 s, plus the time the model file takes to load.

The slot plane for servers the user runs (`provider/kv-slot-flush.ts`, `agent/kv-slot-session-guard.ts`) leaves the own engine alone.

### Cache telemetry

The gateway captures llama.cpp `timings` (`prompt_n` = tokens prefilled, `cache_n` = tokens served from KV cache) — or the OpenAI-standard `usage.prompt_tokens_details.cached_tokens` on other servers — and emits `promptTokensProcessed`, `promptTokensCached`, and `cacheHitRatio` on the `stream_telemetry` event (also in the per-session traces). When the average reuse stays low, the serving advisor raises a `kv-cache-thrash` warning (typically more than one llama-server slot: serve with `--parallel 1`).

### Warm-side utility calls

Utility inferences that are **not** the user-facing turn (context bridge, loop-recovery analyst, web digest, stack inference) must not open a cold side request on a single-slot local server — that costs a full re-prefill both ways. They go through `packages/runtime/src/agent/side-call/warm-side-call.ts` as **append-turns**: live system prompt, live tool block re-served with `tool_choice: "none"`, live template kwargs, whole brief in the last user message. Measured reuse is ~93–99% vs ~0% for isolated calls. The plane also rejects replies that look like in-band `<tool_call>` syntax (`looksLikeInBandToolCall`) and requires the warm prefix to belong to exactly one model.

---

## Small-model reliability

Fragile local models and capable/hosted models share **one code path**. The serving class (`local_fragile` | `local_capable` | `hosted`, derived from the model profile and the live provider URL; override with `modelReliabilityTierOverride`) is resolved once through `agent/policy/harness-strictness.ts` and sizes grammar / structured-tool mode, scaffold tier, edit-recovery limits and steering verbosity — never the tool schema set or the job.

| Feature                          | Behavior                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Malformed tool-call recovery** | A ladder, bounded by a recovery budget: the family's in-band call syntax first; then structured output (`response_format: json_schema`) layered over the run's transport with thinking kept, where the server supports it; then a repair hint naming the defect. The parser reads several function elements per block.                                                                                                          |
| **Dialect normalization**        | Qwen-family `<tool_call>` XML, calls parked in the reasoning channel, and other families' leaked native syntax (Harmony, DeepSeek DSML, Kimi, Gemma 4, Mistral `[TOOL_CALLS]`, …) are rewritten to one canonical shape (`agent/dialect/foreign-markup.ts`), with malformed-JSON repair cascades.                                                                                                                                |
| **Per-model edit guidance**      | `preferredEditFormat`: `whole` steers small dense models to full-file create/append; `hashline` gives the Qwen3 small-active MoE rows hash-anchored reads (`workspace_read` includes anchors) for search/replace; Qwen3.6-35B-A3B and capable models use `replace` + symbol tools. The tool schema is the same for every model.                                                                                                 |
| **Non-streaming tool turns**     | Works around the LM Studio/llama.cpp streaming+tools bug (#1066) for profiles that need it, on loopback servers only (also for grammar-constrained requests). Mokun's own engine is pinned past that bug and streams, so text shows at once and a runaway reply is cut while it is written. LM Studio's own provider keeps its streaming tool events; remote servers stay streaming so middleboxes don't drop idle connections. |
| **Guessing ahead**               | Mokun's own engine takes text that already stands in the conversation as a guess and only checks it (`--spec-type ngram-mod`), so changing a file is written 1.5 to 4 times as fast; new text keeps its speed. Another `--spec-type` in a model's start options takes its place, `none` turns it off.                                                                                                                           |
| **Code repair session**          | Post-edit diagnostics roll back an edit that adds errors and flag repeated identical errors — see [Guardrails](Guardrails.md#post-edit-diagnostics).                                                                                                                                                                                                                                                                            |

Profiles live in `packages/runtime/src/models/model-runtime-catalog.ts` (curated families) and `models/model-runtime-profile.ts` (resolution, including the conservative fallback for unknown names).

---

## Calibrated token counting

Mokun estimates prompt sizes with gpt-tokenizer (o200k), but local tokenizers differ ±10–20% and serving stacks add chat-template overhead. Every provider response reports real `usage.prompt_tokens`; Mokun keeps per-model EMAs of _actual ÷ estimated_ (clamped 0.5–2.0) and of characters per token, ignores prompts under 2,000 tokens, tracks how far the calibrated estimate still falls short (peak-held, sizes the completion headroom with the prompt), and persists the learned values across restarts (`models/token-calibration.ts`). Self-correcting, no extra requests. Compaction pressure also uses the larger of the calibrated estimate and the last provider-reported prompt size.

---

## Sampling

Mokun sends sampling parameters only for model families with a curated table taken from the vendor's model card (`models/sampling-policy.ts`; today gpt-oss, Gemma 4, Devstral, Magistral, Qwen3-family and Qwen4 rows). The table picks a row per turn kind — thinking vs non-thinking, precise (tool loops, edits) vs general, plus a documented anti-repetition row for the turn retried after a repetition cut. `top_k` / `min_p` are stripped for remote providers. Families without a table send nothing, leaving your serving stack (LM Studio, llama.cpp) in control.

---

## Context management

- **Window discovery**: the served context comes from the provider (`/v1/models`, LM Studio native API, llama.cpp `/props`, Ollama `/api/show`); until it is known, budgets assume `DEFAULT_MAX_CONTEXT_TOKENS = 65,536` and the context meter marks the value as assumed. See [Model identity and capability plane](Model-Identity-Capability-Plane.md).
- **Compaction**: a structural compaction asks the model for a context bridge as a warm append-turn. The bridge starts from deterministic extraction of goals, user constraints, exact paths/errors, workplan state, the run's write ledger and verification outcomes; a fidelity check restores missing identifiers or falls back to the deterministic bridge. The post-compaction keep window is token-budgeted, and the last user message is re-seated verbatim when the keep window lost it.
- **Tool-result budgets**: large outputs are truncated with high-signal line extraction; full output archived to `.mokun/tool-output/`.
- **Query-aware memory injection**: the per-submit memory snapshot is ranked against your actual message (FTS/BM25 + optional embeddings, fused via Reciprocal Rank Fusion) instead of a static top-N.

### Context budget advisor

Beyond compaction, Mokun adds **escalating guidance** when the calibrated prompt estimate crosses 60%, 75%, and 85% of the effective prompt budget:

```
[CONTEXT BUDGET — 82% of ~N tokens] Stop broad exploration. Finish the current slice, run verification, and give a concise final answer.
```

Each tier fires at most once per run; capable models get a shortened imperative. This targets a common local-LLM failure mode: re-reading the whole tree and pasting large outputs when context is nearly full.

Implementation: `packages/runtime/src/agent/context-budget-advisor.ts`

---

## Streaming renderer (Swift GUI)

The typewriter reveal (`BufferedStreamingPresenter.swift`) is engineered for constant cost on weak hardware:

- **Decoupled pacing** — the presenter drains a buffer at ~60fps with a continuous catch-up curve (no speed tiers); backlogs over 2K chars snap instead of crawling. `chatStreamRevealMode: instant` skips the animation.
- **Frozen-prefix rendering** — completed markdown blocks are parsed once and rendered as immutable segments; only the small live tail re-parses per frame. Per-frame cost is O(tail), not O(message). Reasoning keeps a bounded window of frozen segments.
- **Atomic structure reveal** — tables, mermaid/html fences, and `$$` math appear whole, never half-rendered.
- **Frame hygiene** — the loop stops when caught up, sleeps with tight tolerance for even pacing, and reveal snaps instantly when the app is not visible.
- **Parse memoization** — finalized messages cache their parsed markdown (`NSCache`), so scrolling long conversations stays cheap.

---

## Recommended local setup

1. **Chat model** in LM Studio (or `llama-server`) — Qwen4, Qwen3.6, Gemma 4 and other catalog families have curated profiles; unknown names get a conservative fallback until discovery identifies them.
2. **One slot**: serve with `--parallel 1` so consecutive turns hit the same KV cache; add `--no-mmap` when the model file sits on a network or external volume.
3. **Embedding model**: built in. Mokun bundles EmbeddingGemma 2 in a worker thread for semantic memory/knowledge — cold until first use, optional app-wide switch (Search by meaning, Settings → Advanced).
4. Watch for the **KV cache reuse** advisory — reuse should stay high within a session; a warning indicates prefix churn or slot splitting.
