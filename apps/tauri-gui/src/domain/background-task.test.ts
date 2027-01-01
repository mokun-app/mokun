import { describe, expect, it } from "vitest";
import { backgroundTaskUptime, readBackgroundTaskList } from "./background-task.js";

function task(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    taskId: "t1",
    command: "npm run dev",
    status: "running",
    origin: "start",
    startedAtMs: 1_000,
    pid: 4242,
    pty: false,
    stoppedByUser: false,
    sessionId: null,
    ...overrides
  };
}

describe("readBackgroundTaskList", () => {
  it("parses a successful listing", () => {
    const items = readBackgroundTaskList({
      success: true,
      tasks: [task(), task({ taskId: "t2", origin: "inspector" })]
    });
    expect(items).toHaveLength(2);
    expect(items?.[0]).toMatchObject({
      taskId: "t1",
      command: "npm run dev",
      status: "running",
      origin: "start",
      startedAtMs: 1_000,
      pid: 4242,
      endedAtMs: null,
      exitCode: null,
      signal: null,
      pty: false,
      stoppedByUser: false,
      sessionId: null
    });
  });

  it("keeps settled fields and skips malformed rows", () => {
    const items = readBackgroundTaskList({
      success: true,
      tasks: [task({ status: "completed", endedAtMs: 61_000, exitCode: 0 }), "garbage", 7, null]
    });
    expect(items).toHaveLength(1);
    expect(items?.[0]).toMatchObject({ status: "completed", endedAtMs: 61_000, exitCode: 0 });
  });

  it("returns null for failures and malformed payloads, not an empty list", () => {
    expect(readBackgroundTaskList(null)).toBeNull();
    expect(readBackgroundTaskList({ success: false, error: "boom" })).toBeNull();
    expect(readBackgroundTaskList({ success: true })).toBeNull();
    expect(readBackgroundTaskList("nope")).toBeNull();
    expect(readBackgroundTaskList({ success: true, tasks: [] })).toEqual([]);
  });
});

describe("backgroundTaskUptime", () => {
  const base = {
    taskId: "t1",
    command: "c",
    status: "running",
    origin: "start",
    endedAtMs: null,
    pid: null,
    exitCode: null,
    signal: null,
    pty: false,
    stoppedByUser: false,
    sessionId: null
  };

  it("formats seconds, minutes, and hours", () => {
    expect(backgroundTaskUptime({ ...base, startedAtMs: 0 }, 45_000)).toBeNull();
    expect(backgroundTaskUptime({ ...base, startedAtMs: 1_000 }, 45_000)).toBe("44s");
    expect(backgroundTaskUptime({ ...base, startedAtMs: 1_000 }, 5 * 60_000 + 1_000)).toBe("5m");
    expect(backgroundTaskUptime({ ...base, startedAtMs: 1_000 }, 72 * 60_000 + 1_000)).toBe(
      "1h 12m"
    );
  });

  it("uses endedAtMs for a settled task", () => {
    expect(backgroundTaskUptime({ ...base, startedAtMs: 1_000, endedAtMs: 31_000 }, 999_999)).toBe(
      "30s"
    );
  });
});
