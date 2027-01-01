import { describe, expect, it } from "vitest";

import {
  runWithToolProgress,
  type ToolProgressUpdate
} from "../../../../display-catalog/tool-progress.js";
import { shellLiveOutputReporter, STOP_OFFER_AFTER_MS } from "./shell-live-output.js";
import type { ShellTask } from "../../../shell/shell-task-types.js";

function task(output: string, transport: ShellTask["transport"] = "pipe"): ShellTask {
  return {
    id: "t1",
    command: "npm test",
    cwd: "/work/demo",
    pid: 1,
    startedAt: Date.now(),
    status: "running",
    output,
    outputTruncated: false,
    hardTimeoutMs: 0,
    transport,
    origin: "exec",
    backgrounded: false
  };
}

describe("shellLiveOutputReporter", () => {
  it("reports the output once per change", () => {
    const updates: ToolProgressUpdate[] = [];
    runWithToolProgress(
      (update) => updates.push(update),
      () => {
        const report = shellLiveOutputReporter();
        const running = task("");
        report(running);
        running.output = "suite a passed\n";
        report(running);
        report(running);
        running.output += "suite b passed\n";
        report(running);
      }
    );
    expect(updates.map((update) => update.output)).toEqual([
      "suite a passed\n",
      "suite a passed\nsuite b passed\n"
    ]);
  });

  it("reports what a terminal session shows, not its redraws", () => {
    const updates: ToolProgressUpdate[] = [];
    runWithToolProgress(
      (update) => updates.push(update),
      () => shellLiveOutputReporter()(task("10%\r50%\r100%\n", "pty"))
    );
    expect(updates).toEqual([{ output: "100%\n" }]);
  });

  it("offers to stop a command once it has kept the user waiting", () => {
    const updates: ToolProgressUpdate[] = [];
    runWithToolProgress(
      (update) => updates.push(update),
      () => {
        const report = shellLiveOutputReporter();
        const running = task("");
        expect(report(running)).toBeGreaterThan(0);
        running.startedAt -= STOP_OFFER_AFTER_MS;
        expect(report(running)).toBe(Number.POSITIVE_INFINITY);
        report(running);
      }
    );
    expect(updates).toEqual([{ shellTaskId: "t1" }]);
  });

  it("is silent outside a tool call", () => {
    expect(() => shellLiveOutputReporter()(task("hello\n"))).not.toThrow();
  });
});
