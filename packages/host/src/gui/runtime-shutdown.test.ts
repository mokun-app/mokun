import { afterEach, describe, expect, it, vi } from "vitest";

import { runShutdown } from "./runtime-shutdown.js";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("runShutdown", () => {
  it("runs every step in phase order and exits with the code", async () => {
    const order: string[] = [];
    const exit = vi.fn() as unknown as (code: number) => never;
    await runShutdown(
      0,
      [
        [
          ["a", () => order.push("a")],
          ["b", () => order.push("b")]
        ],
        [["c", async () => order.push("c")]]
      ],
      { exit }
    );
    expect(order).toEqual(["a", "b", "c"]);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it("still exits, and still runs later steps, when a step throws or rejects", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const closed = vi.fn();
    const exit = vi.fn() as unknown as (code: number) => never;
    await runShutdown(
      0,
      [
        [
          [
            "sync",
            () => {
              throw new Error("close failed");
            }
          ],
          ["async", () => Promise.reject(new Error("disconnect failed"))],
          ["after", closed]
        ],
        [["db", closed]]
      ],
      { exit }
    );
    expect(closed).toHaveBeenCalledTimes(2);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it("cuts teardown off at the deadline when a step never settles", async () => {
    vi.useFakeTimers();
    const cutOff = vi.fn() as unknown as (reason: string, code: number) => never;
    const exit = vi.fn() as unknown as (code: number) => never;
    void runShutdown(2, [[["mcp", () => new Promise(() => undefined)]]], {
      deadlineMs: 3_000,
      cutOff,
      exit
    });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(cutOff).toHaveBeenCalledWith(expect.stringContaining("deadline"), 2);
    expect(exit).not.toHaveBeenCalled();
  });
});
