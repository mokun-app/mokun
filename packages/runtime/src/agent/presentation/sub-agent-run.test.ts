import { describe, expect, it } from "vitest";

import {
  applySubAgentProgress,
  createSubAgentRun,
  finishSubAgentRun,
  MAX_SUB_AGENT_RUN_STEPS
} from "./sub-agent-run.js";

const run = () =>
  createSubAgentRun({
    agentId: "Glyph",
    name: "Glyph",
    agentType: "explore",
    title: "Map the architecture",
    brief: "Map the architecture and report the main loop.",
    now: 1_000
  });

const started = (id: string, path = "src/a.ts") => ({
  kind: "tool_started" as const,
  toolCallId: id,
  toolName: "workspace_read",
  argumentsJson: JSON.stringify({ path })
});

describe("sub-agent run record", () => {
  it("shows what a running tool of the agent reports, and ignores finished or unknown steps", () => {
    let record = applySubAgentProgress(run(), started("c1"), 2_000);
    const activity = {
      kind: "tool_activity" as const,
      toolCallId: "c1",
      activity: "Read 2 of 4 pages · a.test"
    };
    record = applySubAgentProgress(record, activity, 2_100);
    expect(record.activity).toBe("Read 2 of 4 pages · a.test");

    const unknown = applySubAgentProgress(
      record,
      { ...activity, toolCallId: "nope", activity: "x" },
      2_200
    );
    expect(unknown.activity).toBe("Read 2 of 4 pages · a.test");

    const finished = applySubAgentProgress(
      record,
      { ...started("c1"), kind: "tool_finished", failed: false },
      2_300
    );
    expect(
      applySubAgentProgress(finished, { ...activity, activity: "late" }, 2_400).activity
    ).not.toBe("late");
  });

  it("labels steps with the main agent's tool presentation and tracks the phase", () => {
    let record = applySubAgentProgress(run(), started("c1", "battle/game.py"), 2_000);
    const step = record.steps[0]!;
    expect(step).toMatchObject({
      id: "c1",
      toolName: "workspace_read",
      phase: "running",
      startedAt: 2_000
    });
    expect(step.title.toLowerCase()).toContain("read");
    expect(step.icon).toBe("read");
    expect(record.activity).toBe(step.title);

    record = applySubAgentProgress(
      record,
      { ...started("c1", "battle/game.py"), kind: "tool_finished", failed: true },
      2_500
    );
    expect(record.steps[0]).toMatchObject({
      phase: "failed",
      startedAt: 2_000,
      completedAt: 2_500
    });
  });

  it("lets the activity follow its step to the end, but not over newer prose", () => {
    const running = applySubAgentProgress(run(), started("c1", "quay/tide.py"), 1);
    const end = { ...started("c1", "quay/tide.py"), kind: "tool_finished", failed: false } as const;
    const finished = applySubAgentProgress(running, end, 2);
    expect(finished.activity).toBe(finished.steps[0]!.title);
    expect(finished.activity).not.toBe(running.activity);
    const spoke = applySubAgentProgress(running, { kind: "note", text: "Comparing tides" }, 2);
    expect(applySubAgentProgress(spoke, end, 3).activity).toBe("Comparing tides");
  });

  it("keeps prose as activity only and sums reported usage per turn", () => {
    let record = applySubAgentProgress(
      run(),
      { kind: "note", text: "  Looking   at the loop " },
      1
    );
    expect(record.activity).toBe("Looking at the loop");
    expect(record.steps).toHaveLength(0);
    record = applySubAgentProgress(
      record,
      { kind: "turn", turn: 1, toolNames: [], usage: { promptTokens: 10 } },
      2
    );
    record = applySubAgentProgress(
      record,
      {
        kind: "turn",
        turn: 2,
        toolNames: ["workspace_read"],
        usage: { promptTokens: 5, completionTokens: 3 }
      },
      3
    );
    record = applySubAgentProgress(record, { kind: "turn", turn: 3, toolNames: [] }, 4);
    expect(record.turns).toBe(3);
    expect(record.usage).toEqual({ promptTokens: 15, completionTokens: 3 });
  });

  it("caps the step list and counts what it dropped", () => {
    let record = run();
    for (let i = 0; i < MAX_SUB_AGENT_RUN_STEPS + 5; i += 1) {
      record = applySubAgentProgress(record, started(`c${i}`), i);
    }
    expect(record.steps).toHaveLength(MAX_SUB_AGENT_RUN_STEPS);
    expect(record.omittedSteps).toBe(5);
    expect(record.steps[0]?.id).toBe("c5");
  });

  it("closes open steps at the end and ignores progress after it", () => {
    const open = applySubAgentProgress(run(), started("c1"), 2);
    const interrupted = finishSubAgentRun(open, "interrupted", 9);
    expect(interrupted).toMatchObject({ status: "interrupted", endedAt: 9 });
    expect(interrupted.activity).toBeUndefined();
    expect(interrupted.steps[0]).toMatchObject({ phase: "failed", completedAt: 9 });
    expect(applySubAgentProgress(interrupted, started("c2"), 10)).toBe(interrupted);
    expect(finishSubAgentRun(open, "completed", 9).steps[0]?.phase).toBe("completed");
  });

  it("keeps the report the run handed back", () => {
    const report = "Findings:\n1. The planner skips beds without a watering slot.";
    expect(finishSubAgentRun(run(), "completed", 9, report).report).toBe(report);
    expect(finishSubAgentRun(run(), "failed", 9)).not.toHaveProperty("report");
  });

  describe("a write call that streams its page", () => {
    const draft = {
      ref: "artifacts/a/a.html",
      revision: 1,
      startedAt: 5,
      visible: true,
      chars: 40
    };
    const streaming = {
      kind: "tool_streaming" as const,
      toolCallId: "w1",
      toolName: "workspace_create",
      argumentsJson: '{"path":"artifacts/a/a.html","content":"<body>'
    };

    it("opens a step carrying the draft, and updates it in place", () => {
      let record = applySubAgentProgress(run(), streaming, 2_000, draft);
      expect(record.steps).toHaveLength(1);
      expect(record.steps[0]).toMatchObject({ id: "w1", phase: "running", designDraft: draft });
      expect(record.activity).toBe(record.steps[0]?.title);

      const newer = { ...draft, revision: 2, chars: 80 };
      record = applySubAgentProgress(record, streaming, 2_100, newer);
      expect(record.steps).toHaveLength(1);
      expect(record.steps[0]?.designDraft).toBe(newer);
      expect(record.steps[0]?.startedAt).toBe(2_000);
      expect(applySubAgentProgress(record, streaming, 2_200, newer)).toBe(record);
    });

    it("makes no step without a draft", () => {
      const record = run();
      expect(applySubAgentProgress(record, streaming, 2_000)).toBe(record);
    });

    it("ends with the model turn: the executing step replaces it and carries no draft", () => {
      let record = applySubAgentProgress(run(), streaming, 2_000, draft);
      record = applySubAgentProgress(record, started("c1"), 2_050);
      record = applySubAgentProgress(record, { kind: "turn", turn: 1, toolNames: [] }, 2_100);
      expect(record.steps.map((step) => step.id)).toEqual(["c1"]);

      let single = applySubAgentProgress(run(), streaming, 2_000, draft);
      single = applySubAgentProgress(single, { kind: "turn", turn: 1, toolNames: [] }, 2_100);
      expect(single.steps).toEqual([]);
      single = applySubAgentProgress(single, { ...streaming, kind: "tool_started" }, 2_150);
      expect(single.steps[0]).toMatchObject({ id: "w1", phase: "running" });
      expect(single.steps[0]).not.toHaveProperty("designDraft");
    });

    it("keeps the streamed step's start when the same call then executes", () => {
      let record = applySubAgentProgress(run(), streaming, 2_000, draft);
      record = applySubAgentProgress(record, { ...streaming, kind: "tool_started" }, 2_050);
      expect(record.steps[0]).toMatchObject({ phase: "running", startedAt: 2_000 });
      expect(record.steps[0]).not.toHaveProperty("designDraft");
    });

    it("leaves no step behind when the run ends mid-stream", () => {
      const open = applySubAgentProgress(run(), streaming, 2_000, draft);
      expect(finishSubAgentRun(open, "interrupted", 9).steps).toEqual([]);
    });
  });
});
