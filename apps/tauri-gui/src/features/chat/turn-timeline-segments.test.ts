import { describe, expect, it } from "vitest";
import type { ChatStepView, TurnGroupView } from "../../domain/presentation.js";
import { paintedMessageIds, deriveTurnRail, stepsBesideRow } from "./turn-timeline-segments.js";

function step(id: string, overrides: Partial<ChatStepView> = {}): ChatStepView {
  return {
    id,
    kind: "tool",
    phase: "completed",
    title: id,
    summary: id,
    icon: "tool",
    ...overrides
  };
}

function runtimeGroup(...stepIds: string[]): TurnGroupView {
  return { id: `group_${stepIds[0]}`, stepIds, collapses: stepIds.length >= 2, chips: [] };
}

describe("turn-timeline-segments", () => {
  it("splits the rail into tool groups around answer steps with sticky group ids", () => {
    const segments = deriveTurnRail(
      [
        step("t1"),
        step("th", { kind: "thinking" }),
        step("a1", { kind: "answer", summary: "Narration" }),
        step("t2"),
        step("a-empty", { kind: "answer", summary: "  " })
      ],
      [runtimeGroup("t1", "th"), runtimeGroup("t2")],
      false
    ).segments;
    expect(segments.map((segment) => `${segment.kind}:${segment.id}`)).toEqual([
      "group:group_t1",
      "answer:a1",
      "group:group_t2"
    ]);
  });

  it("keeps steps no group names as one plain headerless group", () => {
    const segments = deriveTurnRail(
      [
        step("t1"),
        step("t2"),
        step("a1", { kind: "answer", summary: "Narration" }),
        step("t3"),
        step("t4")
      ],
      [runtimeGroup("t3", "t4")],
      false
    ).segments;
    expect(segments.map((segment) => `${segment.kind}:${segment.id}`)).toEqual([
      "group:group_t1",
      "answer:a1",
      "group:group_t3"
    ]);
    const loose = segments[0];
    expect(loose?.kind === "group" && loose.steps.map((s) => s.id)).toEqual(["t1", "t2"]);
    expect(loose?.kind === "group" && loose.ungrouped).toBe(true);
    expect(loose?.kind === "group" && loose.group.collapses).toBe(false);
    expect(deriveTurnRail([step("t1")], [], false).segments).toHaveLength(1);
  });

  it("settles every tool in flight into a pulse with the thoughts right before it", () => {
    const thought = step("th", { kind: "thinking" });
    const running = step("r", { phase: "running" });
    const second = step("r2", { phase: "pending", title: "r2" });
    const rail = deriveTurnRail(
      [step("t1"), thought, running, second],
      [runtimeGroup("t1", "th", "r", "r2")],
      true
    );
    expect(rail.pulses.map((p) => p.row.stepIds)).toEqual([["r"], ["r2"]]);
    expect(rail.pulses[0]?.row.thoughtIds).toEqual(["th"]);
    const group = [...rail.groupRows.values()][0];
    expect(group?.views.map((view) => view.row.stepIds)).toEqual([["t1"]]);
    expect(
      deriveTurnRail([step("t1"), thought, running], [runtimeGroup("t1", "th", "r")], false).pulses
    ).toEqual([]);
    const thinking = step("th2", { kind: "thinking", phase: "running" });
    expect(
      deriveTurnRail([thinking, running], [runtimeGroup("th2", "r")], true).pulses.map(
        (p) => p.row.stepIds
      )
    ).toEqual([["r"]]);
    expect(deriveTurnRail([running], [runtimeGroup("r")], true).segments).toEqual([]);
  });

  it("keeps a running agent step in the group instead of pulsing it", () => {
    const spawn = step("s1", { phase: "running", subAgentId: "ag1" });
    const rail = deriveTurnRail([step("t1"), spawn], [runtimeGroup("t1", "s1")], true);
    expect(rail.pulses).toEqual([]);
    const group = rail.segments[0];
    const rows = group && rail.groupRows.get(group.id)?.projection.rows;
    expect(rows?.map((row) => row.kind)).toEqual(["tool", "agent"]);
  });

  it("reads the painted rows from the answer steps' message ids", () => {
    const painted = paintedMessageIds([
      step("a1", { kind: "answer", summary: "Checking tests.", messageId: "m1" }),
      step("a2", { kind: "answer", summary: "No row named" }),
      step("t1", { summary: "Final answer", messageId: "m9" })
    ]);
    expect([...painted]).toEqual(["m1"]);
  });

  it("leaves the row's own prose off the rail above it and keeps earlier narration", () => {
    const steps = [
      step("a1", { kind: "answer", summary: "Searching first.", messageId: "m1" }),
      step("t1"),
      step("a2", { kind: "answer", summary: "Tomorrow: rain, 7 °C.", messageId: "m2" })
    ];
    expect(stepsBesideRow(steps, "m2").map((s) => s.id)).toEqual(["a1", "t1"]);
    expect(stepsBesideRow(steps, "m7")).toBe(steps);
    expect(stepsBesideRow(steps, undefined)).toBe(steps);
  });
});
