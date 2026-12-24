import { describe, expect, it } from "vitest";
import {
  formatThoughtDuration,
  hasRunningThinking,
  stepThinkingMs,
  thinkingDurationLabel,
  totalThinkingMs
} from "./thinking-duration.js";
import type { TurnStepSnapshot } from "../../contracts/presentation-types.js";

function thinking(partial: Partial<TurnStepSnapshot> & { id: string }): TurnStepSnapshot {
  return {
    kind: "thinking",
    phase: "completed",
    title: "Thinking",
    summary: "",
    icon: "tool",
    ...partial
  } as TurnStepSnapshot;
}

function tool(id: string): TurnStepSnapshot {
  return {
    id,
    kind: "tool",
    phase: "completed",
    title: "Read",
    summary: "",
    icon: "read",
    startedAt: 1_000,
    completedAt: 9_000
  } as TurnStepSnapshot;
}

describe("stepThinkingMs", () => {
  it("uses the stamped duration for finished steps", () => {
    expect(stepThinkingMs(thinking({ id: "a", thinkingDurationMs: 3_000 }))).toBe(3_000);
  });

  it("falls back to the completed/started span", () => {
    expect(stepThinkingMs(thinking({ id: "a", startedAt: 1_000, completedAt: 7_000 }))).toBe(6_000);
  });

  it("counts up from startedAt while running, ignoring a stale stamp", () => {
    const step = thinking({
      id: "a",
      phase: "running",
      startedAt: 10_000,
      thinkingDurationMs: 500
    });
    expect(stepThinkingMs(step, 14_000)).toBe(4_000);
  });

  it("ignores non-thinking steps", () => {
    expect(stepThinkingMs(tool("t1"))).toBe(0);
  });
});

describe("totalThinkingMs", () => {
  const finished = [
    thinking({ id: "t1", thinkingDurationMs: 3_000 }),
    tool("tool1"),
    thinking({ id: "t2", thinkingDurationMs: 6_000 }),
    tool("tool2")
  ];

  it("sums thinking steps split across tool calls", () => {
    expect(totalThinkingMs(finished)).toBe(9_000);
  });

  it("adds in-flight thinking to the completed total instead of replacing it", () => {
    const live = [...finished, thinking({ id: "t3", phase: "running", startedAt: 20_000 })];
    expect(totalThinkingMs(live, 22_000)).toBe(11_000);
  });

  it("never drops below the completed total while a new thought runs", () => {
    const live = [...finished, thinking({ id: "t3", phase: "running", startedAt: 20_000 })];
    for (const now of [20_000, 20_100, 21_000, 25_000]) {
      expect(totalThinkingMs(live, now)).toBeGreaterThanOrEqual(9_000);
    }
  });

  it("is monotone across the running → completed transition", () => {
    const running = thinking({ id: "t3", phase: "running", startedAt: 20_000 });
    const beforeComplete = totalThinkingMs([...finished, running], 24_000);
    const completed = thinking({
      id: "t3",
      phase: "completed",
      startedAt: 20_000,
      completedAt: 24_000,
      thinkingDurationMs: 4_000
    });
    expect(totalThinkingMs([...finished, completed], 24_000)).toBe(beforeComplete);
  });
});

describe("hasRunningThinking", () => {
  it("detects an in-flight thought", () => {
    expect(hasRunningThinking([thinking({ id: "t1", phase: "running", startedAt: 1 })])).toBe(true);
  });

  it("is false once every thought finished", () => {
    expect(hasRunningThinking([thinking({ id: "t1", thinkingDurationMs: 10 }), tool("x")])).toBe(
      false
    );
  });

  it("ignores a reopened phase when completedAt is already stamped", () => {
    expect(
      hasRunningThinking([
        thinking({
          id: "t1",
          phase: "running",
          startedAt: 1,
          completedAt: 5_000,
          thinkingDurationMs: 4_000
        })
      ])
    ).toBe(false);
  });
});

describe("formatThoughtDuration", () => {
  it("renders seconds", () => {
    expect(formatThoughtDuration(9_000)).toBe("Thought for 9s");
  });

  it("renders minutes and seconds", () => {
    expect(formatThoughtDuration(95_000)).toBe("Thought for 1m 35s");
  });

  it("floors sub-second values to 1s rather than 0s", () => {
    expect(formatThoughtDuration(200)).toBe("Thought for 1s");
  });
});

describe("thinkingDurationLabel", () => {
  it("stays present-tense while a thought is in flight", () => {
    const running = thinking({ id: "t1", phase: "running", startedAt: Date.now() - 3_000 });
    expect(thinkingDurationLabel([running], Date.now())).toBe("Thinking for 3s");
  });

  it("uses past tense only after every thought finished", () => {
    expect(thinkingDurationLabel([thinking({ id: "t1", thinkingDurationMs: 3_000 })])).toBe(
      "Thought for 3s"
    );
  });
});
