# Model identity and capability plane

## Problem

An OpenAI-compatible model id is a routing label, not proof of the weights,
template, context window, or capabilities behind an endpoint. Request policy
therefore never rests on model-id heuristics or cross-role aliases, and an
HTTP-200 SSE stream whose body carries a provider error is a transport error —
otherwise a policy for one family could be applied to a different loaded model
and hide the provider's actual template failure.

## Ownership

This plane extends the existing model discovery, runtime-profile, capability,
and serving-diagnostics owners. It does not create a second request router.

- `context-window-discovery.ts` owns provider probing and records normalized
  observations in `serving-model-registry.ts`. Probes carry the serving
  gateway's own auth (`ProviderGateway.getProbeHeaders`) and only hit URLs on
  that endpoint's origin — a key-guarded server (vLLM `--api-key`, LM Studio
  auth, proxies) otherwise answers 401 and the window silently falls back.
  Probing and resolve share one local-stack predicate (loopback, LAN, tailnet,
  `.local`), so native probes never reach a public host.
  `context-window-resolve.ts` `resolveContextWindow` returns the window with its
  source (`discovered` / `profile` / `manual` / `assumed`); a hosted provider's
  input cap (models.dev `limit.input`) rides along as `promptCeilingTokens`, read
  by prompt planning through `promptWindowTokens` while the meter and the
  completion budget keep the window. The state wire carries the source as
  `contextWindowSource` next to `maxContextTokens`, and every client marks the
  context meter when it is `assumed`. A context overflow that names no window
  forces a re-probe (`prepareServingModel(role, model, { force: true })`)
  before the compact-and-retry.
- `serving-model-discovery.ts` owns the descriptor and is the pure adapter for
  generic `/v1/models` and the Gemini and Anthropic listings;
  `local-serving-model-discovery.ts` for LM Studio native model metadata,
  llama.cpp `/props` and Ollama `/api/show`.
- `model-adaptivity.ts` owns the reliability tier and the adaptivity knobs derived from it.
- `model-runtime-profile.ts` composes the family rows, cached models.dev
  metadata, exact live serving evidence, and learned probes field by field.
- Existing system-placement, vision, reasoning, and capability registries are
  keyed by provider + normalized endpoint + requested model + serving/template
  fingerprint. They no longer share evidence by a bare alias.
- `openai-stream-parser.ts` promotes SSE error envelopes to transport errors,
  including nested `error`, `event: error`, and `response.failed` payloads.
- `serving-advisor.ts` reports an active-candidate identity conflict without
  silently treating the candidate as an alias match.

## Evidence precedence

For each field, the narrowest trustworthy source wins:

1. Explicit request/provider configuration.
2. Exact live provider metadata for the current endpoint and model.
3. Learned capability probes scoped to the same serving identity.
4. Cached models.dev metadata: the provider's entry for a hosted model, the
   model's own record for weights on the user's server.
5. The Hugging Face card, for a name models.dev does not list.
6. Conservative defaults.

No fact about a model is kept by hand. The family rows
(`model-runtime-catalog.ts`) say only how Mokun treats a family: edit format,
tool-call behaviour, completion budgets, and sampling a card splits by turn
type. Window, images, tools, thinking and a maker's single sampling setting
(`generation_config.json`) come from the sources above.

Live served context is kept separate from a model architecture's theoretical
maximum. A sole loaded LM Studio instance may provide a safe context ceiling,
but it is recorded as `active-candidate-conflict` and cannot supply identity or
capability hints for an unrelated requested alias.

## Provider evidence

- LM Studio: `GET /api/v1/models` supplies model key, architecture,
  quantization, capabilities, loaded instance id, and loaded context length.
- llama.cpp: `GET /props` supplies the model alias/path, served context,
  modalities, chat-template capabilities, and template bytes.
- Ollama: `POST /api/show` supplies family, quantization, parameter size,
  digest, capabilities, context metadata, and template bytes.
- Generic OpenAI-compatible endpoints: `/v1/models` is accepted as weak
  identity evidence only; it cannot prove tool, vision, or reasoning support.
- models.dev is a fail-open metadata fallback with TTL, last-known-good,
  concurrent request de-duplication, and a failure cooldown. It never overrides
  exact live serving facts. For a hosted endpoint it is consulted even when a
  family row knows the id (`resolvePrimedServingProfile`): the
  provider's window beats the family's architecture maximum.
