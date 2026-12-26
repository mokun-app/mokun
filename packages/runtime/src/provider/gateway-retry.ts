/** The one gateway retry loop: retries a request before any output reached the caller. */

import { delayMs } from "../utils/abort-delay.js";
import { providerAbortError } from "./openai-error-mapping.js";
import type { ProviderConfig } from "./openai-provider-types.js";
import { extractRetryAfterMs, isTransientProviderError } from "./hosted-transport-policy.js";

/**
 * Cap for a single pre-first-chunk retry delay inside a gateway.
 * @provenance cap
 */
export const GATEWAY_RETRY_MAX_DELAY_MS = 30_000;

/**
 * Delay before gateway retry `attempt` (1-based): the provider's Retry-After
 * when present, else exponential backoff with jitter.
 */
export function resolveGatewayRetryDelayMs(args: {
  error: unknown;
  attempt: number;
  baseDelayMs: number;
  random?: () => number;
}): number {
  const requested = extractRetryAfterMs(args.error);
  if (requested !== undefined) return Math.min(requested, GATEWAY_RETRY_MAX_DELAY_MS);
  const exponential = args.baseDelayMs * 2 ** Math.max(0, args.attempt - 1);
  const jitter = Math.floor((args.random ?? Math.random)() * args.baseDelayMs);
  return exponential + jitter;
}

export interface GatewayRetryOptions {
  /** Attempts that spend the retry budget (`maxRetries + 1`). */
  maxAttempts: number;
  baseDelayMs: number;
  abortSignal?: AbortSignal;
  /**
   * A re-attempt that does not spend the budget (a learned wire fallback such
   * as a dropped unsupported field). Consulted only before any output reached
   * the caller; bounded by {@link GATEWAY_FREE_REATTEMPT_LIMIT}.
   */
  reattemptWithoutBudget?: (error: unknown) => boolean;
  /**
   * Every request that ended in failure, once (circuit breaker): the gateway's
   * own retries of one request are one failure, so a recovery ladder above is
   * not cut short by the breaker it feeds.
   */
  onRequestFailed?: (error: unknown) => void;
}

/**
 * Budget-spending retries of one request when settings name none.
 * @provenance design
 */
export const DEFAULT_GATEWAY_MAX_RETRIES = 2;

/**
 * First backoff step between retries when settings name none.
 * @provenance design
 */
const DEFAULT_GATEWAY_RETRY_BASE_DELAY_MS = 250;

/** The retry fields every gateway config carries, filled with the defaults. */
export function gatewayRetryDefaults(
  config: Pick<ProviderConfig, "maxRetries" | "retryBaseDelayMs">
): { maxRetries: number; retryBaseDelayMs: number } {
  return {
    maxRetries: config.maxRetries ?? DEFAULT_GATEWAY_MAX_RETRIES,
    retryBaseDelayMs: config.retryBaseDelayMs ?? DEFAULT_GATEWAY_RETRY_BASE_DELAY_MS
  };
}

/** The retry-loop options every gateway starts from; a gateway adds its own fallbacks. */
export function gatewayRetryOptions(
  config: { maxRetries: number; retryBaseDelayMs: number },
  abortSignal?: AbortSignal
): GatewayRetryOptions {
  return {
    maxAttempts: config.maxRetries + 1,
    baseDelayMs: config.retryBaseDelayMs,
    ...(abortSignal ? { abortSignal } : {})
  };
}

/** The config fields a running gateway accepts a change of. */
export function applyGatewayConfigPatch(
  config: Pick<ProviderConfig, "requestTimeoutMs" | "maxRetries" | "streamIdleTimeoutMs">,
  patch: Partial<Pick<ProviderConfig, "requestTimeoutMs" | "maxRetries" | "streamIdleTimeoutMs">>
): void {
  if (patch.requestTimeoutMs !== undefined) config.requestTimeoutMs = patch.requestTimeoutMs;
  if (patch.streamIdleTimeoutMs !== undefined)
    config.streamIdleTimeoutMs = patch.streamIdleTimeoutMs;
  if (patch.maxRetries !== undefined) config.maxRetries = patch.maxRetries;
}

