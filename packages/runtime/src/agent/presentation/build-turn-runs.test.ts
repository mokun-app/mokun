import { describe, expect, it } from "vitest";
import { buildTurnRuns } from "./build-turn-runs.js";
import { buildTurnGroups } from "./build-turn-groups.js";
import { phrase } from "../../display-catalog/render-phrase.js";
import type { PresentationIcon, TurnStepSnapshot } from "../../contracts/presentation-types.js";

const BOARD = "artifacts/retro/retro.html";

function step(
  id: string,
  icon: PresentationIcon,
  toolName: string,
  extra: Partial<TurnStepSnapshot> = {}
): TurnStepSnapshot {
  return {
    id,
    kind: "tool",
    phase: "completed",
    title: toolName,
    summary: "",
    icon,
    toolName,
    ...extra
  };
}

const edit = (id: string, extra: Partial<TurnStepSnapshot> = {}) =>
  step(id, "write", "create_whiteboard_artifact", {
    targetPath: BOARD,
    title: "Edited board",
    ...extra
  });
const check = (id: string, extra: Partial<TurnStepSnapshot> = {}) =>
  step(id, "browser", "workspace_browser_verify", { targetPath: BOARD, ...extra });
const lookup = (id: string, extra: Partial<TurnStepSnapshot> = {}) =>
  step(id, "search", "workspace_search", extra);
const thought = (id: string, extra: Partial<TurnStepSnapshot> = {}): TurnStepSnapshot => ({
  id,
  kind: "thinking",
  phase: "completed",
  title: "Thought",
  summary: "",
  icon: "memory",
  ...extra
});

describe("recovered failures", () => {
  it("counts a failure a later completed step of the same tool made good", () => {
    const steps = [
      edit("f", { phase: "failed" }),
      edit("ok"),
      step("g", "read", "workspace_read", { phase: "failed", targetPath: "a.ts" }),
      step("h", "read", "workspace_read", { targetPath: "b.ts" })
    ];
    expect(buildTurnRuns(steps).recoveredStepIds).toEqual(["f"]);
  });

  it("counts a failed lookup any later lookup made good, but never a failed edit", () => {
    const steps = [
      lookup("s", { phase: "failed" }),
      step("r", "read", "workspace_read", { targetPath: "a.ts" }),
      step("w", "write", "workspace_replace", { phase: "failed", targetPath: "a.ts" }),
      step("r2", "read", "workspace_read", { targetPath: "a.ts" })
    ];
    expect(buildTurnRuns(steps).recoveredStepIds).toEqual(["s"]);
  });

  it("accepts a missing target on either side and the two spellings of one file", () => {
    const steps = [
      edit("f", { phase: "failed", targetPath: "retro.html" }),
      edit("ok", { targetPath: "artifacts/retro/retro.html" }),
      step("g", "write", "workspace_edit", { phase: "failed" }),
      step("h", "write", "workspace_edit", { targetPath: "x.ts" })
    ];
    expect(buildTurnRuns(steps).recoveredStepIds).toEqual(["f", "g"]);
  });

  it("never counts a failure that came after the success", () => {
    const steps = [edit("ok"), edit("f", { phase: "failed" })];
    expect(buildTurnRuns(steps).recoveredStepIds).toEqual([]);
  });
});

describe("edit → check runs", () => {
  const loop = [
    thought("t0"),
    edit("e1", { phase: "failed" }),
    edit("e2"),
    thought("t1"),
    lookup("l1"),
    check("c1", { startedAt: 1000, completedAt: 4000 }),
    thought("t2"),
    edit("e3", { title: "Edited board (last)" }),
    check("c2", { startedAt: 5000, completedAt: 9000 }),
    edit("e4")
  ];

  it("folds the loop on one file into rounds closed by their checks", () => {
    const { runs } = buildTurnRuns(loop);
    expect(runs).toHaveLength(1);
    const run = runs[0]!;
    expect(run.id).toBe("run_e1");
    expect(run.stepIds).toEqual(["e1", "e2", "l1", "c1", "e3", "c2", "e4"]);
    expect(run.targetPath).toBe(BOARD);
    expect(run.targetLabel).toBe("retro.html");
    expect(run.title).toBe("Edited board");
    expect(run.rounds).toEqual([
      {
        stepIds: ["e1", "e2", "l1", "c1"],
        edits: 1,
        lookups: 1,
        checks: 1,
        retries: 1,
        thoughts: 2,
        checked: true,
        checkMs: 3000
      },
      {
        stepIds: ["e3", "c2"],
        edits: 1,
        lookups: 0,
        checks: 1,
        retries: 0,
        thoughts: 1,
        checked: true,
        checkMs: 4000
      },
      {
        stepIds: ["e4"],
        edits: 1,
        lookups: 0,
        checks: 0,
        retries: 0,
        thoughts: 0,
        checked: false
      }
    ]);
  });

  it("titles the run by its last edit", () => {
    const { runs } = buildTurnRuns([edit("a"), edit("b", { title: "Created board" }), check("c")]);
    expect(runs[0]!.title).toBe("Created board");
  });

  it("is no run without two edits and a check", () => {
    expect(buildTurnRuns([edit("a"), check("c")]).runs).toEqual([]);
    expect(buildTurnRuns([edit("a"), edit("b"), lookup("l")]).runs).toEqual([]);
  });

  it("ends at a step of another file or kind", () => {
    const steps = [
      edit("a"),
      edit("b"),
      check("c"),
      step("sh", "terminal", "shell_exec"),
      edit("d"),
      check("e")
    ];
    const { runs } = buildTurnRuns(steps);
    expect(runs.map((run) => run.stepIds)).toEqual([["a", "b", "c"]]);
    const other = [edit("a"), edit("b"), check("c"), edit("x", { targetPath: "other.html" })];
    expect(buildTurnRuns(other).runs[0]!.stepIds).toEqual(["a", "b", "c"]);
  });

  it("keeps a running step in the run and leaves its round unchecked", () => {
    const { runs } = buildTurnRuns([edit("a"), check("c"), edit("b", { phase: "running" })]);
    expect(runs[0]!.stepIds).toEqual(["a", "c", "b"]);
    expect(runs[0]!.rounds.map((round) => round.checked)).toEqual([true, false]);
  });

  it("joins consecutive checks into one round", () => {
    const { runs } = buildTurnRuns([edit("a"), edit("b"), check("c"), check("d")]);
    expect(runs[0]!.rounds.map((round) => round.stepIds)).toEqual([["a", "b", "c", "d"]]);
  });

  it("carries the title's catalog phrase", () => {
    const titled = edit("b", { phrases: { title: phrase("created_board" as never) } });
    const { runs } = buildTurnRuns([edit("a"), titled, check("c")]);
    expect(runs[0]!.titlePhrase).toEqual({ key: "created_board" });
  });
});

