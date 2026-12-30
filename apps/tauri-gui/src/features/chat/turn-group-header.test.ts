import { runningToolStep } from "./turn-timeline-segments.js";
import { describe, expect, it } from "vitest";
import type { ChatStepView, TurnGroupView } from "../../domain/presentation.js";
import {
  aggregateDiffStats,
  exploreCollapseIcon,
  groupFallbackTitle,
  groupHeader,
  groupHeaderLabel,
  liveGroupLine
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

describe("runningToolStep", () => {
  const turn = {
    turnId: "t1",
    startedAt: 0,
    steps: ["a", "b"].map((id) => ({
      id,
      toolCallId: `call-${id}`,
      kind: "tool",
      phase: "running",
      title: `Step ${id}`,
      summary: "",
      icon: "tool"
    }))
  };

  it("takes the active call, else the last running one", () => {
    expect(runningToolStep(turn, "call-a")?.id).toBe("a");
    expect(runningToolStep(turn, "call-gone")?.id).toBe("b");
    expect(runningToolStep(null, "call-a")).toBeNull();
  });
});

describe("liveGroupLine", () => {
  it("names the running call with its target, even before any other call finished", () => {
    const running = step("a", {
      phase: "running",
      title: "Reading",
      activity: "src/main.ts"
    });
    expect(liveGroupLine([running], 0)).toBe("Reading… src/main.ts");
    expect(liveGroupLine([step("b"), running], 0)).toBe("Reading… src/main.ts");
  });

  it("names the call that runs, not one that waits behind it", () => {
    const running = step("a", { phase: "running", title: "Running", activity: "npm test" });
    const waiting = step("b", { phase: "pending", title: "Deleting", activity: "notes.md" });
    expect(liveGroupLine([running, waiting], 0)).toBe("Running… npm test");
    expect(liveGroupLine([waiting], 0)).toBe("Deleting… notes.md");
  });

  it("ticks the thinking clock while a thought runs and no call does", () => {
    const thought = step("th", { kind: "thinking", phase: "running", startedAt: 1_000 });
    expect(liveGroupLine([thought], 1_100)).toBe("Thinking…");
    expect(liveGroupLine([thought], 8_000)).toBe("Thinking for 7s");
    expect(liveGroupLine([thought, step("later", { phase: "running" })], 8_000)).toContain("later");
  });

  it("says nothing when nothing runs", () => {
    expect(liveGroupLine([step("a")], 0)).toBeNull();
  });
});

describe("groupFallbackTitle", () => {
  it("is the lone call's own title and target", () => {
    expect(groupFallbackTitle([step("a", { title: "Read file", subtitle: "a.ts" })], 0)).toBe(
      "Read file a.ts"
    );
    expect(groupFallbackTitle([step("a", { title: "Ran build" })], 0)).toBe("Ran build");
  });

  it("is the duration of a thought-only group", () => {
    const thought = step("th", { kind: "thinking", thinkingDurationMs: 7_000 });
    expect(groupFallbackTitle([thought], 0)).toBe("Thought for 7s");
    expect(
      groupFallbackTitle([step("t2", { kind: "thinking", thinkingDurationMs: 90_000 })], 0)
    ).toBe("Thought for 1m 30s");
    expect(groupFallbackTitle([step("t3", { kind: "thinking" })], 0)).toBe("Thought");
  });

  it("counts the steps of a group of several calls", () => {
    expect(groupFallbackTitle([step("a"), step("b")], 0)).toBe("2 steps");
  });
});