- Weights on the user's own server are looked up in models.dev's list of the
  models themselves (`models-dev-model-list.ts`), where a name is unique.
  `weights-name.ts` strips the packaging from a served name (container, shard,
  quantization). The bundled copy answers first; the live list is fetched whole,
  so no model name leaves the machine. A fine-tune is described by the model
  its Hub card says it was made from, else by the longest listed name it starts
  with. A shortened name (`qwen3.6:35b`) gets only what every listed model it
  can mean has in common.
- Hugging Face is asked only about a name the list does not know: window
  (`config.json`, GGUF header), sampling, image input and base models.
- Both are kept in the config directory (`models-dev-store.ts`,
  `huggingface-model-store.ts`), so a restart asks nobody and an offline start
  has the last answer.

Raw local paths and chat templates are not retained. Mokun stores only a path
basename display hint and SHA-256 fingerprints needed for cache invalidation.

## Provider state continuation

A tool loop with thinking is only correct if the provider gets its own native
state back unchanged. `reasoning_content` is the semantic projection (UI,
demotion); it is not what providers validate. `provider/provider-continuation.ts`
owns the opaque `ProviderMessage.continuation` round trip:

- The gateway that parsed a response records its native items and stamps them
  with an origin (credential-free endpoint + exact model id). Only a request to
  the identical origin renders them back; the internal field never reaches any
  wire. `HistoryManager.assistantContinuationSource` hands a model call's
  continuation to exactly one assistant message, so every assistant write path
  inherits it. Demotion on a family switch drops it with the chain.
- Anthropic Messages (`anthropic-response-wire.ts` records, `anthropic-content-wire.ts` replays): the ordered layout of
  `thinking` (+ `signature`), `redacted_thinking`, text and `tool_use`
  references; replayed tool_use blocks pair with the executed calls. Thinking
  requests carry `thinking.block_binding.prefix_mismatch_behavior: "drop_block"`
  (beta `thinking-binding-controls-2026-08-01`), so a prefix rewrite drops a
  stale block instead of failing; `input_transformations` are logged.
  Mid-history system rows stay in place as `role: "system"` on models that
  document it and are folded into the user turn otherwise — never merged into
  the top-level `system`. A rejection escalates through system-placement-capability.
- OpenAI Responses (`store:false`): reasoning items with `encrypted_content`
  are replayed verbatim; id-only items and summary text are never sent as
  reasoning.
- Chat Completions: `tool_calls[i].extra_content` (Gemini
  `google.thought_signature`) and `reasoning_details[]` (OpenRouter) are
  collected from streams and non-streaming fallbacks and re-attached.
- DeepSeek keeps using `reasoning_content`, which history already replays.
- Gemini: a current-turn tool step that never received a signature (model
  switched mid-loop) carries the documented skip value from the wire policy row
  (`toolCallContinuationFallback`), never a model-name branch.
- `reasoning_content` is kept verbatim (the stream accumulator only has a
  runaway safety cap), so DeepSeek thinking + tools replays it in full.

## Wire support evidence

`provider/wire-support-evidence.ts` owns what Mokun learned from real traffic
for one serving identity:

- Rejected droppable fields (`remote-wire-policy.ts` 400/422 retry) are latched;
  a field that changes behavior (tool forcing, reasoning, output shape,
  `store`) is logged as a degradation.
- Passive continuation probe: the first real request that replays native state
  is the probe; accepted or a state-naming rejection is recorded. Mokun never
  sends a hidden paid probe request.
- `resolveProviderSupport` ranks the evidence: `degraded` > `probed` >
  `certified` (wire family with round-trip tests) > `documented` > `unknown`.
  `degraded` surfaces as the `provider-support-degraded` serving advisory in
  every client's inline notice.

## Open-weight families (local serving)

`models/open-model-family-policy.ts` is the one family classifier (table-driven
`FAMILY_PATTERNS`, derivatives keep their base name) and, via
`agent/dialect/dialect-registry.ts`, owns the in-band fallback dialect.

How a local model switches thinking comes from the server first, in this
order (`fetchReasoningCapabilities`, cached by `ReasoningCapabilityCache`,
recorded for the wire in `serving-model-registry.ts`):

1. levels the server declares on `/v1/models` (Splash) — source `declared`;
2. LM Studio's native listing — source `lmstudio`;
3. the chat template a local server serves on `/props` (llama.cpp):
   `models/template-reasoning-probe.ts` renders it with probe conversations
   under `enable_thinking` / `thinking` / each `reasoning_effort`, keeps the
   values that change the prompt, drops those the template rejects, and reads
   the default and `preserve_thinking` — source `template`. Its
   `templateKwargs` (per level, exactly the variables measured) are the
   `chat_template_kwargs` the wire sends; no top-level `reasoning_effort` goes
   with them.

