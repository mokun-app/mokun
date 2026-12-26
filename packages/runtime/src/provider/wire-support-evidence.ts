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

import path from "node:path";

import {
  resolveEndpointDialect,
  servingCapabilityIdentityKey,
  type ServingCapabilityIdentity
} from "../models/request-context-identity.js";
import { isLocalServingProviderUrl } from "../models/provider-url-utils.js";
import { isKeyedCredentialProvider, isLocalProvider } from "../models/provider-registry.js";
import { isOpenWeightFamilyCertified } from "../models/open-model-family-policy.js";
import { readVersionedStoreOutcomeSync, writeVersionedStoreSync } from "../utils/storage-kit.js";
import { isRecord } from "../utils/unknown-record.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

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

/**
 * How far one serving identity has left the strict tool grammar, because that
 * grammar writes declared keys in declared order and a model that writes them
 * in another order loses arguments. Absent: strict tools.
 *
 * - `unforced`: the native channel without `strict` — a server that builds its
 *   grammar from that flag (Splash) then lets the model write any order, and
 *   still parses the model's own call syntax.
 * - `free`: unforced, and a call since wrote declared keys out of order. No
 *   grammar orders them, so a key missing later is the model's own.
 * - `text`: still ordered without `strict` — the in-band text transport.
 */
export type ToolGrammarRung = "unforced" | "free" | "text";

const TOOL_GRAMMAR_RUNGS: readonly string[] = ["unforced", "free", "text"];

const toolGrammarRungs = new Map<string, ToolGrammarRung>();

const ORDER_GRAMMAR_STORE_FILE = "wire-support-evidence.json";
/** @provenance contract */
const ORDER_GRAMMAR_SCHEMA_VERSION = 2;

function isRungTable(value: unknown): value is Record<string, ToolGrammarRung> {
  return (
    isRecord(value) &&
    Object.values(value).every((rung) => TOOL_GRAMMAR_RUNGS.includes(rung as string))
  );
}

/** Version 1 listed the identities seen ordering under `strict`: their next rung is to drop it. */
function migrateOrderedList(
  payload: Record<string, unknown>,
  fromVersion: number
): Record<string, ToolGrammarRung> | null {
  const keys = payload.data;
  if (fromVersion !== 1 || !Array.isArray(keys)) return null;
  return Object.fromEntries(
    keys.filter((key): key is string => typeof key === "string").map((key) => [key, "unforced"])
  );
}

const ORDER_GRAMMAR_STORE_OPTIONS = { validate: isRungTable, migrate: migrateOrderedList };

let orderGrammarStorePath: string | undefined;
let orderGrammarStoreLoaded = false;

/**
 * Order enforcement belongs to the serving stack, not to one model's weights:
 * the verdict is also filed under the stack (provider + endpoint, no model, no
 * fingerprints), so a model or instance never seen there starts from it.
 */
function toolGrammarStackKey(identity: ServingCapabilityIdentity = {}): string | undefined {
  if (!identity.endpointUrl) return undefined;
  return servingCapabilityIdentityKey("", {
    provider: identity.provider ?? "openai-compatible",
    endpointUrl: identity.endpointUrl
  });
}

const RUNG_ORDER: readonly ToolGrammarRung[] = ["unforced", "free", "text"];

/** Stores written before the stack verdict existed: the highest rung seen per endpoint stands for it. */
function backfillStackRungs(): void {
  for (const [key, rung] of [...toolGrammarRungs]) {
    const parsed: unknown = JSON.parse(key);
    if (!isRecord(parsed) || parsed.modelId === "") continue;
    const stackKey = JSON.stringify({
      provider: parsed.provider,
      endpoint: parsed.endpoint,
      modelId: "",
      templateFingerprint: null,
      instanceFingerprint: null
    });
    const known = toolGrammarRungs.get(stackKey);
    if (!known || RUNG_ORDER.indexOf(rung) > RUNG_ORDER.indexOf(known)) {
      toolGrammarRungs.set(stackKey, rung);
    }
  }
}

/** The gateway reports an unconfigured provider as `openai-compatible`; its payload builder names none. */
function toolGrammarKey(modelId: string, identity: ServingCapabilityIdentity = {}): string {
  return servingCapabilityIdentityKey(modelId, {
    ...identity,
    provider: identity.provider ?? "openai-compatible"
  });
}

