/**
 * Hosted transport adaptivity — patience / stall / generation ceilings for
 * non-loopback providers, without Azure-specific business logic.
 *
 * Complements model adaptivity: model knobs steer the loop; transport knobs
 * steer the wire (stalls, mid-stream turn recovery, completion caps).
 */

import {
  CircuitOpenError,
  isLocalRequestFailure,
  ProviderStreamError
} from "./openai-error-mapping.js";
import {
  isModelOutputRejection,
  isQuotaExhaustedError,
  isRequestFaultInStream
} from "./provider-error-classes.js";
import { isLoopbackProviderUrl } from "../models/provider-url-utils.js";
import { truncate } from "../utils/text-utils.js";

export interface HostedTransportPolicy {
  /** True when the endpoint is non-loopback (Azure, OpenAI, OpenRouter, …). */
  hosted: boolean;
  /**
   * Max idle time between SSE body chunks before aborting as stalled.
   * Hosted thinking models often pause longer than local decode.
   */
  streamIdleTimeoutMs: number;
  /** How many mid-stream disconnect recoveries in a row; a tool batch refunds them. */
  maxTransportRecoveries: number;
  /** Initial backoff after a clean turn discard. */
  retryInitialDelayMs: number;
  /** Cap for exponential backoff when Retry-After headers are absent. */
  retryMaxDelayMs: number;
  /**
   * Recoveries in a row while the endpoint is not serving yet (connect refused,
   * 502/503). A local server that restarts or loads a model needs far more
   * patience than a dropped stream.
   */
  serverStartRecoveries: number;
  /** Backoff cap while waiting for an endpoint that is not serving yet. */
  serverStartMaxDelayMs: number;
}

/**
 * Idle patience on a loopback stream: a local decode paces its chunks, so a silence this long is
 * a stuck server rather than a slow model.
 * @provenance design
 */
const LOOPBACK_STREAM_IDLE_MS = 120_000;
/**
 * Idle patience on a hosted stream: thinking and queueing models pause longer between chunks
 * than a local decode.
 * @provenance design
 */
const HOSTED_STREAM_IDLE_MS = 300_000;

/** Loopback / unknown: keep today’s tighter stall and fewer recoveries. */
export const LOOPBACK_TRANSPORT: HostedTransportPolicy = {
  hosted: false,
  streamIdleTimeoutMs: LOOPBACK_STREAM_IDLE_MS,
  maxTransportRecoveries: 2,
  retryInitialDelayMs: 500,
  retryMaxDelayMs: 8_000,
  // @provenance cap: 6 recoveries at 0.5 s doubling to 15 s wait about 30 s in total.
  serverStartRecoveries: 6,
  // @provenance cap
  serverStartMaxDelayMs: 15_000
};

/**
 * Hosted: longer inter-chunk patience (thinking / queueing), more recoveries,
 * longer backoff. No generation ceiling: a fixed cap cuts a thinking
 * model's turn mid-write. Output length is bounded by the model's stated limit
 * (`outputTokenLimit`) and the served window.
 */
export const HOSTED_TRANSPORT: HostedTransportPolicy = {
  hosted: true,
  streamIdleTimeoutMs: HOSTED_STREAM_IDLE_MS,
  maxTransportRecoveries: 5,
  retryInitialDelayMs: 2_000,
  retryMaxDelayMs: 30_000,
  serverStartRecoveries: 5,
  serverStartMaxDelayMs: 30_000
};

/**
 * Resolve transport policy from the provider base URL.
 * Missing / unparseable URL → loopback defaults (safer for local regressions).
 */
export function resolveHostedTransportPolicy(args?: { baseUrl?: string }): HostedTransportPolicy {
  const baseUrl = args?.baseUrl?.trim();
  if (!baseUrl) return LOOPBACK_TRANSPORT;
  if (isLoopbackProviderUrl(baseUrl)) return LOOPBACK_TRANSPORT;
  return HOSTED_TRANSPORT;
}

/** Exponential backoff with OpenCode-shaped caps; Retry-After wins when present. */
export function resolveTransportRetryDelayMs(args: {
  attempt: number;
  policy: HostedTransportPolicy;
  retryAfterMs?: number;
  serverNotServing?: boolean;
}): number {
  if (typeof args.retryAfterMs === "number" && Number.isFinite(args.retryAfterMs)) {
    return Math.max(0, Math.min(Math.ceil(args.retryAfterMs), 2_147_483_647));
  }
  const exp = args.policy.retryInitialDelayMs * 2 ** Math.max(0, args.attempt - 1);
  return Math.min(
    exp,
    args.serverNotServing ? args.policy.serverStartMaxDelayMs : args.policy.retryMaxDelayMs
  );
}

/**
 * The endpoint is not serving yet: the connect failed (`fetch` rejects with a
 * TypeError and the socket error as cause) or a gateway/proxy answered 502/503
 * (a local server loading its model).
 */
export function isServerNotServing(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const status = (error as { status?: unknown }).status;
  if (status === 502 || status === 503) return true;
  return (
    error.name === "ProviderNetworkError" &&
    (error as { cause?: unknown }).cause instanceof TypeError
  );
}

