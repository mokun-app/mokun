import { describe, expect, it } from "vitest";
import type { ChatStepView, TurnGroupView } from "../../domain/presentation.js";
import {
  aggregateDiffStats,
  exploreCollapseIcon,
  groupHeader,
  groupHeaderLabel
} from "./turn-group-header.js";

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

const thinkingChip = { phrase: { key: "collapse.thinking" }, text: "Thinking…" };

describe("groupHeader", () => {
  it("keeps the runtime headline and chips with their keys and marks failed ones", () => {
    const group: TurnGroupView = {
      id: "group_a",
      stepIds: ["a", "b"],
      collapses: true,
      headlineText: "Reading the config loader",
      chips: [
        { phrase: { key: "explore.read" }, text: "Explored 2 files" },
        { phrase: { key: "collapse.failed_count" }, text: "1 failed", failed: true }
      ]
    };
    const header = groupHeader(group, [step("a"), step("b")], 0);
    expect(header.headline).toBe("Reading the config loader");
    expect(header.chips).toEqual([
      { key: "explore.read", text: "Explored 2 files", failed: false },
      { key: "collapse.failed_count", text: "1 failed", failed: true }
    ]);
    expect(groupHeaderLabel(header, false, false)).toBe("Reading the config loader, 1 failed");
    expect(groupHeaderLabel(header, true, false)).toBe("Reading the config loader, 1 failed");
  });

  it("draws the clock of a running thought from its startedAt", () => {
    const group: TurnGroupView = {
      id: "group_th",
      stepIds: ["th"],
      collapses: false,
      chips: [thinkingChip]
    };
    const running = step("th", { kind: "thinking", phase: "running", startedAt: 1_000 });
    expect(groupHeader(group, [running], 1_100).runningThoughtLabel).toBe("Thinking…");
    expect(groupHeader(group, [running], 8_000).runningThoughtLabel).toBe("Thinking for 7s");
  });

  it("reads title and trailing text into the label", () => {
    const group: TurnGroupView = {
      id: "group_w",
      stepIds: ["a"],
      collapses: true,
      headlineText: "Water the beds",
      chips: [{ phrase: { key: "collapse.worked" }, text: "Worked 48s" }]
    };
    expect(groupHeaderLabel(groupHeader(group, [step("a")], 0), false, false)).toBe(
      "Water the beds, Worked 48s"
    );
  });

  it("falls back to the step count when the runtime sends neither headline nor chips", () => {
    const group: TurnGroupView = { id: "group_a", stepIds: ["a"], collapses: false, chips: [] };
    expect(groupHeaderLabel(groupHeader(group, [step("a")], 0), false, false)).toBe("1 step");
  });
});

describe("header rendering helpers", () => {
  it("picks the icon from the steps and sums the writing steps' diff", () => {
    expect(exploreCollapseIcon([step("a", { icon: "write" })])).toBe("write");
    expect(exploreCollapseIcon([step("a", { kind: "thinking" })])).toBe("memory");
    const stats = aggregateDiffStats([
      step("a", { icon: "write", countsInDiff: true, additions: 3, deletions: 1 }),
      step("b", { icon: "tool", countsInDiff: true, additions: 2 }),
      step("c", { icon: "write", additions: 9 })
    ]);
    expect(stats).toEqual({ additions: 5, deletions: 1 });
  });
});
