import { describe, expect, it } from "vitest";

import { LiveTurnTracker } from "./live-turn-tracker.js";
import { planProgress, type PlanProgress } from "./plan-stamps.js";
import type { TurnStepTodo } from "../../contracts/turn-group-types.js";

describe("planProgress", () => {
  it("picks the first item in progress and nothing else", () => {
    expect(planProgress([], null)).toEqual({ active: undefined, done: 0 });
    expect(
      planProgress(
        [
          { id: "a", content: "Sketch the layout", status: "completed" },
          { id: "b", content: "Wire the form", status: "pending" }
        ],
        null
      ).active
    ).toBeUndefined();
    expect(
      planProgress(
        [
          { id: "a", content: "Sketch the layout", status: "completed" },
          { id: "b", content: "Wire the form", status: "in_progress" },
          { id: "c", content: "Polish", status: "in_progress" }
        ],
        null
      ).active
    ).toEqual({ id: "b", content: "Wire the form" });
  });

  it("never stamps a step with an item of an earlier submit's plan", () => {
    const earlier = [
      {
        id: "a",
        content: "Sketch the layout",
        status: "in_progress" as const,
        obligationEpochId: "e1"
      }
    ];
    expect(planProgress(earlier, "e2").active).toBeUndefined();
    expect(planProgress(earlier, "e1").active).toEqual({ id: "a", content: "Sketch the layout" });
  });
});

describe("LiveTurnTracker plan stamp", () => {
  it("stamps each new tool and thinking step with the plan item in progress at its start", () => {
    let active: TurnStepTodo | undefined;
    const tracker = new LiveTurnTracker(undefined, () => ({ active, done: 0 }));

    tracker.upsertTool({ toolCallId: "c1", toolName: "workspace_read", args: { path: "a.txt" } });
    tracker.completeTool("c1");

    active = { id: "t1", content: "Wire the form" };
    tracker.upsertThinking("hm", "hm");
    tracker.upsertTool({ toolCallId: "c2", toolName: "workspace_read", args: { path: "b.txt" } });
    // A straggling argument chunk keeps the stamp the step started with.
    active = { id: "t2", content: "Polish" };
    tracker.upsertTool({ toolCallId: "c2", toolName: "workspace_read", args: { path: "b.txt" } });
    tracker.completeTool("c2");
    tracker.upsertTool({ toolCallId: "c3", toolName: "workspace_read", args: { path: "c.txt" } });

    const steps = tracker.getPresentation()!.steps;
    expect(steps.map((s) => s.todo?.id)).toEqual([undefined, "t1", "t1", "t2"]);
    expect(steps[2]!.todo).toEqual({ id: "t1", content: "Wire the form" });
  });

  it("stamps nothing without a plan source", () => {
    const tracker = new LiveTurnTracker();
    tracker.upsertTool({ toolCallId: "c1", toolName: "workspace_read", args: { path: "a.txt" } });
    expect(tracker.getPresentation()!.steps[0]).not.toHaveProperty("todo");
  });

  it("re-stamps the plan update and the steps its model call streamed after it", () => {
    let active: TurnStepTodo | undefined = { id: "t1", content: "Sketch the layout" };
    const tracker = new LiveTurnTracker(undefined, () => ({ active, done: 0 }));

    tracker.beginModelTurn();
    tracker.upsertTool({ toolCallId: "r0", toolName: "workspace_read", args: { path: "a.txt" } });
    tracker.completeTool("r0");
    tracker.beginModelTurn();
    tracker.upsertTool({ toolCallId: "u1", toolName: "update_todo_list", args: {} });
    tracker.upsertTool({
      toolCallId: "w1",
      toolName: "workspace_create",
      args: { path: "artifacts/shop/index.html", content: "<p>hi</p>" }
    });
    active = { id: "t2", content: "Wire the form" };
    tracker.completeTool("u1");

    const steps = tracker.getPresentation()!.steps;
    expect(steps.map((s) => s.todo?.id)).toEqual(["t1", "t2", "t2"]);
  });

  it("leaves the stamps alone when the plan update failed", () => {
    let active: TurnStepTodo | undefined = { id: "t1", content: "Sketch the layout" };
    const tracker = new LiveTurnTracker(undefined, () => ({ active, done: 0 }));
    tracker.beginModelTurn();
    tracker.upsertTool({ toolCallId: "u1", toolName: "update_todo_list", args: {} });
    active = { id: "t2", content: "Wire the form" };
    tracker.completeTool("u1", "failed");
    expect(tracker.getPresentation()!.steps[0]!.todo?.id).toBe("t1");
  });

  it("takes the item's name off work that turns out to have ended several items", () => {
    const first = { id: "t1", content: "Name the berths" };
    let plan: PlanProgress = { active: undefined, done: 0 };
    const tracker = new LiveTurnTracker(undefined, () => plan);
    const update = (id: string, next: PlanProgress) => {
      tracker.beginModelTurn();
      tracker.upsertTool({ toolCallId: id, toolName: "update_todo_list", args: {} });
      plan = next;
      tracker.completeTool(id);
    };
    const write = (id: string, path: string) => {
      tracker.beginModelTurn();
      const args = { path, content: "quay" };
      tracker.upsertTool({ toolCallId: id, toolName: "workspace_create", args });
      tracker.completeTool(id);
    };
    const headlines = () =>
      tracker.getPresentation()!.groups!.map((group) => group.headlineText ?? null);

    update("u1", { active: first, done: 0 });
    write("w1", "src/berths.ts");
    write("w2", "src/tides.ts");
    expect(headlines()).toEqual(["Name the berths"]);
    update("u2", { active: undefined, done: 3 });
    expect(headlines()).toEqual([null]);
  });

  it("keeps the item's name on work that ended it alone", () => {
    let plan: PlanProgress = { active: { id: "t1", content: "Name the berths" }, done: 1 };
    const tracker = new LiveTurnTracker(undefined, () => plan);
    tracker.upsertTool({ toolCallId: "r1", toolName: "workspace_read", args: { path: "a.txt" } });
    tracker.completeTool("r1");
    tracker.beginModelTurn();
    tracker.upsertTool({ toolCallId: "u1", toolName: "update_todo_list", args: {} });
    plan = { active: { id: "t2", content: "Draw the tides" }, done: 2 };
    tracker.completeTool("u1");
    const steps = tracker.getPresentation()!.steps;
    expect(steps.map((step) => step.todo?.id)).toEqual(["t1", "t2"]);
  });
});
