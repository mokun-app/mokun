import { describe, expect, it } from "vitest";

import type { ShellTask } from "../../../shell/shell-task-manager.js";
import { toShellTaskView } from "./shell-task-view.js";

function task(extra: Partial<ShellTask> = {}): ShellTask {
  return {
    id: "shell_1",
    command: "npm install",
    cwd: "/w",
    pid: 1,
    startedAt: 0,
    status: "running",
    output: "",
    outputTruncated: false,
    hardTimeoutMs: 1000,
    transport: "pipe",
    origin: "start",
    backgrounded: true,
    ...extra
  };
}

describe("toShellTaskView", () => {
  it("surfaces the sandbox network note only when the spawn plan set one", () => {
    expect(toShellTaskView(task())).not.toHaveProperty("network_note");
    const note = "sandboxed shell is fully offline: no bridge into the sandbox.";
    expect(toShellTaskView(task({ networkNote: note })).network_note).toBe(note);
  });

  it("reports the silence of a running task as a plain fact and omits it once ended", () => {
    const running = toShellTaskView(task({ startedAt: Date.now() - 5_000 }));
    expect(running.silent_for_ms).toBeGreaterThanOrEqual(5_000);
    const printed = toShellTaskView(
      task({ startedAt: Date.now() - 5_000, lastOutputAt: Date.now() - 1_000 })
    );
    expect(printed.silent_for_ms).toBeLessThan(5_000);
    expect(toShellTaskView(task({ status: "completed", endedAt: 10 }))).not.toHaveProperty(
      "silent_for_ms"
    );
  });
});