/**
 * Keep the grammar observations across restarts. Each costs a failed call to
 * learn (and on the text rung a full re-prefill), so they outlive the process.
 * Without a directory they stay process-local.
 */
export function configureWireSupportEvidenceStore(directory: string | undefined): void {
  const next = directory ? path.join(directory, ORDER_GRAMMAR_STORE_FILE) : undefined;
  if (next === orderGrammarStorePath) return;
  orderGrammarStorePath = next;
  orderGrammarStoreLoaded = false;
}

function ensureOrderGrammarLoaded(): void {
  if (orderGrammarStoreLoaded || !orderGrammarStorePath) return;
  orderGrammarStoreLoaded = true;
  const outcome = readVersionedStoreOutcomeSync<Record<string, ToolGrammarRung>>(
    orderGrammarStorePath,
    { schemaVersion: ORDER_GRAMMAR_SCHEMA_VERSION, ...ORDER_GRAMMAR_STORE_OPTIONS }
  );
  if (outcome.state === "io") orderGrammarStoreLoaded = false;
  if (outcome.state !== "ok") return;
  for (const [key, rung] of Object.entries(outcome.data)) toolGrammarRungs.set(key, rung);
  backfillStackRungs();
}

function persistOrderGrammar(): void {
  if (!orderGrammarStorePath) return;
  try {
    writeVersionedStoreSync(
      orderGrammarStorePath,
      ORDER_GRAMMAR_SCHEMA_VERSION,
      Object.fromEntries(toolGrammarRungs),
      ORDER_GRAMMAR_STORE_OPTIONS
    );
  } catch (error) {
    // An optimization: the next process relearns it.
    noteSuppressedError("wire-support-evidence.persistOrderGrammar", error, "best-effort");
  }
}

function latchToolGrammarRung(
  modelId: string,
  identity: ServingCapabilityIdentity | undefined,
  rung: ToolGrammarRung
): void {
  toolGrammarRungs.set(toolGrammarKey(modelId, identity), rung);
  const stackKey = toolGrammarStackKey(identity);
  if (stackKey) toolGrammarRungs.set(stackKey, rung);
  persistOrderGrammar();
}

/**
 * Where this serving identity stands: its own observation, else the stack's
 * verdict. The text rung is inherited only as `unforced` — in-band transport
 * is entered on the identity's own evidence, never by a stranger's.
 */
export function toolGrammarRung(
  modelId: string,
  identity?: ServingCapabilityIdentity
): ToolGrammarRung | undefined {
  ensureOrderGrammarLoaded();
  const own = toolGrammarRungs.get(toolGrammarKey(modelId, identity));
  if (own) return own;
  const stackKey = toolGrammarStackKey(identity);
  const stack = stackKey ? toolGrammarRungs.get(stackKey) : undefined;
  return stack === "text" ? "unforced" : stack;
}

/**
 * One response lost arguments to declared order: a mangled key (`"code] "`,
 * `"path a.pdf"`) or a target key the grammar foreclosed. Climbs one rung and
 * returns where the identity stands. `strictSent`: whether Mokun marks this
 * endpoint's tools `strict` — where it does not, dropping the mark changes
 * nothing, so the first evidence already takes the text rung.
 */
export function recordArgumentOrderEvidence(
  modelId: string,
  identity: ServingCapabilityIdentity | undefined,
  strictSent: boolean
): ToolGrammarRung {
  const current = toolGrammarRung(modelId, identity);
  if (current === "free" || current === "text") return current;
  const next: ToolGrammarRung = current === undefined && strictSent ? "unforced" : "text";
  latchToolGrammarRung(modelId, identity, next);
  console.warn(
    `[wire-support] ${modelId}: the endpoint's tool grammar enforces declared argument order — ${
      next === "text" ? "tool calls move to the text transport" : "tools go without strict"
    }`
  );
  return next;
}

/** A call on the `unforced` rung wrote declared keys out of order. */
export function recordFreeArgumentOrder(
  modelId: string,
  identity?: ServingCapabilityIdentity
): void {
  if (toolGrammarRung(modelId, identity) !== "unforced") return;
  latchToolGrammarRung(modelId, identity, "free");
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
  toolGrammarRungs.clear();
  structuredEnvelopeLeaks.clear();
  orderGrammarStorePath = undefined;
  orderGrammarStoreLoaded = false;
}
