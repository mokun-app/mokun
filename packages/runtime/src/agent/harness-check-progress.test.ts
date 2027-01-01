import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { phrase } from "../display-catalog/render-phrase.js";
import { reportToolProgress, type ToolProgressUpdate } from "../display-catalog/tool-progress.js";
import { withShownCheckProgress } from "./harness-check-progress.js";
import { LiveTurnTracker } from "./presentation/live-turn-tracker.js";

describe("withShownCheckProgress", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("says what a long check does, and that it is over", async () => {
    const seen: Array<ToolProgressUpdate | null> = [];
    const done = withShownCheckProgress(
      (progress) => seen.push(progress),
      async () => {
        reportToolProgress({ activity: phrase("progress.checking_project_runs") });
        await new Promise((resolve) => setTimeout(resolve, 5_000));
        reportToolProgress({ activity: "42 tests" });
        return "ok";
      }
    );
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await done).toBe("ok");
    expect(seen.map((progress) => progress?.activity ?? null)).toEqual([
      "Checking that the project runs",
      "42 tests",
      null
    ]);
  });

  it("keeps a quick check off the rail, also when it fails", async () => {
    const sink = vi.fn();
    await expect(
      withShownCheckProgress(sink, () => Promise.reject(new Error("broken")))
    ).rejects.toThrow("broken");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(sink).not.toHaveBeenCalled();
  });
});

describe("the live rail during a check of the harness", () => {
  it("shows one running row behind the steps and drops it afterwards", () => {
    const tracker = new LiveTurnTracker();
    tracker.upsertTool({ toolCallId: "w1", toolName: "workspace_write", args: { path: "a.ts" } });
    tracker.completeTool("w1");
    const first = tracker.showHarnessCheck({ activity: "Running tests" });
    const next = tracker.showHarnessCheck({ activity: "Scanning code quality" });
    expect(first?.steps.at(-1)).toMatchObject({ phase: "running", activity: "Running tests" });
    expect(next?.steps).toHaveLength(2);
    expect(next?.steps.at(-1)).toMatchObject({
      id: first?.steps.at(-1)?.id,
      activity: "Scanning code quality"
    });
    expect(tracker.showHarnessCheck(null)?.steps).toHaveLength(1);
  });

  it("never stores the row with the finished turn", () => {
    const tracker = new LiveTurnTracker();
    tracker.upsertTool({ toolCallId: "w1", toolName: "workspace_write", args: { path: "a.ts" } });
    tracker.showHarnessCheck({ activity: "Running tests" });
    expect(tracker.clear()?.steps).toHaveLength(1);
  });
});
