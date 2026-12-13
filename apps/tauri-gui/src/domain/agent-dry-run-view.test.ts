import { describe, expect, it } from "vitest";
import { dryRunOf, dryRunPending, dryRunQuestion, missingGrants } from "./agent-dry-run-view.js";
import type { AgentRunView } from "./agents.js";

function run(patch: Partial<AgentRunView>): AgentRunView {
  return {
    sessionId: "s",
    agent: "a",
    trigger: "test",
    status: "completed",
    startedAt: 1,
    quiet: false,
    ...patch
  };
}

describe("dry run view", () => {
  it("picks the newest dry run, or the run that was just started", () => {
    const runs = [
      run({ sessionId: "n" }),
      run({ sessionId: "d", dryRun: true }),
      run({ sessionId: "o", dryRun: true })
    ];
    expect(dryRunOf(runs)?.sessionId).toBe("d");
    expect(dryRunOf(runs, "o")?.sessionId).toBe("o");
    expect(dryRunOf(runs, "nope")).toBeUndefined();
  });

  it("is pending while it runs or waits", () => {
    expect(dryRunPending(run({ status: "running" }))).toBe(true);
    expect(dryRunPending(run({ status: "waiting" }))).toBe(true);
    expect(dryRunPending(run({ status: "completed" }))).toBe(false);
    expect(dryRunPending(undefined)).toBe(false);
  });

  it("needs only the rules the grants lack", () => {
    const needed = run({ neededGrants: ["WebSearch", "mcp__mail__draft"] });
    expect(missingGrants(needed, ["WebSearch"])).toEqual(["mcp__mail__draft"]);
    expect(missingGrants(undefined, [])).toEqual([]);
  });
});

describe("dryRunQuestion", () => {
  const entry = { agent: "a", title: "A", projectId: "" };
  it("finds the waiting entry of the dry run's session that carries a dry-run question", () => {
    const waiting = [
      { ...entry, sessionId: "other", dryRun: {} },
      { ...entry, sessionId: "s" },
      { ...entry, sessionId: "s", dryRun: { hint: "reads" as const } }
    ];
    expect(dryRunQuestion(waiting, "s")).toBe(waiting[2]);
    expect(dryRunQuestion(waiting.slice(0, 2), "s")).toBeUndefined();
    expect(dryRunQuestion(waiting, null)).toBeUndefined();
  });
});