/**
 * Cap on budget-free re-attempts — a fallback hook can never loop forever.
 * @provenance cap
 */
export const GATEWAY_FREE_REATTEMPT_LIMIT = 8;

type RetryVerdict = "free" | "retry" | "throw";

async function decideRetry(
  options: GatewayRetryOptions,
  error: unknown,
  state: { attempt: number; free: number },
  delivered: boolean
): Promise<RetryVerdict> {
  if (
    !delivered &&
    state.free < GATEWAY_FREE_REATTEMPT_LIMIT &&
    options.reattemptWithoutBudget?.(error)
  ) {
    state.free += 1;
    return "free";
  }
  if (delivered || state.attempt >= options.maxAttempts || !isTransientProviderError(error)) {
    options.onRequestFailed?.(error);
    return "throw";
  }
  await delayMs(
    resolveGatewayRetryDelayMs({ error, attempt: state.attempt, baseDelayMs: options.baseDelayMs }),
    options.abortSignal
  );
  state.attempt += 1;
  return "retry";
}

/**
 * Non-streaming request with pre-response retry. Cancellation rethrows, and an
 * already-cancelled signal never issues the request.
 */
export async function requestWithGatewayRetry<T>(
  options: GatewayRetryOptions,
  run: () => Promise<T>
): Promise<T> {
  if (options.abortSignal?.aborted) throw providerAbortError();
  const state = { attempt: 1, free: 0 };
  for (;;) {
    try {
      return await run();
    } catch (error) {
      if (options.abortSignal?.aborted) throw error;
      if ((await decideRetry(options, error, state, false)) === "throw") throw error;
    }
  }
}

/** Callbacks that drive live progress UI and are safe to see twice. */
const LIVE_PROGRESS_CALLBACKS: ReadonlySet<PropertyKey> = new Set([
  "onPromptProgress",
  "onPromptDone"
]);

/**
 * Per-attempt telemetry: accounting callbacks (usage, first token, token
 * counts) are held until the attempt delivers its first chunk, so an attempt
 * that is retried never reports a prompt twice (calibration, provider floor,
 * TTFT). Live progress callbacks pass through.
 */
function attemptTelemetry<T extends object>(
  target: T | undefined
): { telemetry: T | undefined; commit: () => void } {
  if (!target) return { telemetry: undefined, commit: () => {} };
  let committed = false;
  const pending: Array<[PropertyKey, unknown[]]> = [];
  const forward = (key: PropertyKey, args: unknown[]): void => {
    const callback = Reflect.get(target, key) as unknown;
    if (typeof callback === "function")
      (callback as (...a: unknown[]) => unknown).apply(target, args);
  };
  const telemetry = new Proxy(target, {
    get(object, key) {
      const value = Reflect.get(object, key) as unknown;
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        if (committed || LIVE_PROGRESS_CALLBACKS.has(key)) forward(key, args);
        else pending.push([key, args]);
      };
    }
  });
  return {
    telemetry,
    commit: () => {
      if (committed) return;
      committed = true;
      for (const [key, args] of pending.splice(0)) forward(key, args);
    }
  };
}

/**
 * Streaming request with retry only BEFORE the first chunk reached the caller
 * — after that, replaying would duplicate output and the orchestrator's turn
 * recovery owns the failure. Cancellation ends the stream quietly.
 */
export async function* streamWithGatewayRetry<C, T extends object>(
  options: GatewayRetryOptions & { telemetry?: T },
  attempt: (telemetry: T | undefined) => AsyncGenerator<C>
): AsyncGenerator<C> {
  const state = { attempt: 1, free: 0 };
  for (;;) {
    const gate = attemptTelemetry(options.telemetry);
    let delivered = false;
    try {
      for await (const chunk of attempt(gate.telemetry)) {
        if (!delivered) gate.commit();
        delivered = true;
        yield chunk;
      }
      gate.commit();
      return;
    } catch (error) {
      if (options.abortSignal?.aborted) return;
      if ((await decideRetry(options, error, state, delivered)) === "throw") throw error;
    }
  }
}
