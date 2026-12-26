/**
 * Transport recovery — a failure `isTransientProviderError` names (dropped
 * stream, unreachable or overloaded endpoint, rate limit) discards the partial
 * turn and retries after backoff. Never HTTP-replays a stream that already
 * delivered chunks (gateway invariant). Patient retries that never
 * duplicate an orphaned turn.
 */

import { delayMs } from "../../provider/abort-delay.js";
import {
  delaySeconds,
  extractRetryAfterMs,
  formatTransportRetryNotice,
  isServerNotServing,
  isTransientRateLimit,
  resolveHostedTransportPolicy,
  TRANSPORT_RETRY_AFTER_MAX_MS,
  resolveTransportRetryDelayMs,
  type HostedTransportPolicy
} from "../../provider/hosted-transport-policy.js";
export { extractRetryAfterMs } from "../../provider/hosted-transport-policy.js";
import {
  buildTransportRetryRecoveryMode,
  type RecoveryModeState
} from "../policy/recovery/recovery-mode.js";
import type { TransportRetryDiscard } from "../../contracts/agent-state.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export const TRANSPORT_STREAM_RECOVERY_BUDGET_KEY = "transport_stream";

/** What `recordRecovery` records for a transport retry. */
export function describeTransportFailure(error: unknown): {
  subject: string;
  causeCode: string;
  remedy: string;
} {
  if (isTransientRateLimit(error)) {
    return {
      subject: "provider rate limit",
      causeCode: "provider_rate_limit",
      remedy: "wait for the provider's retry window and re-ask the turn"
    };
  }
  return {
    subject: "provider transport failure",
    causeCode: "provider_stream_transport",
    remedy: "discard the partial stream and retry the turn after backoff"
  };
}

export interface TransportRecoveryPlan {
  policy: HostedTransportPolicy;
  /** Absent when the server refused the request: no partial output, nothing to steer about. */
  mode?: RecoveryModeState;
  /** Model-facing line (recovery-mode evidence); carries the raw provider error. */
  notice: string;
  /** What the user reads, structured so each client language renders it. */
  discard: TransportRetryDiscard;
  delayMs: number;
  attempt: number;
  limit: number;
}

export function buildTransportRecoveryPlan(args: {
  error: unknown;
  attempt: number;
  limit: number;
  baseUrl?: string;
}): TransportRecoveryPlan {
  const policy = resolveHostedTransportPolicy(
    args.baseUrl !== undefined ? { baseUrl: args.baseUrl } : undefined
  );
  const cause = unknownErrorMessage(args.error);
  const retryAfterMs = extractRetryAfterMs(args.error);
  const serverNotServing = isServerNotServing(args.error);
  const delay = resolveTransportRetryDelayMs({
    attempt: args.attempt,
    policy,
    serverNotServing,
    ...(retryAfterMs !== undefined ? { retryAfterMs } : {})
  });
  const rateLimited = isTransientRateLimit(args.error);
  const notice = formatTransportRetryNotice({
    attempt: args.attempt,
    limit: args.limit,
    delayMs: delay,
    cause,
    rateLimited,
    serverNotServing
  });
  const refused =
    serverNotServing || typeof (args.error as { status?: unknown } | null)?.status === "number";
  return {
    policy,
    ...(refused ? {} : { mode: buildTransportRetryRecoveryMode(cause) }),
    notice,
    discard: {
      variant: "provider_retry",
      failure: rateLimited ? "rate_limited" : serverNotServing ? "not_serving" : "stream_dropped",
      seconds: delaySeconds(delay),
      attempt: args.attempt,
      limit: args.limit
    },
    delayMs: delay,
    attempt: args.attempt,
    limit: args.limit
  };
}

/** The user's line for a `Retry-After` longer than Mokun waits. */
export function retryAfterTooLongDiscard(retryAfterMs: number): TransportRetryDiscard {
  return {
    variant: "provider_wait_too_long",
    seconds: Math.ceil(retryAfterMs / 1000),
    maxSeconds: TRANSPORT_RETRY_AFTER_MAX_MS / 1000
  };
}

/** Abort-aware wait before the next assemble+stream turn. */
export async function waitForTransportRetry(
  plan: TransportRecoveryPlan,
  abortSignal?: AbortSignal
): Promise<void> {
  await delayMs(plan.delayMs, abortSignal);
}
