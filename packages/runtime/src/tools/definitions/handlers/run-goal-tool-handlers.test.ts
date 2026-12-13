import { describe, expect, it, vi } from "vitest";

import { handleRunGoalTool } from "./run-goal-tool-handlers.js";

describe("handleRunGoalTool", () => {
  it("ignores unrelated tool names", async () => {
    expect(await handleRunGoalTool("request_user_input", {}, {})).toBeNull();
  });

  it("applies change→investigate directly, never asking the user", async () => {
    const commit = vi.fn();
    const ask = vi.fn();
    const result = await handleRunGoalTool(
      "request_run_goal",
      { goal: "investigate", reason: "user asked for a bug list" },
      {
        getRunGoalState: () => ({ current: "change", overrideCount: 0 }),
        commitRunGoal: commit,
        requestUserInput: ask
      } as Parameters<typeof handleRunGoalTool>[2]
    );
    expect(ask).not.toHaveBeenCalled();
    expect(commit).toHaveBeenCalledWith("investigate", { reason: "user asked for a bug list" });
    const parsed = JSON.parse(result!);
    expect(parsed.success).toBe(true);
    expect(parsed.goal).toBe("investigate");
    expect(parsed.previous_goal).toBe("change");
    expect(parsed.posture).toContain("not a workspace write");
    expect(result).not.toContain("[RUN GOAL");
    expect(parsed.advisory).toBeUndefined();
  });

  it("applies investigate→change directly", async () => {
    const commit = vi.fn();
    const result = await handleRunGoalTool(
      "request_run_goal",
      { goal: "change" },
      {
        getRunGoalState: () => ({ current: "investigate", overrideCount: 0 }),
        commitRunGoal: commit
      }
    );
    expect(commit).toHaveBeenCalledWith("change", {});
    expect(JSON.parse(result!).goal).toBe("change");
    expect(JSON.parse(result!).posture).toContain("workspace change");
  });

  it("rejects a second override in the same submit", async () => {
    const commit = vi.fn();
    const result = await handleRunGoalTool(
      "request_run_goal",
      { goal: "investigate" },
      {
        getRunGoalState: () => ({ current: "change", overrideCount: 1 }),
        commitRunGoal: commit
      }
    );
    expect(commit).not.toHaveBeenCalled();
    expect(JSON.parse(result!).code).toBe("override_exhausted");
  });
});
