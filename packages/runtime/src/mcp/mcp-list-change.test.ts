import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createMcpListChangeScheduler, replaceServerTools } from "./mcp-list-change.js";

describe("createMcpListChangeScheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("folds a burst of notifications from one server into one refresh of that server", async () => {
    const refresh = vi.fn(async (_serverId: string) => undefined);
    const scheduler = createMcpListChangeScheduler(refresh, { now: () => Date.now() });

    scheduler.notify("wiki", "tools");
    scheduler.notify("wiki", "tools");
    scheduler.notify("tracker", "tools");
    await vi.advanceTimersByTimeAsync(500);

    expect(refresh.mock.calls.map((call) => call[0]).sort()).toEqual(["tracker", "wiki"]);
  });

  it("ignores prompt and resource changes: they do not alter the tool surface", async () => {
    const refresh = vi.fn(async (_serverId: string) => undefined);
    const scheduler = createMcpListChangeScheduler(refresh);

    scheduler.notify("wiki", "prompts");
    scheduler.notify("wiki", "resources");
    await vi.advanceTimersByTimeAsync(10_000);

    expect(refresh).not.toHaveBeenCalled();
  });

  it("spaces refreshes of a server that announces a change every time it is listed", async () => {
    const calls: number[] = [];
    const scheduler = createMcpListChangeScheduler(
      async () => {
        calls.push(Date.now());
        scheduler.notify("chatty", "tools");
      },
      { now: () => Date.now() }
    );

    scheduler.notify("chatty", "tools");
    await vi.advanceTimersByTimeAsync(30_000);
    scheduler.dispose();

    expect(calls.length).toBeGreaterThanOrEqual(3);
    expect(calls.length).toBeLessThanOrEqual(7);
    for (let i = 1; i < calls.length; i += 1) {
      expect(calls[i]! - calls[i - 1]!).toBeGreaterThanOrEqual(5_000);
    }
  });

  it("survives a failed refresh", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const refresh = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValue(undefined);
    const scheduler = createMcpListChangeScheduler(refresh, { now: () => Date.now() });

    scheduler.notify("wiki", "tools");
    await vi.advanceTimersByTimeAsync(500);
    scheduler.notify("wiki", "tools");
    await vi.advanceTimersByTimeAsync(6_000);

    expect(refresh).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});

describe("replaceServerTools", () => {
  const tool = (serverId: string, name: string, description = "") => ({
    serverId,
    name: `mcp_${serverId}_${name}`,
    description,
    parameters: { type: "object" }
  });

  it("swaps one server's tools in place and leaves the others' order alone", () => {
    const live = [tool("a", "one"), tool("b", "old"), tool("c", "three")];
    const result = replaceServerTools(live, "b", [tool("b", "new1"), tool("b", "new2")]);
    expect(result.changed).toBe(true);
    expect(result.tools.map((t) => t.name)).toEqual([
      "mcp_a_one",
      "mcp_b_new1",
      "mcp_b_new2",
      "mcp_c_three"
    ]);
  });

  it("reports no change when the server lists the same tools again", () => {
    const live = [tool("a", "one"), tool("b", "two", "d")];
    expect(replaceServerTools(live, "b", [tool("b", "two", "d")]).changed).toBe(false);
    expect(replaceServerTools(live, "b", [tool("b", "two", "edited")]).changed).toBe(true);
  });

  it("appends a server that had no tools yet", () => {
    const result = replaceServerTools([tool("a", "one")], "b", [tool("b", "two")]);
    expect(result.tools.map((t) => t.name)).toEqual(["mcp_a_one", "mcp_b_two"]);
  });
});
