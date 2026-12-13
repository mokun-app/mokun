import { afterEach, describe, expect, it, vi } from "vitest";

import {
  failOpenBounds,
  withDeadline,
  withLearnedDeadline,
  withLearnedRequest
} from "./deadline.js";
import { opClass, recordDuration, resolveDeadline } from "./learned-deadline.js";

describe("withDeadline", () => {
  it("returns the promise value when it settles before the deadline", async () => {
    await expect(withDeadline(Promise.resolve(42), 1_000, null)).resolves.toBe(42);
  });

  it("returns the fallback when the deadline fires first", async () => {
    const never = new Promise<number>(() => {});
    await expect(withDeadline(never, 10, "fallback")).resolves.toBe("fallback");
  });

  it("propagates a rejection that settles before the deadline", async () => {
    await expect(withDeadline(Promise.reject(new Error("boom")), 1_000, null)).rejects.toThrow(
      "boom"
    );
  });

  it("absorbs a rejection that arrives after the deadline", async () => {
    let rejectLate: (err: Error) => void = () => {};
    const late = new Promise<number>((_, reject) => {
      rejectLate = reject;
    });
    await expect(withDeadline(late, 10, null)).resolves.toBeNull();
    // Rejecting after the caller moved on must not raise an unhandled rejection.
    rejectLate(new Error("late failure"));
    await new Promise((resolve) => setImmediate(resolve));
  });
});

describe("failOpenBounds", () => {
  it("keeps the prior as floor and caps the deadline at a multiple of it", () => {
    expect(failOpenBounds(1_500)).toEqual({ floorMs: 1_500, ceilingMs: 4_500, priorMs: 1_500 });
  });
});

describe("withLearnedDeadline", () => {
  afterEach(() => vi.useRealTimers());

  it("waits the prior before samples exist and passes a fast result through", async () => {
    const key = opClass("test", "fast-result");
    expect(resolveDeadline(key, failOpenBounds(1_500))).toMatchObject({
      ms: 1_500,
      basis: "prior"
    });
    await expect(
      withLearnedDeadline(key, failOpenBounds(1_500), async () => "value", null)
    ).resolves.toBe("value");
    expect(resolveDeadline(key, failOpenBounds(1_500)).samples).toBe(1);
  });

  it("falls back at the prior, backs the next deadline off and reports the cut", async () => {
    vi.useFakeTimers();
    const key = opClass("test", "hung-peer");
    const cuts: number[] = [];
    const first = withLearnedDeadline(
      key,
      failOpenBounds(1_500),
      () => new Promise<string>(() => {}),
      "fallback",
      (deadline) => cuts.push(deadline.ms)
    );
    await vi.advanceTimersByTimeAsync(1_500);
    await expect(first).resolves.toBe("fallback");
    expect(cuts).toEqual([1_500]);
    expect(resolveDeadline(key, failOpenBounds(1_500))).toMatchObject({ ms: 3_000, backoff: 1 });

    const second = withLearnedDeadline(
      key,
      failOpenBounds(1_500),
      () => new Promise<string>(() => {}),
      "fallback",
      (deadline) => cuts.push(deadline.ms)
    );
    await vi.advanceTimersByTimeAsync(3_000);
    await second;
    expect(cuts).toEqual([1_500, 3_000]);
    // The cap bounds the back-off however often the peer hangs.
    expect(resolveDeadline(key, failOpenBounds(1_500)).ms).toBe(4_500);
  });

  it("derives the deadline from recorded durations once enough exist", async () => {
    const key = opClass("test", "learned-window");
    for (let i = 0; i < 20; i += 1) recordDuration(key, 3_000, "ok");
    const learned = resolveDeadline(key, failOpenBounds(1_500));
    expect(learned).toMatchObject({ basis: "learned", ms: 4_500 });
    for (let i = 0; i < 64; i += 1) recordDuration(key, 100, "ok");
    // Floor = prior: fast peers never shorten a deadline sized for a cold start.
    expect(resolveDeadline(key, failOpenBounds(1_500)).ms).toBe(1_500);
  });

  it("rethrows a failure and does not learn from it", async () => {
    const key = opClass("test", "failing-peer");
    await expect(
      withLearnedDeadline(key, failOpenBounds(1_500), () => Promise.reject(new Error("boom")), null)
    ).rejects.toThrow("boom");
    expect(resolveDeadline(key, failOpenBounds(1_500))).toMatchObject({ samples: 0, backoff: 0 });
  });
});

describe("withLearnedRequest", () => {
  const timeoutError = () => Object.assign(new Error("signal timed out"), { name: "TimeoutError" });

  it("hands the deadline to the call and learns from a success", async () => {
    const key = opClass("test", "request-ok");
    const seen: number[] = [];
    await withLearnedRequest(key, failOpenBounds(2_000), async (ms) => seen.push(ms));
    expect(seen).toEqual([2_000]);
    expect(resolveDeadline(key, failOpenBounds(2_000)).samples).toBe(1);
  });

  it("backs the next deadline off after a timer cut and rethrows it", async () => {
    const key = opClass("test", "request-cut");
    const cut = timeoutError();
    await expect(
      withLearnedRequest(key, failOpenBounds(2_000), async () => {
        throw cut;
      })
    ).rejects.toBe(cut);
    expect(resolveDeadline(key, failOpenBounds(2_000))).toMatchObject({ ms: 4_000, backoff: 1 });
  });

  it("uses a configured deadline as given and does not measure it", async () => {
    const key = opClass("test", "request-configured");
    const seen: number[] = [];
    await withLearnedRequest(key, failOpenBounds(2_000), async (ms) => seen.push(ms), 750);
    expect(seen).toEqual([750]);
    expect(resolveDeadline(key, failOpenBounds(2_000)).samples).toBe(0);
  });

  it("does not learn from an abort by the user or another failure", async () => {
    const key = opClass("test", "request-aborted");
    const aborted = Object.assign(new Error("aborted"), { name: "AbortError" });
    await expect(
      withLearnedRequest(key, failOpenBounds(2_000), async () => {
        throw aborted;
      })
    ).rejects.toBe(aborted);
    expect(resolveDeadline(key, failOpenBounds(2_000))).toMatchObject({ samples: 0, backoff: 0 });
  });
});
