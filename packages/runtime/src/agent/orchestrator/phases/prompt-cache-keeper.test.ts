import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProviderUsageReport } from "../../../contracts/provider-usage.js";
import { PromptCacheKeeper, type PromptCacheRefresh } from "./prompt-cache-keeper.js";

const MINUTE = 60_000;
const REQUEST = { model: "m", messages: [{ role: "user" as const, content: "hi" }] };
const READ: ProviderUsageReport = { promptTokens: 1000, cachedTokens: 990, completionTokens: 0 };

function setup(refresh: (signal?: AbortSignal) => Promise<ProviderUsageReport | undefined>) {
  const calls: number[] = [];
  const seen: PromptCacheRefresh[] = [];
  const keeper = new PromptCacheKeeper();
  const start = (): void =>
    keeper.keep(
      {
        promptCache: {
          lifetimeMs: 5 * MINUTE,
          refresh: (_request, signal) => {
            calls.push(Date.now());
            return refresh(signal);
          }
        }
      },
      REQUEST,
      (row) => seen.push(row)
    );
  return { keeper, start, calls, seen };
}

describe("PromptCacheKeeper", () => {
  beforeEach(() => void vi.useFakeTimers({ now: 0 }));
  afterEach(() => void vi.useRealTimers());

  it("refreshes before the cache lapses, for at most an hour", async () => {
    const { start, calls, seen } = setup(async () => READ);
    start();
    await vi.advanceTimersByTimeAsync(3 * 60 * MINUTE);
    expect(calls[0]).toBeLessThan(5 * MINUTE);
    calls.slice(1).forEach((at, i) => expect(at - calls[i]!).toBeLessThan(5 * MINUTE));
    expect(calls.at(-1)).toBeGreaterThan(55 * MINUTE);
    expect(calls.at(-1)).toBeLessThanOrEqual(60 * MINUTE);
    expect(seen).toHaveLength(calls.length);
    expect(seen[0]?.usage).toEqual(READ);
  });

  it("starts over with the next request and ends with the run", async () => {
    const { keeper, start, calls } = setup(async () => READ);
    start();
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    start();
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    expect(calls).toEqual([]);
    keeper.stop();
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    expect(calls).toEqual([]);
  });

  it("cancels a refresh under way and reports nothing for it", async () => {
    const { keeper, start, seen } = setup(
      (signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => reject(new Error("aborted")));
        })
    );
    start();
    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    keeper.stop();
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    expect(seen).toEqual([]);
  });

  it("stops after a failure and after a refresh that wrote the prompt anew", async () => {
    const failing = setup(async () => Promise.reject(new Error("refused")));
    const writing = setup(async () => ({ promptTokens: 1000, cacheWriteTokens: 990 }));
    failing.start();
    writing.start();
    await vi.advanceTimersByTimeAsync(30 * MINUTE);
    expect(failing.seen).toEqual([{ durationMs: 0, error: "refused" }]);
    expect(writing.calls).toHaveLength(1);
  });

  it("sends nothing when the computer slept past the lifetime", async () => {
    const { start, calls } = setup(async () => READ);
    start();
    vi.setSystemTime(40 * MINUTE);
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(calls).toEqual([]);
  });

  it("does nothing for a host without a lapsing cache", async () => {
    new PromptCacheKeeper().keep({}, REQUEST, () => expect.unreachable());
    expect(vi.getTimerCount()).toBe(0);
  });
});