/** Recoveries in a row the ladder grants this failure on this endpoint. */
export function transportRecoveryLimit(policy: HostedTransportPolicy, error: unknown): number {
  return isServerNotServing(error) ? policy.serverStartRecoveries : policy.maxTransportRecoveries;
}

/** Whole seconds a delay shows as; never below one. */
export function delaySeconds(delayMs: number): number {
  return Math.max(1, Math.ceil(delayMs / 1000));
}

/** The model-facing retry line (recovery-mode evidence); the user's line is a catalog notice. */
export function formatTransportRetryNotice(args: {
  attempt: number;
  limit: number;
  delayMs: number;
  cause: string;
  rateLimited?: boolean;
  serverNotServing?: boolean;
}): string {
  const seconds = delaySeconds(args.delayMs);
  const shortCause = truncate(args.cause.replace(/\s+/g, " ").trim(), 120, "");
  const lead = args.rateLimited
    ? "Provider rate limit reached"
    : args.serverNotServing
      ? "Provider is not answering"
      : "Provider stream dropped";
  return (
    `${lead} (${shortCause}). ` +
    `Mokun is retrying in ${seconds}s (attempt ${args.attempt}/${args.limit}).`
  );
}

/**
 * HTTP statuses every gateway retries before the first chunk. 529 is
 * Anthropic's "overloaded"; the rest are the usual transient class.
 */
export const PROVIDER_TRANSIENT_STATUS_CODES: ReadonlySet<number> = new Set([
  408, 409, 429, 500, 502, 503, 504, 529
]);

/** Provider-requested delay from `retry-after-ms` / `retry-after` (seconds or HTTP date). */
export function parseRetryAfterMs(headers: Record<string, string> | undefined): number | undefined {
  if (!headers) return undefined;
  const retryAfterMs = headers["retry-after-ms"];
  if (retryAfterMs) {
    const parsed = Number.parseFloat(retryAfterMs);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  const retryAfter = headers["retry-after"];
  if (!retryAfter) return undefined;
  const asSeconds = Number.parseFloat(retryAfter);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) return Math.ceil(asSeconds * 1000);
  const asDate = Date.parse(retryAfter) - Date.now();
  if (Number.isFinite(asDate) && asDate > 0) return Math.ceil(asDate);
  return undefined;
}

/** `Retry-After` carried on a provider HTTP error (`makeProviderHttpError`). */
export function extractRetryAfterMs(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  if (error instanceof CircuitOpenError) return error.retryAfterMs;
  return parseRetryAfterMs((error as { providerHeaders?: Record<string, string> }).providerHeaders);
}

/**
 * Whether a failed request may be retried before any output reached the
 * caller: network failures, internal timeouts, transient HTTP statuses, an
 * error inside an accepted stream that does not blame the request.
 * Request-layout and request-preparation errors (our own bad request) never
 * retry, and neither does a refused model output (`isModelOutputRejection`,
 * often an HTTP 500): a blind replay would resample without telling the model
 * what was wrong and outside any recovery budget — the loop's malformed-call
 * recovery owns it.
 */
export function isTransientProviderError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (isLocalRequestFailure(error)) return false;
  if (isModelOutputRejection(error)) return false;
  // An open breaker closes by itself once its window passes: waiting it out is a retry.
  if (error instanceof CircuitOpenError) return true;
  if (error.name === "ProviderNetworkError" || error.name === "AbortError") return true;
  const status = (error as { status?: number }).status;
  if (error instanceof ProviderStreamError) {
    if (isRequestFaultInStream(error)) return false;
    if (status === undefined) return true;
  }
  if (typeof status !== "number" || !PROVIDER_TRANSIENT_STATUS_CODES.has(status)) return false;
  // A 429 for spent quota is the account's state, not a passing rate limit.
  return !(status === 429 && isQuotaExhaustedError(error));
}

/**
 * A passing rate limit (tokens / requests per minute): HTTP 429 that is not
 * spent quota. The request never started, so re-asking it after the provider's
 * own `Retry-After` is safe.
 */
export function isTransientRateLimit(error: unknown): boolean {
  return (error as { status?: unknown } | null)?.status === 429 && isTransientProviderError(error);
}

/**
 * Longest server-dictated `Retry-After` the orchestrator's transport recovery
 * waits out; rate-limit windows are minute-scale, a longer ask is a quota the
 * user has to resolve.
 * @provenance cap
 */
export const TRANSPORT_RETRY_AFTER_MAX_MS = 300_000;

/**
 * Whether a failed attempt says something about the provider's health (the
 * circuit breaker's input): transient failures and errors with no HTTP verdict.
 * A request the server rejected on its merits (400/401/403/404/413, spent
 * quota), a rate limit (the account's pace, not the provider's health), our
 * own bad layout and a refused model output do not.
 */
export function isProviderHealthFailure(error: unknown): boolean {
  if (isTransientRateLimit(error)) return false;
  if (isTransientProviderError(error)) return true;
  if (!(error instanceof Error)) return true;
  if (isLocalRequestFailure(error) || isModelOutputRejection(error)) return false;
  if (error instanceof ProviderStreamError) return false;
  return typeof (error as { status?: unknown }).status !== "number";
}
