/**
 * Learn-once system-message placement capability.
 *
 * Catalog profiles seed known templates (`systemPlacement: "leading_only"`).
 * Unknown models start as `leading_or_interleaved`. When the serving stack
 * rejects with a clear "system must lead" Jinja/layout signal, we escalate to
 * `leading_only`, stick that per serving endpoint/model, and let the existing placement plane
 * (`renderStrictLocalMessageSequence`) reshape the next request — one retry,
 * not a rotating method list (KV: pay at most one re-prefill after learning).
 */

import type { ProviderSystemPlacement } from "../provider/openai-provider-types.js";
import {
  servingCapabilityIdentityKey,
  type ServingCapabilityIdentity
} from "../provider/request-context-identity.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

/** Sticky learned placements — only escalate toward stricter contracts. */
const learnedPlacementByServing = new Map<string, ProviderSystemPlacement>();

/**
 * Qwen / llama.cpp chat templates raise this when a non-leading system row
 * reaches Jinja (`raise_exception('System message must be at the beginning.')`);
 * message APIs without mid-conversation system rows reject the role itself
 * (`Unexpected role "system"`). Strict-alternation templates (Gemma-style
 * `Conversation roles must alternate user/assistant/…`) reject two user rows in
 * a row (document context + request, or an aborted request + the next one):
 * the strict sequence also merges consecutive roles, so the same one-time
 * escalation covers them. Keep the matcher narrow so OOM / generic 500s do not
 * flip placement.
 */
const STRICT_LEADING_SYSTEM_RE =
  /system\s+message\s+must\s+be\s+at\s+the\s+beginning|system\s+messages?\s+must\s+(?:come\s+)?first|only\s+(?:one\s+)?leading\s+system|unexpected\s+role\s+[\\"'`]*system\b|roles\s+must\s+alternate/i;

const UNKNOWN_MODEL_KEY = "";

function providerDiagnostics(error: unknown): {
  status?: number;
  responseBodyPreview?: string;
} {
  if (!(error instanceof Error)) return {};
  const providerError = error as Error & {
    status?: number;
    providerDiagnostics?: { status?: number; responseBodyPreview?: string };
  };
  return {
    ...(providerError.providerDiagnostics ?? {}),
    ...(providerError.status ? { status: providerError.status } : {})
  };
}

/** Test hook — clears every learned placement. */
export function resetLearnedSystemPlacement(): void {
  learnedPlacementByServing.clear();
}

export function getLearnedSystemPlacement(
  modelId = UNKNOWN_MODEL_KEY,
  identity?: ServingCapabilityIdentity
): ProviderSystemPlacement | undefined {
  return learnedPlacementByServing.get(servingCapabilityIdentityKey(modelId, identity));
}

/**
 * Record an evidence-backed placement. Only `leading_only` is learned today —
 * we never downgrade a catalog or prior learn to interleaved.
 */
export function recordLearnedSystemPlacement(
  modelId: string,
  placement: ProviderSystemPlacement,
  identity?: ServingCapabilityIdentity
): void {
  if (placement !== "leading_only") return;
  learnedPlacementByServing.set(
    servingCapabilityIdentityKey(modelId || UNKNOWN_MODEL_KEY, identity),
    "leading_only"
  );
}

/**
 * Effective wire placement: learned strictness wins over catalog/default.
 * Catalog `leading_only` stays strict without a live failure.
 */
export function resolveEffectiveSystemPlacement(
  modelId: string,
  preferred?: ProviderSystemPlacement,
  identity?: ServingCapabilityIdentity
): ProviderSystemPlacement {
  if (getLearnedSystemPlacement(modelId, identity) === "leading_only") return "leading_only";
  return preferred ?? "leading_or_interleaved";
}

function providerErrorHaystack(error: unknown): string {
  const diagnostics = providerDiagnostics(error);
  const message = unknownErrorMessage(error, "");
  const body = diagnostics.responseBodyPreview ?? "";
  return `${message}\n${body}`;
}

/**
 * True when the provider rejected because the chat template forbids
 * non-leading system messages. Accepts 400/500 (LM Studio often wraps Jinja
 * raises as HTTP 500) when the body names the placement contract.
 */
export function isStrictLeadingSystemRejection(error: unknown): boolean {
  const diagnostics = providerDiagnostics(error);
  const status = diagnostics.status;
  if (status !== undefined && status !== 400 && status !== 422 && status !== 500) {
    return false;
  }
  return STRICT_LEADING_SYSTEM_RE.test(providerErrorHaystack(error));
}

/**
 * Whether a one-shot placement remediation can still help: the error is a
 * strict-leading rejection and the effective placement is not already strict.
 */
export function canRemediateStrictLeadingSystem(
  error: unknown,
  modelId: string,
  preferred?: ProviderSystemPlacement,
  identity?: ServingCapabilityIdentity
): boolean {
  if (!isStrictLeadingSystemRejection(error)) return false;
  return resolveEffectiveSystemPlacement(modelId, preferred, identity) !== "leading_only";
}
