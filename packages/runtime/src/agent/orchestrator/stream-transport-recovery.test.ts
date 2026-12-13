import { describe, expect, it } from "vitest";
import { ProviderNetworkError } from "../../provider/openai-compatible-gateway.js";
import { makeProviderHttpError } from "../../provider/openai-error-mapping.js";
import { CircuitOpenError } from "../../provider/openai-error-mapping.js";
import {
  isTransientProviderError,
  transportRecoveryLimit
} from "../../provider/hosted-transport-policy.js";
import { buildTransportRecoveryPlan, waitForTransportRetry } from "./stream-transport-recovery.js";

const TOKEN_LIMIT_BODY =
  '{"error":{"message":"Token rate limit is exceeded. Try again in 47 seconds.","code":"429"}}';

describe("stream-transport-recovery", () => {
  it("has one definition of a transient provider failure", () => {
    const refused = new ProviderNetworkError(
      "Cannot reach the provider — verify it is running (ECONNREFUSED)",
      new TypeError("fetch failed")
    );
    for (const error of [
      refused,
      new ProviderNetworkError("Provider stream stalled for 300000ms"),
      makeProviderHttpError(502, "bad gateway"),
      makeProviderHttpError(503, "loading model"),
      makeProviderHttpError(529, "overloaded")
    ]) {
      expect(isTransientProviderError(error)).toBe(true);
    }
    for (const status of [400, 401, 404]) {
      expect(isTransientProviderError(makeProviderHttpError(status, "no"))).toBe(false);
    }
    expect(
      isTransientProviderError(
        makeProviderHttpError(429, '{"error":{"code":"insufficient_quota","message":"quota"}}')
      )
    ).toBe(false);
    expect(isTransientProviderError(new Error("tool JSON malformed"))).toBe(false);
  });

  it("waits out an open circuit breaker instead of ending the run", () => {
    expect(isTransientProviderError(new CircuitOpenError("open"))).toBe(true);
  });

  it("backs off a loopback server that is not up yet for about half a minute", () => {
    const refused = new ProviderNetworkError(
      "Cannot reach the provider",
      new TypeError("fetch failed")
    );
    const plan = (attempt: number, error: unknown) =>
      buildTransportRecoveryPlan({ error, attempt, limit: 6, baseUrl: "http://127.0.0.1:8080/v1" });
    const delays = [1, 2, 3, 4, 5, 6].map((attempt) => plan(attempt, refused).delayMs);
    expect(delays).toEqual([500, 1_000, 2_000, 4_000, 8_000, 15_000]);
    expect(delays.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(30_000);
    const loading = makeProviderHttpError(503, "loading model");
    expect(plan(6, loading).delayMs).toBe(15_000);
    expect(transportRecoveryLimit(plan(1, refused).policy, refused)).toBe(6);
    // A dropped stream keeps the short ladder.
    const dropped = new ProviderNetworkError("Stream connection lost");
    expect(plan(6, dropped).delayMs).toBe(8_000);
    expect(transportRecoveryLimit(plan(1, dropped).policy, dropped)).toBe(2);
  });

  it("aborts the wait at once", async () => {
    const controller = new AbortController();
    const plan = buildTransportRecoveryPlan({
      error: makeProviderHttpError(503, "loading model"),
      attempt: 6,
      limit: 6,
      baseUrl: "http://localhost:8080/v1"
    });
    const waiting = waitForTransportRetry(plan, controller.signal);
    controller.abort();
    await expect(waiting).rejects.toBeDefined();
  });

  it("builds a transport_retry recovery plan with countdown notice", () => {
    const plan = buildTransportRecoveryPlan({
      error: new ProviderNetworkError("Stream connection lost"),
      attempt: 2,
      limit: 5,
      baseUrl: "https://example.openai.azure.com/openai/v1"
    });
    expect(plan.mode?.kind).toBe("transport_retry");
    expect(plan.mode?.requiredNextAction).toBe("resume_after_transport");
    expect(plan.policy.hosted).toBe(true);
    expect(plan.notice).toMatch(/retrying in \d+s \(attempt 2\/5\)/);
    expect(plan.discard).toMatchObject({ variant: "provider_retry", attempt: 2, limit: 5 });
    expect(plan.delayMs).toBeGreaterThan(0);
  });

  it("plans a rate-limit wait from the server's Retry-After and names it as a rate limit", () => {
    const plan = buildTransportRecoveryPlan({
      error: makeProviderHttpError(
        429,
        TOKEN_LIMIT_BODY,
        undefined,
        new Headers({ "retry-after": "47" })
      ),
      attempt: 1,
      limit: 5,
      baseUrl: "https://example.openai.azure.com/openai/v1"
    });
    expect(plan.delayMs).toBe(47_000);
    expect(plan.notice).toContain("rate limit");
    expect(plan.notice).not.toMatch(/stream dropped/i);
    expect(plan.notice).toMatch(/retrying in 47s \(attempt 1\/5\)/);
    expect(plan.discard).toEqual({
      variant: "provider_retry",
      failure: "rate_limited",
      seconds: 47,
      attempt: 1,
      limit: 5
    });
    expect(plan.mode).toBeUndefined();
  });
});
