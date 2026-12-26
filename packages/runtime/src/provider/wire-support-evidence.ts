/**
 * Wire support evidence — what Mokun has LEARNED about one serving identity
 * (endpoint + model + fingerprints) from real traffic, and the support level
 * that evidence adds up to. Sibling of `system-placement-capability.ts`.
 *
 * - Learn-once field omissions: a hosted endpoint that rejects a droppable
 *   field (`remote-wire-policy.ts` `dropParamsOnUnprocessable`) is retried
 *   without it, and the omission is latched so later turns neither repeat the
 *   400 nor flip payload bytes. A field whose loss changes WHAT the model does
 *   is reported as a degradation, never dropped silently.
 * - Learn-once field renames: a host that names the other spelling of the
 *   output-token limit (`wire-rejection.ts` `resolveUnprocessableRename`)
 *   is retried with that spelling, latched the same way. A rename keeps what
 *   the model does, so it never degrades the support level.
 * - Passive continuation probe: the first real request that replays native
 *   provider state (`provider-continuation.ts`) IS the probe — accepted or
 *   rejected, it is recorded at zero extra cost. No hidden paid request.
 *
 * Default is act: the run continues either way; evidence only informs.
 */

import {
  resolveEndpointDialect,
  servingCapabilityIdentityKey,
  type ServingCapabilityIdentity
} from "../models/request-context-identity.js";
import { resetToolGrammarEvidence } from "./tool-grammar-evidence.js";
import { isLocalServingProviderUrl } from "../models/provider-url-utils.js";
import { isKeyedCredentialProvider, isLocalProvider } from "../models/provider-registry.js";
import { isOpenWeightFamilyCertified } from "../models/open-model-family-policy.js";

/** Tool forcing, reasoning, output shape and statelessness — not sampling. */
const SEMANTIC_DROP_FIELDS = new Set<string>([
  "tool_choice",
  "parallel_tool_calls",
  "response_format",
  "reasoning_effort",
  "thinking",
  "reasoning",
  "reasoning_split",
  "enable_thinking",
  "thinking_budget",
  "store"
]);

const learnedOmissions = new Map<string, Set<string>>();

export function classifyDroppedWireField(field: string): "sampling" | "semantic" {
  return SEMANTIC_DROP_FIELDS.has(field) ? "semantic" : "sampling";
}

/** Fields this serving identity already rejected — seed every new request with them. */
export function getLearnedOmittedWireFields(
  modelId: string,
  identity?: ServingCapabilityIdentity
): Set<string> {
  return new Set(learnedOmissions.get(servingCapabilityIdentityKey(modelId, identity)) ?? []);
}

/**
 * Latch a rejected field. Returns the field class when newly learned (and logs
 * it — `warn` for a semantic degradation), undefined when already known.
 */
export function recordLearnedOmittedWireField(
  modelId: string,
  field: string,
  identity?: ServingCapabilityIdentity
): "sampling" | "semantic" | undefined {
  const key = servingCapabilityIdentityKey(modelId, identity);
  const fields = learnedOmissions.get(key) ?? new Set<string>();
  if (fields.has(field)) return undefined;
  fields.add(field);
  learnedOmissions.set(key, fields);
  const fieldClass = classifyDroppedWireField(field);
  const line = `[provider] endpoint rejected "${field}" — omitting it for model=${modelId} endpoint=${resolveEndpointDialect(identity?.endpointUrl)} (${fieldClass})`;
  if (fieldClass === "semantic") console.warn(`${line}; behavior degraded`);
  else console.info(line);
  return fieldClass;
}

const learnedRenames = new Map<string, Map<string, string>>();

/** Renames this serving identity demanded, `from` → `to` — apply them to every new request. */
export function getLearnedWireRenames(
  modelId: string,
  identity?: ServingCapabilityIdentity
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    learnedRenames.get(servingCapabilityIdentityKey(modelId, identity)) ?? []
  );
}

/** Latch a demanded rename. Returns true when newly learned (and logs it). */
export function recordLearnedWireRename(
  modelId: string,
  rename: { from: string; to: string },
  identity?: ServingCapabilityIdentity
): boolean {
  const key = servingCapabilityIdentityKey(modelId, identity);
  const renames = learnedRenames.get(key) ?? new Map<string, string>();
  if (renames.has(rename.from)) return false;
  renames.set(rename.from, rename.to);
  learnedRenames.set(key, renames);
  console.info(
    `[provider] endpoint rejected "${rename.from}" — sending "${rename.to}" for model=${modelId} endpoint=${resolveEndpointDialect(identity?.endpointUrl)}`
  );
  return true;
}

// ── Passive continuation probe ────────────────────────────────────────────────

export type ContinuationReplayOutcome = "accepted" | "rejected";

const continuationOutcomes = new Map<string, ContinuationReplayOutcome>();

/** A rejection names the replayed state; an unrelated 400 proves nothing. */
const CONTINUATION_REJECTION_RE =
  /signature|thinking|reasoning|thought|encrypted_content|reasoning_details/i;

export function recordContinuationReplay(
  modelId: string,
  outcome: ContinuationReplayOutcome,
  identity?: ServingCapabilityIdentity
): void {
  const key = servingCapabilityIdentityKey(modelId, identity);
  // A rejection is sticky evidence; a later success does not erase it.
  if (continuationOutcomes.get(key) === "rejected") return;
  if (outcome === "rejected") {
    console.warn(
      `[provider] endpoint rejected replayed reasoning state for model=${modelId} endpoint=${resolveEndpointDialect(identity?.endpointUrl)}`
    );
  }
  continuationOutcomes.set(key, outcome);
}