describe("group chips for runs and retries", () => {
  it("shows rounds, leaves retries to their rows, and counts only unretried failures", () => {
    const steps = [
      edit("f", { phase: "failed" }),
      edit("a"),
      edit("b"),
      check("c"),
      step("x", "terminal", "shell_exec", { phase: "failed" })
    ];
    const [group] = buildTurnGroups(steps);
    expect(group!.recoveredStepIds).toEqual(["f"]);
    expect(group!.runs).toHaveLength(1);
    expect(group!.chips.map((chip) => chip.text)).toEqual([
      "Edited 1 file",
      "+1 more",
      "1 round checked",
      "1 failed"
    ]);
  });

  it("omits runs and recoveredStepIds when there are none", () => {
    const [group] = buildTurnGroups([step("r", "read", "workspace_read")]);
    expect("runs" in group!).toBe(false);
    expect("recoveredStepIds" in group!).toBe(false);
  });

  it("words partly checked rounds", () => {
    const steps = [edit("a"), edit("b"), check("c"), edit("d")];
    const texts = buildTurnGroups(steps)[0]!.chips.map((chip) => chip.text);
    expect(texts).toContain("1 of 2 rounds checked");
  });
});

describe("worked time and plan items", () => {
  const timed = (id: string, from: number, to: number, extra: Partial<TurnStepSnapshot> = {}) =>
    step(id, "read", "workspace_read", { startedAt: from, completedAt: to, ...extra });

  it("replaces the thinking chip with the group's wall time once nothing runs", () => {
    const steps = [timed("a", 1000, 20_000), timed("b", 20_000, 113_000)];
    expect(buildTurnGroups(steps)[0]!.chips[0]!.text).toBe("Worked 1m 52s");
  });

  it("keeps Thinking… while a thought runs", () => {
    const steps = [
      timed("a", 1000, 5000),
      timed("b", 5000, 9000),
      thought("t", { phase: "running", startedAt: 9000 })
    ];
    expect(buildTurnGroups(steps)[0]!.chips[0]!.text).toBe("Thinking…");
  });

  it("splits where the plan item changes and heads the group with it", () => {
    const todo = (id: string) => ({ id, content: `Item ${id}` });
    const steps = [
      step("a", "read", "workspace_read", { todo: todo("1") }),
      step("b", "read", "workspace_read", { todo: todo("1") }),
      step("c", "read", "workspace_read", { todo: todo("2") })
    ];
    const groups = buildTurnGroups(steps);
    expect(groups.map((group) => group.stepIds)).toEqual([["a", "b"], ["c"]]);
    expect(groups[0]!.todo).toEqual(todo("1"));
    expect(groups[0]!.headlineText).toBe("Item 1");
  });

  it("heads a plan item once when prose splits its work", () => {
    const todo = (id: string) => ({ id, content: `Item ${id}` });
    const prose = (id: string): TurnStepSnapshot => ({
      id,
      kind: "answer",
      phase: "completed",
      title: "Answer",
      summary: "Now the form.",
      icon: "tool"
    });
    const steps = [
      step("a", "read", "workspace_read", { todo: todo("1") }),
      prose("p1"),
      step("b", "read", "workspace_read", { todo: todo("1") }),
      prose("p2"),
      step("c", "read", "workspace_read", { todo: todo("1") }),
      step("d", "read", "workspace_read", { todo: todo("2") })
    ];
    const groups = buildTurnGroups(steps);
    expect(groups.map((group) => group.stepIds)).toEqual([["a"], ["b"], ["c"], ["d"]]);
    expect(groups.map((group) => group.todo?.id)).toEqual(["1", undefined, undefined, "2"]);
    expect(groups[1]!.headlineText).not.toBe("Item 1");
  });
});

describe("header chip budget", () => {
  it("lets rounds and failures take the activity slots, edits first", () => {
    const steps = [
      step("r1", "read", "workspace_read", { targetPath: "notes.md" }),
      lookup("s1"),
      edit("w1"),
      edit("w2"),
      check("c1"),
      edit("w3"),
      check("c2"),
      step("x", "terminal", "shell_exec", { phase: "failed" })
    ];
    const texts = buildTurnGroups(steps)[0]!.chips.map((chip) => chip.text);
    expect(texts).toEqual(["Edited 1 file", "+3 more", "2 rounds checked", "1 failed"]);
  });
});
