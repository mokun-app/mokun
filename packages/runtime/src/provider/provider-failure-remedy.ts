import type { DisplayPhrase } from "../contracts/presentation-types.js";
import type { ProviderFailureKind } from "./provider-error-copy.js";

/**
 * The one action a client offers beside "Continue" for a failure kind: where
 * the user fixes it. Closed set; clients map each to their own destination.
 * `open_context_settings` belongs to the context-window advisories, which are
 * not provider failures and so have no row here.
 */
export type ProviderFailureRemedy = "open_providers" | "pick_model" | "open_context_settings";

/** Every kind is mapped or explicitly without a remedy (`null`): a new kind fails the type check until decided. */
export const PROVIDER_FAILURE_REMEDY = {
  auth_missing: "open_providers",
  provider_unselected: "open_providers",
  provider_not_set_up: "open_providers",
  quota_exhausted: "open_providers",
  deployment_not_found: "open_providers",
  model_not_found: "pick_model",
  model_unloaded: "pick_model",
  local_model_failed: "open_providers",
  context_window_too_small: "pick_model",
  provider_unreachable: null,
  stream_stalled: null,
  provider_crashed: null,
  malformed_sse: null,
  model_output_rejected: null,
  client_cancelled: null,
  provider_rejected: null,
  rate_limited: null,
  timeout: null,
  circuit_open: null,
  invalid_layout: null,
  request_preparation: null,
  unknown: null
} as const satisfies Record<ProviderFailureKind, ProviderFailureRemedy | null>;

/** The remedy of a failure kind, absent when it has none (or the kind is unknown to this build). */
export function remedyOfFailureKind(kind: string): ProviderFailureRemedy | undefined {
  return (
    (PROVIDER_FAILURE_REMEDY as Record<string, ProviderFailureRemedy | null>)[kind] ?? undefined
  );
}

/** The structured args a `run_failed` notice carries beside its text: the copy phrase and the remedy. */
export function failureNoticeExtras(
  kind: string,
  copy: DisplayPhrase | undefined
): { copy?: DisplayPhrase; remedy?: ProviderFailureRemedy } {
  const remedy = remedyOfFailureKind(kind);
  return { ...(copy ? { copy } : {}), ...(remedy ? { remedy } : {}) };
}
