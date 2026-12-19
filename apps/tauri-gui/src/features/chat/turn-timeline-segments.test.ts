import { describe, expect, it } from "vitest";
import type { ChatStepView, TurnGroupView } from "../../domain/presentation.js";
import { withGroups } from "../../test/fixtures/turn-groups.js";
import {
  paintedMessageIds,
  deriveTurnRail,
  liveRailHasHeader,
  needsSyntheticThought,
  stepsBesideRow
} from "./turn-timeline-segments.js";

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

  it("keeps a running tool in its beat as a running chip", () => {
    const thought = step("th", { kind: "thinking" });
    const running = step("r", { phase: "running" });
    const second = step("r2", { phase: "pending", title: "r2" });
    const rail = deriveTurnRail(
      [step("t1"), thought, running, second],
      [runtimeGroup("t1", "th", "r", "r2")],
      true
    );
    const group = [...rail.groupBeats.values()][0];
    expect(group?.views.map((view) => view.thoughtSteps.map((s) => s.id))).toEqual([[], ["th"]]);
    expect(group?.views[1]?.chips.map((chip) => [chip.chip.stepIds, chip.chip.phase])).toEqual([
      [["r"], "running"],
      [["r2"], "pending"]
    ]);
    const lone = deriveTurnRail([running], [runtimeGroup("r")], true);
    expect(lone.segments).toHaveLength(1);
  });

  it("keeps a running agent step in the group as an agent chip", () => {
    const spawn = step("s1", { phase: "running", subAgentId: "ag1" });
    const rail = deriveTurnRail([step("t1"), spawn], [runtimeGroup("t1", "s1")], true);
    const group = rail.segments[0];
    const chips = group && rail.groupBeats.get(group.id)?.projection.beats[0]?.chips;
    expect(chips?.map((chip) => chip.kind)).toEqual(["tool", "agent"]);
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

describe("live rail header", () => {
  const th = (phase: string) => ({
    id: "th",
    kind: "thinking",
    phase,
    title: "Thinking",
    summary: "…",
    icon: "memory"
  });
  const tool = (phase: string) => ({
    id: "t",
    kind: "tool",
    phase,
    title: "Read",
    summary: "",
    icon: "read",
    toolName: "workspace_read"
  });
  const answer = {
    id: "an",
    kind: "answer",
    phase: "completed",
    title: "A",
    summary: "Hi",
    icon: "tool"
  };

  it("has one whenever the rail ends in a group, however few calls it holds", () => {
    expect(
      liveRailHasHeader(withGroups({ turnId: "x", startedAt: 1, steps: [th("running")] }), false)
    ).toBe(true);
    expect(
      liveRailHasHeader(withGroups({ turnId: "x", startedAt: 1, steps: [tool("running")] }), false)
    ).toBe(true);
  });

  it("has none before a step exists or while prose ends the rail", () => {
    expect(liveRailHasHeader(withGroups({ turnId: "x", startedAt: 1, steps: [] }), false)).toBe(
      false
    );
    expect(
      liveRailHasHeader(
        withGroups({ turnId: "x", startedAt: 1, steps: [tool("completed"), answer] }),
        false
      )
    ).toBe(false);
  });

  it("draws a running thought for reasoning that streams before any thinking step", () => {
    const steps = [{ ...tool("completed") }] as never[];
    expect(needsSyntheticThought(steps, true, true)).toBe(true);
    expect(needsSyntheticThought(steps, true, false)).toBe(false);
    expect(needsSyntheticThought([tool("running")] as never[], true, true)).toBe(false);
    expect(needsSyntheticThought([th("completed")] as never[], true, true)).toBe(false);
  });
});
