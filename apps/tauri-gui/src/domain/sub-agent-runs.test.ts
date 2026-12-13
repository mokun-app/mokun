import { describe, expect, it } from "vitest";
import {
  collectSubAgentRuns,
  isRunAnchoredInRail,
  readRunStarts,
  resolveRailRun
} from "./sub-agent-runs.js";
import { readActiveSubAgents } from "./sub-agents.js";

const record = (agentId: string, name: string, extra: Record<string, unknown> = {}) => ({
  agentId,
  name,
  agentType: "explore",
  title: `Look into ${name}`,
  brief: `Brief of ${name}`,
  status: "running",
  startedAt: 1_000,
  steps: [],
  ...extra
});

const start = (id: string, order: number, run: Record<string, unknown>) => ({
  id,
  order,
  role: "system",
  text: "",
  createdAt: order,
  subAgentRun: run
});

describe("collectSubAgentRuns", () => {
  it("lists one run per agent in start order with its icon and final report", () => {
    const runs = collectSubAgentRuns(
      [
        start(
          "s1",
          2,
          record("a1", "Latte", {
            icon: "latte",
            status: "completed",
            endedAt: 5_000,
            report: "Found two call sites."
          })
        ),
        start("s2", 4, record("a2", "Cortado", { icon: "cortado" }))
      ],
      [],
      9_000
    );
    expect(runs.map((run) => run.name)).toEqual(["Latte", "Cortado"]);
    expect(runs[0]?.icon).toBe("latte");
    expect(runs[0]?.model.status).toBe("completed");
    expect(runs[0]?.model.report).toBe("Found two call sites.");
    expect(runs[1]?.model.report).toBeNull();
  });

  it("shows a resumed agent once, by its latest run", () => {
    const runs = collectSubAgentRuns(
      [
        start("s1", 1, record("a1", "Latte", { status: "completed" })),
        start("s2", 5, record("a1", "Latte", { brief: "Second brief" }))
      ],
      [],
      0
    );
    expect(runs).toHaveLength(1);
    expect(runs[0]?.model.brief).toBe("Second brief");
    expect(runs[0]?.model.status).toBe("running");
  });

  it("takes the icon from the roster when the run record has none", () => {
    const roster = readActiveSubAgents([
      { id: "a1", name: "Latte", type: "explore", status: "running", goal: "g", icon: "latte" }
    ]);
    const [run] = collectSubAgentRuns(
      [start("s1", 1, record("a1", "Latte", { activity: "Reading auth.ts" }))],
      roster,
      0
    );
    expect(run?.icon).toBe("latte");
    expect(run?.model.activityLine).toBe("Reading auth.ts");
  });

  it("lists a roster agent the transcript has not caught up with", () => {
    const roster = readActiveSubAgents([
      { id: "a9", name: "Mazagran", type: "general", status: "running", goal: "Port the parser" }
    ]);
    const runs = collectSubAgentRuns([], roster, 7_000);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.agentId).toBe("a9");
    expect(runs[0]?.model.status).toBe("running");
    expect(runs[0]?.model.brief).toBe("Port the parser");
  });

  it("is empty for a transcript without sub-agents", () => {
    expect(
      collectSubAgentRuns(
        [{ id: "m", order: 1, role: "assistant", text: "hi", createdAt: 0 }],
        [],
        0
      )
    ).toEqual([]);
    expect(collectSubAgentRuns("nope", [], 0)).toEqual([]);
  });
});

describe("rail anchoring", () => {
  const runs = readRunStarts([
    { id: "m0", order: 0, role: "assistant", text: "plain", createdAt: 0 },
    start("s1", 1, record("a1", "Latte", { spawnToolCallId: "call-1" })),
    start("s2", 2, record("a2", "Cortado", { spawnToolCallId: "call-2" })),
    start("s3", 3, record("a1", "Latte", { spawnToolCallId: "call-3" }))
  ]);

  it("reads only the messages that carry a run record", () => {
    expect(runs.map((run) => run.id)).toEqual(["s1", "s2", "s3"]);
    expect(readRunStarts("nope")).toEqual([]);
  });

  it("anchors a run only when it names its spawning call", () => {
    expect(isRunAnchoredInRail(runs[0]?.subAgentRun)).toBe(true);
    expect(isRunAnchoredInRail(undefined)).toBe(false);
    const legacy = readRunStarts([start("s9", 9, record("a9", "Old"))]);
    expect(isRunAnchoredInRail(legacy[0]?.subAgentRun)).toBe(false);
    const empty = readRunStarts([start("s8", 8, record("a8", "Blank", { spawnToolCallId: "" }))]);
    expect(isRunAnchoredInRail(empty[0]?.subAgentRun)).toBe(false);
  });

  it("prefers the latest record spawned by one of the row's calls", () => {
    expect(resolveRailRun(runs, ["call-1"], "a1")?.id).toBe("s1");
    expect(resolveRailRun(runs, ["call-1", "call-3"], "a1")?.id).toBe("s3");
  });

  it("falls back to the latest record of the agent, else nothing", () => {
    expect(resolveRailRun(runs, ["call-x"], "a1")?.id).toBe("s3");
    expect(resolveRailRun(runs, ["call-x"], "zz")).toBeUndefined();
    expect(resolveRailRun(runs, [], undefined)).toBeUndefined();
  });
});
