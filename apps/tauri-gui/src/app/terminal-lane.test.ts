import { describe, expect, it, vi } from "vitest";
import { terminalLane, type TerminalCall } from "./terminal-lane.js";

describe("terminalLane", () => {
  it("addresses the project's runtime for a new shell and then holds to its handle", async () => {
    const call = vi.fn<TerminalCall>(async (_target, method) => ({
      runtime: "handle-1",
      result:
        method === "startInspectorShellTask" ? { success: true, taskId: "t1" } : { success: true }
    }));
    const lane = terminalLane(call, "/work/orchard");
    expect(lane.pinned()).toBe(false);
    await lane.start({ cols: 80, rows: 24 });
    expect(lane.pinned()).toBe(true);
    await lane.write("t1", "ls\r", true);
    expect(call).toHaveBeenLastCalledWith(
      { runtime: "handle-1" },
      "writeInspectorShellTask",
      { taskId: "t1", input: "ls\r" },
      true
    );
    expect(call.mock.calls.map(([target]) => target)).toEqual([
      { workspace: "/work/orchard" },
      { runtime: "handle-1" }
    ]);
  });

  it("stays unpinned when the shell did not start", async () => {
    const lane = terminalLane(
      async () => ({ runtime: "handle-1", result: { success: false, error: "no pty" } }),
      "/work/orchard"
    );
    await expect(lane.start({ cols: 80, rows: 24 })).rejects.toThrow("no pty");
    expect(lane.pinned()).toBe(false);
  });
});
