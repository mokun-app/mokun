import { afterEach, describe, expect, it, vi } from "vitest";

import { ReleaseGrace } from "./mcp-stack-grace.js";

afterEach(() => vi.useRealTimers());

describe("ReleaseGrace", () => {
  it("expires a held root after the period and not before", async () => {
    vi.useFakeTimers();
    const expired: string[] = [];
    const grace = new ReleaseGrace((root) => expired.push(root));
    grace.hold("/p/a");
    await vi.advanceTimersByTimeAsync(29_000);
    expect(expired).toEqual([]);
    expect(grace.pending("/p/a")).toBe(true);
    await vi.advanceTimersByTimeAsync(200_000);
    expect(expired).toEqual(["/p/a"]);
    expect(grace.pending("/p/a")).toBe(false);
  });

  it("holds a root once and cancels it when the project returns", async () => {
    vi.useFakeTimers();
    const expired: string[] = [];
    const grace = new ReleaseGrace((root) => expired.push(root));
    grace.hold("/p/a");
    grace.hold("/p/a");
    expect(vi.getTimerCount()).toBe(1);
    grace.returned("/p/a");
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(1_000_000);
    expect(expired).toEqual([]);
  });

  it("clear drops every timer", () => {
    vi.useFakeTimers();
    const grace = new ReleaseGrace(() => {});
    grace.hold("/p/a");
    grace.hold("/p/b");
    grace.clear();
    expect(vi.getTimerCount()).toBe(0);
  });
});
