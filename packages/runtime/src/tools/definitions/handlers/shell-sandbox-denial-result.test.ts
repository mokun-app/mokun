import { describe, expect, it } from "vitest";
import { formatForegroundExecResult } from "./shell/shell-foreground-result.js";
import {
  runWithHandlerRefusalProbe,
  type HandlerRefusalProbe
} from "../../../utils/tool-call-context.js";
import type { ShellTask } from "../../shell/shell-task-types.js";

function deniedTask(output: string): ShellTask {
  return {
    id: "t1",
    command: "touch /etc/demo-notes",
    cwd: "/work/demo",
    pid: 4321,
    startedAt: 0,
    status: "failed",
    exitCode: 1,
    output,
    outputTruncated: false,
    hardTimeoutMs: 0,
    transport: "pipe",
    origin: "exec",
    backgrounded: false,
    containment: { helper: "sandbox-exec", offline: true }
  };
}

function run(task: ShellTask): { text: string; probe: HandlerRefusalProbe } {
  const probe: HandlerRefusalProbe = { refused: false };
  const text = runWithHandlerRefusalProbe(probe, () => formatForegroundExecResult(task));
  return { text, probe };
}

describe("a command the OS sandbox refused", () => {
  it("is reported as an executed call, not a failed one, and offers the escalation", () => {
    const { text, probe } = run(deniedTask("zsh:1: operation not permitted: /etc/demo-notes"));
    expect(probe.programResult).toBe(true);
    expect(probe.programFailed).not.toBe(true);
    expect(text).toMatch(/escalate=true/);
  });
});