export function getContinuationReplayOutcome(
  modelId: string,
  identity?: ServingCapabilityIdentity
): ContinuationReplayOutcome | undefined {
  return continuationOutcomes.get(servingCapabilityIdentityKey(modelId, identity));
}

function isContinuationRejection(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const status = (error as { status?: number }).status;
  if (status !== 400 && status !== 422) return false;
  const body = (error as { providerBody?: string }).providerBody ?? "";
  return CONTINUATION_REJECTION_RE.test(`${error.message}\n${body}`);
}

/**
 * Wrap a gateway stream: when the request replayed native state, a completed
 * stream records "accepted" and a state-naming 400/422 records "rejected".
 * A stream the caller's abort ended quietly proves nothing and records nothing.
 */
export async function* observeContinuationReplay<T>(
  replayed: boolean,
  modelId: string,
  identity: ServingCapabilityIdentity | undefined,
  chunks: AsyncIterable<T>,
  abortSignal?: AbortSignal
): AsyncGenerator<T> {
  if (!replayed) {
    yield* chunks;
    return;
  }
  try {
    yield* chunks;
    if (!abortSignal?.aborted) recordContinuationReplay(modelId, "accepted", identity);
  } catch (error) {
    if (isContinuationRejection(error)) recordContinuationReplay(modelId, "rejected", identity);
    throw error;
  }
}

// ── Support level ─────────────────────────────────────────────────────────────

/**
 * - `degraded`: evidence that behavior-changing fields or replayed state are
 *   being refused for this exact serving identity.
 * - `probed`: a real request replayed native state and was accepted.
 * - `certified`: the wire family has round-trip conformance tests in Mokun.
 * - `documented`: a known provider row, no family conformance suite.
 * - `unknown`: a custom endpoint Mokun knows nothing about yet.
 */
export type ProviderSupportLevel = "degraded" | "probed" | "certified" | "documented" | "unknown";

export interface ProviderSupport {
  level: ProviderSupportLevel;
  reasons: string[];
}

/** Wire families with golden round-trip tests (provider-continuation, anthropic-content-wire, responses, 422). */
const CERTIFIED_PROVIDERS = new Set(["anthropic", "openai", "gemini", "openrouter", "deepseek"]);
const DOCUMENTED_PROVIDERS = new Set(["azure", "mistral", "xai", "groq", "together", "fireworks"]);

export function resolveProviderSupport(args: {
  provider?: string | undefined;
  modelId: string;
  identity?: ServingCapabilityIdentity | undefined;
}): ProviderSupport {
  const key = servingCapabilityIdentityKey(args.modelId, args.identity);
  const semanticOmissions = [...(learnedOmissions.get(key) ?? [])].filter(
    (field) => classifyDroppedWireField(field) === "semantic"
  );
  const replay = continuationOutcomes.get(key);
  const reasons: string[] = [];
  if (semanticOmissions.length) {
    reasons.push(`endpoint refuses ${semanticOmissions.map((field) => `"${field}"`).join(", ")}`);
  }
  if (replay === "rejected") reasons.push("endpoint rejected replayed reasoning state");
  if (reasons.length) return { level: "degraded", reasons };
  if (replay === "accepted") {
    return { level: "probed", reasons: ["reasoning state round trip accepted live"] };
  }
  const provider = args.provider ?? "";
  if (CERTIFIED_PROVIDERS.has(provider)) {
    return { level: "certified", reasons: ["wire family has round-trip conformance tests"] };
  }
  const endpoint = args.identity?.endpointUrl;
  const local = endpoint ? isLocalServingProviderUrl(endpoint, provider) : false;
  if (local && isOpenWeightFamilyCertified(args.modelId)) {
    return { level: "certified", reasons: ["open-weight family pinned by the conformance matrix"] };
  }
  // Catalog providers are documented rows (`ProviderMeta.keyedCredentials`).
  if (
    DOCUMENTED_PROVIDERS.has(provider) ||
    isKeyedCredentialProvider(provider) ||
    isLocalProvider(provider)
  ) {
    return { level: "documented", reasons: ["known provider wire row"] };
  }
  return { level: "unknown", reasons: [] };
}

const structuredEnvelopeLeaks = new Set<string>();

/**
 * Learned from a structured-mode turn that ran WITH thinking and answered
 * something other than the envelope: this serving stack lets thinking text into
 * the grammar-constrained channel (or constrains from the first token), so
 * structured turns there run without it. Process-local — a server update is
 * retried by the next process. Returns true when newly learned.
 */
export function recordStructuredEnvelopeLeak(
  modelId: string,
  identity?: ServingCapabilityIdentity
): boolean {
  const key = servingCapabilityIdentityKey(modelId, identity);
  if (structuredEnvelopeLeaks.has(key)) return false;
  structuredEnvelopeLeaks.add(key);
  console.warn(
    `[wire-support] ${modelId}: thinking breaks the structured tool envelope — structured turns run without thinking`
  );
  return true;
}

export function hasStructuredEnvelopeLeak(
  modelId: string,
  identity?: ServingCapabilityIdentity
): boolean {
  return structuredEnvelopeLeaks.has(servingCapabilityIdentityKey(modelId, identity));
}

/** Test hook — clears every learned observation. */
export function resetWireSupportEvidence(): void {
  learnedOmissions.clear();
  learnedRenames.clear();
  continuationOutcomes.clear();
  resetToolGrammarEvidence();
  structuredEnvelopeLeaks.clear();
}
