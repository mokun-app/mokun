import { describe, expect, it, vi } from "vitest";
import {
  HOSTED_TRANSPORT,
  LOOPBACK_TRANSPORT,
  extractRetryAfterMs,
  isProviderHealthFailure,
  isTransientProviderError,
  isTransientRateLimit,
  resolveHostedTransportPolicy,
  resolveTransportRetryDelayMs
} from "./hosted-transport-policy.js";
import { requestWithGatewayRetry } from "./gateway-retry.js";
import {
  CircuitOpenError,
  ProviderNetworkError,
  ProviderStreamError,
  makeProviderHttpError
} from "./openai-error-mapping.js";

describe("hosted-transport-policy", () => {
  it("treats loopback URLs as loopback transport", () => {
    expect(resolveHostedTransportPolicy({ baseUrl: "http://127.0.0.1:1234/v1" })).toEqual(
      LOOPBACK_TRANSPORT
    );
    expect(resolveHostedTransportPolicy({ baseUrl: "http://localhost:11434/v1" }).hosted).toBe(
      false
    );
  });

  it("treats Azure / OpenAI endpoints as hosted", () => {
    const azure = resolveHostedTransportPolicy({
      baseUrl: "https://my-resource.openai.azure.com/openai/v1"
    });
    expect(azure.hosted).toBe(true);
    expect(azure.streamIdleTimeoutMs).toBeGreaterThan(LOOPBACK_TRANSPORT.streamIdleTimeoutMs);
    expect(azure.maxTransportRecoveries).toBeGreaterThan(LOOPBACK_TRANSPORT.maxTransportRecoveries);
  });

  it("defaults missing URLs to loopback (safer for local regressions)", () => {
    expect(resolveHostedTransportPolicy({}).hosted).toBe(false);
  });

  it("honors Retry-After over exponential backoff", () => {
    expect(
      resolveTransportRetryDelayMs({
        attempt: 1,
        policy: HOSTED_TRANSPORT,
        retryAfterMs: 12_500
      })
    ).toBe(12_500);
  });

  it("caps exponential backoff without headers", () => {
    const delay = resolveTransportRetryDelayMs({ attempt: 10, policy: HOSTED_TRANSPORT });
    expect(delay).toBe(HOSTED_TRANSPORT.retryMaxDelayMs);
  });
});

describe("provider failure classes", () => {
  const quota429 = makeProviderHttpError(
    429,
    '{"error":{"message":"You exceeded your current plan.","type":"insufficient_quota","code":"insufficient_quota"}}'
  );
  const rate429 = makeProviderHttpError(
    429,
    '{"error":{"message":"Too many requests","type":"requests","code":"rate_limit_exceeded"}}'
  );

  it("retries a 429 rate limit but not a 429 for spent quota", () => {
    expect(isTransientProviderError(rate429)).toBe(true);
    expect(isTransientProviderError(quota429)).toBe(false);
  });

  it("tells a transient rate limit from spent quota and other statuses", () => {
    expect(isTransientRateLimit(rate429)).toBe(true);
    expect(isTransientRateLimit(quota429)).toBe(false);
    expect(isTransientRateLimit(makeProviderHttpError(503, "busy"))).toBe(false);
    expect(isTransientRateLimit(new ProviderNetworkError("Stream connection lost"))).toBe(false);
  });

  it("re-asks when an accepted stream breaks off without blaming the request", () => {
    for (const envelope of [
      undefined,
      { code: "upstream_interrupted" },
      { type: "server_error", code: 500 },
      { code: "502" },
      { code: "rate_limit_exceeded" }
    ]) {
      const error = new ProviderStreamError("upstream stream interrupted", envelope);
      expect(isTransientProviderError(error), JSON.stringify(envelope)).toBe(true);
    }
    expect(isTransientRateLimit(new ProviderStreamError("Slow down", { code: 429 }))).toBe(true);
  });

  it("does not re-ask when the error inside the stream blames the request or the account", () => {
    for (const envelope of [
      { code: "invalid_prompt" },
      { type: "invalid_request_error" },
      { code: "context_length_exceeded" },
      { code: "insufficient_quota" },
      { code: 400 },
      { code: "invalid_model_output", type: "server_error" }
    ]) {
      const error = new ProviderStreamError("refused", envelope);
      expect(isTransientProviderError(error), JSON.stringify(envelope)).toBe(false);
      expect(isProviderHealthFailure(error), JSON.stringify(envelope)).toBe(false);
    }
  });

  it("feeds the circuit breaker only with failures that say something about health", () => {
    for (const status of [400, 401, 403, 404, 413]) {
      expect(isProviderHealthFailure(makeProviderHttpError(status, "no"))).toBe(false);
    }
    expect(isProviderHealthFailure(quota429)).toBe(false);
    for (const status of [500, 503]) {
      expect(isProviderHealthFailure(makeProviderHttpError(status, "busy"))).toBe(true);
    }
    // A rate limit is the account's pace, not the provider's health.
    expect(isProviderHealthFailure(rate429)).toBe(false);
    expect(isProviderHealthFailure(new ProviderNetworkError("Cannot reach the provider"))).toBe(
      true
    );
    expect(isProviderHealthFailure(new SyntaxError("Unexpected end of JSON"))).toBe(true);
  });
});

describe("one breaker failure per request", () => {
  it("does not count the gateway's own retries", async () => {
    const failed = vi.fn();
    const run = vi.fn().mockRejectedValue(makeProviderHttpError(503, "loading model"));
    await expect(
      requestWithGatewayRetry({ maxAttempts: 3, baseDelayMs: 1, onRequestFailed: failed }, run)
    ).rejects.toBeDefined();
    expect(run).toHaveBeenCalledTimes(3);
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it("waits out an open breaker's window instead of the short backoff", () => {
    const open = new CircuitOpenError("open", 21_500);
    expect(extractRetryAfterMs(open)).toBe(21_500);
    const delay = resolveTransportRetryDelayMs({
      attempt: 3,
      policy: HOSTED_TRANSPORT,
      retryAfterMs: extractRetryAfterMs(open) ?? 0
    });
    expect(delay).toBe(21_500);
  });
});