Only an endpoint that shows neither (vLLM, Ollama, hosted) falls back to
`thinkingTemplateKwargs`: the conventional boolean switches (`enable_thinking`,
`thinking`, `preserve_thinking` while thinking) for every template, plus rows
for the families whose switch is a string value (`thinking_mode`,
`reasoning_effort`).

When a server does not parse a family's native syntax, `agent/dialect/foreign-markup.ts`
rewrites the leaked form into a canonical shape the existing scanners read
(Harmony, DeepSeek DSML, Kimi K2/K3, Gemma 4, Mistral `[TOOL_CALLS]`, MiniMax
M2/M3, Hy, Seed-OSS, Inkling, Llama `<|python_tag|>`), and foreign thinking
delimiters (`<seed:think>`, `<think:opensource>`, `<mm:think>`, `[THINK]`) become
`<think>`. A new family is one table row.

`models/open-weight-conformance.inventory.test.ts` pins every family with
official template syntax: detection incl. derivatives,
thinking-off kwargs without declaration or template, leaked tool-call recovery, thinking split. A family without
a row fails the inventory, and only matrix families count as `certified` on
local serving. Reasoning always travels as `reasoning_content`, never inline.

## Stream terminal contract and model availability

- **Terminal contract.** An OpenAI-style stream (Chat Completions and the
  Responses adapter, same gateway loop) is finished only by a terminal signal:
  a choice `finish_reason` (incl. `response.completed`, `response.incomplete`
  → `length` / `content_filter`, LM Studio `chat.end`) OR `data: [DONE]`.
  A clean EOF with neither throws `ProviderNetworkError` ("stream connection
  lost …") from `finishSseStream` (`openai-stream-parser.ts`), like the
  Anthropic / Gemini gateways: retried before the first chunk
  (`streamWithGatewayRetry`), discarded and re-run by turn recovery after
  partial output (`stream-transport-recovery.ts`) — never committed as a
  truncated answer. A final line without a trailing newline is still parsed
  (`SseEventStream.end`).
- **`model_not_found`.** `ProviderFailureKind` names an absent / retired /
  invalid model id (`isModelNotFoundError` in `provider-error-classes.ts`, phrase
  classes + 404-names-a-model, never 5xx) with fixed copy ending in "Pick
  another model in the model picker". It is non-transient: no gateway or turn
  retry, and it never latches the `/responses` → Chat fallback
  (`isMissingOpenAiResponsesEndpoint`).
- **Structured resume.** `setGenerationOutcome(phase, notice, kind)` stores
  `generationFailureKind` (runtime-only); `generation-resume-policy.ts` decides
  Continue per kind (exhaustive table) and falls back to the notice text only
  for `provider_rejected` / `unknown` and states without a kind.
- **Remedy.** `PROVIDER_FAILURE_REMEDY` (`provider-failure-remedy.ts`, exhaustive per
  kind) names where the user fixes a failure: `open_providers`, `pick_model`
  or `open_context_settings`. It rides as the optional `remedy` arg of the
  `run_failed` notice and on the `code`-carrying refusal of `sendMessage`
  (`model_not_found`, `provider_unselected`); older stored notices lack it and
  stay valid. Clients map the word to their own destination, never the text.
- **Failure view.** The `run_failed`, `start_failed`, `compaction_failed` and `mcp_prompt_failed` notices carry
  `title`, `summary` (optional) and `icon` (`alert`, `offline`, `unloaded`) in their args, rendered per UI
  language (`agent/presentation/failure-view.ts`). Clients show them as they are and never split or reword
  the notice text.
- **Availability preflight.** `sendMessage` / `editUserMessage` /
  `regenerateResponse` call `rejectUnavailableModel`
  (`ipc/processors/generation-model-preflight.ts` →
  `models/model-availability.ts`). A submit is refused up front
  (`success: false`, `code: "model_not_found"`, `reason`) only when the
  session's provider has an authoritative listing
  (`ProviderMeta.authoritativeModelCatalog`: OpenAI, Gemini, DeepSeek, Groq,
  OpenRouter) AND a freshly re-fetched live listing
  (`ProviderGateway.knownModelCatalog`) lacks the exact id. OpenRouter declares
  its unlisted forms (`ProviderMeta.unlistedIdForms`: routing variants such as
  `:nitro`, `@preset/…` ids); `:free` is listed per id. Local servers, custom
  endpoints, Anthropic / Azure, failed or fallback listings all fail open.
  Clients already restore the draft and show `reason` for refused sends.
  The same gate refuses a send while no provider is chosen (`settings.provider`
  empty and the chat has no pick of its own): `code: "provider_unselected"`,
  decided from settings alone — no listing, no network.
- **Picker hygiene.** The same verdict (`unavailableEnabledModels`) hides
  checked models a live listing proves gone: snapshot field `unavailableModels`
  (full-state only), computed from `settings.enabledModels` and
  `ModelDiscoveryService.listedModelIds`, never touching the setting; the
  focused chat's own pick is always kept. Startup revalidates the providers of
  checked models in the background (`revalidateProviders`), only those whose
  listing can decide (`listingDecidesAvailability`).

## Invariants

- Roles are isolated: the `main` and `subagent` selections
  (`models/role-provider-policy.ts`) do not lend identity hints to each other.
- The same alias on two endpoints has two capability identities.
- Reloading an alias with different weights, instance config, or template
  changes its fingerprint and therefore its learned-capability cache key.
- Unknown means unknown. Capabilities become enabled only from catalog, exact
  live metadata, explicit configuration, or a successful learned probe.
- Discovery and catalog failures are advisory and fail open; provider response
  errors are surfaced and remain actionable.

## Verification

Focused tests cover exact versus conflicting aliases, endpoint isolation,
template/instance fingerprinting, live-context precedence, role isolation,
models.dev inheritance and outages, privacy of local paths/templates, and
HTTP-200 SSE error envelopes. The repository typecheck and focused model,
provider, composer, diagnostics, and presentation suites are required before
shipping.

## Primary references

- [LM Studio native REST API](https://lmstudio.ai/docs/developer/rest/list)
- [llama.cpp server `/props`](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)
- [Ollama API schema](https://github.com/ollama/ollama/blob/main/docs/openapi.yaml)
- [OpenCode LLM model-catalog design](https://github.com/anomalyco/opencode/blob/dev/packages/llm/DESIGN.md)
- [models.dev catalog](https://models.dev/)
- [Anthropic thinking](https://platform.claude.com/docs/en/build-with-claude/thinking) and [preserved thinking](https://platform.claude.com/docs/en/build-with-claude/preserved-thinking)
- [Anthropic mid-conversation system messages](https://platform.claude.com/docs/en/build-with-claude/mid-conversation-system-messages)
- [OpenAI reasoning items](https://developers.openai.com/api/docs/guides/reasoning)
- [Gemini thought signatures](https://ai.google.dev/gemini-api/docs/generate-content/thought-signatures)
- [OpenRouter reasoning tokens](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens)
- [DeepSeek thinking mode](https://api-docs.deepseek.com/guides/thinking_mode)

## Picker facts (`modelChoices`)

`ModelChoice` (`models/model-choices.ts`) carries, beside `provider`, `providerLabel` and `model`, the optional facts `modelChoiceFacts` (`models/model-choice-facts.ts`) reads from the evidence this plane already holds — clients show them and never derive them from the id. Keys are present only when known, in this order:

- `displayName` — the user's own `label` on the checked entry (Providers › Your models › Rename) when set; else the serving descriptor's reported name (LM Studio `display_name`, Anthropic / Gemini listings) or the listing row's `name`; omitted when it equals the id. A label never changes the entry's identity (`provider` + `model`).
- `contextTokens` — the window the server serves (probe sources `lmstudio-loaded`, `ollama-loaded`, `llama-cpp-props`, `provider-model`), else the descriptor's or listing row's reported window, cut to a window learned from a rejected request. Absent for a model LM Studio reports as not loaded, and for an architecture maximum or a plan (`lmstudio-max`, `ollama-model`, `ollama-planned`).
- `hosting` — `local` (loopback, LAN, tailnet; `servesAsLocalStack`) or `hosted`, from the endpoint the provider talks to; absent without an endpoint.
- `loaded` — whether the model is in memory now, only where the provider's own listing says so: LM Studio's native `/api/v1/models` (or `/api/v0/models`), read once per live catalog listing (`ModelDiscoveryService.recordNativeListing`, descriptor field `loaded`). Never sent for Ollama, llama.cpp, other OpenAI-compatible servers or hosted providers.
