import { describe, expect, it, vi } from "vitest";
import {
  HOSTED_TRANSPORT,
  LOOPBACK_TRANSPORT,
  GATEWAY_FREE_REATTEMPT_LIMIT,
  GATEWAY_RETRY_MAX_DELAY_MS,
  extractRetryAfterMs,
  isProviderHealthFailure,
  isTransientProviderError,
  isTransientRateLimit,
  requestWithGatewayRetry,
  resolveGatewayRetryDelayMs,
  resolveHostedTransportPolicy,
  resolveTransportRetryDelayMs,
  streamWithGatewayRetry
} from "./hosted-transport-policy.js";
import {
  CircuitOpenError,
  ProviderNetworkError,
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

describe("the shared gateway retry loop", () => {
  const options = { maxAttempts: 3, baseDelayMs: 0 };

  async function drain<C>(stream: AsyncGenerator<C>): Promise<C[]> {
    const out: C[] = [];
    for await (const chunk of stream) out.push(chunk);
    return out;
  }

  it("retries a transient failure before the first chunk and drops that attempt's telemetry", async () => {
    const prompts: number[] = [];
    const progress: number[] = [];
    let attempt = 0;
    const chunks = await drain(
      streamWithGatewayRetry(
        {
          ...options,
          telemetry: {
            onPromptTokens: (n: number) => prompts.push(n),
            onPromptProgress: (p: number) => progress.push(p)
          }
        },
        async function* (telemetry) {
          attempt += 1;
          telemetry?.onPromptProgress(attempt);
          telemetry?.onPromptTokens(100 * attempt);
          if (attempt === 1) throw new ProviderNetworkError("socket hang up");
          yield "a";
        }
      )
    );
    expect(chunks).toEqual(["a"]);
    expect(prompts).toEqual([200]);
    // Live progress is never held back.
    expect(progress).toEqual([1, 2]);
  });

  it("never retries after a chunk reached the caller", async () => {
    let attempt = 0;
    await expect(
      drain(
        streamWithGatewayRetry(options, async function* () {
          attempt += 1;
          yield "partial";
          throw new ProviderNetworkError("connection lost");
        })
      )
    ).rejects.toThrow(/connection lost/);
    expect(attempt).toBe(1);
  });

  it("clamps a Retry-After beyond the gateway cap instead of giving up", () => {
    const tokenLimit = makeProviderHttpError(
      429,
      '{"error":{"message":"Token rate limit exceeded","code":"rate_limit_exceeded"}}',
      undefined,
      new Headers({ "retry-after": "47" })
    );
    expect(resolveGatewayRetryDelayMs({ error: tokenLimit, attempt: 1, baseDelayMs: 0 })).toBe(
      GATEWAY_RETRY_MAX_DELAY_MS
    );
  });

  it("still retries a Retry-After within the gateway cap", async () => {
    const shortLimit = makeProviderHttpError(
      429,
      '{"error":{"code":"rate_limit_exceeded"}}',
      undefined,
      new Headers({ "retry-after-ms": "5" })
    );
    let attempt = 0;
    const chunks = await drain(
      streamWithGatewayRetry({ maxAttempts: 3, baseDelayMs: 0 }, async function* () {
        attempt += 1;
        if (attempt === 1) throw shortLimit;
        yield "a";
      })
    );
    expect(chunks).toEqual(["a"]);
  });

  it("bounds budget-free re-attempts", async () => {
    let attempt = 0;
    await expect(
      requestWithGatewayRetry({ ...options, reattemptWithoutBudget: () => true }, async () => {
        attempt += 1;
        throw new Error("400 unsupported field");
      })
    ).rejects.toThrow(/400/);
    expect(attempt).toBe(GATEWAY_FREE_REATTEMPT_LIMIT + 1);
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
