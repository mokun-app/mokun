import { activityFixture } from "../../test/fixtures/session-activity.js";
import { describe, expect, it } from "vitest";
import type { SessionActivityMap } from "../../application/session-activity.js";
import type { SessionSummary } from "../../application/session-store.js";
import { foldAutomationRuns, foldMark, itemContains, visibleChatItems } from "./automation-fold.js";

const run = (id: string, agent: string | null, updatedAt: number): SessionSummary => ({
  id,
  title: id,
  updatedAt,
  ...(agent ? { origin: { agent, trigger: "schedule" as const } } : {})
});

const activity = (rows: Record<string, Partial<SessionActivityMap[string]>>): SessionActivityMap =>
  Object.fromEntries(
    Object.entries(rows).map(([id, row]) => [id, activityFixture({ done: false, ...row })])
  );

describe("automation folds", () => {
  const list = [
    run("a1", "Digest", 10),
    run("chat", null, 30),
    run("a2", "Digest", 50),
    run("solo", "Backup", 20),
    run("a3", "Digest", 40)
  ];

  it("folds the runs of one automation into the place of the first, newest run first", () => {
    const items = foldAutomationRuns(list, "p1");
    expect(items.map((item) => item.id)).toEqual(["runs:p1/Digest", "chat", "solo"]);
    const fold = items[0];
    expect(fold?.kind === "runs" && fold.runs.sessions.map((entry) => entry.id)).toEqual([
      "a2",
      "a3",
      "a1"
    ]);
  });

  it("leaves a single run a chat row", () => {
    expect(foldAutomationRuns([run("solo", "Backup", 1)], "p1")).toEqual([
      { kind: "chat", id: "solo", session: run("solo", "Backup", 1) }
    ]);
  });

  it("keeps a fold with the group of its first run while the others leave theirs", () => {
    const first = list.filter((entry) => ["a1", "chat"].includes(entry.id));
    const second = list.filter((entry) => ["a2", "a3"].includes(entry.id));
    expect(foldAutomationRuns(list, "shared", first).map((item) => item.id)).toEqual([
      "runs:shared/Digest",
      "chat"
    ]);
    expect(foldAutomationRuns(list, "shared", second)).toEqual([]);
  });

  it("marks the run that most needs the person: waiting, failed, running, then unseen", () => {
    const runs = (items: ReturnType<typeof foldAutomationRuns>) => {
      const fold = items.find((item) => item.kind === "runs");
      if (fold?.kind !== "runs") throw new Error("no fold");
      return fold.runs;
    };
    const folded = runs(foldAutomationRuns(list, "p1"));
    expect(foldMark(folded, activity({}), null)).toBeNull();
    expect(foldMark(folded, activity({ a1: { done: true } }), null)).toBe("done");
    expect(foldMark(folded, activity({ a1: { done: true }, a2: { generating: true } }), null)).toBe(
      "running"
    );
    expect(
      foldMark(
        folded,
        activity({ a2: { generating: true }, a3: { phase: "failed", error: "boom" } }),
        null
      )
    ).toBe("error");
    expect(
      foldMark(
        folded,
        activity({
          a1: { pendingUserInput: true },
          a2: { phase: "failed", error: "boom" },
          a3: { generating: true }
        }),
        null
      )
    ).toBe("needsInput");
    // The open chat's result is in view.
    expect(foldMark(folded, activity({ a1: { done: true } }), "a1")).toBeNull();
  });

  it("counts a fold as one row for the cut-off and never hides the open chat's", () => {
    const many = [
      ...Array.from({ length: 9 }, (_, index) => run(`c${index}`, null, 100 - index)),
      run("x1", "Digest", 5),
      run("x2", "Digest", 4)
    ];
    const items = foldAutomationRuns(many, "p1");
    expect(items).toHaveLength(10);
    const cut = visibleChatItems(items, { showsAll: false, openSessionId: "x2" });
    expect(cut.visible.map((item) => item.id)).toEqual([
      "c0",
      "c1",
      "c2",
      "c3",
      "c4",
      "c5",
      "c6",
      "c7",
      "runs:p1/Digest"
    ]);
    expect(cut.hidden).toBe(1);
    expect(itemContains(items.at(-1)!, "x2")).toBe(true);
  });
});
