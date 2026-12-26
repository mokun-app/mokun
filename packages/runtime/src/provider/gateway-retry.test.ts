import { describe, expect, it } from "vitest";
import {
  GATEWAY_FREE_REATTEMPT_LIMIT,
  GATEWAY_RETRY_MAX_DELAY_MS,
  requestWithGatewayRetry,
  resolveGatewayRetryDelayMs,
  streamWithGatewayRetry
} from "./gateway-retry.js";
import { ProviderNetworkError, makeProviderHttpError } from "./openai-error-mapping.js";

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
